import { splitKey, topology } from "./council";
import { nodeStatus, type NodeStatus } from "./tied-room-chart";
import { type RoomDelivery, type RoomHistory, type RoomSummary } from "./tied-room";
import { roomDecisions } from "./room-decisions";
import type { TiedInbox } from "./tied-exchange";
import type { Agent } from "./agents";
import type { OverviewSource } from "./overview-data";

export type OrgMember = {
  id: string; key: string; role: string; title: string; agent?: Agent;
  status: NodeStatus | "unknown"; task?: string; queued: number; exited: boolean;
};
export type RoomRow = {
  /** id is the Tied group id. key identifies a row (machine, group, round). */
  id: string; key: string; roomId?: string; name: string; space: string; spaceName: string; machineId: string; machine: string;
  state: RoomSummary["state"] | "none" | "unknown"; goal: string; lead: string | null; leadRole: string;
  liaison?: string; liaisonRole?: string; total?: number; done?: number; blocked?: number; blocker?: string; pending: number;
  next?: { title: string; due?: string }; syncedAt?: number; offline: boolean; stale: boolean; failed: boolean;
  monitor: "unknown" | "stale" | "ok"; latest?: string; members: OrgMember[]; routes?: [string, string][];
  noCoordinator?: boolean; hostNeedsLiaison?: boolean; inScope?: boolean; coordinator: boolean; expanded: boolean; historical: boolean; room?: RoomSummary;
};
export type OrgLink = { kind: "bridge" | "coordination"; from: string; to: string; fromMember?: string; toMember?: string };
export type OrgModel = {
  rows: RoomRow[]; pending: number; coordinator?: RoomRow; links: OrgLink[];
  spaces: { id: string; name: string; groups: RoomRow[] }[];
};
export type RoomsFilter = {
  search?: string; space?: string; group?: string; lead?: string;
  state?: "open" | "paused" | "closed" | "blocked" | "pending" | "all";
};

export function nextDelivery(items: RoomDelivery[]) {
  const first = items.map((item, order) => typeof item === "string" ? { title: item, order, status: "pending", due: undefined } : item)
    .filter(item => item.status !== "done" && item.status !== "cancelled")
    .sort((a,b) => a.order - b.order)[0];
  return first && { title: first.title, ...(first.due ? { due: first.due } : {}) };
}

// Closed rounds are read-only history. New invitations address the group.
export const meetingRound = (row: RoomRow) => row.state === "open" || row.state === "paused" ? row.roomId ?? "" : "";

export type ReadState = { syncedAt?: number; readFailed?: boolean };
export function inboxReadState(previous: ReadState | undefined, page: TiedInbox | undefined, now: number): ReadState {
  return page ? { syncedAt: now } : { syncedAt: previous?.syncedAt, readFailed: true };
}

/** Projection for the signed-in user only. Never serialize this model for an agent. */
export function roomsData(source: OverviewSource, now: number, filter: RoomsFilter = {}): OrgModel {
  const sessions = new Map(source.sessions().map(s => [s.key, s]));
  const spaceNames = new Map(source.spaces.map(space => [space.id, space.name]));
  const spaceOf = (g: OverviewSource["ties"][number]) => source.assignments?.[g.members[0].key]?.space ?? sessions.get(g.members[0].key)?.space;
  const net = topology(source.ties, spaceOf, group => ({title:sessions.get(group.members[0]?.key)?.title}));
  const state = filter.state;
  const terms = filter.search?.trim().toLowerCase().split(/\s+/) ?? [];
  const matches = (r: RoomRow, tags: string[]) =>
    (!filter.space || r.space === filter.space) && (!filter.group || r.id === filter.group) &&
    (!filter.lead || r.lead === filter.lead || r.leadRole === filter.lead) &&
    terms.every(term => [r.name, r.goal, ...tags].some(text => text.toLowerCase().includes(term))) &&
    (!state || state === "all" || (state === "pending" ? r.pending > 0 : state === "blocked" ? !!r.blocked && r.state !== "closed" : r.state === state));

  const groups: RoomRow[] = [];
  for (const group of source.ties) {
    const id = group.id, inbox = source.inboxes[id];
    const stamp = source.roomReads?.get(id) ?? inbox;
    const syncedAt = stamp?.syncedAt;
    const failed = !!stamp?.readFailed;
    const first = group.members[0]?.key;
    if (!first) continue;
    const anchor = sessions.get(first);
    const space = spaceOf(group) ?? "";
    const machineId = anchor?.machineId ?? splitKey(first)[0];
    const offline = !anchor || !!anchor.offline;
    const stale = failed || offline || !syncedAt || now - syncedAt > 30;
    const board = inbox?.monitor?.enabled && inbox.board;
    const monitor = !board ? "unknown" : board.monitor?.lastError || now - board.updatedAt > 900 ? "stale" : "ok";
    const peer = net.contacts.get(id);
    const ids = new Map(group.members.map(({key}) => [key, sessions.get(key)?.id ?? splitKey(key)[1]]));
    const routes = group.routes?.flatMap(({from,to}): [string,string][] => {
      const a = ids.get(from), b = ids.get(to);
      return a && b ? [[a,b]] : [];
    });
    const live = inbox?.room;
    const rounds: (RoomHistory | RoomSummary | undefined)[] = state === "closed" ? [live, ...live?.history ?? []] : [live];
    for (const round of rounds) {
      const historical = round !== live;
      const room = historical ? undefined : live;
      const tasks = room?.tasks ?? [];
      const full = !!room && (room.taskCount ?? tasks.length) === tasks.length;
      const members: OrgMember[] = group.members.map(({key, role}) => {
        const s = sessions.get(key), member = ids.get(key)!;
        const status = room?.members[member];
        return { id: member, key, title: s?.title ?? member, agent: s?.agent, role: role || s?.title || member,
          status: stale || historical || s?.offline ? "unknown" : nodeStatus(room, member, s), exited: !!s?.exited,
          task: tasks.find(t => t.id === status?.task)?.title ?? status?.task ?? undefined, queued: status?.queued ?? 0 };
      });
      const lead = round?.lead ?? null;
      const row: RoomRow = {
        id, roomId: round?.id, key: JSON.stringify([machineId, id, round?.id ?? null]),
        name: group.external?.name || group.tags[0] || anchor?.title || "Tied",
        space, spaceName: spaceNames.get(space) ?? space, machineId, machine: anchor?.machine ?? machineId,
        state: round?.state ?? (inbox && !failed ? "none" : "unknown"), goal: round?.goal ?? "",
        lead, leadRole: members.find(m => m.id === lead)?.role ?? lead ?? "",
        liaison: peer && ids.get(peer.liaison), liaisonRole: peer && (members.find(member => member.key === peer.liaison)?.role || peer.role),
        total: round?.taskCount ?? room?.tasks.length, done: round?.doneCount ?? (full ? tasks.filter(t => t.status === "done").length : undefined),
        blocked: round?.blockedCount ?? (full ? tasks.filter(t => t.status === "blocked").length : undefined),
        blocker: round?.blocker || tasks.find(t => t.status === "blocked")?.title,
        pending: roomDecisions(room),
        next: room && nextDelivery(room.deliverables ?? []), syncedAt, offline, stale, failed, monitor,
        latest: room?.activity.at(-1)?.text, members, routes, noCoordinator: !net.coordinatorGroup, hostNeedsLiaison: !!net.coordinatorGroup && !net.coordinator, inScope: net.coordinatorGroup && net.projects.has(id), coordinator: net.coordinatorGroup?.id === id, expanded: false, historical, room,
      };
      if (matches(row, group.tags)) groups.push(row);
    }
  }
  const coordinator = groups.find(g => g.coordinator && !g.historical);
  const visible = new Map(groups.map(g => [g.id,g]));
  const links: OrgLink[] = [];
  const columns = new Map<string, RoomRow[]>();
  for (const row of groups) {
    row.expanded = groups.length - Number(!!coordinator) <= 1 || !!row.blocked || row.pending > 0;
    if (row !== coordinator) {
      if (!columns.has(row.space)) columns.set(row.space, []);
      columns.get(row.space)!.push(row);
    }
    if (state === "closed") continue;
    for (const peer of net.routes.get(row.id) ?? []) {
      const dest = visible.get(peer.id);
      if (dest) links.push({ kind: "bridge", from: row.id, to: dest.id, fromMember: row.liaison, toMember: dest.liaison });
    }
  }
  if (coordinator && state !== "closed") for (const id of net.projects.keys()) {
    if (visible.has(id)) links.push({ kind: "coordination", from: coordinator.id, to: id });
  }
  const order = [...new Set([...spaceNames.keys(), ...columns.keys()])];
  return {
    rows: state ? groups : groups.filter(g => g.state === "open" || g.state === "paused"),
    coordinator, pending: groups.reduce((count,g) => count + g.pending, 0), links,
    spaces: order.flatMap(id => columns.has(id) ? [{id, name: spaceNames.get(id) ?? id, groups: columns.get(id)!}] : []),
  };
}
