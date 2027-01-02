/** ⌘T jump: ranking, grouping and filtering for sessions and other places in Happiest. */
export type JumpKind = "session" | "space" | "tied" | "machine" | "worktree" | "plugin" | "settings";
export type JumpPlace = { kind: Exclude<JumpKind, "session">; key: string; title: string; detail?: string; keywords?: string[]; machineId?: string; spaceId?: string };
export type JumpFilter = { kind: "machine" | "space"; id: string; label: string };
export type AttentionState = "waiting" | "unread" | "running" | "idle";
export type Ranked<T> = { item: T; rank: number; summary?: string };

export const jumpOrder: JumpKind[] = ["session", "space", "tied", "machine", "worktree", "plugin", "settings"];
export const groupPreview = 4;

export function normalize(text: string) {
  return text.normalize("NFKC").toLocaleLowerCase().replace(/\s+/g, " ").trim();
}

/** Title matches rank above summary or keyword matches; every term must match somewhere. */
export function rank(title: string, extra: (string | undefined)[], query: string): { rank: number; index: number } | null {
  const search = normalize(query);
  const terms = search ? search.split(" ") : [];
  const normalizedTitle = normalize(title);
  const others = extra.filter((text): text is string => Boolean(text?.trim())).map(normalize);
  if (!terms.every((term) => normalizedTitle.includes(term) || others.some((value) => value.includes(term)))) return null;
  const index = others.findIndex((value) => terms.some((term) => value.includes(term)));
  const score = !search ? 0 : normalizedTitle === search ? 3 : normalizedTitle.startsWith(search) ? 2
    : terms.every((term) => normalizedTitle.includes(term)) ? 1 : 0;
  return { rank: score, index };
}

const attention: Record<AttentionState, number> = { waiting: 0, unread: 1, running: 2, idle: 3 };

/** Empty query: up to six sessions that need you first (waiting, unread completions, running), then the rest in their
 * given order. The session you are looking at is left out while it is idle. */
export function recentSessions<T>(sessions: T[], state: (session: T) => AttentionState, current: (session: T) => boolean, limit = 6) {
  return sessions.map((session, index) => ({ session, index, state: state(session) }))
    .filter(({ session, state: value }) => !(current(session) && value === "idle"))
    .sort((a, b) => attention[a.state] - attention[b.state] || a.index - b.index)
    .slice(0, limit).map(({ session }) => session);
}

export function passesFilters(filters: JumpFilter[], target: { machineId?: string; spaceId?: string; kind: JumpKind; key?: string }) {
  return filters.every((filter) => {
    if (filter.kind === "machine") {
      if (target.kind === "machine") return target.key === filter.id;
      return target.machineId === undefined ? !["session", "worktree", "tied"].includes(target.kind) : target.machineId === filter.id;
    }
    if (target.kind === "space") return target.key === filter.id;
    return target.spaceId === undefined ? !["session", "worktree", "tied"].includes(target.kind) : target.spaceId === filter.id;
  });
}

/** Group matching places by kind in a fixed order; the best match comes first within each group. */
export function groupPlaces(places: JumpPlace[], query: string, filters: JumpFilter[]) {
  const groups = new Map<JumpKind, Ranked<JumpPlace>[]>();
  for (const place of places) {
    if (!passesFilters(filters, place)) continue;
    // Settings have the same displayed breadcrumb. Rank the page name so
    // prefix matches stay visible when more pages are added.
    const title = place.kind === "settings" ? place.title.split(" → ").at(-1)! : place.title;
    const match = rank(title, [place.detail, ...(place.keywords ?? []), title === place.title ? undefined : place.title], query);
    if (!match) continue;
    groups.set(place.kind, [...groups.get(place.kind) ?? [], { item: place, rank: match.rank }]);
  }
  for (const list of groups.values()) list.sort((a, b) => b.rank - a.rank);
  return groups;
}

/** A new session name taken from the query, trimmed to the length session names allow. */
export function newSessionName(query: string) {
  return query.replace(/\s+/g, " ").trim().slice(0, 100);
}
