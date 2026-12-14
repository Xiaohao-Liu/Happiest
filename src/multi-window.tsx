import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { ExternalLink, Monitor } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "./native";
import { uiText } from "./ui-language";
import type { TerminalLayout } from "./terminal-deck";

export type PaneRef = { window: string; slot: number };
export type OwnerChange = { sessionKey: string; owner: PaneRef | null };
export type FocusPaneEvent = { slot: number; sessionKey: string };
export type SharedSyncEvent = { source: string; key: string };
export type WindowSeed = { space?: string | null; layout?: TerminalLayout | null; inheritedFrom?: string | null; replacesWindow?: string | null };

export function currentWindowLabel(): string {
  if (!isTauri()) return "main";
  try {
    return getCurrentWebview().label || "main";
  } catch {
    return "main";
  }
}

export function windowStorageKey(base: string): string {
  const label = currentWindowLabel();
  return label === "main" ? base : base + ":" + label;
}

export function broadcastSharedSync(key: string) {
  if (!isTauri()) return;
  void invoke("broadcast_shared_sync", { key }).catch(() => {});
}

export async function openNewWorkbenchWindow(space: string, layout: TerminalLayout) {
  if (!isTauri()) return;
  await invoke<string>("create_workbench_window", { space, layout });
}

export function useWindowSeed(enabled: boolean, onSeed: (seed: WindowSeed) => void) {
  const latest = useRef(onSeed);
  latest.current = onSeed;
  useEffect(() => {
    if (!enabled || !isTauri()) return;
    let active = true;
    void invoke<WindowSeed | null>("window_seed")
      .then((seed) => { if (active && seed) latest.current(seed); })
      .catch(() => {});
    return () => { active = false; };
  }, [enabled]);
}

export function useSaveWindowState(enabled: boolean, space: string, layout: TerminalLayout, newWindowAccelerator?: string | null) {
  useEffect(() => {
    if (!enabled || !isTauri()) return;
    const timer = window.setTimeout(() => {
      void invoke("save_window_state", { space, layout }).catch(() => {});
    }, 250);
    return () => window.clearTimeout(timer);
  }, [enabled, space, layout]);
  useEffect(() => {
    if (!enabled || !isTauri()) return;
    void invoke("set_new_window_accelerator", { accelerator: newWindowAccelerator ?? null }).catch(() => {});
  }, [enabled, newWindowAccelerator]);
}

export function useWindowOwnership(
  enabled: boolean,
  callbacks: {
    onOwnerChanges?: (changes: OwnerChange[]) => void;
    onFocusPane?: (event: FocusPaneEvent) => void;
    onNewWindowRequest?: () => void;
    onSharedSync?: (key: string) => void;
  },
) {
  const windowLabel = useMemo(currentWindowLabel, []);
  const [owners, setOwners] = useState<Record<string, PaneRef>>({});
  const ownersRef = useRef(owners);
  ownersRef.current = owners;
  const latest = useRef(callbacks);
  latest.current = callbacks;

  useEffect(() => {
    if (!enabled || !isTauri()) return;
    let disposed = false;
    const stops: (() => void)[] = [];
    const webview = getCurrentWebview();

    void invoke<Record<string, PaneRef>>("ownership_snapshot")
      .then((snapshot) => {
        if (!disposed && snapshot) setOwners(snapshot);
      })
      .catch(() => {});

    const bind = async () => {
      const u1 = await webview.listen<OwnerChange[]>("owner-changed", ({ payload }) => {
        if (disposed || !Array.isArray(payload) || !payload.length) return;
        setOwners((current) => {
          const next = { ...current };
          for (const item of payload) {
            if (item.owner) next[item.sessionKey] = item.owner;
            else delete next[item.sessionKey];
          }
          ownersRef.current = next;
          return next;
        });
        latest.current.onOwnerChanges?.(payload);
      });
      const u2 = await webview.listen<FocusPaneEvent>("focus-pane", ({ payload }) => {
        if (!disposed && payload) latest.current.onFocusPane?.(payload);
      });
      const u3 = await webview.listen("new-window-request", () => {
        if (!disposed) latest.current.onNewWindowRequest?.();
      });
      const u4 = await webview.listen<SharedSyncEvent>("shared-state-changed", ({ payload }) => {
        if (!disposed && payload && payload.source !== windowLabel) {
          latest.current.onSharedSync?.(payload.key);
        }
      });
      if (disposed) {
        u1(); u2(); u3(); u4();
      } else {
        stops.push(u1, u2, u3, u4);
      }
    };
    void bind().catch(() => {});

    return () => {
      disposed = true;
      for (const stop of stops) stop();
    };
  }, [enabled, windowLabel]);

  const claim = useCallback(async (sessionKey: string, slot: number, force: boolean): Promise<PaneRef> => {
    if (!enabled || !isTauri()) return { window: windowLabel, slot };
    const owner = await invoke<PaneRef>("claim_session", { sessionKey, slot, force });
    setOwners((current) => {
      const next = { ...current, [sessionKey]: owner };
      ownersRef.current = next;
      return next;
    });
    return owner;
  }, [enabled, windowLabel]);

  const release = useCallback((slot: number, sessionKey?: string) => {
    if (!enabled || !isTauri()) return;
    void invoke("release_session", { slot, sessionKey: sessionKey ?? null }).catch(() => {});
  }, [enabled]);

  const focusOwner = useCallback((sessionKey: string) => {
    if (!enabled || !isTauri()) return;
    void invoke("focus_owner_window", { sessionKey }).catch(() => {});
  }, [enabled]);

  const otherOwner = useCallback((sessionKey: string | undefined, slot: number): PaneRef | null => {
    if (!enabled || !sessionKey) return null;
    const owner = owners[sessionKey];
    if (!owner) return null;
    return owner.window === windowLabel && owner.slot === slot ? null : owner;
  }, [enabled, owners, windowLabel]);

  const isOwnedInOtherWindow = useCallback((sessionKey: string): boolean => {
    if (!enabled) return false;
    const owner = owners[sessionKey];
    return Boolean(owner && owner.window !== windowLabel);
  }, [enabled, owners, windowLabel]);

  return { windowLabel, owners, ownersRef, claim, release, focusOwner, otherOwner, isOwnedInOtherWindow };
}

export function PaneTakenOverlay<S>({ selected, slot, sessionKeyOf, ownership, onTakeHere, onFocusSlot }: {
  selected: S | null;
  slot: number;
  sessionKeyOf: (session: S) => string;
  ownership: { windowLabel: string; otherOwner: (key: string | undefined, slot: number) => PaneRef | null; focusOwner: (key: string) => void };
  onTakeHere: (session: S) => void;
  onFocusSlot: (slot: number) => void;
}) {
  const key = selected ? sessionKeyOf(selected) : undefined;
  const other = ownership.otherOwner(key, slot);
  if (!other || !selected || !key) return null;
  const sameWindow = other.window === ownership.windowLabel;
  return (
    <SessionTakenOverlay
      sameWindow={sameWindow}
      onTakeHere={() => onTakeHere(selected)}
      onGoToWindow={() => sameWindow ? onFocusSlot(other.slot) : ownership.focusOwner(key)}
    />
  );
}

export function useMultiWindowBridge<S, M>({
  enabled, panes, space, layout, newWindowAccelerator, sessionKeyOf,
  onDetachPreempted, onAutoTakeover, onFocusSlot, onSeed, onSharedSync,
}: {
  enabled: boolean;
  panes: readonly { slot: number; state: { current: { selected: S | null } }; active: { current: { id: string; sessionKey?: string } | null } }[];
  space: string;
  layout: TerminalLayout;
  newWindowAccelerator?: string | null;
  sessionKeyOf: (session: S) => string;
  onDetachPreempted: (slot: number, attachmentId: string) => void;
  onAutoTakeover: (session: S, slot: number) => void;
  onFocusSlot: (slot: number) => void;
  onSeed: (seed: WindowSeed) => void;
  onSharedSync: (key: string) => void;
}) {
  const ownership = useWindowOwnership(enabled, {
    onOwnerChanges: (changes) => {
      for (const change of changes) {
        for (const pane of panes) {
          const sel = pane.state.current.selected;
          if (!sel || sessionKeyOf(sel) !== change.sessionKey) continue;
          const ownedHere = change.owner?.window === ownership.windowLabel && change.owner?.slot === pane.slot;
          if (!ownedHere && pane.active.current?.sessionKey === change.sessionKey) {
            onDetachPreempted(pane.slot, pane.active.current.id);
          } else if (ownedHere && !pane.active.current) {
            onAutoTakeover(sel, pane.slot);
          }
        }
      }
    },
    onFocusPane: ({ slot }) => onFocusSlot(slot),
    onNewWindowRequest: () => { void openNewWorkbenchWindow(space, layout); },
    onSharedSync,
  });
  useWindowSeed(enabled, onSeed);
  useSaveWindowState(enabled, space, layout, newWindowAccelerator);
  return ownership;
}

export function SessionTakenOverlay({ sameWindow, onTakeHere, onGoToWindow }: {
  sameWindow: boolean;
  onTakeHere: () => void;
  onGoToWindow: () => void;
}) {
  return (
    <div className="session-taken-overlay" role="region" aria-label={uiText("会话在其他位置显示", "Session shown elsewhere")}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}>
      <div className="session-taken-card">
        <Monitor className="session-taken-icon" aria-hidden="true" />
        <p>{sameWindow
          ? uiText("此会话正在当前窗口的另一个窗格中显示", "This session is open in another pane")
          : uiText("此会话正在另一个窗口中显示", "This session is open in another window")}</p>
        <div className="session-taken-actions">
          <button type="button" className="primary compact" onClick={onTakeHere}>
            {uiText("在此处显示", "Show here")}
          </button>
          <button type="button" className="compact" onClick={onGoToWindow}>
            <ExternalLink aria-hidden="true" />
            {sameWindow ? uiText("前往该窗格", "Go to that pane") : uiText("前往那个窗口", "Go to that window")}
          </button>
        </div>
      </div>
    </div>
  );
}
