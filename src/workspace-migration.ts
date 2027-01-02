import { invoke } from "@tauri-apps/api/core";
import { checkSchedulerOwner, reserveScheduler, releaseScheduler, collectWorkspace, schedulerKey, localCacheKeys, sharedKey, type SharedValues } from "./workspace-keys";
import { updateWorkspace, workspaceState } from "./workspace-client";

export type CopySummary = {
  digest: string; cleared: boolean; verified: boolean; pending?: boolean | null; available: boolean;
  spaces: number; sessions: number; localSessions: number; groups: number; machines: number; forwards: number;
  receipt?: { created: number; credentials: number; attempt: string };
};
type Source = { values: SharedValues; scheduler: SharedValues; cache: SharedValues };
const ownerKey = "happiest.remote.schedulerOwner";
// Opening an empty Mac workspace writes default rows before the user does
// anything. Recognize only the exact generated shapes during a restore. The
// initial copy and every destructive clear still compare the full snapshot.
function generatedDefault(key: string, text: string) {
  if (key === "happiest.spaces") {
    const { items, views, updatedAt, active, ...rest } = JSON.parse(text) ?? {};
    return JSON.stringify(items) === '[{"id":"default","name":"默认空间"}]' && updatedAt === 0
      && (active == null || active === "default")
      && ["{}", '{"default":{"group":"all","tag":""}}'].includes(JSON.stringify(views))
      && Object.entries(rest).every(([field, value]) =>
        ["assignments","ties","tieEdits","tieRemovals","sessionRemovals","collapsedGroups","pinnedGroups"].includes(field)
        && ["{}","[]"].includes(JSON.stringify(value)));
  }
  if (key === "happiest.todos.settings") return text === '{"enabled":false,"writer":"","model":"off","scheduled":false,"time":"09:00"}';
  if (key === "happiest.experiments.settings") return text === '{"enabled":false,"provider":"claude"}';
  return (text === "[]" || text === "{}") && ([
    "happiest.profiles","happiest.sessionDetails","happiest.recentSessions","happiest.machineRemovals",
    "happiest.pinRecords","happiest.pinnedGroups","happiest.noAutoReconnect","happiest.agentNotices",
    "happiest.collapsedGroups","happiest.agentMutes","happiest.tiedDeliveries","happiest.cachedMachineSessions","happiest.syncedSessionData",
    "happiest.experiments.machines","happiest.experiments.records","happiest.todos.associations.v1",
    "happiest.overview.ignored.v1","happiest.sessionOutputs","happiest.sessionGit",
  ]).includes(key);
}
export function readSource(source: Storage, restoring = false): Source {
  const scheduler: SharedValues = {}, cache: SharedValues = {};
  for (let i = 0; i < source.length; i++) {
    const key = source.key(i);
    if (key && schedulerKey(key)) scheduler[key] = source.getItem(key)!;
  }
  for (const key of localCacheKeys) {
    const value = source.getItem(key);
    if (value != null) cache[key] = value;
  }
  const values = collectWorkspace(source);
  if (restoring) for (const group of [values, cache]) {
    for (const [key,value] of Object.entries(group)) if (generatedDefault(key,value)) delete group[key];
  }
  return { values, scheduler, cache };
}

export function applySource(storage: Storage, data: Source & { clear: boolean }) {
  const entries = Object.entries({ ...data.values, ...data.scheduler, ...data.cache });
  // Validate every key and check for races again after the native confirmation.
  // Ignore already completed keys if an earlier operation was interrupted.
  const currentKeys = readSource(storage);
  const extras = [];
  const expected = new Set(entries.map(([key]) => key));
  for (const values of Object.values(currentKeys)) for (const [key, value] of Object.entries(values)) {
    if (expected.has(key)) continue;
    if (data.clear || !generatedDefault(key, value)) throw Error("本地出现新内容，已停止处理。备份仍可用。");
    extras.push(key);
  }
  for (const [key, value] of entries) {
    const current = storage.getItem(key);
    if ((!sharedKey(key) && !schedulerKey(key) && !localCacheKeys.some(k => k === key))
        || typeof value !== "string" || (current != null && current !== value && (data.clear || !generatedDefault(key, current)))) {
      throw Error("本地数据发生变化，已停止处理。备份仍可用。");
    }
  }
  for (const key of extras) storage.removeItem(key);
  for (const [key, value] of entries) {
    if (data.clear) storage.removeItem(key);
    else storage.setItem(key, value);
  }
}
const migration = <T>(action: string, input: object = {}) => invoke<T>("workspace_migration", { action, input: { ...input, epoch: workspaceState().epoch } });
export const inspectCopy = () => migration<CopySummary | null>("status");
export const verifyCopy = () => migration<CopySummary>("verify");
export const previewCopy = () => migration<CopySummary>("preview", readSource(localStorage));
export const copyWorkspace = (digest: string, credentials: boolean) => {
  checkSchedulerOwner(workspaceState().link!.id);
  return migration<CopySummary | null>("copy", { ...readSource(localStorage), digest, credentials });
};

// A cleared Mac still has its original tmux processes. Remember only opaque
// session identities, never titles or paths. Passive discovery can list those
// processes without silently creating "new" assignments that prevent restore.
const retainedKey = "happiest.remote.retainedProcesses";
type Identity = { id: string; createdAt: number | null; agentSessionId?: string };
export function recordRetainedProcesses(storage: Storage, data: Source & { clear: boolean }) {
  if (!data.clear) { storage.removeItem(retainedKey); return; }
  const sessions = JSON.parse(data.values["happiest.spaces"] || "{}")?.assignments ?? {};
  const retained: [string, number, string | null][] = [];
  for (const [key, record] of Object.entries<{ session?: Identity & { machineId?: string } }>(sessions)) {
    const s = record?.session;
    if (s?.machineId === "local" && typeof s.id === "string" && key === JSON.stringify(["local",s.id]) &&
        typeof s.createdAt === "number" && s.createdAt > 0) {
      retained.push([s.id, s.createdAt, s.agentSessionId || null]);
    }
  }
  if (retained.length) storage.setItem(retainedKey, JSON.stringify(retained));
  else storage.removeItem(retainedKey);
}
export function retainedProcesses(storage: Storage = localStorage) {
  const retained = new Map<string, [number, string | null]>();
  try {
    const rows = JSON.parse(storage.getItem(retainedKey) || "[]");
    for (const [id, start, instance] of rows) {
      if (typeof id === "string" && typeof start === "number" && start > 0) retained.set(id, [start, instance]);
    }
  } catch { retained.clear(); }
  return (s: Identity) => {
    const saved = retained.get(s.id);
    return !!saved && saved[0] === s.createdAt && (!saved[1] || !s.agentSessionId || s.agentSessionId === saved[1]);
  };
}

export async function openRecovery(digest: string) {
  const id = workspaceState().link!.id;
  checkSchedulerOwner(id);
  sessionStorage.setItem("happiest.recovery", id);
  try { await updateWorkspace("recover", { ...readSource(localStorage, true), digest }); }
  catch (error) { sessionStorage.removeItem("happiest.recovery"); throw error; }
}

export async function changeSource(clear: boolean) {
  const host = workspaceState().link!.id;
  checkSchedulerOwner(host);
  const ticket = await migration<{ nonce: string } | null>("confirm", { ...readSource(localStorage, !clear), clear });
  if (!ticket?.nonce) return;
  checkSchedulerOwner(host);
  const result = await migration<Source & { clear: boolean }>("apply", { ...readSource(localStorage, !clear), nonce: ticket.nonce });
  if (!result.clear && !workspaceState().snapshot?.scheduler.local) reserveScheduler(host);
  applySource(localStorage, result);
  recordRetainedProcesses(localStorage, result);
  await migration("finish", readSource(localStorage));
  if (result.clear || workspaceState().snapshot?.scheduler.local) releaseScheduler(host);
  return inspectCopy();
}
// Keep the source Mac's windows familiar on the first verified handoff.
// Never send window state to the host or copy a local terminal, browser URL,
// draft or pending action into a new workspace.
function portablePane(key: unknown) {
  if (typeof key !== "string") return null;
  try {
    const parts = JSON.parse(key);
    if (!Array.isArray(parts) || parts.length !== 2 || typeof parts[0] !== "string"
        || typeof parts[1] !== "string" || !parts[1]) return null;
    if (parts[0].startsWith("vh:") && parts[0].length > 3) return key;
    const endpoint = JSON.parse(parts[0]);
    return Array.isArray(endpoint) && endpoint.length === 3 && typeof endpoint[0] === "string"
      && Number.isInteger(endpoint[1]) && typeof endpoint[2] === "string" ? key : null;
  } catch { return null; }
}
function portableLayouts(value: string) {
  const source = JSON.parse(value);
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  return JSON.stringify(Object.fromEntries(Object.entries(source).flatMap(([id, item]) => {
    if (!item || typeof item !== "object" || !("sessions" in item) || !Array.isArray(item.sessions)) return [];
    const sessions = [portablePane(item.sessions[0]), portablePane(item.sessions[1])];
    const split = "split" in item && item.split === true;
    let focus = "focus" in item && item.focus === 1 ? 1 : 0;
    if (split && !sessions[focus] && sessions[1 - focus]) focus = 1 - focus;
    const ratio = "ratio" in item && typeof item.ratio === "number" ? item.ratio : 0.5;
    return [[id, { split, focus, ratio, sessions }]];
  })));
}
export function seedMacViews(storage: Storage, host: string) {
  const prefix = "happiest.remote." + host + ".";
  const keys = Array.from({ length:storage.length }, (_, i) => storage.key(i));
  for (const key of keys) {
    if (!key || !/^happiest\.(?:(activeSpace|terminalLayouts|sidebarWidths|sidebarCollapsed|sidebarNarrow)(?::workbench-[\w-]+)?|collapsedGroups|overview\.idle\.open)$/.test(key)) continue;
    try {
      if (storage.getItem(prefix + key) !== null) continue;
      const value = storage.getItem(key);
      if (value == null) continue;
      const next = key.startsWith("happiest.terminalLayouts") ? portableLayouts(value) : value;
      if (next != null) storage.setItem(prefix + key, next);
    } catch { /* Optional view preferences must not prevent opening a verified copy. */ }
  }
}
export async function openWorkspace(copy: CopySummary | null) {
  const link = workspaceState().link!;
  const old = localStorage.getItem(ownerKey);
  const handoff = copy?.verified && !copy.cleared;
  try {
    if (handoff) {
      reserveScheduler(link.id);
      sessionStorage.setItem("happiest.activate", JSON.stringify({ id: link.id, digest: copy.digest, source: copy.receipt?.attempt }));
      seedMacViews(localStorage, link.id);
    }
    await updateWorkspace("remote");
  } catch (error) {
    if (handoff) {
      sessionStorage.removeItem("happiest.activate");
      if (!old) releaseScheduler(link.id);
    }
    throw error;
  }
}
