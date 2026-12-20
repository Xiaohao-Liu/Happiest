import { sessionKey, type Session } from "./machines";
import type { Spaces } from "./spaces";
import { readTiedGroups } from "./tied-sessions";

type SessionRecord = Pick<Session, "id" | "agentSessionId" | "title" | "cwd" | "agent" | "createdAt"> & { machineId: string };
type SharedSpaces = Spaces<SessionRecord> & { collapsedGroups: string[]; pinnedGroups: string[] };

export function remapSessionKey(key: string, from: string, to: string) {
  if (!from || from === to) return key;
  const [machineId, id] = JSON.parse(key) as [string, string];
  return machineId === from ? sessionKey({ machineId: to, id }) : key;
}

export function sharedSpacesEqual(a: SharedSpaces, b: SharedSpaces) {
  const sortedEntries = <T,>(value: Record<string, T>) => Object.entries(value).sort(([left], [right]) => left.localeCompare(right));
  return a.updatedAt === b.updatedAt &&
    JSON.stringify(a.sessionRemovals ?? []) === JSON.stringify(b.sessionRemovals ?? []) &&
    JSON.stringify(a.items) === JSON.stringify(b.items) &&
    JSON.stringify(sortedEntries(a.assignments)) === JSON.stringify(sortedEntries(b.assignments)) &&
    JSON.stringify(readTiedGroups(a.ties).sort((left, right) => left.id.localeCompare(right.id))) ===
      JSON.stringify(readTiedGroups(b.ties).sort((left, right) => left.id.localeCompare(right.id))) &&
    JSON.stringify(sortedEntries(a.tieEdits ?? {})) === JSON.stringify(sortedEntries(b.tieEdits ?? {})) &&
    JSON.stringify(sortedEntries(a.tieRemovals ?? {})) === JSON.stringify(sortedEntries(b.tieRemovals ?? {})) &&
    JSON.stringify(sortedEntries(a.views)) === JSON.stringify(sortedEntries(b.views)) &&
    JSON.stringify(a.collapsedGroups) === JSON.stringify(b.collapsedGroups) &&
    JSON.stringify(a.pinnedGroups) === JSON.stringify(b.pinnedGroups);
}

export function remapSharedSpaceMachine(spaces: SharedSpaces, from: string, to: string): SharedSpaces {
  if (!from || from === to) return spaces;
  const assignments: SharedSpaces["assignments"] = {};
  const remappedKeys = new Map<string, string>();
  for (const [key, assignment] of Object.entries(spaces.assignments)) {
    const session = assignment.session.machineId === from
      ? { ...assignment.session, machineId: to }
      : assignment.session;
    const remapped = sessionKey(session);
    remappedKeys.set(key, remapped);
    assignments[remapped] = { ...assignment, session };
  }
  const remapGroup = (key: string) => {
    const separator = key.indexOf(":");
    const offset = key.startsWith("folder:") ? 0 : separator + 1;
    if (offset && !spaces.items.some(({ id }) => id === key.slice(0, separator))) return key;
    if (!key.startsWith("folder:", offset)) return key;
    try {
      const [machine, path] = JSON.parse(key.slice(offset + "folder:".length));
      if (machine === from && typeof path === "string") {
        return key.slice(0, offset) + "folder:" + JSON.stringify([to, path]);
      }
    } catch { /* Leave legacy group keys intact. */ }
    return key;
  };
  return {
    ...spaces, assignments,
    sessionRemovals: [...new Set((spaces.sessionRemovals ?? []).map((key) => remapSessionKey(key, from, to)))].sort(),
    ties: readTiedGroups(readTiedGroups(spaces.ties).map((group) => ({ ...group,
      members: group.members.map((member) => ({ ...member, key: remappedKeys.get(member.key) ?? member.key })),
      external: group.external && { ...group.external, liaison: remappedKeys.get(group.external.liaison) ?? group.external.liaison },
      routes: group.routes?.map((route) => ({ ...route, from: remappedKeys.get(route.from) ?? route.from,
        to: remappedKeys.get(route.to) ?? route.to })),
    }))),
    collapsedGroups: [...new Set(spaces.collapsedGroups.map(remapGroup))],
    pinnedGroups: [...new Set(spaces.pinnedGroups.map(remapGroup))],
  };
}
