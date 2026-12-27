import { bridgeGrant, splitKey, shareGrant, type Topology } from "./council";
import { nextDelivery } from "./rooms-data";
import { bridgeRiskParts } from "./tied-bridge-risk";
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
  due?: string; evidence?: string; online?: boolean; role?: string; changed?: boolean;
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
export type Operation = (
  { op: "retry_action"; group: string; action: string } |
  { op: "invite"; reviewed: true; riskConfirmed?: boolean } | { op: "accept"; confirmBelow?: boolean; riskConfirmed?: boolean }
  | { op: "reject" | "cancel" | "return" | "retry" } | ({ op: "edit" } & Proposal));
type Mutation = { id: string; rev: number; version: number } & Operation;
type Request = { op: "list" } | { op: "show"; id: string; cardVersion?: number } | ({ op: "start" } & MeetingInput) | Mutation;

export function councilCall<T extends Request>(endpoint: CouncilEndpoint, request: T) {
  const { machine, machineId, group, throughMac } = endpoint;
  return tiedSettingsExchange<T extends { op: "list" } ? { meetings: MeetingRow[] } : Meeting>(
    machine, machineId, group, "council_ui", request, throughMac);
}

export function meetingRisks(meeting: Meeting) {
  const text = meeting.card ? JSON.stringify(meeting.card.allocations) : meeting.topic;
  const risks = bridgeRiskParts(text);
  // The meeting helper also flags short credentials and bare HTTP URLs. Always
  // expose a review control when it will require riskConfirmed.
  const extra = /\b(?:token|password|api[_-]?key|secret)\s*[:=]|\b(?:sk-|ghp_|bearer\s)|PRIVATE KEY|(?:\d{1,3}\.){3}\d{1,3}|(?:^|\s)(?:~?[/\\]|[a-z]:\\)|https?:\/\/|localhost/gi;
  for (const hit of text.matchAll(extra)) {
    const start = hit.index, end = start + hit[0].length;
    if (!risks.some(r => start < r.end && end > r.start)) risks.push({start, end});
  }
  return { text, risks };
}

// Bind both ends of the one-way invitation to the same workspace grant. No
// reverse send route is created. Replies must belong to an existing invitation.
type Pair = {
  host: string; hostName: string; hostContact: string; target: string; name: string; machine: string;
  liaison: string; grant: string; roomId: string; lead: string | null;
};
type Link = Pair & { unresolved?: boolean; due: string | null; online: boolean; evidence: string | null };
export type CouncilAccess = { host: boolean; links: Link[] };
export type CouncilPacket = { from: string; to: string; id: string; key: string; pair: Pair; kind: "invite" | "follow" | "reply" | "action"; body: unknown };

export function meetingGrants(net: Topology, inboxes: Record<string,TiedInbox>, online: (group: string) => boolean) {
  const access = new Map<string,CouncilAccess>();
  const host = net.coordinator;
  if (!host) return access;
  const links: Link[] = [];
  access.set(host.id, {host:true,links});
  for (const peer of net.routes.get(host.id) ?? []) {
    const inbox = inboxes[peer.id], room = inbox?.room;
    if (!net.projects.has(peer.id) || room?.state==="closed" || (!room && inbox && !inbox.readFailed)) continue;
    const shared = net.byId.get(peer.id)?.council?.share;
    const [machine,liaison] = splitKey(peer.liaison);
    const link = { host:host.id, hostName:host.name, hostContact:splitKey(host.liaison)[1],
      target:peer.id, name:peer.name, machine, liaison, grant:bridgeGrant(host.id,peer),
      roomId:room?.id ?? "", unresolved:!room, lead:room?.lead ?? null, due:nextDelivery(room?.deliverables ?? [])?.due ?? null,
      online:!!room && online(peer.id) && !inbox?.readFailed,
      evidence:shared?.grant===shareGrant(host,peer) ? "summary:"+shared.updatedAt : null };
    links.push(link);
    access.set(peer.id,{host:false,links:[link]});
  }
  return access;
}

export function permittedPacket(access: Map<string,CouncilAccess>, source: string, msg: CouncilPacket) {
  const link = access.get(msg.pair.target)?.links[0];
  if (!link || source!==msg.from || !access.get(link.host)?.host) return false;
  if (link.unresolved) return false;
  const { online: _online, evidence: _evidence, due: _due, unresolved: _unresolved, ...bound } = link;
  return (msg.kind==="reply" ? msg.from===link.target && msg.to===link.host : msg.from===link.host && msg.to===link.target)
    && Object.entries(bound).every(([k,v]) => msg.pair[k as keyof Pair]===v);
}

