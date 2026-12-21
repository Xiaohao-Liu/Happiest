import type { FleetMachine, SessionStats } from "./remote-details";
import { endpointId, machineAddress, machineName, type Endpoint, type Profile, type Session, type SessionListing } from "./machines";

export function gatewayChain(target: Endpoint, profiles: Profile[]): Profile[] {
  const seen = new Set([endpointId(target)]), chain: Profile[] = [];
  let id = target.gatewayId;
  while (id) {
    if (seen.has(id) || chain.length >= 8) throw Error("机器组代理形成循环或超过 8 层。");
    seen.add(id);
    const parent = profiles.find((machine) => endpointId(machine) === id);
    if (!parent || parent.local || parent.syncMac) throw Error("代理机器不可用，请先连接机器组入口。");
    chain.push(parent); id = parent.gatewayId;
  }
  return chain.reverse();
}

function sshDestination(target: Endpoint) {
  const address = target.host.trim();
  const host = address.includes(":") && !address.startsWith("[") ? "[" + address + "]" : address;
  return target.username.trim() + "@" + host;
}

export function registeredHosts(profiles: Profile[], source: string) {
  const used = new Set<string>();
  const gatewayIds = new Set(profiles.flatMap(({ gatewayId }) => gatewayId ? [gatewayId] : []));
  let sourceHost: string | undefined;
  try { sourceHost = JSON.parse(source)[0]; } catch { /* Local Mac has no remote host. */ }
  return profiles.flatMap((p, i) => {
    if (p.veryHappy || p.local || p.syncMac || p.host.trim().toLowerCase() === sourceHost || endpointId(p) === source) return [];
    let chain: Profile[];
    try { chain = gatewayChain(p, profiles); } catch { return []; }
    const root = chain[0] ?? (p.machineGroup?.trim() || gatewayIds.has(endpointId(p)) ? p : undefined);
    const lastLocalHop = chain.findLastIndex((hop) => endpointId(hop) === source);
    const jump = chain.slice(lastLocalHop + 1).map((hop) => sshDestination(hop) + ":" + Number(hop.port)).join(",") || null;
    if (jump && (jump.length > 255 || jump.split(",").length > 8)) return [];
    let name = (p.name || p.host).replace(/[^A-Za-z0-9._-]/g, "-").replace(/^[^A-Za-z0-9]+/, "").slice(0, 32) || "machine";
    const label = name;
    for (let suffix = i + 1; used.has(name); suffix++) name = label + "-" + suffix;
    used.add(name);
    return [{ name, destination: sshDestination(p), port: Number(p.port), jump, group: root ? root.machineGroup || machineName(root) : "",
      groupId: root ? endpointId(root) : "", host: p.host.trim() }];
  });
}

export function agentMachine(target: Endpoint) {
  return !target.gatewayId;
}

export function fleetMachines(profiles: Profile[], listings: Record<string, SessionListing>, unreachable: ReadonlySet<string>,
  checks: Record<string, FleetMachine["state"]>, installing: ReadonlyMap<string, unknown>, issues: Record<string, string[]>, tailnetOffline?: (machine: Profile) => boolean): FleetMachine[] {
  return profiles.filter(agentMachine).map((machine) => {
    const id = endpointId(machine);
    const listing = listings[id];
    const live = listing?.sessions.filter((session) => !session.exited) ?? [];
    return {
      id, name: machineName(machine), address: machineAddress(machine),
      state: tailnetOffline?.(machine) ? "tailscaleOffline" : listing && !unreachable.has(id) ? "online" : checks[id] ?? (unreachable.has(id) ? "unreachable" : "offline"),
      agents: listing?.agents, installing: installing.has(id), issues: issues[id] ?? [], pairedMac: machine.syncMac,
      active: live.filter(({ activitySource, activity }) => activitySource === "cli" &&
        (activity === "running" || activity === "background")).length,
      waiting: live.filter(({ activitySource, activity }) => activitySource === "cli" && activity === "waiting").length,
      sessions: live.length,
    };
  });
}

export function machineSessionStats(machineId: string, sessions: (Session & { machineId: string })[], current: boolean): SessionStats {
  const stats: SessionStats = { running: 0, background: 0, waiting: 0, idle: 0, exited: 0, unknown: 0, current };
  for (const session of sessions) {
    if (session.machineId !== machineId) continue;
    if (session.exited) stats.exited += 1;
    else if (!stats.current || session.activitySource !== "cli" || !session.activity || session.activity === "unknown") stats.unknown += 1;
    else stats[session.activity] += 1;
  }
  return stats;
}
