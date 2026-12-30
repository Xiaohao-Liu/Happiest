import type { OverviewGroup, OverviewMember, OverviewSource } from "./overview-data";

/** How the overview's O1 layout (Room T-5) sorts work: active Tied groups and single sessions share one grid ordered by
 * their latest activity, and everything else is idle. */

/** A group is active while a member works, waits for the user or the group has a room that is not closed. */
export function groupActive(g: OverviewGroup, inboxes: OverviewSource["inboxes"]) {
  const room = inboxes[g.id]?.room;
  return g.running.length > 0 || g.issues.length > 0 || g.pending > 0 || !!room && room.state !== "closed";
}
/** A single session is active while it runs, runs a background job or waits for the user. */
export const sessionActive = (m: OverviewMember) => m.running || !!m.issue;

export const latest = (m: OverviewMember) => Math.max(m.since || 0, ...m.todo.map(card => card.last), ...m.done.map(card => card.last));
export const groupActivity = (g: OverviewGroup) => Math.max(g.board?.updatedAt ?? 0, ...g.members.map(latest));

export type ActiveItem = { kind: "group"; group: OverviewGroup; at: number } | { kind: "session"; member: OverviewMember; at: number };

export function splitOverview(projects: OverviewGroup[], visible: OverviewMember[], inboxes: OverviewSource["inboxes"]) {
  const solo = visible.filter(m => !m.group);
  const active: ActiveItem[] = [
    ...projects.filter(g => groupActive(g, inboxes)).map(group => ({ kind: "group" as const, group, at: groupActivity(group) })),
    ...solo.filter(sessionActive).map(member => ({ kind: "session" as const, member, at: latest(member) })),
  ].sort((a, b) => b.at - a.at || Number(a.kind === "session") - Number(b.kind === "session"));
  const idleGroups = projects.filter(g => !groupActive(g, inboxes)).sort((a, b) => groupActivity(b) - groupActivity(a));
  const idleSessions = solo.filter(m => !sessionActive(m)).sort((a, b) => latest(b) - latest(a));
  return { active, idleGroups, idleSessions };
}
