import { parseTags } from "./preferences";

export type TiedMember = { key: string; role: string };
export type TiedRoute = { from: string; to: string };
export type TiedExternal = { name: string; description: string; liaison: string; targets: string[] };
export type TiedGroup = { id: string; members: TiedMember[]; tags: string[]; pinned: boolean; autoMode?: boolean; routes?: TiedRoute[]; external?: TiedExternal };
export const validBridgeName = (name: string) => /^[\p{L}\p{N}_-]{1,32}$/u.test(name);

export function readTiedGroups(value: unknown): TiedGroup[] {
  if (!Array.isArray(value)) return [];
  const used = new Set<string>();
  const ids = new Set<string>();
  const groups: TiedGroup[] = [];
  for (const group of value) {
    if (!group || typeof group.id !== "string" || ids.has(group.id) || !Array.isArray(group.members)) continue;
    const members: TiedMember[] = [];
    for (const member of group.members) {
      if (member && typeof member.key === "string" && !used.has(member.key) &&
        !members.some(({ key }) => key === member.key)) {
        members.push({ key: member.key, role: typeof member.role === "string" ? member.role.slice(0, 80) : "" });
      }
    }
    if (members.length < 2) continue;
    members.forEach(({ key }) => used.add(key));
    ids.add(group.id);
    const tags = Array.isArray(group.tags) ? group.tags.filter((tag: unknown) => typeof tag === "string") : [];
    const data = group.external;
    const external: TiedExternal | undefined = data && typeof data.name === "string" && (data.name === "" || validBridgeName(data.name)) &&
      typeof data.description === "string" && typeof data.liaison === "string" && Array.isArray(data.targets)
      ? { name: data.name, description: data.description.slice(0, 80), liaison: data.liaison,
          targets: [...new Set<string>(data.targets.filter((target: unknown) => typeof target === "string" && target !== group.id))].slice(0, 32) }
      : undefined;
    groups.push({ ...(group.autoMode === false ? { autoMode: false } : {}), id: group.id, members, tags: mergeTiedTags(tags), pinned: group.pinned === true, routes: readTiedRoutes(group.routes, members), external });
  }
  return groups;
}

export function mergeTiedTags(...tags: string[][]) {
  return parseTags(tags.flat().join(","));
}


export function createsTiedCycle(routes: TiedRoute[], from: string, to: string) {
  const pending = [to];
  const visited = new Set<string>();
  while (pending.length) {
    const key = pending.pop()!;
    if (key === from) return true;
    if (visited.has(key)) continue;
    visited.add(key);
    for (const route of routes) if (route.from === key) pending.push(route.to);
  }
  return false;
}

function readTiedRoutes(value: unknown, members: TiedMember[]): TiedRoute[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const keys = new Set(members.map(({ key }) => key));
  const routes: TiedRoute[] = [];
  for (const route of value) {
    if (!route || !keys.has(route.from) || !keys.has(route.to) ||
      routes.some(({ from, to }) => from === route.from && to === route.to) ||
      createsTiedCycle(routes, route.from, route.to)) continue;
    routes.push({ from: route.from, to: route.to });
  }
  return routes;
}
