import { validBridgeName, type TiedGroup } from "./tied-sessions";

export type BridgePeer = { id: string; name: string; description: string; liaison: string; role: string };

export function bridgePeer(group: TiedGroup): BridgePeer | undefined {
  const data = group.external;
  const member = group.members.find(({ key }) => key === data?.liaison);
  if (data && validBridgeName(data.name) && member) {
    return { id: group.id, name: data.name, description: data.description, liaison: member.key, role: member.role || "Liaison" };
  }
}

export function splitKey(key: string): [string, string] {
  try {
    const pair = JSON.parse(key);
    if (Array.isArray(pair) && pair.length === 2 && pair.every(v => typeof v === "string")) return [pair[0], pair[1]];
  } catch { /* Unresolved keys must never match another member. */ }
  return ["", key];
}

export const bridgeGrant = (source: string, peer: BridgePeer) =>
  JSON.stringify([source, peer.id, peer.liaison, peer.name.toLowerCase()]);

// Session ids survive the phone's "local" -> paired Mac key remapping. A new recipient,
// renamed group or replacement coordinator needs fresh permission to see the summary.
export function shareGrant(coordinator: BridgePeer, project: BridgePeer) {
  return JSON.stringify([coordinator, project].map(p => [p.id, p.name, splitKey(p.liaison)[1]]));
}

// No public name is needed for meetings. Only an appointed current member
// can receive them. Never add nameless contacts to ordinary send routes.
export type ContactInfo = { title?: string | null; spaceName?: string; machine?: string };
export function councilName(group: TiedGroup, info?: ContactInfo) {
  const name = (group.external?.name || group.tags?.[0] || info?.title || "Tied").replace(/[\x00-\x1f\x7f-\x9f]/g, " ").trim();
  return Array.from(name || "Tied").slice(0, 100).join("");
}
export function councilPeer(group: TiedGroup, info?: ContactInfo): BridgePeer | undefined {
  const member = group.external?.liaison && group.members.find(m => m.key === group.external?.liaison);
  if (!member) return;
  return { id: group.id, name: councilName(group, info), liaison: member.key,
    role: member.role || "Liaison", description: group.external?.description || "" };
}

/** Single source of truth for org edges, discovery and Mac delivery. Discovery never creates a send route. */
export function topology(groups: TiedGroup[], spaceOf: (group: TiedGroup) => string | undefined,
  info?: (group: TiedGroup) => ContactInfo) {
  const byId = new Map(groups.map(g => [g.id, g]));
  const names = new Map<string, number>();
  for (const group of groups) {
    const name = group.external?.name.toLowerCase();
    if (name) names.set(name, (names.get(name) ?? 0) + 1);
  }
  const unique = (g: TiedGroup) => !!g.external && validBridgeName(g.external.name) && names.get(g.external.name.toLowerCase()) === 1;
  const peers = new Map<string, BridgePeer>();
  for (const g of groups) {
    const peer = unique(g) && bridgePeer(g);
    if (peer) peers.set(g.id, peer);
  }
  const contacts = new Map<string, BridgePeer>();
  for (const group of groups) {
    const contact = councilPeer(group, info?.(group));
    if (contact) contacts.set(group.id, contact);
  }
  const sources = groups.filter(g => g.council?.scope);
  // Fail closed on overlapping workspace updates until one coordinator is selected.
  const coordinatorGroup = sources.length === 1 ? sources[0] : undefined;
  const coordinator = coordinatorGroup && contacts.get(coordinatorGroup.id);
  const missing = new Map<string,string>();
  const scope = sources[0]?.council?.scope;
  const projects = new Map<string, BridgePeer>();
  if (coordinator && scope) {
    const selected = new Set(scope.ids);
    for (const [id, group] of byId) {
      if (id === coordinator.id) continue;
      const peer = contacts.get(id);
      if (scope.mode === "all" && !scope.ids.length || scope.mode === "trusted" && group.council?.trusted ||
        scope.mode === "spaces" && selected.has(spaceOf(group) ?? "") || scope.mode === "groups" && selected.has(id)) {
        if (peer) projects.set(id, peer);
        else missing.set(id,councilName(group,info?.(group)));
      }
    }
  }
  const routes = new Map<string, BridgePeer[]>();
  for (const group of groups) {
    if (!unique(group)) continue;
    const targets = new Set(group.external!.targets.slice(0, 32));
    targets.delete(group.id);
    routes.set(group.id, [...targets].flatMap(id => peers.get(id) ?? []));
  }
  return { byId, peers, coordinatorGroup, coordinator, contacts, projects, missing, routes };
}

export type Topology = ReturnType<typeof topology>;
export function councilDirectory(net: Topology, id: string, activity: (peer: BridgePeer) => string) {
  const { coordinator, projects, byId } = net;
  if (!coordinator) return [];
  const visible = id === coordinator.id ? [...projects.values()] : projects.has(id) ? [coordinator] : [];
  const counts = new Map<string,number>();
  for (const p of visible) counts.set(p.name.toLowerCase(), (counts.get(p.name.toLowerCase()) ?? 0) + 1);
  if (id === coordinator.id) for (const name of net.missing.values()) counts.set(name.toLowerCase(), (counts.get(name.toLowerCase()) ?? 0) + 1);
  return visible.map(peer => {
    const shared = byId.get(peer.id)?.council?.share;
    const summary = id === coordinator.id && shared?.grant === shareGrant(coordinator, peer)
      ? { text: shared.text, updatedAt: shared.updatedAt } : undefined;
    return { name: peer.name, ...(counts.get(peer.name.toLowerCase())! > 1 && { group: peer.id }), description: peer.description, role: peer.role, activity: activity(peer), summary };
  });
}

/** Store a single coordinator and drop stale grants in the same workspace edit. */
export function saveCouncilGroup(groups: TiedGroup[], edited: TiedGroup, spaceOf: (group: TiedGroup) => string | undefined, info?: (group: TiedGroup) => ContactInfo) {
  const next = groups.flatMap(g => {
    if (g.id === edited.id) return edited.members.length >= 2 ? [edited] : [];
    return [edited.council?.scope && g.council?.scope ? { ...g, council: { ...g.council, scope: undefined } } : g];
  });
  const net = topology(next, spaceOf, info);
  return next.map(g => {
    const peer = net.projects.get(g.id);
    if (!g.council?.share || (net.coordinator && peer && g.council.share.grant === shareGrant(net.coordinator, peer))) return g;
    return { ...g, council: { ...g.council, share: undefined } };
  });
}

// Scope edits never grant ordinary sends. A space rule cannot express a single
// exception. Its confirmation lists the conversion to a per-group scope.
export function addMeetingContact(groups: TiedGroup[], host: string, target: string,
  spaceOf: (group: TiedGroup) => string | undefined) {
  const net = topology(groups, spaceOf);
  const group = net.coordinatorGroup, peer = net.byId.get(target);
  const scope = group?.council?.scope;
  if (!group || !scope || !peer || !net.coordinator || host !== group.id || host === target ||
    !net.contacts.has(target) || net.projects.has(target) || scope.mode === "all") return;
  if (scope.mode === "trusted") return { ...peer, council: { ...peer.council, trusted: true } };
  const current = scope.mode === "groups" ? scope.ids : [...net.projects.keys(), ...net.missing.keys()];
  if (current.length >= 256) return;
  return { ...group, council: { ...group.council, scope: { mode: "groups" as const, ids: [...current, target] } } };
}

