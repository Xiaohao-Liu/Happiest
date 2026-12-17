/** A session the design mode can send to, in sidebar order. Tied members carry their role as the title. */
export type DesignTarget = { key: string; title: string; detail?: string; focused?: boolean; space?: string; group?: string; tie?: string };
export type DesignTargetSection = { space: string; groups: { group: string; items: DesignTarget[] }[] };

// Same logic as extensions/dia-browser/design-targets.js, which the Dia tray uses; a test keeps them in step.
export function designTargetMatches(target: DesignTarget, query: string) {
  const haystack = [target.title, target.detail, target.space, target.group].map((value) => value ?? "").join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
}

export function designTargetSections(targets: DesignTarget[], query = ""): DesignTargetSection[] {
  const result: DesignTargetSection[] = [];
  for (const target of targets) {
    if (!designTargetMatches(target, query)) continue;
    let space = result.at(-1);
    if (!space || space.space !== (target.space ?? "")) result.push(space = { space: target.space ?? "", groups: [] });
    let group = space.groups.at(-1);
    if (!group || group.group !== (target.group ?? "")) space.groups.push(group = { group: target.group ?? "", items: [] });
    group.items.push(target);
  }
  return result;
}

type Block<S> = { sessions: S[]; tied?: unknown };
/** Flattens the sidebar (spaces → groups → blocks) into targets. Tied members stay together and are named by role. */
export function sidebarDesignTargets<S>(spaces: { id: string; name: string }[], groupsOf: (space: string) => { title: string; blocks: Block<S>[] }[],
  describe: (session: S, tied: boolean) => Omit<DesignTarget, "space" | "group" | "tie"> | null): DesignTarget[] {
  const seen = new Set<string>();
  return spaces.flatMap((space) => groupsOf(space.id).flatMap((group) => group.blocks.flatMap((block) => {
    const members = block.sessions.flatMap((session) => describe(session, Boolean(block.tied)) ?? []);
    const tie = block.tied ? members.map(({ title }) => title).join(" · ") : undefined;
    return members.filter(({ key }) => !seen.has(key) && seen.add(key)).map((target) => ({ ...target, space: space.name, group: group.title, tie }));
  })));
}
