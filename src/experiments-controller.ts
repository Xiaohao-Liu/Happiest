import { useEffect, useRef, useState } from "react";
import { invoke } from "./native";
import { readPreference } from "./preferences";
import type { MonitorProvider } from "./tied-monitor";
import { getUiLanguage, uiText as t, type UiLanguage } from "./ui-language";

export type Progress = { cur: number; total: number; unit: string };
type Phase = "running" | "stalled" | "completed" | "failed" | "unknown" | "unverified";
type Metrics = Record<string, number>;
export type ExperimentEvent = { kind: "expect" | "note" | "result"; at: number; text?: string; metrics?: Metrics; artifacts?: string[] };
type Sample = {
  state: Phase; exit?: { code: number; endedAt: number } | null; pid?: number; log?: string; size?: number; modified?: number;
  lines?: string[]; progress?: Progress | null; metrics?: Metrics; alerts?: string[];
  remoteContext?: Partial<Registered["meta"]>;
  gpus?: { name: string; memoryMiB?: number; totalMiB?: number; utilization?: number }[];
};
type Analysis = { at?: number; attemptedAt?: number; failed?: boolean; result?: {
  progress?: Progress | null; eta: string; metrics: Metrics; health: "ok" | "warn" | "fail";
  vsExpect: "符合" | "偏离" | "无法判断"; note: string; evidence: number[]; excerpts?: { line: number; text: string }[];
} };
type Registered = {
  meta: { id: string; session: string; name: string; goal: string; expect: string; watch: string; log: string;
    startedAt: number; command: string; cwd: string; commit: string; dirty: boolean;
    configPath: string; config: string; devices: string; host: string; total?: number; unit: string; language?: UiLanguage };
  mark: "archived" | null; exit?: Sample["exit"]; events: ExperimentEvent[]; sample?: Sample;
  outcome?: { phase: "completed" | "failed"; reason: string; at: number } | null;
};
export type Experiment = Registered & {
  machine: string; phase: Phase; sample?: Sample; history: number[]; metricKey?: string; updated: number;
  modelHistory?: { at: number; note: string }[];
  analysis?: Analysis; analysisInput?: string; notice?: { at: number; kind: "completed" | "failed" | "stalled" | "deviation" };
};
type Packet = { records: Registered[]; sessions: Record<string, boolean>; next?: number | null };
type BatchResult = { collected: number; missed: number; unavailable: number };
type BatchUpdate = { includes: (record: Experiment) => boolean; result: BatchResult };
type Settings = { enabled: boolean; provider: MonitorProvider; language?: UiLanguage };
type Mirror = { enabled: boolean; records: Experiment[] };
const tenMinutes = 600_000;
const fifteenMinutes = 900_000;
const emptySettings: Settings = { enabled: false, provider: "claude" };
const stateKey = "happiest.experiments.records";
const settingsKey = "happiest.experiments.settings";
const acknowledgementsKey = "happiest.experiments.read";
const batchUpdateKey = "experiments:update-all";

export const experimentKey = (record: Experiment) => JSON.stringify([record.machine, record.meta.id]);
export const experimentSession = (record: Experiment, mac: string) => JSON.stringify([record.machine === "local" && mac ? mac : record.machine, record.meta.session]);
export const phaseText = (state: Phase) => ({
  running: t("运行中", "Running"), stalled: t("疑似卡住", "Possibly stalled"), completed: t("已完成", "Completed"),
  failed: t("失败", "Failed"), unknown: t("未知", "Unknown"), unverified: t("结果待确认", "Outcome unverified"),
})[state];
export const activeExperiment = ({ phase, mark }: Experiment) => !mark && (phase === "running" || phase === "stalled");
export const metricValues = (record: Experiment) => ({
  ...record.analysis?.result?.metrics, ...record.sample?.metrics, ...record.events.findLast(({ kind }) => kind === "result")?.metrics,
});
const action = <T,>(machineId: string, action: string, payload: object = {}) =>
  invoke<T>("experiments_action", { machineId, action, payload });

function sameSample(before: Sample | undefined, next: Sample | undefined) {
  return before?.modified === next?.modified && before?.size === next?.size;
}

function merge(machine: string, record: Registered, previous?: Experiment): Experiment {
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

export function experimentBrief(session: string, language: UiLanguage = getUiLanguage()) {
  const prefix = `~/.local/share/happiest/experiments/happiest-exp --session ${session}`;
  const zh = language === "zh";
  const goal = zh ? "比较验证集准确率" : "Compare validation accuracy";
  const expect = zh ? "在 2000 步以内达到 val_acc >= 0.75" : "Reach val_acc >= 0.75 within 2000 steps";
  return (zh ? [
    "Happiest 实验记录规范",
    "1. 启动前用 run 登记。若进程已存在，只用 attach 指向实际 PID 和日志，避免重复启动。保存返回的实验 ID。",
    "2. 每次尝试独立登记。名称说明实验变量，目标说明要验证的问题，预期写清指标名、阈值／方向、单位和截止步数。需要追踪异常时填写 --watch。",
    "3. 目标、预期、关注点和 note 使用简体中文。日志保留稳定的英文指标键与数字，每次采样一行，例如 step 200/2000 loss=1.25 val_acc=0.71；数值与单位分开，比例统一用 0–1。",
    "4. 参数改动和异常写入 note。只有实验设计改变时才用 expect 更新预期，并写明原因。结束用 result 记录实测指标和产出路径。缺失数据留空，说明原因，不要编造指标。",
    "5. 远程 attach 使用已能通过 SSH 连接的 Host 别名和远程日志路径。跟踪进程退出后，请查验实际任务的退出状态和产出，再用 outcome 登记结论与依据。",
    "以下是模板，替换示例参数与路径后再执行。",
  ] : [
    "Happiest experiment recording protocol",
    "1. Register before launching with run. For an existing process, use attach with its actual PID and log; do not restart it. Keep the returned experiment ID.",
    "2. Register each attempt separately. Name the changed variable, state the question, and specify the metric, threshold and direction, unit, and step budget. Use --watch for anomalies worth tracking.",
    "3. Write goals, expectations, watch points, and notes in English. Log one observation per line with stable metric keys and numeric values, for example step 200/2000 loss=1.25 val_acc=0.71. Keep units separate and use 0–1 for ratios.",
    "4. Record configuration changes and anomalies with note. Update expectations with expect only when the design changes, and explain why. Use result for measured final metrics and artifact paths. Explain missing data without inventing values.",
    "5. For remote attach, use a working SSH alias and a remote log path. When tracking ends, verify the workload exit status and artifacts, then record the outcome with its evidence.",
    "Replace the example arguments and paths before running these commands.",
  ]).concat(
    `${prefix} run --name "baseline" --goal "${goal}" --expect "${expect}" --language ${language} --watch "OOM, NaN" --total 2000 --unit step -- python train.py`,
    `${prefix} attach --name "baseline" --pid <PID> --log train.log --goal "${goal}" --expect "${expect}" --language ${language} --total 2000 --unit step`,
    `${prefix} note <experiment-id> "${zh ? "记录参数变更或异常及原因" : "Record a change or anomaly and its reason"}"`,
    `${prefix} result <experiment-id> --metric val_acc=0.75 --artifact output/`,
    `${prefix} outcome <experiment-id> completed --reason "${zh ? "实际任务退出码为 0，且已核对产出文件" : "Verified workload exit code 0 and checked the output files"}"`,
  ).join("\n\n");
}

export function experimentReport(record: Experiment) {
  const metrics = Object.entries(metricValues(record)).slice(0, 8).map(([key, value]) => `${key}=${value}`).join(", ");
  const analysis = record.analysis?.result;
  return [`[Happiest experiment: ${record.meta.name}] ${phaseText(record.phase)}`,
    record.outcome?.reason,
    metrics && t("指标", "Metrics") + " · " + metrics,
    analysis ? t("预期对照", "Against expectations") + " · " + analysis.vsExpect + " · " + analysis.note : "",
    (record.sample?.log || record.meta.log) && t("日志", "Log") + " · " + (record.sample?.log || record.meta.log),
  ].filter(Boolean).join("\n").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").slice(0, 2000);
}

export function useExperiments({ mac, phone, paired, macId, primary, machineIds, spaceFor, space }: {
  mac: boolean; phone: boolean; paired: boolean; macId: string; primary: boolean; machineIds: string[];
  spaceFor: (key: string) => string; space: string;
}) {
  const [settings, setSettings] = useState(() => readPreference(settingsKey, emptySettings));
  const [mirror, setMirror] = useState<Mirror>(() => readPreference("happiest.experiments.mirror", { enabled: false, records: [] }));
  const [records, setRecords] = useState<Experiment[]>(() => readPreference(stateKey, []));
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [read, setRead] = useState<Record<string, number>>(() => readPreference(acknowledgementsKey, {}));
  const [open, setOpen] = useState(false);
  const [selection, select] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [batchResult, setBatchResult] = useState<BatchResult>();
  const [error, setError] = useState("");
  const data = useRef(records);
  data.current = records;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const configured = useRef(new Map<string, boolean>());
  const configuring = useRef(new Map<string, Promise<void>>());
  const machines = useRef(machineIds);
  machines.current = machineIds;
  const current = useRef(false);
  const refreshRef = useRef<Promise<void> | undefined>(undefined);
  const modelQueue = useRef(Promise.resolve());
  const manual = useRef(new Map<string, number>());
  const lastSweep = useRef(0);
  const enabled = mac ? settings.enabled : phone && paired && mirror.enabled;

  function save(update: (previous: Experiment[]) => Experiment[]) {
    const next = update(data.current).sort((a, b) => b.meta.startedAt - a.meta.startedAt).slice(0, 256);
    data.current = next;
    setRecords(next);
  }

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === settingsKey) setSettings(readPreference(settingsKey, emptySettings));
      if (event.key === stateKey) setRecords(readPreference(stateKey, []));
    };
    if (!mac) return;
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [mac, primary]);

  useEffect(() => {
    if (!mac) return;
    try { localStorage.setItem(stateKey, JSON.stringify(records.map((record) => ({ ...record,
      sample: record.sample && { ...record.sample, lines: record.sample.lines?.slice(-60) },
    })))); } catch { /* Retain the current in-memory records if storage is full. */ }
    if (primary) {
      const shared = records.slice(0, 60).map((record) => ({ ...record,
        events: record.events.slice(-12),
        sample: record.sample && { ...record.sample, lines: record.sample.lines?.slice(-16).map((line) => line.slice(0, 350)) },
      }));
      while (new TextEncoder().encode(JSON.stringify(shared)).length > 750_000) shared.pop();
      void invoke("experiments_publish", { snapshot: { enabled: settings.enabled, records: settings.enabled ? shared : [] } }).catch(() => {});
    }
  }, [mac, primary, settings.enabled, records]);

  useEffect(() => {
    if (!phone || !paired) return;
    let alive = true;
    const pull = () => void invoke<Mirror>("lan_phone_call", { request: { op: "read_experiments" } }).then((value) => {
      if (!alive || !Array.isArray(value?.records)) return;
      setMirror(value);
      try { localStorage.setItem("happiest.experiments.mirror", JSON.stringify(value)); } catch { /* The loaded snapshot still works. */ }
    }).catch(() => {});
    pull();
    const timer = window.setInterval(pull, 15_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [phone, paired, macId]);

  async function configure(machine: string) {
    const existing = configuring.current.get(machine);
    if (existing) { await existing; }
    const enabled = settingsRef.current.enabled;
    if (configured.current.get(machine) === enabled) return;
    const work = action<{ sessions: Record<string, boolean> }>(machine, "configure", { enabled }).then((response) => {
      configured.current.set(machine, enabled);
      updatePermissions(machine, response.sessions);
    });
    configuring.current.set(machine, work);
    try { await work; }
    finally { if (configuring.current.get(machine) === work) configuring.current.delete(machine); }
  }

  function updatePermissions(machine: string, sessions: Record<string, boolean>) {
    setPermissions((previous) => ({
      ...Object.fromEntries(Object.entries(previous).filter(([key]) => JSON.parse(key)[0] !== machine)),
      ...Object.fromEntries(Object.entries(sessions).map(([id, enabled]) => [JSON.stringify([machine, id]), enabled])),
    }));
  }

  function requestModel(record: Experiment, force: boolean) {
    const sample = record.sample;
    const key = experimentKey(record);
    const language = record.meta.language ?? settingsRef.current.language ?? getUiLanguage();
    const fingerprint = JSON.stringify([record.phase, sample?.modified, sample?.size, record.meta.expect, record.meta.watch, language, record.outcome?.at]);
    if (!force && (!sample || record.phase === "unknown" ||
      fingerprint === record.analysisInput || Date.now() - (record.analysis?.attemptedAt ?? 0) < fifteenMinutes)) return Promise.resolve();
    const execute = async () => {
      if (!settingsRef.current.enabled) return;
      const latest = data.current.find((item) => experimentKey(item) === key);
      if (!latest || latest.mark || !force && fingerprint === latest.analysisInput) return;
      const { name, goal, expect, watch, total, unit, config } = record.meta;
      const analysis = await action<Analysis>("local", "analyse", {
        id: record.meta.id, provider: settingsRef.current.provider, language, manual: force, lines: sample?.lines?.slice(-32).map((line) => line.slice(0, 400)) ?? [],
        context: { name, goal, expect, watch, total, unit, config, progress: sample?.progress, metrics: sample?.metrics,
          state: record.phase, outcome: record.outcome, alerts: sample?.alerts, gpus: sample?.gpus },
      });
      if (!settingsRef.current.enabled) return;
      save((entries) => entries.map((entry) => experimentKey(entry) !== key ? entry : {
        ...entry, analysis, analysisInput: fingerprint,
        modelHistory: analysis.at && analysis.at !== entry.analysis?.at && analysis.result
          ? [...entry.modelHistory ?? [], { at: analysis.at, note: analysis.result.note }].slice(-20) : entry.modelHistory,
        notice: analysis.result?.vsExpect === "偏离" && entry.analysis?.result?.vsExpect !== "偏离"
          ? { kind: "deviation", at: Date.now() } : entry.notice,
      }));
      if (force && analysis.failed) setError(t("规则采集成功，模型暂不可用。", "Collected successfully. The model is unavailable."));
    };
    const next = modelQueue.current.then(execute);
    modelQueue.current = next.catch(() => {});
    return next;
  }

  async function refresh(collect = false, batch?: BatchUpdate): Promise<void> {
    if (!mac || !settingsRef.current.enabled) return;
    if (refreshRef.current) {
      await refreshRef.current;
      if (!collect) return;
      return refresh(true, batch);
    }
    const perform = async (machine: string) => {
      try {
        await configure(machine);
        const packet = await action<Packet>(machine, "list");
        for (let next = packet.next; next !== null && next !== undefined;) {
          const page = await action<Packet>(machine, "list", { offset: next });
          packet.records.push(...page.records);
          next = page.next;
        }
        updatePermissions(machine, packet.sessions);
        const oldById = new Map(data.current.filter((record) => record.machine === machine).map((entry) => [entry.meta.id, entry]));
        const targets = packet.records.filter((record) => {
          if (record.mark) return false;
          const previous = oldById.get(record.meta.id);
          if (batch) return batch.includes(merge(machine, record, previous));
          return record.exit ? !previous?.exit : previous?.phase !== "completed" && previous?.phase !== "failed";
        }).map((record) => record.meta.id);
        const samples = new Map<string, Registered>();
        if (collect && settingsRef.current.enabled) {
          for (let index = 0; index < targets.length && settingsRef.current.enabled; index += 4) {
            try {
              const page = await action<Packet>(machine, "collect", { ids: targets.slice(index, index + 4) });
              for (const row of page.records) samples.set(row.meta.id, row);
            } catch (reason) {
              if (!batch) throw reason;
              break;
            }
          }
        }
        if (!settingsRef.current.enabled) return;
        if (batch) {
          const collected = targets.filter((id) => {
            const sample = samples.get(id)?.sample;
            return sample && sample.state !== "unknown";
          }).length;
          batch.result.collected += collected;
          batch.result.missed += targets.length - collected;
        }
        const latestById = new Map(data.current.filter((entry) => entry.machine === machine).map((entry) => [entry.meta.id, entry]));
        const updated = packet.records.map((row) => merge(machine, samples.get(row.meta.id) ?? row, latestById.get(row.meta.id)));
        save((previous) => [...previous.filter((row) => row.machine !== machine), ...updated]);
        if (collect) updated.filter((row) => {
          const sample = samples.get(row.meta.id)?.sample;
          return sample && sample.state !== "unknown";
        }).forEach((row) => { void requestModel(row, false).catch(() => {}); });
      } catch {
        if (!settingsRef.current.enabled) return;
        if (batch) batch.result.unavailable += 1;
        save((previous) => previous.map((entry) => entry.machine === machine && activeExperiment(entry) ? { ...entry, phase: "unknown" } : entry));
      }
    };
    const task = (async () => {
      const ids = [...new Set(machines.current)];
      for (let start = 0; start < ids.length; start += 4) {
        if (!settingsRef.current.enabled) break;
        await Promise.all(ids.slice(start, start + 4).map(perform));
      }
    })();
    refreshRef.current = task;
    try { await task; } finally { if (refreshRef.current === task) refreshRef.current = undefined; }
  }

  const machineKey = machineIds.join("\0");
  useEffect(() => {
    if (!mac || !primary) return;
    const known = readPreference<string[]>("happiest.experiments.machines", []);
    if (!settings.enabled) {
      const revoke = () => { for (const machine of known) void configure(machine).catch(() => {}); };
      revoke();
      const timer = window.setInterval(revoke, 30_000);
      return () => window.clearInterval(timer);
    }
    localStorage.setItem("happiest.experiments.machines", JSON.stringify([...new Set([...machineIds, ...known])]));
    for (const machine of machineIds) void configure(machine).catch(() => {});
    const sweep = () => {
      if (document.visibilityState === "hidden" || Date.now() - lastSweep.current < tenMinutes) return;
      lastSweep.current = Date.now();
      void refresh(true);
    };
    sweep();
    const timer = window.setInterval(sweep, 30_000);
    window.addEventListener("focus", sweep);
    document.addEventListener("visibilitychange", sweep);
    return () => {
      window.clearInterval(timer); window.removeEventListener("focus", sweep);
      document.removeEventListener("visibilitychange", sweep);
    };
  }, [mac, primary, settings.enabled, machineKey]);

  useEffect(() => { if (enabled && mac && !primary) void refresh(); }, [enabled, mac, primary]);
  useEffect(() => {
    if (!enabled) { setOpen(false); return; }
    if (!mac || !open) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    return () => window.clearInterval(timer);
  }, [enabled, mac, open]);

  const entries = phone ? mirror.records : records;
  const shown = entries.filter((record) => spaceFor(experimentSession(record, macId)) === space);
  const allNotices = enabled ? entries.filter((record) => record.notice && !record.mark && (read[experimentKey(record)] ?? 0) < record.notice.at) : [];
  function acknowledge(experiment: Experiment) {
    setRead((previous) => {
      const next = { ...previous };
      next[experimentKey(experiment)] = Date.now();
      localStorage.setItem(acknowledgementsKey, JSON.stringify(next));
      return next;
    });
  }

  function show(key?: string) {
    setError("");
    setBatchResult(undefined);
    select(key);
    setOpen(true);
    if (key) {
      const entry = entries.find((record) => experimentKey(record) === key);
      if (entry) acknowledge(entry);
    }
  }

  async function operate(key: string, operation: () => Promise<void>) {
    if (current.current) return;
    current.current = true;
    setBusy(key);
    setError("");
    try { await operation(); }
    catch (reason) { setError(typeof reason === "string" ? reason : reason instanceof Error ? reason.message :
      t("实验操作失败。请确认机器在线。", "Experiment operation failed. Check the machine connection.")); }
    finally { current.current = false; setBusy(undefined); }
  }

  return {
    enabled, settings, mac, phone, paired, entries, shown, allNotices, open, selection, busy, error, macId, show,
    close: () => setOpen(false), select: (key?: string) => { select(key); setError(""); },
    setSettings: (next: Settings) => {
      const wasEnabled = settingsRef.current.enabled;
      settingsRef.current = next; setSettings(next);
      if (!wasEnabled && next.enabled) lastSweep.current = 0;
      localStorage.setItem(settingsKey, JSON.stringify(next));
    },
    refresh: () => void refresh(),
    updatingAll: busy === batchUpdateKey, batchResult,
    updateAll: (scope: "space" | "all", matches: (record: Experiment) => boolean) => operate(batchUpdateKey, async () => {
      setBatchResult(undefined);
      const result: BatchResult = { collected: 0, missed: 0, unavailable: 0 };
      await refresh(true, { result, includes: (record) => matches(record) &&
        (scope === "all" || spaceFor(experimentSession(record, macId)) === space) });
      if (settingsRef.current.enabled) setBatchResult(result);
    }),
    allowed: (key: string) => Boolean(permissions[key]),
    count: (key: string) => entries.filter((record) => !record.mark && experimentSession(record, macId) === key).length,
    permit: (machine: string, session: string, allowed: boolean) => operate(session, async () => {
      await configure(machine);
      const packet = await action<{ sessions: Record<string, boolean> }>(machine, "session", { session, enabled: allowed });
      updatePermissions(machine, packet.sessions);
    }),
    manual: (record: Experiment) => operate(experimentKey(record), async () => {
      const key = experimentKey(record);
      if (Date.now() - (manual.current.get(key) ?? 0) < 60_000) {
        throw new Error(t("请等一分钟再更新。", "Wait a minute before updating again."));
      }
      manual.current.set(key, Date.now());
      const result = await action<Packet>(record.machine, "collect", { ids: [record.meta.id], manual: true });
      if (!settingsRef.current.enabled) return;
      const row = result.records.find(({ meta }) => meta.id === record.meta.id);
      if (!row?.sample || row.sample.state === "unknown") throw new Error(t("无法采集这项实验。", "This experiment could not be sampled."));
      const updated = merge(record.machine, row, record);
      save((previous) => previous.map((item) => experimentKey(item) === key ? updated : item));
      await requestModel(updated, true);
    }),
    mark: (record: Experiment, mark: "archived" | "deleted") => operate(experimentKey(record), async () => {
      await action(record.machine, "mark", { id: record.meta.id, mark });
      save((previous) => mark === "deleted" ? previous.filter((item) => experimentKey(item) !== experimentKey(record)) :
        previous.map((item) => experimentKey(item) === experimentKey(record) ? { ...item, mark } : item));
      if (mark === "deleted") select(undefined);
    }),
    tell: (record: Experiment, callback: (key: string, message: string) => Promise<void>) =>
      operate(experimentKey(record), async () => { await callback(experimentSession(record, macId), experimentReport(record)); setOpen(false); }),
  };
}
export type ExperimentsController = ReturnType<typeof useExperiments>;

export async function stageExperimentReport(find: () => { id: string; ready: boolean; readOnly: boolean } | null | undefined,
  sessionId: string, text: string) {
  const expires = performance.now() + 3500;
  while (!find()?.ready && performance.now() < expires) await new Promise<void>((resolve) => window.setTimeout(resolve, 50));
  const attachment = find();
  if (!attachment?.ready) throw new Error(t("目标终端尚未连接。", "The target terminal is not connected yet."));
  if (attachment.readOnly) throw new Error(t("目标终端为只读。", "The target terminal is read-only."));
  if (!await invoke<boolean>("terminal_stage_tied", { attachmentId: attachment.id, sessionId, text })) {
    throw new Error(t("请退出历史滚动或确认菜单，保留好草稿，等 CLI 回到空输入框后重试。",
      "Exit scrollback or confirmation menus, save any draft and retry at an empty CLI prompt."));
  }
  return attachment.id;
}
