import { workspaceStorage as localStorage } from "./workspace-storage";
import { coordinate, coordinationPacket, coordinatorSnapshot, publishCoordinator, refreshRound, type CoordReply, type CoordinatorRuntime } from "./coordinator";
import { meetingGrants, permittedPacket, type CouncilPacket } from "./council-meetings";
import type { TiedInbox } from "./tied-exchange";
import { useEffect, useMemo, useRef, useState } from "react";
import { tiedProgress } from "./agent-completions";
import { endpointId, type Profile, type Session, type SessionListing } from "./machines";
import { uiText } from "./ui-language";
import { invoke } from "./native";
import { tiedExchange, type TiedBridgeOperation, type TiedMessage } from "./tied-exchange";
import type { TiedGroup } from "./tied-sessions";
import { bridgeGrant, councilDirectory, topology } from "./council";
export { bridgePeer, type BridgePeer } from "./council";

export type BridgeCounts = { sent: number; completed: number; received: number };
type Snapshot = { coordinator?: ReturnType<typeof coordinatorSnapshot>; pending: Record<string, TiedMessage[]>; counts: Record<string, BridgeCounts> };
const empty: Snapshot = { pending: {}, counts: {} };
type Assignments = Record<string, { space: string; session: { id: string; machineId: string; title?: string | null } }>;
type History = { id: string; to: string; grant: string; chain: string[]; header: string; deliveredAt: number;
  previousToken?: string; backgroundAtDelivery?: boolean; sawBusy?: boolean; completed?: boolean; notified?: boolean };
type Reply = { coord?:CoordReply; councilPackets?: CouncilPacket[]; pending: Array<TiedMessage & { to: string; grant: string; chain: string[] }>; history: History[]; received: number };
function coarse(session?: Session) {
  if (!session || session.exited || session.activitySource !== "cli") return "offline";
  if (session.activity === "running" || session.activity === "waiting") return session.activity;
  return session.activity === "idle" || session.activity === "background" ? "idle" : "offline";
}

export function useTiedBridge({ coord, groups, inboxes, assignments, connected, profiles, listings, relay, phone, enabled, lookupKey, macOffline }: {
  coord?:CoordinatorRuntime; groups: TiedGroup[]; inboxes: Record<string,TiedInbox>; assignments: Assignments; connected: Profile[]; profiles: Profile[];
  listings: Record<string, SessionListing>; relay: boolean; phone: boolean; enabled: boolean; lookupKey: (key: string) => string; macOffline: boolean;
}) {
  const [snapshot, setSnapshot] = useState<Snapshot>(empty);
  const latest = useRef({ groups, inboxes, assignments, connected, profiles, listings, snapshot, coord });
  latest.current = { groups, inboxes, assignments, connected, profiles, listings, snapshot, coord };
  const revision = useRef(0);
  const lastIssued = useRef(0);
  const bridgeConfig = JSON.stringify(groups.map(({ id, members, external, council, tags }) =>
    [id, members, external, council, assignments[members[0]?.key]?.space,
      !external?.name && (tags?.[0] || assignments[members[0]?.key]?.session.title)]));
  const net = useMemo(() => topology(groups, g => assignments[g.members[0]?.key]?.space), [bridgeConfig]);
  const rounds = net.coordinatorGroup && JSON.stringify([net.coordinatorGroup.id, ...net.projects.keys()].map(id => {
    const room = inboxes[id]?.room;
    return [id, !!inboxes[id], inboxes[id]?.readFailed, room?.id, room?.lead, room?.state, room?.deliverables];
  }));
  const ready = connected.map(endpointId).sort().join("\n");
  useEffect(() => {
    if (!enabled) { setSnapshot(empty); publishCoordinator({}); return; }
    if (macOffline) { publishCoordinator({}); return; }
    let live = true;
    let busy = false;
    let issuedAt = 0;
    async function refresh() {
      if (!live || busy) return;
      busy = true;
      const before = revision.current;
      try {
        const ownsRelay = relay && await invoke<boolean>("tied_claim_bridge_relay");
        if (!live) return;
        // Advance once per configuration or relay change, even when a grant is
        // revoked before its first sync lands. Stable polls reuse this stamp.
        if (!ownsRelay) issuedAt = 0;
        else if (!issuedAt) {
          issuedAt = Math.max(Date.now(), lastIssued.current + 1);
          lastIssued.current = issuedAt;
        }
        const current = await (ownsRelay ? reconcile(latest.current, issuedAt, () => live, () => ({ ...latest.current, coord: latest.current.coord! }))
          : phone ? invoke<Snapshot | null>("lan_phone_call", { request: { op: "read_tied_bridges" } })
            : invoke<Snapshot | null>("tied_read_bridges"));
        if (live && revision.current === before) {
          const next = current?.pending && current.counts ? current : empty;
          if (!ownsRelay) publishCoordinator(next.coordinator ?? {});
          setSnapshot((previous) => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
          if (ownsRelay) await invoke("tied_publish_bridges", { snapshot: next });
        }
      } catch { /* Keep the last inbox available when a machine is offline. */ }
      finally { busy = false; }
    }
    void refresh();
    const visible = () => { if (!document.hidden) void refresh(); };
    const timer = window.setInterval(visible, 8_000);
    document.addEventListener("visibilitychange",visible);
    return () => { live = false; clearInterval(timer); document.removeEventListener("visibilitychange",visible); };
  }, [relay, phone, enabled, bridgeConfig, macOffline, ready, rounds]);

  function replace(group: string, id: string, next?: TiedMessage) {
    revision.current += 1;
    setSnapshot((current) => ({ ...current, pending: { ...current.pending, [group]:
      (current.pending[group] ?? []).flatMap((it) => it.id !== id ? [it] : next ? [next] : []) } }));
  }

  async function action<T>(group: string, operation: TiedBridgeOperation, payload: object): Promise<T> {
    if (phone) return invoke<T>("lan_phone_call", { request: { op: "tied_bridge_action", args: { group, operation, payload } } });
    const owner = groups.find((entry) => entry.id === group);
    const id = owner && assignments[owner.members[0]?.key]?.session.machineId;
    const machine = id && profiles.find((profile) => endpointId(profile) === id);
    if (!id || !machine) throw new Error("The source machine is offline.");
    return tiedExchange<T>(machine, id, group, operation, payload);
  }
  function sameRoute(group: string, request: TiedMessage) {
    const route = request.bridge;
    if (!route) return true;
    const current = latest.current;
    const active = topology(current.groups, g => current.assignments[g.members[0]?.key]?.space);
    return active.routes.get(group)?.some(peer => peer.id === route.targetGroup && peer.liaison === route.targetKey &&
      peer.name === (route.targetName ?? route.chain.at(-1))) ?? false;
  }

  async function relayFiles(group: string, request: TiedMessage, paths: string[], receipt: string, delivery: string) {
    const route = request.bridge;
    if (!route?.relayKey || lookupKey(route.relayKey) !== route.targetKey || !sameRoute(group, request)) {
      throw new Error(uiText("中转目标已变更。", "Relay target changed."));
    }
    const result = await action<{ delivery: string }>(group, "bridge_relay", {
      id: request.id, receipt, sender: request.sender, paths, delivery, targetKey: route.relayKey, targetGroup: route.targetGroup,
    });
    if (!result?.delivery || typeof result.delivery !== "string" || result.delivery === delivery) {
      throw new Error(uiText("中转未确认。", "Relay unconfirmed."));
    }
    return result.delivery;
  }

  const pending = (group: TiedGroup) => (snapshot.pending[group.id] ?? []).flatMap((request) => {
    const bridge = request.bridge;
    if (!bridge) return [];
    const destination = net.routes.get(group.id)?.find(peer => peer.id === bridge.targetGroup);
    const targetKey = lookupKey(bridge.targetKey);
    return destination && destination.liaison === targetKey && destination.name === (bridge.targetName ?? bridge.chain.at(-1))
      ? [{ ...request, bridge: { ...bridge, targetKey, blocked: macOffline || bridge.blocked, macOffline } }] : [];
  });
  return { pending, counts: snapshot.counts, replace, action, relayFiles, sameRoute };
}

export async function reconcile({ coord, groups, inboxes, assignments, connected, listings, snapshot }: {
  coord?:CoordinatorRuntime; groups: TiedGroup[]; inboxes: Record<string,TiedInbox>; assignments: Assignments; connected: Profile[]; listings: Record<string, SessionListing>; snapshot: Snapshot;
}, issuedAt: number, active: () => boolean, latest?: () => import("./coordinator").CoordinatorContext): Promise<Snapshot> {
  const net = topology(groups, g => assignments[g.members[0]?.key]?.space,
    g => ({title: assignments[g.members[0]?.key]?.session.title}));
  const { peers } = net;
  const output: Snapshot = { pending: {}, counts: {} };
  const machines = new Map(connected.filter(({ syncMac }) => !syncMac).map((machine) => [endpointId(machine), machine]));
  const sample = (key: string) => {
    const target = assignments[key]?.session;
    return target && listings[target.machineId]?.sessions.find(({ id }) => id === target.id);
  };
  const locate = (group: TiedGroup) => {
    const machineId = assignments[group.members[0]?.key]?.session.machineId;
    const machine = machineId && machines.get(machineId);
    return machine && machineId ? { machine, machineId } : undefined;
  };
  const access = meetingGrants(net, inboxes, id => !!locate(net.byId.get(id)!));
  // Remember even in-flight grants across relay changes. Send an explicit
  // empty configuration after revocation, including to groups without bridges.
  const cleanupKey = "happiest.councilRecipients";
  const known = new Set<string>((localStorage.getItem(cleanupKey) || "").split(",").filter(Boolean));
  const eligible = groups.filter(g => g.external || access.has(g.id) || known.has(g.id) || net.coordinatorGroup?.id === g.id);
  const remember = () => {
    const next = [...known].join(",");
    if ((localStorage.getItem(cleanupKey) || "") !== next) localStorage.setItem(cleanupKey,next);
  };
  const host = net.coordinatorGroup;
  const ctx = coord && {groups,inboxes,assignments,connected,listings,coord,latest};
  if (ctx && (!host || inboxes[host.id]?.room?.state !== "open")) publishCoordinator({});
  if (host && ctx) {
    known.add(host.id);
    if (locate(host) && active()) refreshRound(ctx,host,active);
  }
  for (const id of access.keys()) known.add(id);
  remember();
  const packets = new Map<string,CouncilPacket[]>();
  await Promise.allSettled(eligible.map(async (group) => {
    output.pending[group.id] = (snapshot.pending[group.id] ?? []).flatMap((request) => {
      const peer = request.bridge && peers.get(request.bridge.targetGroup);
      return peer && net.routes.get(group.id)?.includes(peer) && peer.liaison === request.bridge?.targetKey && request.bridge && peer.name === (request.bridge.targetName ?? request.bridge.chain.at(-1))
        ? [{ ...request, bridge: { ...request.bridge, blocked: true } }] : [];
    });
    if (snapshot.counts[group.id]) output.counts[group.id] = snapshot.counts[group.id];
    const source = locate(group);
    if (!source) return;
    const self = group.external;
    const links = new Map((net.routes.get(group.id) ?? []).map(peer => {
      const destination = net.byId.get(peer.id)!;
      const grant = bridgeGrant(group.id, peer);
      const recipient = sample(peer.liaison);
      return [peer.name.toLowerCase(), { peer, destination, grant, recipient, online: locate(destination) }] as const;
    }));
    const perform = <T,>(operation: TiedBridgeOperation, payload: object) =>
      tiedExchange<T>(source.machine, source.machineId, group.id, operation, payload);
    const packet = ctx && host===group ? await coordinationPacket(ctx,group) : undefined;
    if (!active()) return;
    const reply = await perform<Reply>("bridge_sync", {
      coord: packet?.data ?? null,
      issuedAt, councilAccess: access.get(group.id),
      councilLiaison: self && net.contacts.has(group.id) ? assignments[self.liaison]?.session.id ?? null : null,
      councilCoordinator: net.coordinatorGroup?.id === group.id,
      councilMissing: net.coordinator?.id === group.id ? Object.fromEntries(net.missing) : undefined,
      council: councilDirectory(net, group.id, peer =>
        locate(net.byId.get(peer.id)!) ? coarse(sample(peer.liaison)) : "offline"),
      name: self?.name ?? "", liaison: self && peers.has(group.id) ? assignments[self.liaison]?.session.id : null,
      targets: Object.fromEntries([...links].map(([address, item]) => [address, {
        name: item.peer.name, description: item.peer.description, role: item.peer.role, grant: item.grant,
        activity: item.online ? coarse(item.recipient) : "offline",
      }])),
    });
    if (ctx && packet && reply.coord && active()) {
      packet.accept(reply.coord);
      await coordinate(ctx.latest?.() ?? ctx,group,reply.coord,(operation,args)=>tiedExchange(source.machine,source.machineId,group.id,operation,args),active);
    }
    if (!access.has(group.id) && host!==group && active()) known.delete(group.id);
    packets.set(group.id, reply.councilPackets ?? []);
    output.pending[group.id] = reply.pending.flatMap((request) => {
      const link = links.get(request.to);
      const target = link && assignments[link.peer.liaison]?.session;
      if (!link || link.grant !== request.grant || !target ||
          request.chain.at(-1) !== link.peer.name || request.chain.at(-2) !== self?.name) return [];
      const { id, sender, text, createdAt, receipt, delivery, chain } = request;
      return [{ id, sender, text, createdAt, receipt, delivery, target: target.id,
        bridge: { sourceGroup: group.id, targetName: link.peer.name, targetGroup: link.peer.id, targetKey: link.peer.liaison, chain,
          relayKey: source.machineId !== target.machineId ? link.peer.liaison : undefined,
          blocked: !link.online || !link.recipient || link.recipient.exited } }];
    });
    output.counts[group.id] = { sent: reply.history.length, completed: reply.history.filter(({ completed }) => completed).length, received: reply.received };
    await Promise.allSettled(reply.history.map(async (row) => {
      const link = links.get(row.to);
      if (!link?.online || link.grant !== row.grant) return;
      const target = link.recipient;
      let notified = false;
      if (!row.notified) {
        await tiedExchange(link.online.machine, link.online.machineId, link.peer.id, "bridge_receive",
          { id: row.id, liaison: assignments[link.peer.liaison]?.session.id, chain: row.chain });
        notified = true;
      }
      const progress = !row.completed && target ? tiedProgress({ ...row, source: row.header, sender: "", target: "" }, target) : undefined;
      if (notified || progress?.completed || progress?.sawBusy && !row.sawBusy) {
        await perform("bridge_progress", { id: row.id, notified, completed: progress?.completed, sawBusy: progress?.sawBusy });
      }
    }));
  }));
  if (active()) remember();
  // Both helpers check the same pair under their respective membership locks.
  // Replaying after a lost ack is safe. Only actions need an explicit retry.
  for (const [id, batch] of packets) {
    const source = locate(net.byId.get(id)!);
    if (!source) continue;
    for (const packet of batch) {
      if (!active() || !permittedPacket(access, id, packet)) continue;
      const dest = locate(net.byId.get(packet.to)!);
      let receipt;
      try {
        if (dest && packets.has(packet.to)) receipt = await tiedExchange(dest.machine, dest.machineId,
          packet.to, "council_import", packet);
      } catch { /* Unknown delivery. Never infer success. */ }
      if (!active() || (!receipt && packet.kind !== "action")) continue;
      await tiedExchange(source.machine, source.machineId, id, "council_ack",
        { packet, receipt, failed: !receipt }).catch(() => undefined);
    }
  }
  // Limit a single phone snapshot while preserving the oldest requests.
  let bytes = 0;
  for (const { group, request } of Object.entries(output.pending).flatMap(([group, items]) =>
    items.map((request) => ({ group, request }))).sort((a, b) => a.request.createdAt - b.request.createdAt)) {
    bytes += new TextEncoder().encode(JSON.stringify(request)).length + 300;
    if (bytes > 150_000) output.pending[group] = output.pending[group].filter(({ id }) => id !== request.id);
  }
  if (ctx && host) output.coordinator = coordinatorSnapshot();
  return output;
}
