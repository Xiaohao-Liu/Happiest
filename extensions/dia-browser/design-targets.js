// Session list for the design-mode target picker, grouped and searched like the Happiest sidebar:
// space, then group, with Tied members (named by role) next to each other under their tie.
// Search covers role or session name, machine, space and group; the tie label only repeats the roles.
// Happiest sends the targets already in sidebar order; src/design-targets.ts is the same logic for the app.
(() => {
  const text = (value) => String(value ?? '');
  function matches(target, query) {
    const haystack = [target.title, target.detail, target.space, target.group].map(text).join(' ').toLowerCase();
    return text(query).toLowerCase().split(/\s+/).filter(Boolean).every((word) => haystack.includes(word));
  }
  function sections(targets, query = '') {
    const result = [];
    for (const target of targets) {
      if (!matches(target, query)) continue;
      let space = result[result.length - 1];
      if (!space || space.space !== text(target.space)) result.push(space = { space: text(target.space), groups: [] });
      let group = space.groups[space.groups.length - 1];
      if (!group || group.group !== text(target.group)) space.groups.push(group = { group: text(target.group), items: [] });
      group.items.push(target);
    }
    return result;
  }
  globalThis.happiestDesignTargets = { matches, sections };
})();
