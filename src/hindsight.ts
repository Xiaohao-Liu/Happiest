import { useEffect, useState } from "react";
import { fingerprint } from "./coordination";
import { invoke } from "./native";
import { shelf } from "./work-log";
import { affinity, bank, clean, conflicts, normalized, owner, parseDocument, selectExperience, sensitive, tag, usable, validName,
  type Entry, type Context, type Origin, type Scope } from "./experience";

export type Settings = { enabled: boolean; remote: boolean; address: string; namespace: string;
  authenticated: boolean; capture: boolean; inject: boolean; bindings: Record<string,string> };
export const defaults: Settings = { enabled: false, remote: false, address: "http://127.0.0.1:8888",
  namespace: "user-" + crypto.randomUUID().slice(0,8), authenticated: false, capture: true, inject: true, bindings: {} };
const configKey = "happiest.memory.settings.v1";
export function settings(): Settings {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(configKey) || "{}") }; } catch { return defaults; }
}
export function configure(next: Settings) {
  if (!validName(next.namespace)) throw Error("Use 1–48 lowercase letters, numbers, - or _");
  localStorage.setItem(configKey, JSON.stringify(next));
  cache.clear();
  window.dispatchEvent(new Event(configKey));
}
export function useSettings() {
  const [value, set] = useState(settings);
  useEffect(() => {
    const onChange = (event: Event) => {
      if (event instanceof StorageEvent && event.key !== configKey) return;
      cache.clear();
      set(settings());
    };
    window.addEventListener(configKey, onChange);
    window.addEventListener("storage", onChange);
    return () => { window.removeEventListener(configKey, onChange); window.removeEventListener("storage", onChange); };
  }, []);
  return value;
}
export function folder(machine: string, path: string) {
  return JSON.stringify([machine, path.trim().replace(/\/+$/, "") || "/"]);
}
export function context(config: Settings, group?: string, agent?: string, directory?: string): Context {
  const project = (group && config.bindings[group]) || (directory && config.bindings[directory]) || group || "";
  return { project, group, agent };
}
export function linkProject(key: string, project: string) {
  const config = settings();
  const bindings = { ...config.bindings };
  if (project) {
    if (!validName(project)) throw Error("Use 1–48 lowercase letters, numbers, - or _");
    bindings[key] = project;
  } else delete bindings[key];
  configure({ ...config, bindings });
}
export type Saved = { id: string; at: number; area: string; project: string; row: Entry;
  events: string[]; used: { at: number; by: string }[]; dirty?: "retain" | "delete"; synced?: boolean; error?: string; retry?: number };
export const library = shelf<Saved>("experience", 250, x => !!x.dirty || x.row.state === "active" || x.row.state === "deleted");
export const area = (s: Settings) => JSON.stringify([s.remote ? s.address : "local", s.namespace]);
const keyOf = (s: Settings, project: string, id: string) => JSON.stringify([area(s), project, id]);
export function current(s: Settings, rows = library.all()) { return rows.filter(r => r.area === area(s)); }
export function inProject(ctx: Context, list: Saved[]) { return list.filter(r => !r.project || r.project === ctx.project); }
export function provenance(s: Settings, ctx: Context, ids: string[], by: string) {
  if (!ids.length) return;
  library.batch(() => inProject(ctx, current(s)).filter(r => ids.includes(r.row.id)).forEach(saved => {
    const latest = library.read(saved.id);
    if (latest) library.put({ ...latest, used: [{ at: Date.now(), by }, ...latest.used].slice(0, 10) });
  }));
}
export function saveRow(s: Settings, project: string, row: Entry, event?: string) {
  const id = keyOf(s, project, row.id);
  const prior = library.read(id);
  const active = usable(row, Date.now());
  const dirty = !s.remote ? undefined : active ? "retain" : prior?.synced || prior?.dirty ? "delete" : undefined;
  const events = event ? [...(prior?.events || []),event].slice(-16) : prior?.events || [];
  const saved: Saved = { id, area: area(s), project, row, at: row.at, events,
    used: row.state==="deleted" ? [] : prior?.used || [], synced: prior?.synced, dirty };
  library.put(saved);
  if (dirty) wake();
  return saved;
}
export function update(saved: Saved, patch: Partial<Entry>) {
  const s = settings(), latest = library.read(saved.id);
  if (!latest || saved.area !== area(s) || latest.row.at !== saved.row.at) throw Error("Memory changed. Refresh.");
  const next = { ...latest.row, ...patch, at: Math.max(Date.now(), latest.row.at+1) };
  if (next.state === "deleted") {
    next.text = next.source = next.topic = "";
    delete next.previous;
  } else {
    if (!clean(next.text) || sensitive(next.text+" "+next.topic)) throw Error("Empty or sensitive memory");
    next.text = clean(next.text);
  }
  return saveRow(s, saved.project, next);
}
export type Input = { scope: Scope; text: string; topic?: string; source: string; origin: Origin;
  event?: string; pending?: boolean; expires?: number; previous?: string };
export function add(ctx: Context, input: Input, s = settings()) {
  const id = owner(input.scope,ctx);
  const project = input.scope === "user" ? "" : ctx.project;
  const text = clean(input.text), topic = clean(input.topic || "").slice(0,80);
  if (!id || !text || (!project && input.scope !== "user") || sensitive([text,topic,input.source].join(" "))) return;
  const records = current(s).filter(x => x.project === project && x.row.scope === input.scope && x.row.owner === id);
  if (input.event && records.some(x => x.events.includes(input.event!))) return;
  const duplicate = records.find(x => x.row.state !== "deleted" && normalized(x.row.text) === normalized(text) && x.row.topic === topic);
  if (duplicate && input.event) {
    library.put({ ...duplicate, events: [...duplicate.events,input.event].slice(-16) });
    return;
  }
  // Two clients observing the same group event converge on one Hindsight document.
  const seed = JSON.stringify([project,input.scope,id,input.event]);
  const document = input.event ? "hm-auto-"+fingerprint(seed)+"-"+fingerprint([...seed].reverse().join("")) : "hm-"+crypto.randomUUID();
  // A second device may already have reviewed, edited or deleted this event.
  if (input.event && records.some(x => x.row.id === document)) return;
  if (duplicate && input.origin === "transfer") return;
  const row: Entry = { id: duplicate?.row.id || document, at: Date.now(), text, topic,
    scope: input.scope, owner: id, origin: input.origin, source: clean(input.source).slice(0,160),
    state: input.pending ? "pending" : "active", expires: input.expires, previous: input.previous };
  if (records.some(item => usable(item.row, Date.now()) && conflicts(row, item.row))) row.state = "pending";
  return saveRow(s, project, row, input.event);
}
export function recommend(ctx: Context, query: string, list: Saved[]) {
  return list.filter(x => x.project && x.project !== ctx.project && x.row.scope === "project" && usable(x.row,Date.now()))
    .map(x => ({ x, score: affinity(query,x.row.topic+" "+x.row.text) }))
    .filter(r => r.score || r.x.row.pinned).sort((a,b) => b.score - a.score).slice(0,6).map(r => r.x);
}

export function api<T>(s: Settings, action: object) {
  return invoke<T>("hindsight", { address: s.address, authenticated: s.authenticated, action });
}
const cache = new Map<string,{ at: number; ids: string[] }>();
type Document = { id: string; document_metadata?: { happiest?: string }; retain_params?: { metadata?: { happiest?: string } } };
type Hit = { document_id?: string; metadata?: { happiest?: string } };
function acceptRemote(s: Settings, project: string, id: string, raw: unknown) {
  const row = parseDocument(raw,id,project);
  if (!row || !usable(row,Date.now())) return;
  const key = keyOf(s,project,id);
  const prior = library.read(key);
  if (prior && (prior.dirty || prior.at >= row.at || prior.row.state === "deleted")) return;
  library.put({ id: key, at: row.at, area: area(s), project, row, used: prior?.used || [], events: prior?.events || [], synced: true });
}
export async function pull(s: Settings, project: string) {
  if (!s.enabled || !s.remote) return;
  const found = new Set<string>();
  let offset = 0;
  // Compare against a snapshot, not another device's wall clock.
  const snapshot = current(s).filter(r => r.project===project && r.synced && !r.dirty);
  for (;;) {
    const fresh = settings();
    if (!fresh.enabled || area(fresh) !== area(s)) return;
    const page = await api<{items:Document[];total:number;missing?:boolean}>(s,{kind:"list",bank:bank(s.namespace,project),offset});
    if (page.missing) return;
    if (!Array.isArray(page.items) || !Number.isInteger(page.total)) throw Error("Invalid document list");
    library.batch(() => {
      for (const item of page.items) {
        found.add(item.id);
        acceptRemote(s,project,item.id,item.document_metadata?.happiest ?? item.retain_params?.metadata?.happiest);
      }
    });
    offset += page.items.length;
    if (offset > page.total || found.size !== offset) return;
    if (offset === page.total) break;
    if (!page.items.length || offset >= 5000) return;
  }
  library.batch(() => snapshot.forEach(old => {
    const latest = library.read(old.id);
    if (latest?.at === old.at && !latest.dirty && !found.has(old.row.id)) {
      // A deletion also suppresses a later re-import of the same Monitor event.
      library.put({ ...latest, synced:false, used:[], row:{ ...latest.row, state:"deleted", source:"", topic:"", text:"" } });
    }
  }));
  cache.clear();
}

export async function push(s: Settings, item: Saved) {
  if (!s.enabled || !s.remote || item.area !== area(s) || !item.dirty) return;
  const { row, project } = item;
  const action = { kind: item.dirty, bank: bank(s.namespace,project), id: row.id };
  try {
    const result = await api<{success:boolean}>(s, item.dirty === "delete" ? action :
      { ...action, text: row.text, tag: tag(row.scope,row.owner), record: JSON.stringify(row) });
    if (!result?.success) throw Error("Hindsight did not confirm");
    const latest = library.read(item.id);
    if (latest?.at === item.at) library.put({ ...latest, dirty: undefined, synced: item.dirty === "retain", error: undefined, retry: undefined });
    cache.clear();
  } catch (error) {
    const latest = library.read(item.id);
    if (latest?.at === item.at) library.put({ ...latest, error: String(error).slice(0,160), retry: Date.now()+60000 });
  }
}
let timer: ReturnType<typeof setTimeout> | undefined;
function wake() {
  if (!timer) timer = setTimeout(() => { timer = undefined; void flush(); }, 500);
}
export async function flush(force = false) {
  const s = settings();
  if (!s.enabled || !s.remote || !navigator.locks) return;
  await navigator.locks.request("happiest-memory-write", { ifAvailable:true }, async lock => {
    if (!lock) return;
    for (const saved of current(s).filter(r => r.dirty && (force || !r.retry || r.retry <= Date.now())).slice(0,12)) {
      const fresh = settings();
      if (!fresh.enabled || area(fresh) !== area(s)) return;
      const latest = library.read(saved.id);
      if (latest?.dirty) await push(fresh, latest);
    }
  });
}

export function localRecall(s: Settings,ctx: Context,query:string,ids:string[]=[]) {
  if (!s.enabled || !s.inject) return [];
  return selectExperience(inProject(ctx,current(s)).map(x => x.row),ctx,query,ids);
}
export async function recall(s: Settings, ctx: Context, query: string) {
  query = clean(query).slice(0,500);
  if (!s.enabled || !s.inject || !s.remote || !query || sensitive(query)) return localRecall(s,ctx,query);
  const key = JSON.stringify([area(s),ctx,normalized(query)]);
  const hit = cache.get(key);
  if (hit && Date.now()-hit.at < 90000) return localRecall(s,ctx,query,hit.ids);
  const results = await Promise.allSettled((ctx.project ? ["",ctx.project] : [""]).map(async project => {
    const tags = project ? ["project", ...(ctx.group ? [tag("group",ctx.group)] : []), ...(ctx.agent ? [tag("agent",ctx.agent)] : [])] : ["user"];
    const data = await api<{results:Hit[]}>(s,{kind:"recall",bank:bank(s.namespace,project),query,tags});
    return data.results.flatMap(hit => {
      if (!hit.document_id) return [];
      acceptRemote(s,project,hit.document_id,hit.metadata?.happiest);
      return hit.document_id;
    });
  }));
  const ids = results.flatMap(r => r.status === "fulfilled" ? r.value : []);
  if (cache.size >= 64) cache.delete(cache.keys().next().value!);
  cache.set(key,{at:Date.now(),ids});
  return localRecall(s,ctx,query,ids);
}
