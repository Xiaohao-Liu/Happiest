import { invoke, macTerminal } from "./native";
import type { MonitorConfig, ProjectMemoryState, TiedBoard } from "./tied-monitor";
import type { Profile } from "./machines";

export type TiedMessage = {
  id: string; sender: string; target: string; text: string; createdAt: number;
  receipt?: string; delivery?: string;
};
export type TiedBriefingState = "loaded" | "unloaded" | "codexTrust";
export type TiedHostStatus = "ok" | "hostkey" | "changed" | "auth" | "unreachable";
export type TiedHostSpec = { name: string; destination: string; port: number | null; jump: string | null; note: string };
export type TiedHost = TiedHostSpec & {
  status?: TiedHostStatus; detail?: string; resolved?: string; checkedAt?: number; command: string;
  fingerprints?: { fingerprint: string; type: string }[];
};
export type TiedHostCandidate = { name: string; destination: string; resolved: string; jump: string | null };
export type HostOperation = "hosts_save" | "hosts_probe" | "hosts_discover" | "hosts_trust" | "hosts_password";
export type TiedInbox = { path: string; messages: TiedMessage[]; discoveryEnabled?: boolean; briefings?: Record<string, TiedBriefingState>; monitor?: MonitorConfig; board?: TiedBoard; projectMemory?: ProjectMemoryState; hosts?: TiedHost[] };
export type TiedRegistration = { members: Record<string, string>; routes: { from: string; to: string }[] | null; monitor?: MonitorConfig };
type TiedPage = TiedInbox & { initialized?: boolean; version?: number; cursor?: string };
export type MemoryOperation = "memory_refresh" | "memory_save" | "memory_undo";
type TiedOperation = "setup" | "ensure" | "read" | "disable" | "ack" | "reject" | "release" | "finish" | MemoryOperation | HostOperation;
export type TiedObservation = ["running" | "waiting" | "idle" | "background" | "offline", string?];

export function tiedExchange<T = Record<string, unknown>>(machine: Profile, machineId: string, group: string,
  operation: TiedOperation, payload = {}) {
  const args = { group, operation, payload };
  return machine.syncMac ? macTerminal<T>("tiedExchange", args) : invoke<T>("tied_exchange", { machineId, ...args });
}

export async function readTiedInbox(machine: Profile, machineId: string, group: string, registration?: TiedRegistration,
  briefings = false, observed?: Record<string, TiedObservation>) {
  let page = await tiedExchange<TiedPage>(machine, machineId, group, "read", { briefings, observed });
  if (page.initialized === false && registration) {
    page = await tiedExchange<TiedPage>(machine, machineId, group, "ensure", registration);
  }
  if (!resultPage(page)) throw new Error("Tied inbox unavailable.");
  const inbox: TiedInbox = { path: page.path, messages: [...page.messages], discoveryEnabled: page.discoveryEnabled,
    briefings: page.briefings, monitor: page.monitor ?? undefined, projectMemory: page.projectMemory ?? undefined,
    hosts: Array.isArray(page.hosts) ? page.hosts : undefined,
    board: page.board?.version === 1 || page.board?.version === 2 ? page.board : undefined };
  while (page.cursor) {
    const after = page.cursor;
    page = await tiedExchange<TiedPage>(machine, machineId, group, "read", { after });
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
    "I approve each delivery. A message headed [Tied from …] is a task for you to complete here. Do not send the sender a completion message unless I ask.",
  ].join("\n");
}
