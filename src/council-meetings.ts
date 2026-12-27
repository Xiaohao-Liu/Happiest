import { bridgeGrant, splitKey, shareGrant, type Topology } from "./council";
import { nextDelivery } from "./rooms-data";
import { tiedSettingsExchange, type TiedInbox } from "./tied-exchange";
import type { Profile } from "./machines";

export type MeetingSource = {
  machine: string; group: string; roomId: string; task: string; host: string;
  meeting: string; version: number; action: string; representative: string;
};
export type MeetingAction = { id: string; task?: string; text: string; personal?: boolean };
export type Delivery = {
  action: MeetingAction; source: MeetingSource; name: string; at?: number;
  status: "pending" | "delivered" | "received" | "running" | "verified";
  error?: "deliveryUnconfirmed"; warning?: "reviewDelivered" | "revoked";
};
export type Opinion = {
  deliverable?: string; due?: string; ideal?: number; minimum?: number; impact?: string;
  needs?: string; evidence: string[]; missing: string[]; fixed: boolean;
};
export type Participation = {
  group: string; machine?: string; roomId?: string; lead?: string; liaison?: string;
  due?: string; evidence?: string; online?: boolean; role?: string; changed?: boolean; needsLiaison?: boolean;
  status: "preview" | "invited" | "represented" | "incomplete" | "submitted" | "declined" | "offline" | "absent" | "revoked";
  opinion?: Opinion; answered?: number; follow?: boolean; sent?: number; at?: number;
};
export type Proposal = {
  recommendation: string; alternative: string; tradeoff: string; assumptions: string[];
  allocations: Record<string, { hours: number; reason: string; exception?: "defer" | "reduce" | null; actions: MeetingAction[] }>;
};
export type Decision = Proposal & {
  version: number; createdAt: number; ideal: number; minimum: number; reduction: number; total: number; below: string[];
  allocations: Record<string, { opinion: Opinion; representative: string; due?: string }>;
};
export type MeetingInput = { topic: string; hours: number; groups: string[]; deadline: number; expires?: number; rounds?: 1 | 2; budget?: number };
export type MeetingRow = Omit<Required<MeetingInput>, "groups"> & {
  side: "host"; owner?: string; readOnly?: boolean; id: string; rev: number; version: number; round: number; used: number;
  createdAt: number; updatedAt: number; resolvedAt?: number; projects: Record<string,Participation>;
  state: "preview" | "collecting" | "decision" | "returned" | "cancelled" | "rejected" | "expired" | "accepted";
  stop?: "deadline" | "budget" | "expired";
};
export type Meeting = MeetingRow & { card?: Decision; deliveries: Delivery[]; todos: Delivery[] };
export type CouncilEndpoint = { machine?: Profile; machineId: string; group: string; throughMac: boolean };
/** Old meetings are read-only; the one write left is retrying a single failed delivery. */
export type Operation = { op: "retry_action"; group: string; action: string };
type Mutation = { id: string; rev: number; version: number } & Operation;
type Request = { op: "list" } | { op: "show"; id: string; cardVersion?: number } | Mutation;

export function councilCall<T extends Request>(endpoint: CouncilEndpoint, request: T) {
  const { machine, machineId, group, throughMac } = endpoint;
  return tiedSettingsExchange<T extends { op: "list" } ? { meetings: MeetingRow[] } : Meeting>(
    machine, machineId, group, "council_ui", request, throughMac);
}

// Bind both ends of the one-way invitation to the same workspace grant. No
// reverse send route is created. Replies must belong to an existing invitation.
type Pair = {
  host: string; hostName: string; hostContact: string; target: string; name: string; machine: string;
  liaison: string; grant: string; roomId: string; lead: string | null;
};
type Link = Pair & { unresolved?: boolean; due: string | null; online: boolean; evidence: string | null };
export type CouncilAccess = { host: boolean; name: string; contact: string; links: Link[] };
export type CouncilPacket = { from: string; to: string; id: string; key: string; pair: Pair; kind: "invite" | "follow" | "reply" | "action"; body: unknown };

export function meetingGrants(net: Topology, inboxes: Record<string,TiedInbox>, online: (group: string) => boolean) {
  const access = new Map<string,CouncilAccess>();
  if (!net.coordinator) return access;
  const host = net.coordinator, hostContact = splitKey(host.liaison)[1];
  const links: Link[] = [];
  access.set(host.id, {host:true,name:host.name,contact:hostContact,links});
  for (const [id,peer] of net.projects) {
    const room = inboxes[id]?.room;
    const live = room?.state === "open" || room?.state === "paused" ? room : undefined;
    const shared = net.byId.get(id)?.council?.share;
    const unresolved = !inboxes[id] || !!inboxes[id].readFailed;
    const liaison = splitKey(peer.liaison)[1];
    const grant = bridgeGrant(host.id, peer);
    const link = { host:host.id, hostName:host.name, hostContact, target:id, name:peer.name,
      machine:splitKey(peer.liaison)[0], liaison, grant, roomId:live?.id ?? "", unresolved,
      lead:live?.lead ?? null, due:nextDelivery(live?.deliverables ?? [])?.due ?? null,
      online:!unresolved && online(id),
      evidence:shared?.grant===shareGrant(host,peer) ? "summary:"+shared.updatedAt : null };
    links.push(link);
    access.set(id,{host:false,name:peer.name,contact:liaison,links:[link]});
  }
  return access;
}

export function permittedPacket(access: Map<string,CouncilAccess>, source: string, msg: CouncilPacket) {
  const link = access.get(msg.pair.target)?.links[0];
  if (!link || source !== msg.from || !access.get(link.host)?.host || link.unresolved || !link.online) return false;
  if (msg.kind === "reply" ? msg.from !== link.target || msg.to !== link.host :
    msg.from !== link.host || msg.to !== link.target) return false;
  // An idle group's prior drafts stay group-bound if a round opens later.
  // Never reinterpret a round-specific packet as a group-only packet.
  const pair = msg.pair;
  const groupOnly = pair.roomId === "" && pair.lead === null && msg.kind !== "invite";
  return pair.host === link.host && pair.hostName === link.hostName && pair.hostContact === link.hostContact &&
    pair.target === link.target && pair.name === link.name && pair.machine === link.machine && pair.grant === link.grant &&
    (groupOnly || pair.roomId === link.roomId && pair.lead === link.lead) &&
    pair.liaison === link.liaison;
}
