import { invoke as direct, isTauri, type InvokeArgs, type InvokeOptions } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { listen } from "@tauri-apps/api/event";
import type { VeryHappy } from "./very-happy-client";
import { workspaceStorage } from "./workspace-storage";
import { workspaceCommands } from "./workspace-commands";
import { releaseScheduler, localCacheKeys, sharedKey, type SharedValues } from "./workspace-keys";

export type WorkspaceLink = {
  name: string; id: string; address: string; role: "owner" | "control" | "view"; fingerprint: string; active: boolean; device: string;
};
type Config = { link?: WorkspaceLink | null; epoch: string; damaged?: boolean };
export type HostedAccount = {
  remembered?: boolean; machines: Awaited<ReturnType<VeryHappy["connect"]>>; connected: boolean; pending: boolean; error: string; access?: "restricted";
};
export type Snapshot = {
  values?: SharedValues; updated: number; revision: number; timeZone: string; version: string;
  receipt?: { digest: string }; vh: HostedAccount; scheduler: { running: boolean; lastTick?: number; lastError?: number; paused?: boolean; local?: boolean; pending?: boolean };
};
type WorkspaceState = Config & { recovery?: boolean; online: boolean; checked: number; issue?: string; snapshot?: Snapshot };
let state: WorkspaceState = { epoch: "", online: true, checked: 0 };
let revision: number | undefined;
let savedRevision = 0;
let forwardRefresh = 0;
let polling: Promise<void> | undefined;
let reloadPending = false;
const subscribers = new Set<() => void>();
export const workspaceState = () => state;
export const hosted = () => !!state.link?.active || !!state.damaged;
export const viewOnlyWorkspace = () => hosted() && state.link?.role === "view";
export const canScheduleLocally = () => !hosted() && !globalThis.localStorage?.getItem("happiest.remote.schedulerOwner");
export function watchWorkspace(callback: () => void) {
  subscribers.add(callback);
  return () => { subscribers.delete(callback); };
}
function publish(patch: Partial<WorkspaceState>) {
  state = { ...state, ...patch };
  subscribers.forEach(fn => fn());
}
export function workspaceMessage(error: unknown) {
  return String((error as { message?: string })?.message ?? error ?? "无法连接工作区。");
}
function unavailable(error: unknown) {
  return (error as { kind?: string })?.kind === "syncUnavailable";
}

const offline = () => ({ kind: "syncUnavailable", message: "远程工作区已断开。请重连后重试，输入不会自动重发。" });
function connectionLost(error: unknown) {
  revision = undefined;
  savedRevision = 0;
  forwardRefresh = 0;
  publish({ online: false, issue: workspaceMessage(error) });
}
async function remote<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  if (reloadPending || !state.link?.active || (!state.online && command !== "workspace_snapshot")) throw offline();
  const { events, challenges, ...params } = args;
  try {
    return await direct<T>("workspace_call", { epoch: state.epoch, command, params, events: events ?? challenges ?? null });
  } catch (error) {
    if (unavailable(error)) connectionLost(error);
    throw error;
  }
}
export async function invoke<T>(name: string, args?: InvokeArgs, options?: InvokeOptions): Promise<T> {
  if (hosted() && workspaceCommands.has(name)) return remote<T>(name, args as Record<string, unknown>);
  if (reloadPending && !name.startsWith("plugin:")) throw offline();
  return direct<T>(name, args, options);
}

export const configure = <T>(action: string, input: object = {}, epoch = state.epoch) =>
  direct<T>("workspace_config", { action, input: { ...input, epoch } });
export async function updateWorkspace(action: string, input: object = {}) {
  const prior = state;
  await workspaceStorage.flush();
  const result = await configure<Config>(action, input, prior.epoch);
  if (action === "local" || action === "remote" || result.link?.active || state.damaged) {
    reloadWorkspace();
  } else {
    if (action === "forget" && prior.link) {
      const prefix = "happiest.remote." + prior.link.id + ".";
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (!key?.startsWith(prefix)) continue;
        const name = key.slice(prefix.length);
        if (sharedKey(name) || localCacheKeys.some(k => k === name) || name === "checked" || name === "happiest.workspaceMachines") {
          localStorage.removeItem(key);
        }
      }
    }
    if (state.epoch === prior.epoch) publish(result);
  }
}
function reloadWorkspace() {
  if (reloadPending) return;
  reloadPending = true;
  location.reload();
}
async function poll(initial: boolean) {
  const wasOnline = state.online;
  const current = revision;
  try {
    const snapshot = await remote<Snapshot>("workspace_snapshot", { since: current });
    // Ignore a read started before a write which has since been acknowledged.
    if (wasOnline && !state.online) return;
    if (snapshot.revision < savedRevision) { revision = undefined; return; }
    const complete = snapshot.values && workspaceStorage.apply(snapshot.values, initial);
    if (snapshot.values) revision = complete ? snapshot.revision : undefined;
    const checked = Date.now();
    if (initial || !wasOnline || snapshot.values || JSON.stringify(state.snapshot?.vh) !== JSON.stringify(snapshot.vh)
        || state.snapshot?.scheduler?.running !== snapshot.scheduler?.running
        || state.snapshot?.scheduler?.local !== snapshot.scheduler?.local
        || state.snapshot?.scheduler?.pending !== snapshot.scheduler?.pending || checked - state.checked > 30000) {
      publish({ snapshot: { ...snapshot, values: undefined }, online: true, checked, issue: !wasOnline ? undefined : state.issue });
      try {
        localStorage.setItem("happiest.remote." + state.link!.id + ".checked", String(checked));
        workspaceStorage.setItem("happiest.workspaceMachines", JSON.stringify(snapshot.vh?.machines?.filter(m => !m.locked) ?? []));
      } catch { /* cache only */ }
    }
    const key = "happiest.activate";
    const activation = sessionStorage.getItem(key);
    if (activation) {
      // Consume once. A refused handoff is separate from a transport failure
      // and must not make a reachable host appear disconnected.
      sessionStorage.removeItem(key);
      try {
        const expected = JSON.parse(activation);
        if (state.link?.role !== "owner" || expected.id !== state.link.id || expected.digest !== snapshot.receipt?.digest) {
          throw Error("迁移副本已变化，请在设置中重新校验。");
        }
        if (snapshot.scheduler?.pending) {
          const scheduler = await remote<Snapshot["scheduler"]>("workspace_schedule",
            { digest: expected.digest, enabled: true, activate: true, source: expected.source });
          publish({ snapshot: { ...snapshot, values: undefined, scheduler } });
          revision = undefined;
        } else if (snapshot.scheduler?.local) releaseScheduler(state.link.id);
      } catch (error) {
        if (unavailable(error)) throw error;
        publish({ issue: workspaceMessage(error) });
      }
    }
    if (!wasOnline && !initial) window.dispatchEvent(new Event("workspace-reconnected"));
    if (!viewOnlyWorkspace() && (initial || !wasOnline || checked - forwardRefresh > 9000)) {
      forwardRefresh = checked;
      void remote("workspace_forwards").catch(() => { forwardRefresh = 0; });
    }
  } catch (error) { connectionLost(error); }
}
export function refreshWorkspace(initial = false) {
  if (!state.link?.active || reloadPending) return Promise.resolve();
  return polling ??= poll(initial).finally(() => { polling = undefined; });
}
export function dismissWorkspaceIssue() { if (state.online) publish({ issue: undefined }); }
export async function initializeWorkspace() {
  if (!isTauri()) return;
  const params = new URLSearchParams(location.search);
  if (params.has("web-preview") || params.has("preview-note")) {
    // An isolated preview only needs the draft namespace; it cannot call the
    // workbench transport or obtain server or login credentials.
    const id = localStorage.getItem("happiest.remote.current");
    if (id) workspaceStorage.select(id);
    return;
  }
  const config = await configure<Config>("status");
  if (!config?.epoch) return;
  publish(config);
  await listen<Config>("workspace-changed", event => {
    if (event.payload.epoch === state.epoch) return;
    if (hosted() || event.payload.link?.active || event.payload.damaged) reloadWorkspace();
    else publish(event.payload);
  });
  if (!hosted()) {
    localStorage.removeItem("happiest.remote.current");
    return;
  }
  if (config.damaged || !config.link) throw Error("配对记录无法读取。请检查工作区配置，或重置配对后重新连接。");
  const { id } = config.link;
  const recovery = sessionStorage.getItem("happiest.recovery") === id;
  sessionStorage.removeItem("happiest.recovery");
  const label = getCurrentWebview().label;
  await listen<{ epoch: string; window: string }>("workspace-disconnected", event => {
    if (event.payload.epoch !== state.epoch || event.payload.window !== label || reloadPending) return;
    connectionLost(offline());
    // Wait for any read on the old socket before obtaining a fresh snapshot.
    void Promise.resolve(polling).then(() => refreshWorkspace());
  });
  localStorage.setItem("happiest.remote.current", id);
  publish({ recovery, online: false, checked: Number(localStorage.getItem("happiest.remote." + id + ".checked")) || 0 });
  workspaceStorage.select(id, viewOnlyWorkspace() ? undefined :
    async (key, before, value) => {
      const response = await remote<{ value: string | null; revision: number }>("workspace_patch", { key, before, value });
      if (state.online && Number.isSafeInteger(response.revision)) savedRevision = Math.max(savedRevision, response.revision);
      return response;
    }, () => state.online && !reloadPending);
  window.addEventListener("happiest-workspace-error", e => {
    revision = undefined;
    publish({ issue: workspaceMessage((e as CustomEvent).detail) });
    void refreshWorkspace();
  });
  // On the backup path the host may be unreachable. Mount the same
  // workspace settings immediately, while normal reconnects run in the background.
  if (!recovery) await refreshWorkspace(true);
  window.addEventListener("online", () => void refreshWorkspace());
  window.addEventListener("focus", () => void refreshWorkspace());
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void refreshWorkspace(); });
  const next = () => window.setTimeout(() => void refreshWorkspace().finally(next),
    !state.online ? 4000 : document.hidden ? 15000 : 2400);
  next();
}
