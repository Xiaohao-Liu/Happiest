import type { CoordinatorState } from "./coordinator";

type LeadState = CoordinatorState["state"];
type LiveSession = { activity?: string; exited?: boolean; offline?: boolean };

const busy = (session: LiveSession) => session.activity === "running" || session.activity === "background" || session.activity === "waiting";

/** A lead's state as the session list sees it now. The coordinator's snapshot is taken per packet and can lag, so a live
 * session that is mid-turn reads as running and an idle one as online. Recovery, offline and failure states stand. */
export function liveLeadState(state: LeadState, session?: LiveSession): LeadState {
  if (!session || session.exited || session.offline || !(state === "idle" || state === "running" || state === "restored")) return state;
  if (busy(session)) return "running";
  return state === "running" ? "idle" : state;
}

export type GroupActivity = "running" | "input" | "online" | "offline";

/** What a group's sessions are doing now, from the session list rather than the last room read: any member mid-turn makes
 * the group running; online means a live session that is idle. */
export function groupActivity(sessions: (LiveSession | undefined)[]): GroupActivity {
  const alive = sessions.filter((session): session is LiveSession => !!session && !session.exited && !session.offline);
  if (alive.some(session => session.activity === "running" || session.activity === "background")) return "running";
  if (alive.some(session => session.activity === "waiting")) return "input";
  return alive.length ? "online" : "offline";
}

export const activityLabel: Record<GroupActivity, [string, string]> = {
  running: ["运行中", "Running"], input: ["待确认", "Needs input"], online: ["在线", "Online"], offline: ["离线", "Offline"],
};
