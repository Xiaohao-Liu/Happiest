import { hosted } from "./workspace-client";
import { workspaceStorage as localStorage } from "./workspace-storage";
import { useEffect, useRef, useState } from "react";
import { readPreference } from "./preferences";
import type { SessionActivity } from "./machines";
import type { WaitingReason } from "./agent-attention";

type SessionSample = {
  id: string;
  exited: boolean;
  activity?: SessionActivity;
  activitySource?: "cli" | "terminal" | "unavailable";
  completionToken?: string;
  instruction?: string;
  waitingReason?: WaitingReason;
};

type Sample = { token?: string; running: boolean; background: boolean; tracked: boolean; exited: boolean; waiting?: string };
type TiedRoles = { sender: string; target: string };
type TiedDelivery = TiedRoles & {
  deliveredAt: number;
  source: string;
  previousToken?: string;
  backgroundAtDelivery?: boolean;
  previousInstruction?: string;
  sawBusy?: boolean;
  completed?: boolean;
};
type NoticeEvent = { key: string } & (
  { kind: "completed" | "idle" | "exited" | "bell" | "manual" } |
  { kind: "waiting"; reason?: WaitingReason } | { kind: "tied"; roles: TiedRoles }
);
export type AgentNotice = NoticeEvent & { at: number; read?: boolean };
export const isUnreadActivityNotice = (notice: AgentNotice) => !notice.read && notice.kind !== "waiting";
const noticesKey = "happiest.agentNotices";
const tiedDeliveriesKey = "happiest.tiedDeliveries";

function machineKeyOf(key: string) {
  try {
    const data: unknown = JSON.parse(key);
    return Array.isArray(data) && typeof data[0] === "string" ? data[0] : "";
  } catch { return ""; }
}

type CompletionState = { notices: AgentNotice[]; deliveries: Record<string, TiedDelivery> };

export function useAgentCompletions(
  listings: Record<string, { sessions: SessionSample[] }>,
  enabled: boolean,
  viewedKey?: string,
  hiddenMachines: ReadonlySet<string> = new Set(),
) {
  const viewed = useRef(viewedKey);
  viewed.current = viewedKey;
  const [mutes, setMutes] = useState<Record<string, boolean>>(() => readPreference("happiest.agentMutes", {}));
  const previous = useRef(new Map<string, Sample>());
  const [state, setState] = useState<CompletionState>(() => {
    const saved = readPreference<(AgentNotice & { read?: boolean })[]>(noticesKey, []);
    return {
      notices: Array.isArray(saved) ? saved.filter((item) => item && typeof item.key === "string" &&
        (["completed", "idle", "exited", "manual", "bell", "waiting"].includes(item.kind) || (item.kind === "tied" &&
          typeof item.roles?.sender === "string" && typeof item.roles.target === "string"))).slice(0, 50).map((item) => ({ ...item, at: item.at || 0 })) : [],
      deliveries: readPreference(tiedDeliveriesKey, {}),
    };
  });

  useEffect(() => {
    if (!hosted()) return;
    const refresh = ({key}: StorageEvent) => {
      if (key === "happiest.agentMutes") setMutes(readPreference(key, {}));
      if (key === tiedDeliveriesKey) setState(current => ({ ...current, deliveries: readPreference(key, {}) }));
    };
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);
  useEffect(() => {
    const next = new Map<string, Sample>();
    const observations: { key: string; session: SessionSample }[] = [];
    const finished: NoticeEvent[] = [];
    for (const [machine, listing] of Object.entries(listings)) {
      for (const session of listing.sessions) {
        const key = JSON.stringify([machine, session.id]);
        const before = previous.current.get(key);
        const token = session.completionToken || undefined;
        const cli = session.activitySource === "cli";
        const running = cli && session.activity === "running";
        const background = cli && session.activity === "background";
        const idle = cli && session.activity === "idle";
        next.set(key, {
          token: (idle ? token : undefined) ?? before?.token,
          running,
          background: background || (!idle && !session.exited && Boolean(before?.background)),
          tracked: session.completionToken !== undefined || Boolean(before?.tracked),
          exited: session.exited,
          waiting: cli && session.activity === "waiting" ? session.waitingReason ?? "unknown" : undefined,
        });
        observations.push({ key, session });
        if (!enabled || !before) continue;
        if (!session.exited && cli && session.activity === "waiting" && before.waiting !== (session.waitingReason ?? "unknown")) {
          finished.push({ key, kind: "waiting", reason: session.waitingReason });
        }
        if (session.exited) {
          if (!before.exited) finished.push({ key, kind: "exited" });
          continue;
        }
        if (!idle) continue;
        const confirmed = Boolean(token && token !== before.token);
        if (confirmed || before.background || (session.completionToken === undefined && !before.tracked && before.running)) {
          finished.push({ key, kind: confirmed ? "completed" : "idle" });
        }
      }
    }
    previous.current = next;

    setState((current) => {
      let deliveries = current.deliveries;
      const completions = new Map(finished.map((notice) => [notice.key, notice]));
      for (const { key, session } of observations) {
        const task = deliveries[key];
        if (!task || task.completed) continue;
        const result = tiedProgress(task, session);
        if (result === task) continue;
        if (deliveries === current.deliveries) deliveries = { ...deliveries };
        if (result && !(result.completed && viewed.current === key)) deliveries[key] = result;
        else delete deliveries[key];
        if (enabled && result?.completed) {
          completions.set(key, { key, kind: "tied", roles: { sender: result.sender, target: result.target } });
        }
      }
      const added = [...completions.values()].map((event) => ({
        ...event, at: Date.now(), read: event.key === viewed.current,
      }));
      if (deliveries === current.deliveries && !added.length) return current;
      return { deliveries, notices: [...added.reverse(), ...current.notices].slice(0, 50) };
    });
  }, [listings, enabled]);

  useEffect(() => {
    localStorage.setItem(noticesKey, JSON.stringify(state.notices));
  }, [state.notices]);
  useEffect(() => {
    localStorage.setItem(tiedDeliveriesKey, JSON.stringify(state.deliveries));
  }, [state.deliveries]);

  useEffect(() => { localStorage.setItem("happiest.agentMutes", JSON.stringify(mutes)); }, [mutes]);
  useEffect(() => {
    if (viewedKey) markRead(viewedKey);
  }, [viewedKey]);

  function recordDelivery(key: string, roles: TiedRoles, source: string, baseline: Pick<SessionSample, "activity" | "completionToken" | "instruction">) {
    const delivery = {
      ...roles, deliveredAt: Date.now(), source, previousToken: baseline.completionToken,
      backgroundAtDelivery: baseline.activity === "background", previousInstruction: baseline.instruction,
    };
    setState((current) => ({
      ...current,
      deliveries: { ...current.deliveries, [key]: delivery },
    }));
  }

  function markRead(key: string) {
    setState((current) => {
      if (!current.notices.some((notice) => notice.key === key && !notice.read) && !current.deliveries[key]?.completed) return current;
      const deliveries = { ...current.deliveries };
      if (deliveries[key]?.completed) delete deliveries[key];
      return { deliveries, notices: current.notices.map((notice) => notice.key === key ? { ...notice, read: true } : notice) };
    });
  }

  function flag(key: string, kind: "manual" | "bell") {
    if (!enabled || (kind === "bell" && key === viewed.current)) return;
    setState((current) => ({
      ...current,
      notices: [{ key, kind, at: Date.now() }, ...current.notices.filter((notice) => notice.key !== key || notice.kind !== kind)].slice(0, 50),
    }));
  }

  function isMuted(key: string) { return Boolean(mutes[key]); }
  function toggleMute(key: string) {
    setMutes((current) => {
      const next = { ...current };
      if (next[key]) delete next[key];
      else next[key] = true;
      return next;
    });
  }
  const notices = state.notices.filter(({ key }) => !hiddenMachines.has(machineKeyOf(key)));
  const unreadKeys = new Set(notices.filter(({ read }) => !read).map(({ key }) => key));
  const badgeCount = [...unreadKeys].filter((key) => !mutes[key] && !mutes[machineKeyOf(key)]).length;
  return {
    notices, unreadKeys, badgeCount, isMuted, toggleMute, flag,
    needsReview: (key: string) => unreadKeys.has(key) || state.deliveries[key]?.completed === true,
    recordDelivery,
    review: markRead,
    acknowledge: markRead,
    discard: (keys: ReadonlySet<string>) => setState((current) => {
      const notices = current.notices.filter(({ key }) => !keys.has(key));
      const entries = Object.entries(current.deliveries).filter(([key]) => !keys.has(key));
      return notices.length === current.notices.length && entries.length === Object.keys(current.deliveries).length
        ? current : { notices, deliveries: Object.fromEntries(entries) };
    }),
    acknowledgeAll: () => setState((current) => ({
      notices: current.notices.map((item) => ({ ...item, read: true })),
      deliveries: Object.fromEntries(Object.entries(current.deliveries).filter(([, item]) => !item.completed)),
    })),
  };
}

export function tiedProgress(task: TiedDelivery, session: SessionSample): TiedDelivery | undefined {
  if (session.exited) return undefined;
  if (session.activitySource !== "cli") return task;
  const matches = !session.instruction || session.instruction.startsWith(task.source);
  const freshInstruction = !task.backgroundAtDelivery ||
    Boolean(session.instruction && session.instruction !== task.previousInstruction);
  if (session.activity === "running" || session.activity === "waiting" ||
      (session.activity === "background" && freshInstruction)) {
    return matches && !task.sawBusy ? { ...task, sawBusy: true } : task;
  }
  const completedSinceDelivery = Boolean(session.completionToken && session.completionToken !== task.previousToken);
  if (session.activity === "idle" && matches && (task.sawBusy || (completedSinceDelivery && freshInstruction))) {
    return { ...task, completed: true };
  }
  return task;
}
