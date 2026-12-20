import { Channel, isTauri } from "@tauri-apps/api/core";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDownToLine, Keyboard, LayoutGrid, Plus, RefreshCw, Settings, Terminal } from "lucide-react";
import { androidClient, invoke } from "./native";
import { uiText } from "./ui-language";
import { agents } from "./agents";
import { spaceQuota } from "./agent-usage";
import type { spaceQuotaTargets } from "./space-quotas";
import "./phone-workbench.css";

type Tap = () => void;
type Event = { revision: number; action: number } | { edge: "top" | "bottom"; height: number };
type Model = { mode: "home" | "terminal"; [key: string]: unknown };
const enabled = androidClient && isTauri();
const overlay = enabled && CSS.supports("selector(:popover-open)") ? "dialog[open], :popover-open" : "dialog[open]";

// The Android view receives display values and opaque action indices only. Discard
// delayed taps after a Space, session, permission or attachment has changed.
export function encodePhoneModel(model: Model | null) {
  const actions: Tap[] = [];
  const json = JSON.stringify(model ?? {mode: "hidden"}, (_, value) =>
    typeof value === "function" ? actions.push(value) - 1 : value);
  return { json, actions };
}

export function phoneMeters(targets: ReturnType<typeof spaceQuotaTargets>) {
  return agents.flatMap(agent => {
    const lines = targets.filter(t => t.agent === agent).map(t => {
      const limit = spaceQuota(t.machineId, t.pairedMac, agent);
      const remaining = (used?: number) => used == null ? undefined : Math.min(100, Math.max(0, 100 - used));
      return { name: t.name, five: remaining(limit.fiveHour?.usedPercent), week: remaining(limit.weekly?.usedPercent),
        credit: remaining(limit.creditPercent) };
    });
    return lines.length ? [{agent, lines}] : [];
  });
}

export function usePhoneWorkbench(available: boolean, model: (classic: Tap) => Model) {
  const [classic, setClassic] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [home, setHome] = useState(false);
  const [, refresh] = useState(0);
  const running = enabled && available && !classic;
  const latest = useRef({ json: "", revision: 0, actions: [] as Tap[], sending: false, failed: false, linked: false });
  const [events] = useState(() => enabled ? new Channel<Event>() : null);

  useLayoutEffect(() => {
    if (!running || latest.current.failed) return;
    document.documentElement.dataset.phoneShell = "true";
    return () => { delete document.documentElement.dataset.phoneShell; };
  }, [running]);

  useEffect(() => {
    if (!running) return;
    // Native surfaces must yield to existing web dialogs, including nested dialogs.
    const check = () => setBlocked(!!document.querySelector(overlay));
    const observer = new MutationObserver(check);
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
    document.addEventListener("toggle", check, true);
    check();
    return () => { observer.disconnect(); document.removeEventListener("toggle", check, true); };
  }, [running]);

  useLayoutEffect(() => {
    const state = latest.current;
    if (!events || state.failed || (!running && !state.revision)) return;
    const snapshot = running && !document.querySelector(overlay)
      ? model(() => setClassic(true)) : null;
    const { json, actions } = encodePhoneModel(snapshot);
    state.actions = actions;
    events.onmessage = event => {
      if ("edge" in event) {
        if ((event.edge === "top" || event.edge === "bottom") && event.height > 0 && Number.isFinite(event.height)) {
          document.documentElement.style.setProperty("--phone-" + event.edge, event.height / window.devicePixelRatio + "px");
        }
        return;
      }
      if (event.revision !== state.revision || !Number.isInteger(event.action) ||
          document.querySelector(overlay)) return;
      state.actions[event.action]?.();
    };
    if (running && blocked !== !snapshot) setBlocked(!snapshot);
    if (json === state.json) return;
    state.json = json;
    state.revision++;
    if (state.sending) return;
    state.sending = true;
    // At most one in-flight frame and one latest state, even during rapid refreshes.
    void (async () => {
      try {
        for (;;) {
          const { revision, json } = state;
          const payload = { ...JSON.parse(json), revision };
          if (!await invoke<boolean>("android_workbench", { model: JSON.stringify(payload), events: state.linked ? null : events })) {
            throw new Error("Native workbench unavailable");
          }
          state.linked = true;
          if (revision !== state.revision) continue;
          setHome(payload.mode === "home");
          if (payload.mode === "terminal") document.documentElement.dataset.phoneTerminal = "true";
          else delete document.documentElement.dataset.phoneTerminal;
          break;
        }
      } catch {
        state.failed = true;
        setHome(false);
        delete document.documentElement.dataset.phoneShell;
        delete document.documentElement.dataset.phoneTerminal;
      } finally {
        state.sending = false;
      }
    })();
  });
  return { home: running && home && !blocked, classic, restore: () => setClassic(false),
    readings: running ? () => refresh(v => v + 1) : undefined };
}

export const phoneKeys = [
  ["Esc", "\x1b"], ["Tab", "\t"], ["↑", "\x1b[A"], ["↓", "\x1b[B"],
  ["←", "\x1b[D"], ["→", "\x1b[C"], ["Ctrl+C", "\x03"], ["Ctrl+D", "\x04"],
];

export function MobileKeys({ writable, type, bottom, send }: {
  writable: boolean; type: Tap; bottom: Tap; send: (value: string) => void;
}) {
  return <div className="mobile terminal-keys" aria-label={uiText("终端快捷键", "Terminal shortcuts")}>
    <div className="terminal-key-list">
      <button type="button" aria-label={uiText("打开软键盘", "Open on-screen keyboard")} disabled={!writable} onClick={type}><Keyboard /></button>
      <button type="button" aria-label={uiText("返回终端底部", "Scroll to terminal bottom")} title={uiText("返回终端底部", "Scroll to terminal bottom")}
        onClick={bottom}><ArrowDownToLine aria-hidden="true" /></button>
      {phoneKeys.map(([label, value]) => <button key={label} disabled={!writable} onPointerDown={event => event.preventDefault()}
        onClick={() => send(value)}>{label}</button>)}
    </div>
  </div>;
}

export function MobileNavigation({ navigation, name, edit, quotas, fleet, shell, refresh, create }: {
  navigation: ReactNode; name: string; quotas: ReactNode; edit?: Tap; fleet?: Tap; shell?: Tap; refresh?: Tap; create?: Tap;
}) {
  return <>{navigation}<div className="nav-heading">
    <div className="space-heading">
      <h2 id="sessions-title" title={name}>{name}</h2>
      <button type="button" className="icon-button space-settings-toggle" aria-label={uiText("空间设置", "Space settings")}
        title={uiText("空间设置", "Space settings")} disabled={!edit} onClick={edit}><Settings /></button>
      {quotas}
    </div>
    <div className="nav-actions">
      <button type="button" className="icon-button" aria-label={uiText("机器概览", "Machine overview")} title={uiText("机器概览", "Machine overview")}
        disabled={!fleet} onClick={fleet}><LayoutGrid /></button>
      <button type="button" className="icon-button" aria-label={uiText("打开临时终端", "Open temporary terminal")} title={uiText("打开临时终端", "Open temporary terminal")}
        disabled={!shell} onClick={shell}><Terminal /></button>
      <button className="icon-button" aria-label={uiText("刷新会话", "Refresh sessions")} title={uiText("刷新所有机器的会话", "Refresh sessions on all machines")}
        disabled={!refresh} onClick={refresh}><RefreshCw /></button>
      <button className="icon-button" aria-label={uiText("新建会话", "New session")} title={uiText("新建会话", "New session")}
        disabled={!create} onClick={create}><Plus /></button>
    </div>
  </div></>;
}
