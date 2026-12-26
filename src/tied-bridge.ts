import { useEffect, useRef, useState } from "react";
import { tiedProgress } from "./agent-completions";
import { endpointId, type Profile, type Session, type SessionListing } from "./machines";
import { uiText } from "./ui-language";
import { invoke } from "./native";
import { tiedExchange, type TiedBridgeOperation, type TiedMessage } from "./tied-exchange";
import { validBridgeName, type TiedGroup } from "./tied-sessions";

export type BridgeCounts = { sent: number; completed: number; received: number };
type Snapshot = { pending: Record<string, TiedMessage[]>; counts: Record<string, BridgeCounts> };
const empty: Snapshot = { pending: {}, counts: {} };
type Assignments = Record<string, { session: { id: string; machineId: string } }>;
type History = { id: string; to: string; grant: string; chain: string[]; header: string; deliveredAt: number;
  previousToken?: string; backgroundAtDelivery?: boolean; sawBusy?: boolean; completed?: boolean; notified?: boolean };
type Reply = { pending: Array<TiedMessage & { to: string; grant: string; chain: string[] }>; history: History[]; received: number };
export type BridgePeer = { id: string; name: string; description: string; liaison: string; role: string };

export function bridgePeer(group: TiedGroup): BridgePeer | undefined {
  const data = group.external;
  const member = group.members.find(({ key }) => key === data?.liaison);
  if (data && validBridgeName(data.name) && member) {
    return { id: group.id, name: data.name, description: data.description, liaison: member.key, role: member.role || "Liaison" };
  }
}

function coarse(session?: Session) {
  if (!session || session.exited || session.activitySource !== "cli") return "offline";
  if (session.activity === "running" || session.activity === "waiting") return session.activity;
  return session.activity === "idle" || session.activity === "background" ? "idle" : "offline";
}

export function useTiedBridge({ groups, assignments, connected, profiles, listings, relay, phone, enabled, lookupKey, macOffline }: {
  groups: TiedGroup[]; assignments: Assignments; connected: Profile[]; profiles: Profile[];
  listings: Record<string, SessionListing>; relay: boolean; phone: boolean; enabled: boolean; lookupKey: (key: string) => string; macOffline: boolean;
}) {
  const [snapshot, setSnapshot] = useState<Snapshot>(empty);
  const latest = useRef({ groups, assignments, connected, profiles, listings, snapshot });
  latest.current = { groups, assignments, connected, profiles, listings, snapshot };
  const revision = useRef(0);
  const bridgeConfig = JSON.stringify(groups.map(({ id, members, external }) => [id, members, external]));
  const ready = connected.map(endpointId).sort().join("\n");
  useEffect(() => {
    if (!enabled) { setSnapshot(empty); return; }
    if (macOffline) return;
    let live = true;
    let busy = false;
    async function refresh() {
      if (!live || busy) return;
      busy = true;
      const before = revision.current;
      try {
        const ownsRelay = relay && await invoke<boolean>("tied_claim_bridge_relay");
        const current = await (ownsRelay ? reconcile(latest.current)
          : phone ? invoke<Snapshot | null>("lan_phone_call", { request: { op: "read_tied_bridges" } })
            : invoke<Snapshot | null>("tied_read_bridges"));
        if (live && revision.current === before) {
          const next = current?.pending && current.counts ? current : empty;
          setSnapshot((previous) => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
          if (ownsRelay) await invoke("tied_publish_bridges", { snapshot: next });
        }
      } catch { /* Keep the last inbox available when a machine is offline. */ }
      finally { busy = false; }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 8_000);
    return () => { live = false; clearInterval(timer); };
  }, [relay, phone, enabled, bridgeConfig, macOffline, ready]);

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
    const { groups } = latest.current;
    const source = groups.find(item => item.id === group);
    const target = groups.find(item => item.id === route.targetGroup);
    return !!source?.external?.targets.includes(route.targetGroup) &&
      !!target && bridgePeer(target)?.liaison === route.targetKey;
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
    const destination = groups.find(({ id }) => id === bridge.targetGroup);
    const targetKey = lookupKey(bridge.targetKey);
    return destination && group.external?.targets.includes(destination.id) && bridgePeer(destination)?.liaison === targetKey
      ? [{ ...request, bridge: { ...bridge, targetKey, blocked: macOffline || bridge.blocked, macOffline } }] : [];
  });
  return { pending, counts: snapshot.counts, replace, action, relayFiles, sameRoute };
}

async function reconcile({ groups, assignments, connected, listings, snapshot }: {
  groups: TiedGroup[]; assignments: Assignments; connected: Profile[]; listings: Record<string, SessionListing>; snapshot: Snapshot;
}): Promise<Snapshot> {
  const eligible = groups.filter(({ external }) => external);
  if (!eligible.length) return empty;
  const peers = new Map(eligible.flatMap((group) => {
    const peer = bridgePeer(group);
    return peer ? [[group.id, peer] as const] : [];
  }));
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
  await Promise.allSettled(eligible.map(async (group) => {
    output.pending[group.id] = (snapshot.pending[group.id] ?? []).flatMap((request) => {
      const peer = request.bridge && peers.get(request.bridge.targetGroup);
      return peer && group.external?.targets.includes(peer.id) && peer.liaison === request.bridge?.targetKey && request.bridge
        ? [{ ...request, bridge: { ...request.bridge, blocked: true } }] : [];
    });
    if (snapshot.counts[group.id]) output.counts[group.id] = snapshot.counts[group.id];
    const source = locate(group);
    if (!source) return;
    const self = group.external!;
    const links = new Map(self.targets.flatMap((id) => {
      const peer = peers.get(id);
      const destination = groups.find((item) => item.id === id);
      if (!peer || !destination || id === group.id) return [];
      const grant = JSON.stringify([group.id, peer.id, peer.liaison, peer.name.toLowerCase()]);
      const recipient = sample(peer.liaison);
      return [[peer.name.toLowerCase(), { peer, destination, grant, recipient, online: locate(destination) }] as const];
    }));
    const perform = <T,>(operation: TiedBridgeOperation, payload: object) =>
      tiedExchange<T>(source.machine, source.machineId, group.id, operation, payload);
    const reply = await perform<Reply>("bridge_sync", {
      name: self.name, liaison: peers.has(group.id) ? assignments[self.liaison]?.session.id : null,
      targets: Object.fromEntries([...links].map(([address, item]) => [address, {
        name: item.peer.name, description: item.peer.description, role: item.peer.role, grant: item.grant,
        activity: item.online ? coarse(item.recipient) : "offline",
      }])),
    });
    output.pending[group.id] = reply.pending.flatMap((request) => {
      const link = links.get(request.to);
      const target = link && assignments[link.peer.liaison]?.session;
      if (!link || link.grant !== request.grant || !target) return [];
      const { id, sender, text, createdAt, receipt, delivery, chain } = request;
      return [{ id, sender, text, createdAt, receipt, delivery, target: target.id,
        bridge: { sourceGroup: group.id, targetGroup: link.peer.id, targetKey: link.peer.liaison, chain,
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
  // Limit a single phone snapshot while preserving the oldest requests.
  let bytes = 0;
  for (const { group, request } of Object.entries(output.pending).flatMap(([group, items]) =>
    items.map((request) => ({ group, request }))).sort((a, b) => a.request.createdAt - b.request.createdAt)) {
    bytes += new TextEncoder().encode(JSON.stringify(request)).length + 300;
    if (bytes > 150_000) output.pending[group] = output.pending[group].filter(({ id }) => id !== request.id);
  }
  return output;
}
