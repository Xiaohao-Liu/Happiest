import { randomUUID } from "node:crypto";
import { readTiedGroups, type TiedGroup } from "../src/tied-sessions";
import { readTiedInbox, type TiedInbox, type TiedMessage, type TiedObservation } from "../src/tied-exchange";
import { tiedRegistration } from "../src/tied-registration";
import { wakeCandidates, belowQuotaFloor, wakeBackoff, type WakeOutcome } from "../src/tied-room";
import { autoCandidates } from "../src/tied-auto";
import { reconcile } from "../src/tied-bridge";
import { topology } from "../src/council";
import { readyRecipient } from "../src/tied-delivery";
import { refreshSpaceQuota, spaceQuota } from "../src/agent-usage";
import type { CoordinatorContext, CoordinatorRuntime } from "../src/coordinator";
import { todosLocalDate, type TodosItem } from "../src/todos-data";
import { sessionKey, endpointId, type SessionListing } from "../src/machines";
import type { SessionRecord } from "../src/session-pins";
import type { Spaces } from "../src/spaces";
import type { Host } from "./host";
import type { Args } from "./engine";
import { SchedulerContext, schedulerContext } from "./context";
import { Experiments } from "./experiments";
import { Checks } from "./checks";
import { check } from "./storage";
type Snapshot = Awaited<ReturnType<typeof reconcile>>;
export type Project = Omit<Spaces<SessionRecord>, "active">;
export type Tick = { groups: TiedGroup[]; assignments: Project["assignments"]; listings: Record<string, SessionListing>;
  inboxes: Record<string, TiedInbox>; active: () => boolean };

export class Scheduler {
  bridges: Snapshot = { pending: {}, counts: {} };
  private readonly context: SchedulerContext;
  private stopped = true;
  private running = false;
  private timer?: NodeJS.Timeout;
  private soon?: NodeJS.Timeout;
  private todosTimer?: NodeJS.Timeout;
  private todosWorking = false;
  private todoItems: TodosItem[] = [];
  private attempts = new Map<string, number>();
  private backoff = new Map<string, number>();
  private lastTick = 0;
  private lastError = 0;
  private signature = "";
  private issued = 0;
  readonly checks: Checks;
  private readonly experiments: Experiments;
  constructor(private host: Host) {
    this.context = new SchedulerContext(host.engine);
    this.checks = new Checks(host);
    this.experiments = new Experiments(host,this.context);
  }
  get busy() { return this.running || this.todosWorking || this.experiments.running || this.checks.busy; }
  status() { return { lastTick: this.lastTick, lastError: this.lastError, running: !this.stopped, paused: this.stopped }; }
  start() {
    this.stopped = false;
    this.timer = setInterval(() => this.tick(), 8000);
    this.todosTimer = setInterval(() => this.todos(), 10000);
    this.kick();
    void this.todos();
  }
  kick() {
    if (this.stopped) return;
    clearTimeout(this.soon);
    this.soon = setTimeout(() => this.tick(), 400);
  }
  stop() {
    this.stopped = true;
    clearInterval(this.timer);
    clearInterval(this.todosTimer);
    clearTimeout(this.soon);
  }
  private async todos() {
    if (this.stopped || this.todosWorking) return;
    this.todosWorking = true;
    try {
      const settings = this.host.data.get<Args>("todos.settings", {});
      if (!settings.enabled || !settings.writer) return;
      const [machineId, sessionId] = JSON.parse(settings.writer);
      const now = new Date();
      const today = todosLocalDate(now);
      const when = [now.getHours(), now.getMinutes()].map(n => String(n).padStart(2, "0")).join(":");
      const key = "scheduled:" + settings.writer;
      if (settings.scheduled && settings.time === when && this.context.getItem(key) !== today) {
        const listing = await this.host.list(machineId);
        const target = listing.sessions.find(s => s.id === sessionId);
        if (target && !target.exited && target.activitySource === "cli" && ["idle","background"].includes(target.activity ?? "")
          && this.host.data.get<Args>("todos.settings", {}).writer === settings.writer && !this.stopped) {
          // Persist the claim before requesting a write. A crash or lost reply never re-submits it.
          if (!this.host.terminals.stageAvailable(settings.writer, "host")) return;
          this.context.setItem(key, today);
          await this.host.requestTodos("host", machineId, { kind: "requestUpdate", today, sessionId }, () => !this.stopped);
        }
      }
      if (this.readSpaces()?.ties.some(g => g.council)) {
        const board = await this.host.engine.call("todos_read", { machineId });
        this.todoItems = board.content?.items ?? [];
      }
    } catch { this.lastError = Date.now(); } finally { this.todosWorking = false; }
  }
  private readSpaces() {
    const raw = this.host.data.snapshot.values["happiest.spaces"];
    if (!raw) return;
    const state: Project = JSON.parse(raw);
    state.ties = readTiedGroups(state.ties);
    return state;
  }
  private tick() {
    if (this.stopped || this.running) return;
    this.running = true;
    void this.experiments.sweep().catch(() => { this.lastError = Date.now(); });
    void schedulerContext.run(this.context, async () => {
      try { await this.run(); this.lastTick = Date.now(); }
      catch { this.lastError = Date.now(); }
      finally { this.running = false; }
    });
  }
  private async run() {
    const state = this.readSpaces();
    if (!state?.ties.length) { this.bridges = { counts: {}, pending: {} }; return; }
    const { ties: groups, assignments } = state;
    const fingerprint = this.host.data.snapshot.values["happiest.spaces"];
    const active = () => !this.stopped && this.host.data.snapshot.values["happiest.spaces"] === fingerprint;
    const connected = this.host.machines;
    const machines = new Map(connected.map(p => [endpointId(p), p]));
    const listings: Record<string, SessionListing> = {};
    const inboxes: Record<string, TiedInbox> = {};
    const tick: Tick = { groups, assignments, listings, inboxes, active };
    const refresh = async (mid: string) => listings[mid] = await this.host.list(mid);
    const ids = new Set(groups.flatMap(g => g.members.map(m => assignments[m.key]?.session.machineId)).filter(id => machines.has(id)));
    await Promise.allSettled([...ids].map(refresh));
    const refreshInboxes = async () => {
      const reads = await Promise.allSettled(groups.map(async g => {
        const mid = assignments[g.members[0].key]?.session.machineId;
        const profile = machines.get(mid);
        const registration = tiedRegistration(g, assignments);
        check(active() && profile && registration, "目标机器离线。");
        const observed: Record<string, TiedObservation> = {};
        if (listings[mid]) for (const id of Object.keys(registration.members)) {
          const session = listings[mid].sessions.find(s => s.id === id);
          if (!session || session.exited) observed[id] = ["offline"];
          else if (session.activitySource === "cli" && session.activity && session.activity !== "unknown")
            observed[id] = [session.activity, session.completionToken];
        }
        const page = await readTiedInbox(profile, mid, g.id, registration, false, observed);
        inboxes[g.id] = { ...page, syncedAt: Math.floor(Date.now() / 1000) };
      }));
      return reads.filter(row => row.status === "rejected").length;
    };
    await refreshInboxes();
    if (!active()) return;
    const updateGroup = (group: TiedGroup, members?: SessionRecord[], space?: string) => {
      check(active(), "组已变更。");
      const next = structuredClone(state);
      const at = next.updatedAt = Math.max(Date.now(), state.updatedAt + 1);
      if (!members) {
        next.ties = next.ties.filter(t => t.id !== group.id);
        next.tieRemovals = { ...next.tieRemovals, [group.id]: at };
      } else if (space && !next.ties.some(t => t.id === group.id)) {
        next.ties.push(group);
        next.tieEdits = { ...next.tieEdits, [group.id]: at };
        for (const s of members) next.assignments[sessionKey(s)] = { space, session: s };
      }
      this.host.data.save({ ...this.host.data.snapshot.values, "happiest.spaces": JSON.stringify(next) });
    };
    const coord: CoordinatorRuntime = {
      read: id => inboxes[id], todos: () => this.todoItems, refresh, inboxes: refreshInboxes,
      info: group => {
        const first = assignments[group.members[0].key];
        return { title: first?.session.title, machine: machines.get(first?.session.machineId)?.host,
          spaceName: state.items.find(item => item.id === first?.space)?.name };
      },
      remove: group => updateGroup(group), adopt: (g, sessions, space) => updateGroup(g, sessions, space),
    };
    const latest = (): CoordinatorContext => ({ groups, assignments, connected, listings, inboxes, coord });
    const signature = JSON.stringify([groups, [...machines.keys()]]);
    if (signature !== this.signature) { this.issued = Math.max(Date.now(), this.issued + 1); this.signature = signature; }
    this.bridges = await reconcile({ ...latest(), snapshot: this.bridges }, this.issued, active, latest);
    if (!active()) return;
    void this.checks.due(state, tick).catch(() => { this.lastError = Date.now(); });
    await this.auto(tick);
    for (const group of groups) {
      if (!active()) break;
      if (inboxes[group.id]?.room?.state === "open" && !inboxes[group.id].readFailed) {
        await this.wake(tick, group).catch(() => { this.lastError = Date.now(); });
      }
    }
  }
  private call(tick: Tick, group: TiedGroup, operation: string, payload: object) {
    const machineId = tick.assignments[group.members[0].key].session.machineId;
    return this.host.engine.call("tied_exchange", { machineId, group: group.id, operation, payload });
  }
  private async auto(tick: Tick) {
    const { groups, assignments, inboxes, listings, active } = tick;
    const routes = topology(groups, g => assignments[g.members[0].key]?.space).routes;
    const requests = (group: TiedGroup) => {
      if (!inboxes[group.id] || inboxes[group.id].readFailed) return [];
      const ids = new Map(group.members.map(({ key }) => [assignments[key]?.session.id, key]));
      const own = inboxes[group.id].messages.filter(m => ids.has(m.sender) && ids.has(m.target) &&
        (!group.routes || group.routes.some(r => r.from === ids.get(m.sender) && r.to === ids.get(m.target))));
      const external = (this.bridges.pending[group.id] ?? []).filter(m => routes.get(group.id)?.some(p =>
        p.id === m.bridge?.targetGroup && p.liaison === m.bridge.targetKey && p.name === (m.bridge.targetName ?? m.bridge.chain.at(-1))));
      return [...own, ...external];
    };
    for (const { group, message } of autoCandidates(groups, requests, inboxes)) {
      if (!active()) return;
      const { id, target, sender, text, bridge } = message;
      const key = bridge?.targetKey ?? group.members.find(m => assignments[m.key]?.session.id === target)?.key;
      const assignment = key && assignments[key];
      if (!assignment || assignment.archive || this.host.reviewing(id) || assignment.session.id !== target) continue;
      const { machineId, createdAt, agent, agentSessionId } = assignment.session;
      if (sessionKey(assignment.session) !== key) continue;
      const recipient = listings[machineId]?.sessions.find(item => item.id === target);
      if (!recipient || recipient.activity !== "idle" || recipient.activitySource !== "cli" || recipient.exited
        || (createdAt != null && recipient.createdAt !== createdAt) || recipient.agent !== agent
        || (agentSessionId && recipient.agentSessionId !== agentSessionId)) continue;
      const receipt = randomUUID();
      const decision = (operation: string, extra = {}) => this.call(tick, group, (bridge ? "bridge_" : "") + operation, { id, receipt, ...extra });
      const allowed = () => active() && !this.host.reviewing(id);
      try {
        const latest = readyRecipient(recipient, false, await this.host.list(machineId));
        if (latest.activity !== "idle" || latest.agent !== agent || !allowed()) continue;
        const reply = await decision("ack", { target, sender, text });
        if (!reply.delivery || !allowed()) { await decision("release"); continue; }
        const result = await this.host.terminals.stage("host", "host", receipt, { machineId, sessionId: target, agent, createdAt: latest.createdAt, agentSessionId: latest.agentSessionId, text: reply.delivery }, undefined, allowed);
        if (!result) { await decision("release"); continue; }
        await decision("finish", { token: latest.completionToken, background: false });
        if (bridge) {
          const destination = groups.find(g => g.id === bridge.targetGroup);
          if (destination) await this.call(tick, destination, "bridge_receive", { id, liaison: target, chain: bridge.chain });
        }
        break;
      } catch {
        // A claimed message stays with its receipt on an ambiguous result.
        this.lastError = Date.now();
      }
    }
  }
  private async wake(tick: Tick, group: TiedGroup) {
    const room = tick.inboxes[group.id].room!;
    const call = (operation: string, payload = {}) => this.call(tick, group, operation, payload);
    const queue = await call("room_queue");
    if (queue?.state !== "open" || !queue.members || !tick.active()) return;
    const sessions = new Map(group.members.flatMap(({ key }) => {
      const { id, machineId } = tick.assignments[key].session;
      const live = tick.listings[machineId]?.sessions.find(s => s.id === id);
      return live ? [[id, live] as const] : [];
    }));
    for (const member of wakeCandidates(queue.members, sessions, this.backoff, Date.now())) {
      if (!tick.active()) return;
      const key = group.members.find(m => tick.assignments[m.key]?.session.id === member)?.key;
      const listed = sessions.get(member);
      if (!key || !listed || tick.assignments[key].archive || !this.host.terminals.stageAvailable(key, "host")) continue;
      const expected = tick.assignments[key].session;
      const { machineId } = expected;
      if (sessionKey(expected) !== key || listed.agent !== expected.agent ||
          (expected.createdAt != null && listed.createdAt !== expected.createdAt)) continue;
      if (expected.agentSessionId && expected.agentSessionId !== listed.agentSessionId) continue;
      const retry = (outcome: WakeOutcome | "quota" | "error") => {
        const n = this.attempts.get(member) ?? 0;
        this.attempts.set(member, n + 1);
        this.backoff.set(member, Date.now() + wakeBackoff(outcome, n));
      };
      const agent = listed.agent;
      if (room.budget.quotaFloor > 0) await refreshSpaceQuota(machineId, false, [agent], false, tick.active).catch(() => {});
      if (!tick.active()) return;
      const begin = await call("room_wake_begin", { member });
      const receipt = begin?.receipt;
      if (!receipt || !begin.packet) continue;
      const release = (reason: string) => call("room_wake_release", { member, receipt, reason });
      if (belowQuotaFloor(spaceQuota(machineId, false, agent).fiveHour?.usedPercent, room.budget.quotaFloor)) {
        await release("quota"); retry("quota"); continue;
      }
      const live = (await this.host.list(machineId)).sessions.find(s => s.id === member);
      if (!tick.active() || !this.host.terminals.stageAvailable(key, "host") || !live || live.exited
        || live.agent !== listed.agent || live.createdAt !== listed.createdAt || live.agentSessionId !== listed.agentSessionId
        || live.activity !== "idle" || live.activitySource !== "cli") {
        await release("busy"); return;
      }
      let outcome: WakeOutcome;
      // Reserve through the native result. During that await another device
      // must not take control or insert a second draft into this same pane.
      try {
        outcome = await this.host.terminals.reserve(key, "host", () =>
          this.host.engine.call<WakeOutcome>("tied_room_wake", { machineId, sessionId: member, text: begin.packet }));
      } catch { await call("room_wake_finish", { member, receipt, outcome: "uncertain" }); retry("error"); continue; }
      if (outcome === "submitted" || outcome === "filled") {
        this.attempts.delete(member);
        this.backoff.delete(member);
        await call("room_wake_finish", { member, receipt, outcome, token: listed.completionToken ?? null });
      } else { await release(outcome); retry(outcome); }
    }
  }
}
