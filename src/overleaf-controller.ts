import { workspaceStorage as localStorage } from "./workspace-storage";
import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "./native";
import { readPreference } from "./preferences";
import { pollWhileVisible } from "./activity-state";
import { windowStorageKey } from "./multi-window";

export const overleaf = <T>(operation: { kind: string; [key: string]: unknown }) => invoke<T>("overleaf_ui", { operation });
export type OverleafAccount = { id: string; server: string; label: string };
export type OverleafChoice = { id: string; name: string };
export type OverleafBinding = { account: string; project: string; name: string; writable?: boolean; live?: boolean; url?: string; grantId?: string };
type BindingStatus = { binding: OverleafBinding; pending?: number; suggestions?: Suggestion[]; pdfReplies?: string[] };
type BindingMap = Record<string, BindingStatus>;
export type ReviewBlock = { id: number; status: "pending" | "applied" | "rejected"; line?: number; before?: string; after?: string };
export type ReviewDecision = { kind: "approve" | "reject"; block?: number } | { kind: "edit"; block: number; text: string }
  | { kind: "verify" | "undo" };
export type UploadItem = { name: string; size: number; sha256: string; temporary?: string; status: "pending" | "applied" | "rejected" | "skipped" | "unconfirmed" };
export type DeletionItem = { path: string; description: string; directory?: boolean; descendants?: number;
  status: "pending" | "applied" | "rejected" | "skipped" | "unconfirmed" | "conflicted" };
export type Suggestion = { id: string; revision: string; author: string; description: string; path: string;
  blocks?: ReviewBlock[]; canUndo?: boolean; kind?: "upload" | "delete"; files?: UploadItem[]; deletions?: DeletionItem[];
  directory?: boolean; descendants?: number; error?: string; dismissed?: boolean; status: "pending" | "unconfirmed" | "conflicted" | "rejected" | "applied" };
export type OverleafTree = { lastApproval?: Suggestion | null; version: string; files: { path: string; text: boolean; directory?: boolean; blob?: string }[] };
export type OverleafDocument = { version: string; text: string };
export type OverleafBuild = { version?: string; sourceVersion?: string; pdfRevision?: string; pdf?: string; stale: boolean; error?: string; log: string };

const rememberedKey = windowStorageKey("happiest.overleaf.selection");

export function projectKey(binding: OverleafBinding) {
  return JSON.stringify([binding.account, binding.project]);
}

export function useOverleaf(enabled: boolean, session?: string) {
  const version = useRef(0);
  const [bindings, setBindings] = useState<BindingMap>({});
  const [chooser, setChooser] = useState<string>();
  const [remembered, setRemembered] = useState(() => readPreference<Record<string, OverleafBinding>>(rememberedKey, {}));
  const [error, setError] = useState("");
  const [connected, setConnected] = useState(true);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    const started = ++version.current;
    const result = await overleaf<BindingMap>({ kind: "bindings", session });
    if (version.current !== started) return;
    setBindings((current) => {
      const next = Object.fromEntries(Object.entries(result).map(([id, status]) => {
        const prior = current[id];
        if (status.pending == null && prior && projectKey(prior.binding) === projectKey(status.binding)) {
          return [id, { ...status, pending: prior.pending, suggestions: prior.suggestions }];
        }
        return [id, status];
      }));
      return JSON.stringify(current) === JSON.stringify(next) ? current : next;
    });
  }, [enabled, session]);

  useEffect(() => {
    if (!enabled) return;
    let active = true, busy = false;
    // The shared UI poll skips a hidden window, slows down in the background and refreshes when the window returns.
    const stop = pollWhileVisible(() => {
      if (busy) return;
      busy = true;
      refresh().then(() => { if (active) setConnected(true); }, () => { if (active) setConnected(false); })
        .finally(() => { busy = false; });
    }, 2500);
    return () => { active = false; stop(); };
  }, [enabled, refresh]);

  const active = session ? bindings[session]?.binding : undefined;
  return {
    active,
    bindings,
    waiting: session ? bindings[session]?.suggestions : undefined,
    updateSuggestion(next: Suggestion) {
      if (!session || !active) return;
      version.current++;
      setBindings(current => {
        const status = current[session];
        if (!status || projectKey(status.binding) !== projectKey(active)) return current;
        const suggestions = (status.suggestions ?? []).filter(item => item.id !== next.id);
        if (!next.dismissed && ["pending", "conflicted", "unconfirmed"].includes(next.status)) suggestions.push(next);
        return { ...current, [session]: { ...status, suggestions, pending: suggestions.length } };
      });
    },
    connected,
    session,
    chooser,
    preferred: chooser ? remembered[chooser] : undefined,
    error,
    open() { setChooser(session); setError(""); },
    close() { setChooser(undefined); },
    async start(account: string, project: string) {
      if (!chooser) return;
      const selected = chooser;
      const binding = await overleaf<OverleafBinding>({ kind: "start", session: selected, account, project });
      version.current++;
      setBindings((current) => ({ ...current, [selected]: { binding } }));
      setRemembered((current) => {
        const { grantId: _grant, ...choice } = binding;
        const next = { ...current, [selected]: choice };
        localStorage.setItem(rememberedKey, JSON.stringify(next));
        return next;
      });
      setChooser(undefined);
    },
    async exit(target = session) {
      if (!target) return;
      try {
        await overleaf({ kind: "exit", session: target });
        version.current++;
        setBindings((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== target)));
        setChooser(undefined);
      } catch (failure) { setError(String(failure)); }
    },
  };
}

export type OverleafController = ReturnType<typeof useOverleaf>;
