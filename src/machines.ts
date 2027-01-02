import { workspaceStorage as localStorage } from "./workspace-storage";
import type { WaitingReason } from "./agent-attention";

import { agentNames, type Agent, type AgentAvailability } from "./agents";
import { uiText } from "./ui-language";

export type SessionActivity = "idle" | "running" | "background" | "waiting" | "unknown";
export type Session = { id: string; agentSessionId?: string; title: string | null; createdAt: number | null; agent: Agent; cwd: string; attached: boolean; exited: boolean; activity?: SessionActivity; waitingReason?: WaitingReason; activitySource?: "cli" | "terminal" | "unavailable"; completionToken?: string; instruction?: string; windowCols?: number | null };
export type TailscaleIdentity = { nodeId: string; dnsName: string };
export type Endpoint = { veryHappy?: string; host: string; port: string; username: string; local?: boolean; sshAlias?: string; proxyJump?: string; gatewayId?: string; name?: string; tailscale?: TailscaleIdentity };
export type Profile = Endpoint & { remembered: boolean; updatedAt?: number; syncMac?: boolean; machineGroup?: string };
export type TmuxInstall = { command: string | null };
export type SessionListing = { sessions: Session[]; tmuxInstall: TmuxInstall | null; agents?: AgentAvailability; guardedTiedPaste?: boolean };

export function sessionKey(session: { machineId: string; id: string }) {
  return JSON.stringify([session.machineId, session.id]);
}

export function automaticTitle(session: Session) {
  const project = session.cwd.split("/").filter(Boolean).at(-1);
  return session.title || (project ? agentNames[session.agent] + " · " + project : agentNames[session.agent]);
}

export const endpointKey = "happiest.endpoint";
export const profilesKey = "happiest.profiles";
export const emptyEndpoint = { host: "", port: "22", username: "" };

export function readEndpoint(): Endpoint {
  try {
    const saved = localStorage.getItem(endpointKey);
    if (saved) return JSON.parse(saved) as Endpoint;
  } catch {
    // Start with an empty form when local storage is unavailable.
  }
  return emptyEndpoint;
}

export function readProfiles(): Profile[] {
  try {
    const saved = JSON.parse(localStorage.getItem(profilesKey) ?? "[]");
    if (Array.isArray(saved)) return saved;
  } catch {
    // Host profiles can be entered again if local state is corrupt.
  }
  return [];
}

export function endpointId(endpoint: Endpoint) {
  if (endpoint.veryHappy) return "vh:" + endpoint.veryHappy;
  if (endpoint.local) return "local";
  return JSON.stringify([endpoint.host.trim().toLowerCase(), Number(endpoint.port), endpoint.username.trim()]);
}

export function machineName(machine: Endpoint & { name?: string }) {
  return machine.name?.trim() || (machine.local ? uiText("本机", "This Mac") : machine.host);
}

export function machineAddress(machine: Endpoint) {
  if (machine.local) return machine.host + " · " + machine.username;
  if (machine.veryHappy) return "Very Happy · " + machine.host;
  return machine.username + "@" + machine.host + (machine.port !== "22" ? ":" + machine.port : "");
}

export const legacyPinPrefix = "happiest.pin:";
export type MachineStoreSnapshot = { profiles: Profile[] | null; pinnedHosts: string[] };

export function hostId(endpoint: Endpoint) {
  return `${endpoint.host.trim().toLowerCase()}:${Number(endpoint.port)}`;
}

/** Host key pins the WebView kept before they moved into the Rust machine store. */
export function readLegacyPins() {
  const pins: Record<string, string> = {};
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      const value = key?.startsWith(legacyPinPrefix) && localStorage.getItem(key);
      if (key && value) pins[key.slice(legacyPinPrefix.length)] = value;
    }
  } catch {
    // Without readable storage there is nothing to import.
  }
  return pins;
}
