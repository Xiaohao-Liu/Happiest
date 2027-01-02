import { isDeepStrictEqual as same } from "node:util";
import { check } from "./storage";
import type { Args } from "./engine";

function keyed(key: string, value: Args) {
  if (key === "happiest.profiles") return JSON.stringify([value.host.toLowerCase().trim(), Number(value.port), value.username.trim()]);
  if (key === "happiest.recentSessions") return JSON.stringify([value.machineId, value.id]);
  if (key === "happiest.sessionOutputs") return JSON.stringify([value.session, value.kind, value.target]);
  if (key === "items" || key === "ties") return value.id;
  if (typeof value === "string") return value;
}
const record = (value: unknown) => !!value && typeof value === "object" && !Array.isArray(value);
const conflict = "另一台设备也修改了同一项，已保留主机版本。请刷新后重试。";

/** Three-way merge only independent edits. Concurrent edits to a Tied route
 * or to the same member must be reviewed, never guessed from client clocks. */
function merge(key: string, before: any, incoming: any, saved: any, depth = 0): any {
  if (same(incoming, saved) || same(before, saved)) return incoming;
  if (same(before, incoming)) return saved;
  check(depth < 12, conflict);
  if ((key === "updatedAt" || key === "lastOpenedAt") && Number.isFinite(incoming) && Number.isFinite(saved)) {
    return Math.max(incoming, saved);
  }
  if ([before ?? {}, incoming, saved].every(record) && !["routes", "members", "external", "council"].includes(key)) {
    const entries = new Set([...Object.keys(saved), ...Object.keys(incoming)]);
    return Object.fromEntries([...entries].flatMap(sub => {
      const value = merge(sub, before?.[sub], incoming[sub], saved[sub], depth + 1);
      return value === undefined ? [] : [[sub, value]];
    }));
  }
  if ([before ?? [], incoming, saved].every(Array.isArray)) {
    const index = (items: any[]) => {
      const map = new Map(items.map(item => [keyed(key, item), item]));
      check(map.size === items.length && !map.has(undefined), conflict);
      return map;
    };
    const old = index(before ?? []), left = index(incoming), right = index(saved);
    const merged = [...new Set([...right.keys(), ...left.keys()])].flatMap(id => {
      const next = merge("item", old.get(id), left.get(id), right.get(id), depth + 1);
      return next === undefined ? [] : [next];
    });
    if (key === "happiest.recentSessions") return merged.sort((a,b) => b.lastOpenedAt - a.lastOpenedAt).slice(0, 64);
    if (key === "happiest.sessionOutputs") return merged.sort((a,b) => b.openedAt - a.openedAt).slice(0, 800);
    return merged;
  }
  throw Error(conflict);
}
export function changed(key: string, before: string | null, incoming: string | null, saved: string | null) {
  if (before === saved || incoming === saved) return incoming;
  const parse = (raw: string | null) => raw == null ? undefined : JSON.parse(raw);
  const result = merge(key, parse(before), parse(incoming), parse(saved));
  if (key === "happiest.spaces") {
    const ids = new Set(result.items.map((item: Args) => item.id));
    const used = new Set();
    for (const item of Object.values<Args>(result.assignments)) check(ids.has(item.space), conflict);
    for (const group of result.ties) for (const member of group.members) {
      check(!used.has(member.key) && result.assignments[member.key], conflict);
      used.add(member.key);
    }
  }
  return result == null ? null : JSON.stringify(result);
}
