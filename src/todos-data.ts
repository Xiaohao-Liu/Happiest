import type { Agent } from "./agents";

export type TodosItem = { source?: import("./council-meetings").MeetingSource; id: string; time: string; title: string; actions?: TodoAction[]; boundary?: string };
export type TodoAction = { id?: string; text: string; refs?: string[] };
export type TodosDay = { date: string; summary?: string; preface?: string; items?: TodosItem[]; afterword?: string };
export type TodosDocument = TodosDay & { version: 1 | 2; items: TodosItem[]; plans?: TodosDay[] };
export type TodosSnapshot = { revision?: string; content: TodosDocument | null; done: string[]; updatedAt: number };
export type TodosProvider = "off" | "claude" | "codex";
export type TodosWriter = { key: string; id: string; machineId: string; machineLabel: string; paired: boolean;
  title: string; nativeId?: string; agent: Agent; spaceLabel?: string; tags: string[]; online: boolean; exited: boolean; ready: boolean };
export type TodosTie = { id: string; tags: string[]; members: { key: string; role: string }[] };
export type IndexEntry = { id: string; title: string; tags: string[]; group?: string; role?: string };
export type TodoTarget = { index: IndexEntry; key: string; aliases: string[]; online: boolean; exited: boolean;
  group?: TodosTie; members?: TodosWriter[]; role?: string; session?: TodosWriter };
export type ModelMatch = { targets: string[]; reason: string };
export type ActionMatch = { key: string; text: string; exact: TodoTarget[]; uncertain: string[] };

const normalize = (text: string) => text.trim().normalize("NFC").toLowerCase();
const unique = <T,>(list: T[]) => [...new Set(list)];

/** Supply the host's wall clock to the same calendar and timeline as local mode. */
export function todosWallClock(date: Date, zone?: string) {
  if (!zone) return date;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone:zone, year:"numeric", month:"2-digit", day:"2-digit",
      hour:"2-digit", minute:"2-digit", second:"2-digit", hourCycle:"h23" }).formatToParts(date);
    const fields = Object.fromEntries(parts.map(p => [p.type, Number(p.value)]));
    return new Date(fields.year, fields.month - 1, fields.day, fields.hour, fields.minute, fields.second);
  } catch { return date; }
}

export function todosLocalDate(date: Date, offset = 0) {
  const day = new Date(date);
  day.setHours(12, 0, 0, 0);
  day.setDate(day.getDate() + offset);
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part, index) =>
    String(part).padStart(index === 0 ? 4 : 2, "0")).join("-");
}

export function todosDayOn(content: TodosDocument | null, date: string): TodosDay | undefined {
  if (content?.date === date) return content;
  return content?.plans?.find((plan) => plan.date === date);
}

export function todosFortnight(content: TodosDocument | null, start: Date) {
  return Array.from({ length: 14 }, (_, offset) => {
    const date = todosLocalDate(start, offset);
    return { date, plan: todosDayOn(content, date) };
  });
}

export function shortHash(text: string) {
  let hash = 14695981039346656037n;
  for (const ch of text) hash = BigInt.asUintN(64, (hash ^ BigInt(ch.codePointAt(0)!)) * 1099511628211n);
  return hash.toString(36);
}

export function timeRange(text: string): [number, number] | undefined {
  const match = /^\s*([01]\d|2[0-3]):([0-5]\d)\s*[-–—]\s*([01]\d|2[0-4]):([0-5]\d)\s*$/.exec(text);
  if (!match) return;
  const [, sh, sm, eh, em] = match;
  const start = +sh * 60 + +sm, end = +eh * 60 + +em;
  if (end > 1440 || end <= start) return;
  return [start, end];
}

export function todoPosition(items: TodosItem[], done: ReadonlySet<string>, minute: number) {
  const pending = items.filter(({ id }) => !done.has(id));
  const scheduled = items.flatMap((item) => {
    const range = timeRange(item.time);
    return range ? [{ item, start: range[0], end: range[1] }] : [];
  });
  const ranges = scheduled.filter(({ item }) => !done.has(item.id));
  const inTime = ({ start, end }: { start: number; end: number }) => start <= minute && minute < end;
  const current = ranges.find(inTime)?.item;
  const next = ranges.filter(({ start }) => start > minute).sort((a, b) => a.start - b.start)[0]?.item;
  const overdue = ranges.filter(({ end }) => end <= minute).sort((a, b) => b.end - a.end)[0]?.item;
  return { current: current ?? scheduled.find(inTime)?.item, display: current ?? next ?? pending.find((item) => !timeRange(item.time)) ?? overdue,
    state: !pending.length ? "complete" : current ? "current" : overdue ? "overdue" : "upcoming" };
}

const indexText = (text: string, max: number) => Array.from(text.replace(/[\x00-\x1f\x7f-\x9f]/g, " ").trim()).slice(0, max).join("");
function modelTags(tags: string[]) { return tags.slice(0, 8).map((tag) => indexText(tag, 64)); }
export function todoTargets(sessions: TodosWriter[], groups: TodosTie[]) {
  const byKey = new Map(sessions.map((session) => [session.key, session]));
  const memberships = new Map(groups.flatMap((group) => group.members.map((member) => [member.key, { group, role: member.role }] as const)));
  const label = (group: TodosTie) => group.tags[0] || group.members.map(({ key, role }) => role || byKey.get(key)?.title).filter(Boolean).join(" · ") || group.id;
  const targets: TodoTarget[] = sessions.map((session) => {
    const membership = memberships.get(session.key);
    return { key: session.key, online: session.online, exited: session.exited, role: membership?.role, session,
      index: { id: "s" + shortHash(session.key), title: indexText(session.title, 160), tags: modelTags(session.tags),
        group: membership && indexText(label(membership.group), 160), role: membership && indexText(membership.role, 80) },
      aliases: [session.id, session.nativeId, session.title].filter((value): value is string => Boolean(value)) };
  });
  for (const group of groups) {
    const members = group.members.flatMap(({ key }) => byKey.get(key) ?? []);
    if (!members.length) continue;
    targets.push({ index: { id: "t" + group.id, title: indexText(label(group), 160), tags: modelTags(group.tags), group: indexText(label(group), 160) },
      key: members[0].key, aliases: [group.id, label(group)], online: members.some((member) => member.online),
      exited: members.every((member) => member.exited), group, members });
  }
  return targets.sort((first, second) => first.index.id.localeCompare(second.index.id));
}

function matchRef(ref: string, index: TodoTarget[]): TodoTarget[] {
  const normalized = normalize(ref);
  if (normalized.startsWith("tied:")) {
    const [name, ...roleParts] = normalized.slice(5).split("/");
    const role = roleParts.join("/");
    const groups = index.filter((target) => target.group && target.aliases.some((alias) => normalize(alias) === name));
    if (!role) return groups;
    return groups.flatMap((target) => {
      const matched = target.group?.members.filter((member) => normalize(member.role) === role
        || target.members?.some((s) => s.key === member.key && normalize(s.title) === role)) ?? [];
      return matched.flatMap((member) => index.find((entry) => !entry.group && entry.key === member.key) ?? []);
    });
  }
  return index.filter((target) => target.aliases.some((alias) => normalize(alias) === normalized));
}

export function matchActions(items: TodosItem[], index: TodoTarget[]): ActionMatch[] {
  return items.flatMap((item) => (item.actions ?? []).map((action, i) => {
    const refs = action.refs?.length ? action.refs : [action.text];
    const exact: TodoTarget[] = [], uncertain: string[] = [];
    for (const ref of refs) {
      const matches = matchRef(ref, index);
      if (matches.length === 1) exact.push(matches[0]);
      else if (action.refs?.length || matches.length > 1) uncertain.push(ref);
    }
    return { key: item.id + ":" + (action.id ? "id:" + action.id : String(i)), text: action.text, exact: unique(exact), uncertain };
  }));
}

export function validateMatches(raw: string, keys: ReadonlySet<string>, ids: ReadonlySet<string>): Record<string, ModelMatch> | undefined {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const matches: [string, ModelMatch][] = [];
  for (const [key, entry] of Object.entries(value)) {
    if (!keys.has(key)) continue;
    if (!entry || !Array.isArray(entry.targets) || typeof entry.reason !== "string") continue;
    const targets = unique((entry.targets as unknown[]).filter((id): id is string => typeof id === "string" && ids.has(id))).slice(0, 3);
    if (targets.length) matches.push([key, { targets, reason: Array.from(entry.reason.trim()).slice(0, 220).join("") }]);
  }
  return Object.fromEntries(matches);
}

export function todoIndexDigest(index: TodoTarget[]) {
  return shortHash(JSON.stringify(index.map(({ index, exited }) => [index, exited])));
}

export function actionCacheKey(provider: TodosProvider, digest: string, text: string) {
  return provider + ":" + digest + ":" + shortHash(text.normalize("NFC"));
}

export function groupMemberFor(target: TodoTarget, text: string) {
  if (!target.members?.length) return target.key;
  const normalized = normalize(text);
  const mentions = (member: TodosWriter) => {
    const role = target.group?.members.find((item) => item.key === member.key)?.role || "";
    return [role, member.title, ...member.tags].filter((name) => name.trim() && normalized.includes(normalize(name))).length;
  };
  return target.members.slice().sort((a, b) => mentions(b) - mentions(a) || Number(b.online) - Number(a.online))[0].key;
}
