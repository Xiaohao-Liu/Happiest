import { endpointId } from "../src/machines";
import { collectMachine, merge, modelPlan, applyAnalysis } from "../src/experiments-runtime";
import type { Analysis, Experiment, Packet, Settings } from "../src/experiments-controller";
import type { Host } from "./host";
import type { SchedulerContext } from "./context";

const settings = "happiest.experiments.settings";
const records = "happiest.experiments.records";
const known = "happiest.experiments.machines";
const tenMinutes = 600_000;
const key = (item: Experiment) => JSON.stringify([item.machine,item.meta.id]);

export class Experiments {
  private configured = new Map<string, boolean>();
  private busy = false;
  get running() { return this.busy; }
  constructor(private host: Host, private context: SchedulerContext) {}
  private get current() { return this.host.data.get<Experiment[]>("experiments.records",[]); }
  private save(items: Experiment[]) {
    const next = items.sort((a,b) => b.meta.startedAt - a.meta.startedAt).slice(0,256).map(item => ({
      ...item, sample:item.sample && {...item.sample, lines:item.sample.lines?.slice(-60)},
    }));
    return this.host.patch(records, this.host.data.snapshot.values[records] ?? null, JSON.stringify(next));
  }
  async sweep() {
    if (this.busy) return;
    const original = this.host.data.snapshot.values[settings];
    if (!original) return;
    const config: Settings = JSON.parse(original);
    const active = () => this.host.scheduler.status().running && this.host.data.snapshot.values[settings] === original;
    const old = this.host.data.get<string[]>("experiments.machines",[]);
    const machines = this.host.machines.filter(p => !p.gatewayId).map(endpointId).filter(id => config.enabled || old.includes(id));
    if (!machines.length) return;
    this.busy = true;
    try {
      const registered = [...new Set([...old,...machines])];
      if (registered.length !== old.length) {
        await this.host.patch(known,this.host.data.snapshot.values[known] ?? null,JSON.stringify(registered));
      }
      const analyse: Experiment[] = [];
      for (const machineId of machines) {
        if (!active()) return;
        const action = <T>(action:string,payload:object = {}) => this.host.engine.call<T>("experiments_action",{machineId, action, payload});
        const last = "experiment:" + machineId;
        try {
          if (this.configured.get(machineId) !== config.enabled) {
            await action("configure",{enabled:config.enabled});
            if (!config.enabled) this.context.setItem(last,"0");
            this.configured.set(machineId,config.enabled);
          }
          if (!active() || !config.enabled || Date.now() - Number(this.context.getItem(last)) < tenMinutes) continue;
          this.context.setItem(last,String(Date.now()));
          const { packet, samples } = await collectMachine(machineId,this.current,
            (name,args) => action<Packet>(name,args), active,true);
          if (!active()) return;
          const previous = this.current;
          const byId = new Map(previous.filter(row => row.machine === machineId).map(item => [item.meta.id,item]));
          const fresh = packet.records.map(row => merge(machineId,samples.get(row.meta.id) ?? row,byId.get(row.meta.id)));
          await this.save([...previous.filter(x => x.machine !== machineId), ...fresh]);
          for (const entry of fresh) {
            const sample = samples.get(entry.meta.id)?.sample;
            if (sample && sample.state !== "unknown") analyse.push(entry);
          }
        } catch {
          this.configured.delete(machineId);
          if (!active()) return;
          await this.save(this.current.map(item => item.machine === machineId && !item.mark &&
            ["running","stalled"].includes(item.phase) ? { ...item, phase:"unknown" } : item));
        }
      }
      for (const entry of analyse) {
        if (!active()) return;
        const latest = this.current.find(item => key(item) === key(entry));
        if (!latest || latest.mark) continue;
        const plan = modelPlan(latest,config,"zh",false);
        if (!plan) continue;
        const reply = await this.host.engine.call<Analysis>("experiments_action", {
          machineId:"local", action:"analyse", payload:plan.payload,
        }).catch(() => null);
        if (!active()) return;
        if (reply) await this.save(this.current.map(item =>
          key(item) === key(latest) && item.updated === latest.updated && !item.mark ? applyAnalysis(item,reply,plan.fingerprint) : item));
      }
    } finally { this.busy = false; }
  }
}
