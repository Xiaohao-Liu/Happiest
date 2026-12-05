import { useEffect, useRef, useState } from "react";
import { readPreference } from "./preferences";
import type { SessionActivity } from "./machines";

type SessionSample = {
  id: string;
  exited: boolean;
  activity?: SessionActivity;
  activitySource?: "cli" | "terminal" | "unavailable";
  completionToken?: string;
  instruction?: string;
};

type Sample = { token?: string; running: boolean; background: boolean; tracked: boolean; exited: boolean };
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
export type AgentNotice = { key: string } & (
  { kind: "completed" | "idle" | "exited" } | { kind: "tied"; roles: TiedRoles }
);
const noticesKey = "happiest.agentNotices";
const tiedDeliveriesKey = "happiest.tiedDeliveries";

type CompletionState = { notices: AgentNotice[]; deliveries: Record<string, TiedDelivery> };

export function useAgentCompletions(
  listings: Record<string, { sessions: SessionSample[] }>,
  enabled: boolean,
) {
  const previous = useRef(new Map<string, Sample>());
  const [state, setState] = useState<CompletionState>(() => {
    const saved = readPreference<(AgentNotice & { read?: boolean })[]>(noticesKey, []);
    return {
      notices: Array.isArray(saved) ? saved.filter((item) => item && !item.read && typeof item.key === "string" &&
        (["completed", "idle", "exited"].includes(item.kind) || (item.kind === "tied" &&
          typeof item.roles?.sender === "string" && typeof item.roles.target === "string"))).slice(0, 50) : [],
      deliveries: readPreference(tiedDeliveriesKey, {}),
    };
  });

  useEffect(() => {
    const next = new Map<string, Sample>();
    const observations: { key: string; session: SessionSample }[] = [];
    const finished: AgentNotice[] = [];
    const started = new Set<string>();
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
        });
        observations.push({ key, session });
        if ((running || background) && !before?.running && !before?.background) started.add(key);
        if (!enabled || !before) continue;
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
        if (result) deliveries[key] = result;
        else delete deliveries[key];
        if (enabled && result?.completed) {
          completions.set(key, { key, kind: "tied", roles: { sender: result.sender, target: result.target } });
        }
      }
      const remaining = enabled ? current.notices.filter((notice) => {
        const replacement = completions.get(notice.key);
        if (notice.kind === "tied" && replacement?.kind !== "tied") {
          completions.delete(notice.key);
          return true;
        }
        return !started.has(notice.key) && !replacement;
      }) : [];
      if (deliveries === current.deliveries && !completions.size && remaining.length === current.notices.length) return current;
      return { deliveries, notices: [...Array.from(completions.values()).reverse(), ...remaining].slice(0, 50) };
    });
  }, [listings, enabled]);

  useEffect(() => {
    localStorage.setItem(noticesKey, JSON.stringify(state.notices));
  }, [state.notices]);
  useEffect(() => {
    localStorage.setItem(tiedDeliveriesKey, JSON.stringify(state.deliveries));
  }, [state.deliveries]);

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

  function dismiss(keys: ReadonlySet<string>, includePending = false) {
    setState((current) => {
      const deliveries = Object.entries(current.deliveries).filter(([key, task]) => !keys.has(key) || (!includePending && !task.completed));
      const notices = current.notices.filter(({ key }) => !keys.has(key));
      if (deliveries.length === Object.keys(current.deliveries).length && notices.length === current.notices.length) return current;
      return { deliveries: Object.fromEntries(deliveries), notices };
    });
  }

  function acknowledge(key: string) {
    setState((current) => {
      const notices = current.notices.filter((notice) => notice.key !== key || notice.kind === "tied");
      return notices.length === current.notices.length ? current : { ...current, notices };
    });
  }

  function acknowledgeAll() {
    setState((current) => current.notices.length ? { ...current, notices: [] } : current);
  }

  return {
    notices: state.notices,
    needsReview: (key: string) => state.deliveries[key]?.completed === true,
    recordDelivery,
    review: (key: string) => dismiss(new Set([key])),
    discard: (keys: ReadonlySet<string>) => dismiss(keys, true),
    acknowledge,
    acknowledgeAll,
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
