import { readPreference } from "./preferences";
import { readPerWindowActiveSpace } from "./shared-sync";
import { readTiedGroups, type TiedGroup } from "./tied-sessions";

export const defaultSpace = "default";
// Window-local navigation only. Never persisted as a session destination.
export const overviewId = "@overview";
export const archiveSpace = "archive";
export type ArchiveStamp = { job: string; at: number };
export const spacesKey = "happiest.spaces";
export const spaceColors = ["default", "indigo", "blue", "cyan", "teal", "green", "lime", "amber", "orange", "red", "rose", "slate"] as const;
export type SpaceColor = (typeof spaceColors)[number];
export type SpaceAppearance = "light" | "dark";
export type Space = { id: string; name: string; color?: SpaceColor; appearance?: SpaceAppearance };
export type SpaceView = { group: "all" | "group" | "folders"; tag: string };
export const defaultSpaceView: SpaceView = { group: "all", tag: "" };
export type Spaces<T> = {
  items: Space[];
  active: string;
  assignments: Record<string, { space: string; session: T; archive?: ArchiveStamp }>;
  views: Record<string, SpaceView>;
  updatedAt: number;
  ties: TiedGroup[];
  tieEdits?: Record<string, number>;
  tieRemovals?: Record<string, number>;
  sessionRemovals?: string[];
};

export function readSpaces<T>(): Spaces<T> {
  const saved = readPreference<Partial<Omit<Spaces<T>, "views"> & { views: Record<string, unknown> }>>(spacesKey, {});
  const items = Array.isArray(saved.items)
    ? saved.items.filter((item) => item && typeof item.id === "string" && typeof item.name === "string")
    : [];
  if (!items.some((item) => item.id === defaultSpace)) items.unshift({ id: defaultSpace, name: "默认空间" });
  const legacyView = readPreference<unknown>("happiest.sessionView", "all");
  const views = Object.fromEntries(Object.entries(saved.views ?? { [defaultSpace]: legacyView }).map(([id, value]): [string, SpaceView] => {
    if (typeof value === "string") {
      return [id, {
        group: value === "group" || value === "folders" ? value : "all",
        tag: value.startsWith("tag:") ? value.slice(4) : "",
      }];
    }
    if (!value || typeof value !== "object") return [id, defaultSpaceView];
    const view = value as Partial<SpaceView>;
    return [id, {
      group: view.group === "group" || view.group === "folders" ? view.group : "all",
      tag: typeof view.tag === "string" ? view.tag : "",
    }];
  }));
  return pruneRemovedSessions<T, Spaces<T>>({
    items,
    active: readPerWindowActiveSpace(items, saved.active, defaultSpace),
    assignments: saved.assignments ?? {},
    views,
    ties: readTiedGroups(saved.ties),
    tieEdits: saved.tieEdits ?? {},
    tieRemovals: saved.tieRemovals ?? {},
    sessionRemovals: Array.isArray(saved.sessionRemovals) ? saved.sessionRemovals : [],
    updatedAt: typeof saved.updatedAt === "number" && Number.isFinite(saved.updatedAt) ? saved.updatedAt : 0,
  }, []);
}

export function sessionSpace<T>(state: Spaces<T>, key: string) {
  const space = state.assignments[key]?.space;
  return space && state.items.some((item) => item.id === space) ? space : defaultSpace;
}


export function pruneRemovedSessions<T, S extends Spaces<T>>(state: S, keys: Iterable<string>): S {
  const removed = new Set([...(state.sessionRemovals ?? []), ...keys]);
  const assignments = Object.fromEntries(Object.entries(state.assignments).filter(([key]) => !removed.has(key)));
  const ties = (state.ties ?? []).flatMap((group) => {
    const members = group.members.filter(({ key }) => !removed.has(key));
    if (members.length < 2) return [];
    if (members.length === group.members.length) return [group];
    return [{ ...group, members, routes: group.routes?.filter(({ from, to }) => !removed.has(from) && !removed.has(to)) }];
  });
  return { ...state, assignments, ties, sessionRemovals: [...removed].sort() };
}

// Workspace snapshots can omit relationships. Only a recorded unlink removes a group.
export function mergeWorkspaceTies<T, S extends Spaces<T>>(current: S, incoming: S): S {
  const removed = [...(current.sessionRemovals ?? []), ...(incoming.sessionRemovals ?? [])];
  current = pruneRemovedSessions<T, S>(current, removed);
  incoming = pruneRemovedSessions<T, S>(incoming, removed);
  const base = incoming.updatedAt >= current.updatedAt ? incoming : current;
  const other = base === incoming ? current : incoming;
  const groups = new Map((current.ties ?? []).map((group) => [group.id, group]));
  const tieEdits = { ...current.tieEdits };
  const tieRemovals = { ...current.tieRemovals };
  for (const [id, revision] of Object.entries(incoming.tieRemovals ?? {})) {
    tieRemovals[id] = Math.max(tieRemovals[id] ?? 0, revision);
  }
  for (const group of incoming.ties ?? []) {
    const { id } = group;
    const previous = tieEdits[id] ?? 0;
    const revision = incoming.tieEdits?.[id] ?? 0;
    if (revision <= (tieRemovals[id] ?? -1)) continue;
    const saved = groups.get(id);
    if ((revision > previous || revision === previous && !saved) &&
        group.members.every(({ key }) => base.assignments[key] || other.assignments[key])) {
      groups.set(id, withTiedExternal(group, group.external ?? saved?.external));
      if (revision > 0) tieEdits[id] = revision;
    } else if (revision === previous && saved && !saved.external && group.external) {
      // Older snapshots can omit the profile without changing the group's revision.
      groups.set(id, withTiedExternal(saved, group.external));
    }
  }
  for (const [id, revision] of Object.entries(tieRemovals)) {
    if (revision >= (tieEdits[id] ?? 0)) {
      groups.delete(id);
      tieEdits[id] = revision;
    }
  }
  const assignments = { ...base.assignments };
  const validSpaces = new Set(base.items.map(({ id }) => id));
  const used = new Set<string>();
  const ties = [...groups.values()].sort((left, right) =>
    (tieEdits[right.id] ?? 0) - (tieEdits[left.id] ?? 0) || left.id.localeCompare(right.id)).filter((group) => {
      const keys = group.members.map(({ key }) => key);
      if (keys.some((key) => used.has(key))) return false;
      const records = keys.map((key) => base.assignments[key] ?? other.assignments[key]);
      if (records.some((record) => !record)) return false;
      const candidate = records[0].space;
      const space = validSpaces.has(candidate) ? candidate : defaultSpace;
      keys.forEach((key, index) => {
        assignments[key] = { ...records[index], space };
        used.add(key);
      });
      return true;
    });
  const active = validSpaces.has(current.active) ? current.active : defaultSpace;
  return { ...base, active, assignments, ties, tieEdits, tieRemovals };
}

function withTiedExternal(group: TiedGroup, external: TiedGroup["external"]) {
  if (!external) return group;
  return { ...group, external: external.liaison && !group.members.some(({ key }) => key === external.liaison)
    ? { ...external, liaison: "" } : external };
}

export function noteTieEdits<T>(previous: Spaces<T>, changed: Spaces<T>, revision: number) {
  const tieEdits = { ...previous.tieEdits };
  const tieRemovals = { ...previous.tieRemovals };
  if (previous.ties === changed.ties) return { tieEdits, tieRemovals };
  const before = new Map((previous.ties ?? []).map((group) => [group.id, group]));
  for (const group of changed.ties ?? []) {
    if (group !== before.get(group.id)) tieEdits[group.id] = revision;
    before.delete(group.id);
  }
  for (const id of before.keys()) {
    tieRemovals[id] = revision;
    // Older clients read this stamp as the unlink revision.
    tieEdits[id] = revision;
  }
  return { tieEdits, tieRemovals };
}
