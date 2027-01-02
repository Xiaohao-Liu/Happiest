import type { Host } from "./host";
import { afterCheck, type Check, type Result } from "../src/check-history";
import { checkKey, checkPrefix } from "../src/workspace-keys";
import { checkContext } from "../src/check-context";
import { collectOverview, type OverviewSession } from "../src/overview-data";
import { tiedApprovalQueue } from "../src/tied-queue";
import type { TiedGroup } from "../src/tied-sessions";
import type { Tick, Project } from "./scheduler";
import { check } from "./storage";
import type { Args } from "./engine";

/** Manual and unattended runs share one claim per reviewed script. */
export class Checks {
  private running = new Set<string>();
  get busy() { return this.running.size > 0; }
  constructor(private host: Host) {}
  async execute(id: string, at: number, context: Args, scheduled = false) {
    const key = checkPrefix + id;
    const original = this.host.data.snapshot.values[key];
    check(checkKey(key) && original && !this.running.has(id), "检查正在进行或已撤销。");
    const row: Check = JSON.parse(original);
    check(row.at === at && !row.requiresApproval, "请重新审阅并授权该脚本。");
    this.running.add(id);
    try {
      // Persist this occurrence before executing any user-supplied code.
      const claimed = JSON.stringify({ ...row, next: Date.now() + row.interval * 60_000 });
      if (scheduled) {
        if (!row.interval || row.next > Date.now()) return;
        await this.host.patch(key, original, claimed);
        if (!this.host.scheduler.status().running || this.host.data.snapshot.values[key] !== claimed) return;
      }
      let result: Result;
      try {
        const reply = await this.host.engine.call("autopilot_check", {source: row.source, context});
        result = { ...reply, at: Date.now() };
      } catch (error: any) {
        result = { status: "fail", summary: String(error?.message ?? error).slice(0,500), at: Date.now() };
      }
      const before = scheduled ? claimed : original;
      if (this.host.data.snapshot.values[key] === before) {
        await this.host.patch(key, before, JSON.stringify(afterCheck(row,result)));
      }
      return result;
    } finally { this.running.delete(id); }
  }
  async due(state: Project, tick: Tick) {
    const now = Date.now();
    const checks = Object.entries(this.host.data.snapshot.values).filter(([k]) => checkKey(k))
      .map(([,v]): Check => JSON.parse(v)).filter(c => !c.requiresApproval && c.interval && c.next <= now);
    if (!checks.length) return;
    const { groups:ties, inboxes, listings, assignments } = tick;
    const messages = (g: TiedGroup) => [...inboxes[g.id]?.messages ?? [], ...this.host.scheduler.bridges.pending[g.id] ?? []];
    const queue = tiedApprovalQueue(ties, messages, g => inboxes[g.id]?.memberRequests ?? []);
    const sessions = (): OverviewSession[] => ties.flatMap(g => g.members.flatMap(({key,role}) => {
      const row = assignments[key];
      if (!row || row.archive) return [];
      const {machineId,id} = row.session;
      const live = listings[machineId]?.sessions.find(s => s.id === id);
      const machine = this.host.profiles.find(p => JSON.stringify([p.host.trim().toLowerCase(),+p.port,p.username.trim()]) === machineId);
      return [{ ...row.session, ...live, key, role: role || undefined, space: row.space,
        title:live?.title || row.session.title || id, machine:machine?.name || machine?.host || machineId,
        offline:!live || live.exited || (row.session.createdAt != null && live.createdAt !== row.session.createdAt) }];
    }));
    const {groups} = collectOverview({spaces:state.items, ties, sessions, inboxes, queue},Math.floor(now / 1000));
    for (const row of checks) {
      if (!tick.active()) return;
      const group = groups.find(g => g.id === row.id);
      if (!group?.connected || inboxes[row.id].readFailed || !group.members.length || group.members.some(m => m.session.offline)
        || (row.condition === "idle" && group.running.length)
        || (row.condition === "attention" && !group.pending && !group.issues.length)) continue;
      await this.execute(row.id, row.at, checkContext(group), true);
    }
  }
}
