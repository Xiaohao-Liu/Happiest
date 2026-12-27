import { invoke, macTerminal } from "./native";
import type { MonitorConfig, ProjectMemoryState, TiedBoard } from "./tied-monitor";
import type { Profile } from "./machines";
import { validRoom } from "./tied-room";

export type TiedMessage = {
  id: string; sender: string; target: string; text: string; createdAt: number;
  receipt?: string; delivery?: string;
  bridge?: { targetName?: string; relayKey?: string; sourceGroup: string; targetGroup: string; targetKey: string; chain: string[]; blocked?: boolean; macOffline?: boolean };
};
export type TiedBriefingState = "loaded" | "unloaded" | "codexTrust";
export type TiedHostStatus = "ok" | "hostkey" | "changed" | "auth" | "unreachable";
export type TiedHostSpec = { name: string; destination: string; port: number | null; jump: string | null; note: string };
export type TiedHost = TiedHostSpec & {
  automatic?: boolean;
  status?: TiedHostStatus; detail?: string; resolved?: string; checkedAt?: number; command: string;
  fingerprints?: { fingerprint: string; type: string }[];
};
export type TiedHostCandidate = { name: string; destination: string; resolved: string; jump: string | null; port?: number; group?: string; groupId?: string; reachable?: boolean; routeStatus?: TiedHostStatus };
export type HostOperation = "hosts_save" | "hosts_probe" | "hosts_discover" | "hosts_registered" | "hosts_trust" | "hosts_password";
/** An agent's request to start a member (spawn) or end one it started (retire); the user approves each one. */
export type TiedMemberRequest = { id: string; sender: string; createdAt: number; text: string } & (
  | { kind: "spawn"; role: string; agent: "claude" | "codex" | "agy"; worktree: "new" | "current"; name: string | null;
      claimUntil?: number; prepared?: import("./worktrees").WorktreeRecord; createdMember?: string; memberMissing?: boolean; receipt?: string; delivery?: string }
  | { kind: "retire"; member: string });
export type TiedInbox = { syncedAt?: number; readFailed?: boolean; coordination?: import("./coordination").Coordination; memberRequests?: TiedMemberRequest[]; spawnPolicy?: string[]; spawned?: Record<string, string>; path: string; messages: TiedMessage[]; discoveryEnabled?: boolean; briefings?: Record<string, TiedBriefingState>; monitor?: MonitorConfig; board?: TiedBoard; projectMemory?: ProjectMemoryState; hosts?: TiedHost[]; room?: import("./tied-room").RoomSummary };
export type TiedRegistration = { members: Record<string, string>; routes: { from: string; to: string }[] | null; monitor?: MonitorConfig };
type TiedPage = TiedInbox & { roomReadFailed?: boolean; initialized?: boolean; version?: number; cursor?: string };
export type MemoryOperation = "memory_refresh" | "memory_save" | "memory_undo";
export type TiedBridgeOperation = `bridge_${"sync" | "relay" | "ack" | "release" | "reject" | "finish" | "receive" | "progress"}`;
type TiedOperation = "coord_dissolve" | "coord_capture" | "coord_execute" | "coord_result" | "council_ui" | "council_ack" | "council_import" | "coordinate" | "setup" | "ensure" | "read" | "disable" | "ack" | "reject" | "release" | "finish" | "request_reject" | "request_finish" | "request_claim" | "request_worktree" | "request_stage" | "request_release" | "spawn_policy" | MemoryOperation | HostOperation | TiedBridgeOperation | import("./tied-room").RoomOperation;
export type TiedObservation = ["running" | "waiting" | "idle" | "background" | "offline", string?];

export function tiedExchange<T = Record<string, unknown>>(machine: Profile, machineId: string, group: string,
  operation: TiedOperation, payload = {}) {
  const args = { group, operation, payload };
  return machine.syncMac ? macTerminal<T>("tiedExchange", args) : invoke<T>("tied_exchange", { machineId, ...args });
}

export function tiedSettingsExchange<T>(machine: Profile | undefined, machineId: string, group: string,
  operation: TiedOperation, payload: object, throughMac: boolean) {
  if (throughMac && operation !== "hosts_password") {
    return invoke<T>("lan_phone_call", { request: { op: "tied_settings", args: { group, operation, payload } } });
  }
  if (!machine) return Promise.reject(new Error("The Tied group's machine is unavailable."));
  return tiedExchange<T>(machine, machineId, group, operation, payload);
}

export async function readTiedInbox(machine: Profile | undefined, machineId: string, group: string, registration?: TiedRegistration,
  briefings = false, observed?: Record<string, TiedObservation>, throughMac = false) {
  const exchange = (operation: TiedOperation, payload: object) =>
    tiedSettingsExchange<TiedPage>(machine, machineId, group, operation, payload, throughMac);
  let page = await exchange("read", { briefings, observed });
  if (page.initialized === false && registration) {
    page = await exchange("ensure", registration);
  }
  if (!resultPage(page)) throw new Error("Tied inbox unavailable.");
  const inbox: TiedInbox = { readFailed: page.roomReadFailed || (page.room != null && !validRoom(page.room)) || undefined,
    coordination: page.coordination ?? undefined, path: page.path, messages: [...page.messages], discoveryEnabled: page.discoveryEnabled,
    briefings: page.briefings, monitor: page.monitor ?? undefined, projectMemory: page.projectMemory ?? undefined,
    hosts: Array.isArray(page.hosts) ? page.hosts : undefined,
    memberRequests: Array.isArray(page.memberRequests) ? page.memberRequests : undefined,
    spawnPolicy: Array.isArray(page.spawnPolicy) ? page.spawnPolicy : undefined, spawned: page.spawned ?? undefined,
    board: page.board?.version === 1 || page.board?.version === 2 ? page.board : undefined, room: validRoom(page.room) };
  while (page.cursor) {
    const after = page.cursor;
    page = await exchange("read", { after });
    if (!resultPage(page) || (page.cursor && page.cursor <= after)) throw new Error("Tied inbox unavailable.");
    inbox.messages.push(...page.messages);
  }
  return inbox;
}

function resultPage(value: TiedPage) {
  return value && (value.version ?? 0) >= 2 && typeof value.path === "string" && Array.isArray(value.messages);
}

export function tiedBrief(path: string, session: string, targets: string[]) {
  const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
  const command = "python3 " + quote(path) + " --as " + quote(session);
  return [
    "This is my Happiest Tied session. Use the project worktree and approved messages to coordinate.",
    "Recipients you can message: " + targets.join(", "),
    "List reachable member IDs with: " + command + " team. Add --json for structured results.",
    "Propose a self-contained task with a goal, scope, and acceptance criteria: " + command + ' send --to MEMBER_ID --text "task"',
    "Do not ask the recipient to reply or report back. Check their activity with: " + command + " status --of MEMBER_ID",
    "Once they are idle, verify the result in the shared worktree, git log, or artifact path, or let me review it.",
    "For cross-group tasks, use @group from team. State the goal, known conditions, artifact reference, and completion criteria. Share references only. A liaison can use --forward TASK_ID when forwarding a received task.",
    "Tied may fill tasks automatically. I submit them. A message headed [Tied from …] is a task for you to complete here. Do not send the sender a completion message unless I ask.",
  ].join("\n");
}
