import type { Experiment, Registered, Packet, BatchUpdate, Settings, Analysis } from "./experiments-controller";
import type { UiLanguage } from "./ui-language";

type Sample = Registered["sample"];
const fifteenMinutes = 900_000;

function sameSample(before: Sample | undefined, next: Sample | undefined) {
  return before?.modified === next?.modified && before?.size === next?.size;
}

export function merge(machine: string, record: Registered, previous?: Experiment): Experiment {
  const inspected = record.sample;
  const sample = inspected?.state === "unknown" ? previous?.sample ?? inspected : inspected ?? previous?.sample;
  const exit = record.exit ?? inspected?.exit ?? previous?.exit;
  const phase = record.outcome?.phase ?? (exit ? exit.code === 0 ? "completed" : "failed" : inspected?.state ?? previous?.phase ?? "running");
  const metricKey = previous?.metricKey ?? Object.keys(inspected?.metrics ?? {})[0];
  const primary = metricKey ? inspected?.metrics?.[metricKey] : undefined;
  const history = primary !== undefined && !sameSample(previous?.sample, inspected)
    ? [...previous?.history ?? [], primary].slice(-50) : previous?.history ?? [];
  const notice = phase !== previous?.phase && ["completed", "failed", "stalled"].includes(phase)
    ? { at: Date.now(), kind: phase as "completed" | "failed" | "stalled" } : previous?.notice;
  return { ...previous, ...record, meta: { ...record.meta, ...sample?.remoteContext }, machine, sample, exit, phase, history, metricKey, notice, updated: inspected ? Date.now() : previous?.updated ?? 0 };
}

export function modelPlan(record: Experiment, settings: Settings, fallback: UiLanguage, force: boolean) {
  const sample = record.sample;
  const language = record.meta.language ?? settings.language ?? fallback;
  const fingerprint = JSON.stringify([record.phase, sample?.modified, sample?.size, record.meta.expect, record.meta.watch, language, record.outcome?.at]);
  if (!force && (!sample || record.phase === "unknown" ||
    fingerprint === record.analysisInput || Date.now() - (record.analysis?.attemptedAt ?? 0) < fifteenMinutes)) return;
  const { name, goal, expect, watch, total, unit, config } = record.meta;
  const payload = {
    id: record.meta.id, provider: settings.provider, language, manual: force, lines: sample?.lines?.slice(-32).map((line) => line.slice(0, 400)) ?? [],
    context: { name, goal, expect, watch, total, unit, config, progress: sample?.progress, metrics: sample?.metrics,
      state: record.phase, outcome: record.outcome, alerts: sample?.alerts, gpus: sample?.gpus },
  };
  return { fingerprint, payload };
}

export function applyAnalysis(entry: Experiment, analysis: Analysis, fingerprint: string): Experiment {
  return {
    ...entry, analysis, analysisInput: fingerprint,
    modelHistory: analysis.at && analysis.at !== entry.analysis?.at && analysis.result
      ? [...entry.modelHistory ?? [], { at: analysis.at, note: analysis.result.note }].slice(-20) : entry.modelHistory,
    notice: analysis.result?.vsExpect === "偏离" && entry.analysis?.result?.vsExpect !== "偏离"
      ? { kind: "deviation", at: Date.now() } : entry.notice,
  };
}

export async function collectMachine(machine: string, previous: Experiment[],
  action: (name:string, payload?:object) => Promise<Packet>, active: () => boolean, collect: boolean, batch?: BatchUpdate) {
  const packet = await action("list");
  let offset = 0;
  for (let next = packet.next; next !== null && next !== undefined;) {
    if (!active() || next <= offset || packet.records.length > 4096) throw Error("Experiment listing interrupted");
    const page = await action("list", { offset: next });
    packet.records.push(...page.records);
    offset = next;
    next = page.next;
  }

  const oldById = new Map(previous.filter((record) => record.machine === machine).map((entry) => [entry.meta.id, entry]));
  const targets = packet.records.filter((record) => {
    if (record.mark) return false;
    const previous = oldById.get(record.meta.id);
    if (batch) return batch.includes(merge(machine, record, previous));
    return record.exit ? !previous?.exit : previous?.phase !== "completed" && previous?.phase !== "failed";
  }).map((record) => record.meta.id);
  const samples = new Map<string, Registered>();
  if (collect && active()) {
    for (let index = 0; index < targets.length && active(); index += 4) {
      try {
        const page = await action("collect", { ids: targets.slice(index, index + 4) });
        for (const row of page.records) samples.set(row.meta.id, row);
      } catch (reason) {
        if (!batch) throw reason;
        break;
      }
    }
  }
  return { packet, targets, samples };
}
