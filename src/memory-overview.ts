import { conflicts, usable } from "./experience";
import { current, folder, library, settings, update, type Saved, type Settings } from "./hindsight";
import type { OverviewGroup, OverviewMember } from "./overview-data";
import { uiText as t } from "./ui-language";

export type MemoryItem = { saved: Saved; project: string; label: string; owner: string; libraryKey?: string };

// Index the actual records once. A project shared by several groups, or a
// personal preference visible in all of them, should only appear once.
export function memoryIndex(s: Settings, records: Saved[], groups: OverviewGroup[], members: OverviewMember[], restricted: boolean) {
  if (!s.enabled) return [];
  const projects = new Map<string, { label: string; key: string }>();
  const owners = new Map<string, { label: string; key: string }>();
  const ownerKey = (project: string, scope: string, id: string) => JSON.stringify([project,scope,id]);
  for (const g of groups) {
    const project = s.bindings[g.id] || g.id;
    if (!projects.has(project)) projects.set(project, { label: s.bindings[g.id] || g.name, key:g.id });
    owners.set(ownerKey(project,"group",g.id), {label:g.name,key:g.id});
    for (const m of g.members) owners.set(ownerKey(project,"agent",m.session.id),
      {label:g.name+" · "+(m.role || m.session.title || m.session.agent),key:g.id});
  }
  for (const {session:m} of members) {
    if (!m.machineId || !m.directory) continue;
    const key = folder(m.machineId,m.directory), project = s.bindings[key];
    if (!project) continue;
    if (!projects.has(project)) projects.set(project,{label:project,key});
    const id = ownerKey(project,"agent",m.id);
    if (!owners.has(id)) owners.set(id,{label:m.title || m.agent,key});
  }
  return current(s,records).flatMap((saved): MemoryItem[] => {
    const {project,row} = saved;
    if (row.state === "deleted") return [];
    if (row.scope === "user") return [{saved,project,label:t("个人","Personal"),owner:"",libraryKey:"user"}];
    const entry = projects.get(project);
    const owner = owners.get(ownerKey(project,row.scope,row.owner));
    if (restricted && (!entry || (row.scope !== "project" && !owner))) return [];
    // Keep unlinked and archived records accessible from All spaces.
    const label = entry?.label || project;
    const name = owner?.label || (row.scope !== "project" ? row.owner : "");
    return [{saved,project,label,owner:name === label ? "" : name.startsWith(label+" · ") ? name.slice(label.length+3) : name,
      libraryKey:owner?.key || (row.scope === "project" ? entry?.key : undefined)}];
  });
}

export function alternatives(item: Saved, records: Saved[]) {
  return records.filter(other => other.project === item.project && usable(other.row,Date.now()) && conflicts(item.row,other.row));
}

export function safeSelections(items: Saved[], all: Saved[]) {
  return items.filter(item => item.row.state === "pending" && (!item.row.expires || item.row.expires > Date.now()) &&
    !alternatives(item,all).length && !items.some(other => other.project === item.project && conflicts(item.row,other.row)));
}

// Re-read the entire selection before the first write, including conflicts
// outside the active search. A stale selection must not replace a newer rule.
export function reviewMemories(items: Saved[], approve: boolean, shown?: Saved[]) {
  const s = settings();
  const all = current(s);
  const selected = new Map(all.map(item => [item.id,item]));
  const changed = () => new Error(t("记忆已变化，请检查后重试。","Memories changed. Review the selection again."));
  if (!s.enabled || !items.length || items.some(item => {
    const live = selected.get(item.id);
    return !live || live.row.at !== item.row.at || live.row.state !== "pending";
  })) throw changed();
  if (approve) {
    if (shown && items.length === 1) {
      const actual = alternatives(items[0],all);
      if (actual.length !== shown.length || actual.some(x => !shown.some(y => x.id === y.id && x.at === y.at))) throw changed();
    } else if (safeSelections(items,all).length !== items.length) {
      throw Error(t("请逐条检查冲突或过期的记忆。","Review conflicting or expired memories individually."));
    }
  }
  library.batch(() => {
    for (const item of items) update(item,approve ? {
      state:"active",confirmed:true,expires:item.row.expires && item.row.expires <= Date.now() ? undefined : item.row.expires,
    } : {state:"rejected"});
    if (approve && items.length === 1) for (const old of shown ?? []) update(old,{state:"retired"});
  });
}
