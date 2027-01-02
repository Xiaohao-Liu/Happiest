/** Keys explicitly shared with the workspace owner. Device preferences, preview drafts,
 * pending delivery queues, local credentials and webview state never enter a snapshot. */
export const sharedWorkspaceKeys = [
  "happiest.profiles", "happiest.spaces", "happiest.sessionDetails", "happiest.recentSessions",
  "happiest.machineRemovals", "happiest.pinRecords", "happiest.pinnedGroups", "happiest.pinnedSessions",
  "happiest.noAutoReconnect", "happiest.todos.settings", "happiest.overview.ignored.v1",
  "happiest.experiments.settings", "happiest.experiments.records", "happiest.experiments.machines", "happiest.tiedDeliveries",
  "happiest.sessionGit", "happiest.sessionOutputs", "happiest.agentMutes",
] as const;
export const checkPrefix = "happiest.work.autopilot.";
export const checkKey = (key: string) => key.startsWith(checkPrefix) && /^[a-zA-Z0-9_:-]{1,128}$/.test(key.slice(checkPrefix.length));
export const sharedKey = (key: string) => sharedWorkspaceKeys.some(item => item === key) || checkKey(key);
const deviceKeys = new Set([
  "happiest.theme", "happiest.desktop.appearance", "happiest.language", "happiest.workbenchShortcuts",
  "happiest.terminalFontSize", "happiest.terminalFontSize.migrated", "happiest.mobileTerminalFontSize",
  "happiest.mobileLayout", "happiest.hdInterfaceScale", "happiest.android.terminalCorners",
  "happiest.menuBar", "happiest.workbenchDefaults",
]);
export function scopedKey(key: string) {
  return key.startsWith("happiest.") && !deviceKeys.has(key) && !key.startsWith("happiest.remote.");
}

export function schedulerKey(key: string) {
  return key === "happiest.councilRecipients" || key === "happiest.todos.schedules"
    || /^happiest\.coord\.(spawn|sent|round)\.[a-zA-Z0-9_.:-]+$/.test(key);
}
export const localCacheKeys = ["happiest.collapsedGroups", "happiest.syncedSessionData", "happiest.cachedMachineSessions",
  "happiest.endpoint", "happiest.veryHappy.enabled", "happiest.todos.associations.v1", "happiest.agentNotices"] as const;

const schedulerOwner = "happiest.remote.schedulerOwner";
export function checkSchedulerOwner(host: string, storage: Storage = localStorage) {
  const current = storage.getItem(schedulerOwner);
  if (current && current !== host) {
    throw Error("本机工作区的调度已交给另一台主机。请先在原主机暂停并交还调度。");
  }
}
export function reserveScheduler(host: string, storage: Storage = localStorage) {
  checkSchedulerOwner(host, storage);
  storage.setItem(schedulerOwner, host);
}
export function releaseScheduler(host: string, storage: Storage = localStorage) {
  if (storage.getItem(schedulerOwner) === host) storage.removeItem(schedulerOwner);
}

export type SharedValues = Record<string, string>;
export function collectWorkspace(storage: Storage): SharedValues {
  const result: SharedValues = {};
  const keys: string[] = [...sharedWorkspaceKeys];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key && checkKey(key)) keys.push(key);
  }
  for (const key of keys) {
    const raw = storage.getItem(key);
    if (raw != null) {
      JSON.parse(raw);
      result[key] = raw;
    }
  }
  return result;
}
