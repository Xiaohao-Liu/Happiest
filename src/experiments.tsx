import { Archive, Check, CircleAlert, Copy, Flag, FlaskConical, NotebookPen, Play, RefreshCw, Search, Send, Target, Trash2, type LucideIcon } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Dialog } from "./dialog";
import { PluginDetail, PluginEntry } from "./plugin-settings";
import { SelectField } from "./select-field";
import { monitorModels, type MonitorProvider } from "./tied-monitor";
import {
  activeExperiment, experimentBrief, experimentKey, experimentSession, metricValues, phaseText,
  type Experiment, type ExperimentsController,
} from "./experiments-controller";
import { invoke } from "./native";
import { useSpaceVisibility } from "./retained-space";
import { getUiLanguage, uiText as t, type UiLanguage } from "./ui-language";
import "./experiments.css";

const languageOptions = [{ value: "zh", label: "简体中文" }, { value: "en", label: "English" }];
const name = () => t("实验", "Experiments");
const restoreMessage = () => t("已填入实验结果，可检查后按回车。", "Experiment results staged. Review them before pressing Enter.");
const resultLine = (record: Experiment) => {
  const model = record.analysis?.result;
  if (!model) return "";
  const state = model.vsExpect === "符合" ? t("符合预期", "Meets expectations") : model.vsExpect === "偏离"
    ? t("偏离预期", "Deviates from expectations") : t("无法判断", "Inconclusive");
  return state + " · " + model.note;
};

export function ExperimentSettingsEntry({ controller, open }: { controller: ExperimentsController; open: () => void }) {
  return <PluginEntry name={name()} icon={FlaskConical} open={open}
    status={controller.phone ? t("与 Mac 同步", "Syncs from Mac") : controller.enabled ? t("已启用", "Enabled") : t("已关闭", "Off")}
    action={controller.mac && <button type="button" className="compact" onClick={() => controller.setSettings({ ...controller.settings, enabled: !controller.enabled })}>
      {controller.enabled ? t("关闭", "Turn off") : t("启用", "Enable")}
    </button>} />;
}

export function ExperimentSettings({ controller, close }: { controller: ExperimentsController; close: () => void }) {
  return <PluginDetail close={close}><section className="plugin-card">
    <h3 className="settings-heading">{name()}</h3>
    {controller.mac ? <>
      <label className="settings-row"><span>{t("启用实验插件", "Enable Experiments")}</span>
        <input type="checkbox" role="switch" checked={controller.enabled} onChange={(event) =>
          controller.setSettings({ ...controller.settings, enabled: event.target.checked })} /></label>
      <div className="settings-row"><span>{t("解读模型", "Analysis model")}</span>
        <SelectField label={t("解读模型", "Analysis model")} value={controller.settings.provider}
          onChange={(provider) => controller.setSettings({ ...controller.settings, provider: provider as MonitorProvider })}
          options={Object.entries(monitorModels).map(([value, label]) => ({ value, label }))} />
      </div>
      <div className="settings-row"><span>{t("默认记录语言", "Default recording language")}</span>
        <SelectField label={t("默认记录语言", "Default recording language")} value={controller.settings.language ?? getUiLanguage()}
          onChange={(language) => controller.setSettings({ ...controller.settings, language: language as UiLanguage })} options={languageOptions} />
      </div>
      <p className="settings-note">{t("每 10 分钟采集一次，模型按实验变化解读。", "Collects every 10 minutes and analyses meaningful changes.")}</p>
    </> : <p className="settings-note">{t("在 Mac 上管理实验设置。", "Manage experiment settings on the Mac.")}</p>}
  </section></PluginDetail>;
}

export function ExperimentToolbar({ controller, session }: { controller: ExperimentsController; session?: { id: string; machineId: string } }) {
  const id = useId();
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const visible = useSpaceVisibility();
  useEffect(() => { if (!visible) document.getElementById(id)?.hidePopover(); }, [id, visible]);
  if (!controller.enabled) return null;
  const key = session && JSON.stringify([session.machineId, session.id]);
  const allowed = key ? controller.allowed(key) : false;
  const count = key ? controller.count(key) : controller.entries.filter((record) => !record.mark).length;
  const notices = controller.allNotices;
  const language = controller.settings.language ?? getUiLanguage();
  const recent = controller.entries.filter((record) => !record.mark && (!key || experimentSession(record, controller.macId) === key));
  const panel = () => document.getElementById(id);
  return <>
    <button type="button" className="icon-button experiment-toggle" aria-label={notices.length ? name() + " · " + notices.length + " " + t("条未读", "unread") : name()} title={name()}
      data-active={allowed || undefined} popoverTarget={id} onClick={(event) => {
        setCopied(false); setCopyError(false);
        controller.refresh();
        const rect = event.currentTarget.getBoundingClientRect();
        panel()?.style.setProperty("--exp-panel-top", rect.bottom + 5 + "px");
        panel()?.style.setProperty("--exp-panel-right", Math.max(7, window.innerWidth - rect.right) + "px");
      }}><FlaskConical aria-hidden="true" />{notices.length > 0 && <span className="experiment-notice-count" aria-hidden="true">{notices.length > 9 ? "9+" : notices.length}</span>}</button>
    <div id={id} className="experiment-popover" popover="auto" aria-label={name()}>
      <header className="experiment-popover-heading">
        <FlaskConical aria-hidden="true" /><div><strong>{name()}</strong><small>{session ? t("当前会话", "Current session") : t("实验动态", "Experiment activity")}</small></div>
        {session && controller.mac && <span className="experiment-popover-permission" data-allowed={allowed}>
          {allowed ? t("可记录", "Tracking allowed") : t("未授权", "Tracking off")}
        </span>}
      </header>
      {controller.mac && session && <div className="experiment-popover-controls">
        <label className="settings-row"><span>{t("允许本会话记录实验", "Allow experiment tracking for this session")}</span>
          <input type="checkbox" role="switch" disabled={Boolean(controller.busy)} checked={allowed}
            onChange={(event) => void controller.permit(session.machineId, session.id, event.target.checked)} /></label>
        {allowed && <div className="experiment-copy-row">
          <SelectField label={t("记录与解读语言", "Recording and analysis language")} value={language} options={languageOptions}
            onChange={(value) => { setCopied(false); controller.setSettings({ ...controller.settings, language: value as UiLanguage }); }} />
          <button type="button" className="compact" onClick={() => {
            const text = experimentBrief(session.id, language);
            void invoke("terminal_clipboard_write", { text }).catch(() => navigator.clipboard.writeText(text))
              .then(() => { setCopied(true); setCopyError(false); }, () => setCopyError(true));
          }}>{copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copied ? t("已复制", "Copied") : t("复制指令", "Copy instructions")}</button>
        </div>}
      </div>}
      {(controller.error || copyError) && <p role="alert" className="settings-note">{copyError ? t("无法复制指令。", "Could not copy the instructions.") : controller.error}</p>}
      {(notices.length > 0 || recent.length > 0) && <div className="experiment-peek">
        <h3>{notices.length > 0 ? t("未读动态", "Unread updates") : t("最近实验", "Recent experiments")}</h3>
        <ul className="experiment-notices">{(notices.length ? notices : recent).slice(0, 4).map((record) =>
          <li key={experimentKey(record)}><button type="button" className="text-button" onClick={() => {
            panel()?.hidePopover(); controller.show(experimentKey(record));
          }}><strong>{record.meta.name}</strong>
            <small>{notices.length && record.notice?.kind === "deviation" ? t("偏离预期", "Deviates from expectations") : phaseText(record.phase)}</small>
          </button></li>)}</ul>
      </div>}
      <button type="button" className="compact experiment-popover-open" onClick={() => { panel()?.hidePopover(); controller.show(); }}>
        {t("查看实验", "View experiments")} <span>{count}</span>
      </button>
    </div>
  </>;
}

function Trace({ values, metric }: { values: number[]; metric?: string }) {
  if (values.length < 2) return null;
  const low = Math.min(...values), span = Math.max(...values) - low;
  const points = values.map((value, i) => `${2 + 76 * i / (values.length - 1)},${span ? 20 - 17 * (value - low) / span : 12}`).join(" ");
  return <svg className="experiment-trace" viewBox="0 0 80 24" role="img" aria-label={[t("指标变化", "Metric history"), metric].filter(Boolean).join(" · ")}>
    <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" />
  </svg>;
}

function ExperimentProgress({ record }: { record: Experiment }) {
  const progress = record.sample?.progress ?? record.analysis?.result?.progress;
  const value = progress?.cur ?? (record.phase === "completed" ? record.meta.total : undefined);
  const total = progress?.total ?? record.meta.total;
  if (!total || value === undefined) return null;
  const estimate = value > 0 && value < total && activeExperiment(record)
    ? Math.ceil(Math.max(0, record.updated - record.meta.startedAt) / 60_000 * (total - value) / value) : 0;
  const eta = record.analysis?.result?.eta || (estimate > 0 ? t("约", "About") + " " + estimate.toLocaleString() + " min" : "");
  return <div className="experiment-progress">
    <progress value={value} max={total} aria-label={t("实验进度", "Experiment progress")} />
    <small>{value.toLocaleString()} / {total.toLocaleString()} {progress?.unit ?? record.meta.unit}
      {eta && " · " + eta}</small>
  </div>;
}

type BoardActions = {
  jump: (key: string) => void; tell: (key: string, text: string) => Promise<void>;
  machineName: (machine: string) => string; sessionName: (key: string) => string;
  related: (key: string) => string[];
};

function SessionLink({ record, controller, actions }: { record: Experiment; controller: ExperimentsController; actions: BoardActions }) {
  const key = experimentSession(record, controller.macId);
  const label = actions.sessionName(key);
  return <button className="text-button" type="button" disabled={!label} onClick={() => { controller.close(); actions.jump(key); }}>
    {label || record.meta.session}
  </button>;
}

function UpdateExperiment({ record, controller }: { record: Experiment; controller: ExperimentsController }) {
  return controller.mac && !record.mark ? <button type="button" className="compact" disabled={Boolean(controller.busy)}
    onClick={() => void controller.manual(record)}><RefreshCw aria-hidden="true" className={controller.busy === experimentKey(record) ? "spinner" : undefined} />
    {t("立即更新", "Update now")}</button> : null;
}

function ExperimentCard({ record, controller, actions, checked, toggle }: {
  record: Experiment; controller: ExperimentsController; actions: BoardActions; checked: boolean; toggle: () => void;
}) {
  const results = Object.entries(metricValues(record)).slice(0, 3);
  return <article className="experiment-card">
    <header>
      <button type="button" className="text-button experiment-card-name" onClick={() => controller.show(experimentKey(record))}>{record.meta.name}</button>
      <span className="experiment-state" data-phase={record.phase}>{phaseText(record.phase)}</span>
      <input type="checkbox" aria-label={t("选择对比", "Select for comparison") + " · " + record.meta.name} checked={checked} onChange={toggle} />
    </header>
    <small>{record.meta.host || actions.machineName(record.machine)}{record.sample?.gpus?.length ? " · " +
      [...new Set(record.sample.gpus.map(({ name }) => name))].join(", ") : record.meta.devices ? " · GPU " + record.meta.devices : ""}</small>
    <ExperimentProgress record={record} />
    {!!results.length && <div className="experiment-metrics">{results.map(([key, value]) => <code key={key}>{key} {value}</code>)}<Trace values={record.history} metric={record.metricKey} /></div>}
    {resultLine(record) && <p data-health={record.analysis?.result?.health}>{resultLine(record)}</p>}
    {!!record.sample?.alerts?.length && <p data-health="warn">{record.sample.alerts.join(" · ")}</p>}
    <footer><SessionLink record={record} controller={controller} actions={actions} /><UpdateExperiment record={record} controller={controller} />
      {controller.mac && (record.phase === "completed" || record.phase === "failed") && <button className="compact" type="button" disabled={Boolean(controller.busy)}
        onClick={() => void controller.tell(record, actions.tell)}><Send aria-hidden="true" />{t("告诉 Agent", "Tell Agent")}</button>}
    </footer>
  </article>;
}

function ExpectationProgress({ record }: { record: Experiment }) {
  const measured = record.sample?.progress ?? record.analysis?.result?.progress;
  const total = record.meta.total && (!measured || measured.unit === record.meta.unit) ? record.meta.total : measured?.total;
  const unit = measured?.unit ?? record.meta.unit;
  const format = (value: number) => value.toLocaleString() + " " + unit;
  return <section className="experiment-trajectory" aria-label={t("进度与预期", "Progress and expectations")}>
    <div className="experiment-trajectory-current">
      <span>{t("当前进度", "Current progress")}</span>
      <strong>{measured ? format(measured.cur) : t("待采集", "Awaiting measurement")}</strong>
    </div>
    <div className="experiment-trajectory-track">
      {total && measured ? <progress aria-label={t("实验进度", "Experiment progress")} value={Math.min(measured.cur, total)} max={total} />
        : <div className="experiment-trajectory-unmeasured" aria-hidden="true" />}
      <Flag aria-hidden="true" />
    </div>
    <div className="experiment-trajectory-target">
      <strong>{t("预期终点", "Expected outcome")}{total ? " · " + format(total) : ""}</strong>
      <p>{record.meta.expect}</p>
    </div>
    {!!record.sample?.alerts?.length && <p className="experiment-verdict" data-health="warn">{record.sample.alerts.join(" · ")}</p>}
  </section>;
}

function ExperimentDetail({ record, controller, actions }: { record: Experiment; controller: ExperimentsController; actions: BoardActions }) {
  const [confirm, setConfirm] = useState<"archived" | "deleted">();
  const [view, setView] = useState<"overview" | "timeline" | "records">("overview");
  const meta = record.meta;
  const observation = { ...record.sample?.metrics, ...record.events.findLast(({ kind }) => kind === "result")?.metrics };
  const verdict = record.analysis?.result;
  const excerpts = verdict?.excerpts ?? [];
  const rows = [
    [t("命令", "Command"), meta.command], [t("目录", "Directory"), meta.cwd],
    ["Commit", meta.commit && (meta.commit + (meta.dirty ? " · " + t("有未提交更改", "Uncommitted changes") : ""))],
    [t("配置", "Configuration"), [meta.configPath, meta.config].filter(Boolean).join("\n")],
    [t("日志路径", "Log path"), record.sample?.log || meta.log],
    ["Tied / Todos", actions.related(experimentSession(record, controller.macId)).join(" · ")],
  ];
  const timeline: { at: number; label: string; text?: string; icon: LucideIcon; kind: string }[] = [
    { at: meta.startedAt, label: t("登记实验", "Registered"), icon: Play, kind: "start" },
    ...record.events.map((event) => ({
      at: event.at, kind: event.kind,
      label: event.kind === "expect" ? t("更新预期", "Updated expectations") : event.kind === "note" ? t("记录", "Note") : t("登记结果", "Recorded results"),
      icon: event.kind === "expect" ? Flag : event.kind === "note" ? NotebookPen : Check,
      text: event.text || Object.entries(event.metrics ?? {}).map(([key, value]) => `${key}=${value}`).join(" · "),
    })),
    ...(record.modelHistory ?? (record.analysis?.at ? [{ at: record.analysis.at, note: resultLine(record) }] : []))
      .map(({ at, note }) => ({ at, label: t("模型解读", "Model analysis"), text: note, icon: FlaskConical, kind: "analysis" })),
    ...(record.exit ? [{ at: record.exit.endedAt, label: t("命令已退出", "Command exited"), icon: record.exit.code === 0 ? Check : CircleAlert,
      kind: "exit", text: t("退出码", "Exit code") + " " + record.exit.code }] : []),
    ...(record.outcome ? [{ at: record.outcome.at, label: phaseText(record.outcome.phase), icon: record.outcome.phase === "completed" ? Check : CircleAlert,
      kind: record.outcome.phase, text: record.outcome.reason }] : []),
  ];
  timeline.sort((a, b) => a.at - b.at);
  return <div className="experiment-detail">
    <header><h3>{meta.name}</h3><span className="experiment-state" data-phase={record.phase}>{phaseText(record.phase)}</span>
      <UpdateExperiment record={record} controller={controller} /></header>
    <div className="experiment-detail-tabs" role="group" aria-label={t("详情视图", "Detail view")}>
      {(["overview", "timeline", "records"] as const).map((item) => <button type="button" key={item}
        aria-pressed={view === item} onClick={() => setView(item)}>
        {{ overview: t("概览", "Overview"), timeline: t("时间线", "Timeline"), records: t("运行记录", "Run records") }[item]}
      </button>)}
    </div>
    {view === "overview" && <>
    <ExpectationProgress record={record} />
    {record.outcome && <p className="experiment-verdict">{record.outcome.reason}</p>}
    <div className="experiment-detail-brief">
      <section><h4><Target aria-hidden="true" />{t("目标", "Goal")}</h4><p>{meta.goal}</p></section>
      {meta.watch && <section><h4><CircleAlert aria-hidden="true" />{t("关注点", "Watch points")}</h4><p>{meta.watch}</p></section>}
    </div>
    {Object.keys(observation).length > 0 && <section><h4>{t("实测指标", "Measured metrics")}</h4>
      <dl className="experiment-readings">{Object.entries(observation).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
      <Trace values={record.history} metric={record.metricKey} /></section>}
    {verdict && <section className="experiment-analysis" data-health={verdict.health}>
      <h4><FlaskConical aria-hidden="true" />{t("模型解读", "Model assessment")}</h4>
      <p>{resultLine(record)}</p>
      {excerpts.length > 0 && <details><summary>{t("核对日志证据", "Review log evidence")}</summary>
        <ol>{excerpts.map(({ line, text }) => <li key={line} value={line}><code>{text}</code></li>)}</ol>
      </details>}
    </section>}
    </>}
    {view === "records" && <>
    {record.events.some((event) => event.artifacts?.length) && <section><h4>{t("产出路径", "Artifacts")}</h4>
      {record.events.flatMap((event) => event.artifacts ?? []).map((path, index) => <p key={index}><code>{path}</code></p>)}</section>}
    <details><summary>{t("运行环境", "Run environment")}</summary>
      <dl>{rows.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </details>
    {!!record.sample?.lines?.length && <details><summary>{t("日志末尾", "Log tail")}</summary><pre>{record.sample.lines.join("\n")}</pre></details>}
    </>}
    {view === "timeline" && <section><h4>{t("时间线", "Timeline")}</h4>
      <ol className="experiment-timeline">{timeline.map(({ at, label, text, icon: Icon, kind }, index) =>
        <li key={index} data-kind={kind}><span className="experiment-timeline-marker"><Icon aria-hidden="true" /></span>
          <div><div className="experiment-timeline-heading"><strong>{label}</strong>
            <time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleString()}</time></div>
            {text && <p>{text}</p>}</div>
        </li>)}</ol></section>}
    <footer>
      <SessionLink record={record} controller={controller} actions={actions} />
      {controller.mac && (record.phase === "completed" || record.phase === "failed") && <button type="button" className="compact"
        disabled={Boolean(controller.busy)} onClick={() => void controller.tell(record, actions.tell)}><Send aria-hidden="true" />{t("告诉 Agent", "Tell Agent")}</button>}
      {controller.mac && !record.mark && <button type="button" className="compact" onClick={() => setConfirm("archived")}><Archive aria-hidden="true" />{t("归档", "Archive")}</button>}
      {controller.mac && <button type="button" className="compact" onClick={() => setConfirm("deleted")}><Trash2 aria-hidden="true" />{t("删除记录", "Delete record")}</button>}
    </footer>
    {confirm && <div className="dialog-notice">
      <p>{confirm === "deleted" ? t("删除这条实验记录？", "Delete this experiment record?") : t("归档这条实验记录？", "Archive this experiment record?")}</p>
      <button type="button" className="compact" onClick={() => setConfirm(undefined)}>{t("取消", "Cancel")}</button>
      <button type="button" className="compact primary" disabled={Boolean(controller.busy)} onClick={() => {
        setConfirm(undefined); void controller.mark(record, confirm);
      }}>{t("确认", "Confirm")}</button>
    </div>}
  </div>;
}

function CompareExperiments({ rows }: { rows: Experiment[] }) {
  const metrics = [...new Set(rows.flatMap((row) => Object.keys(metricValues(row))))].sort();
  const config = rows.map(({ meta }) => meta.config || meta.configPath || "—");
  const configs = config.map((text) => new Map(text.split("\n").flatMap((line) => {
    const match = /^\s*([\w.-]+)\s*[:=]\s*(.+)$/.exec(line);
    return match ? [[match[1], match[2]] as const] : [];
  })));
  const keys = [...new Set(configs.flatMap((value) => [...value.keys()]))];
  return <div className="experiment-compare"><table>
    <thead><tr><th>{t("指标", "Metric")}</th>{rows.map((row) => <th key={experimentKey(row)} scope="col">{row.meta.name}</th>)}</tr></thead>
    <tbody>{metrics.map((metric) => <tr key={metric}><th scope="row">{metric}</th>
      {rows.map((row) => <td key={experimentKey(row)}>{metricValues(row)[metric] ?? "—"}</td>)}</tr>)}
      {keys.map((key) => <tr key={key}><th scope="row">{key}</th>{rows.map((row, index) =>
        <td key={experimentKey(row)} data-different={configs.some((entry) => entry.get(key) !== configs[0].get(key)) || undefined}>{configs[index].get(key) ?? "—"}</td>)}</tr>)}
      <tr><th scope="row">{t("配置", "Configuration")}</th>{rows.map((row, index) => <td key={experimentKey(row)}
        data-different={config.some((value) => value !== config[0]) || undefined}><pre>{config[index]}</pre></td>)}</tr>
    </tbody>
  </table></div>;
}

export function ExperimentBoard({ controller, actions }: { controller: ExperimentsController; actions: BoardActions }) {
  const [scope, setScope] = useState<"space" | "all" | "archive">("space");
  const [checked, setChecked] = useState<string[]>([]);
  const [compare, setCompare] = useState(false);
  const [query, setQuery] = useState("");
  if (!controller.open || !controller.enabled) return null;
  const selected = controller.entries.find((record) => experimentKey(record) === controller.selection);
  const chosen = controller.entries.filter((record) => checked.includes(experimentKey(record)));
  const filter = query.trim().toLocaleLowerCase();
  const matches = ({ meta, machine }: Experiment) => !filter ||
    [meta.name, meta.goal, meta.host || actions.machineName(machine)].some((value) => value.toLocaleLowerCase().includes(filter));
  const rows = (scope === "space" ? controller.shown : controller.entries)
    .filter((record) => (scope === "archive" ? record.mark === "archived" : !record.mark) && matches(record));
  const grouped = [
    { label: t("运行中", "Running"), rows: rows.filter((row) => activeExperiment(row) || row.phase === "unknown") },
    { label: t("结果待确认", "Outcome unverified"), rows: rows.filter(({ phase }) => phase === "unverified") },
    { label: t("已完成", "Completed"), rows: rows.filter(({ phase }) => phase === "completed") },
    { label: t("失败", "Failed"), rows: rows.filter(({ phase }) => phase === "failed") },
  ];
  const goBack = selected || compare ? () => { controller.select(); setCompare(false); } : undefined;
  return <Dialog title={compare ? t("实验对比", "Compare experiments") : name()} wide close={controller.close} busy={false} back={goBack}>
    <div className="experiment-board">
      {!selected && !compare && <div className="experiment-board-controls">
        <div className="settings-nav" role="group" aria-label={t("实验范围", "Experiment scope")}>
          {(["space", "all", "archive"] as const).map((item) => <button type="button" key={item} aria-pressed={scope === item} onClick={() => setScope(item)}>
            {{ space: t("当前空间", "Current Space"), all: t("全部", "All"), archive: t("已归档", "Archived") }[item]}
          </button>)}
        </div>
        {controller.mac && (scope === "archive" ? <button type="button" className="icon-button"
          aria-label={t("刷新实验列表", "Refresh experiments")} onClick={controller.refresh}><RefreshCw aria-hidden="true" /></button>
          : <button type="button" className="compact experiment-update-all"
          disabled={Boolean(controller.busy)} onClick={() => void controller.updateAll(scope, matches)}>
          <RefreshCw aria-hidden="true" className={controller.updatingAll ? "spinner" : undefined} />
          {controller.updatingAll ? t("正在更新", "Updating") : t("一键更新", "Update experiments")}
        </button>)}
        <button type="button" className="compact" disabled={chosen.length < 2} onClick={() => setCompare(true)}>
          {t("对比", "Compare")}{chosen.length > 0 && " · " + chosen.length}
        </button>
        <label className="experiment-search"><Search aria-hidden="true" /><input type="search" value={query}
          aria-label={t("搜索实验", "Search experiments")} placeholder={t("搜索实验、目标或机器", "Search experiments, goals, or machines")}
          onChange={(event) => setQuery(event.target.value)} /></label>
      </div>}
      {!selected && !compare && scope !== "archive" && controller.batchResult && <p className="settings-note experiment-update-summary" role="status">
        {batchSummary(controller.batchResult)}
      </p>}
      {controller.error && <p className="detail-inline-error" role="alert">{controller.error}</p>}
      {compare ? <CompareExperiments rows={chosen} /> : selected ? <ExperimentDetail key={controller.selection} record={selected} controller={controller} actions={actions} />
        : !rows.length ? <p className="settings-note">{filter ? t("没有匹配的实验。", "No matching experiments.") :
          t("暂无实验。开启会话实验记录后，可复制指令让 Agent 登记。", "No experiments. Enable session tracking, then copy the instructions for the Agent.")}</p>
        : grouped.filter((group) => group.rows.length).map((group) => <section className="experiment-section" key={group.label}>
          <h3>{group.label} <small>{group.rows.length}</small></h3>
          {group.rows.map((record) => {
            const key = experimentKey(record);
            return <ExperimentCard key={key} record={record} controller={controller} actions={actions} checked={checked.includes(key)}
              toggle={() => setChecked((items) => items.includes(key) ? items.filter((item) => item !== key) : [...items, key].slice(-6))} />;
          })}
        </section>)}
    </div>
  </Dialog>;
}

function batchSummary({ collected, missed, unavailable }: NonNullable<ExperimentsController["batchResult"]>) {
  if (!collected && !missed && !unavailable) return t("没有可更新的实验。", "No experiments to update.");
  return [
    t(`已采集 ${collected} 项实验`, `Collected ${collected} ${collected === 1 ? "experiment" : "experiments"}`),
    missed > 0 && t(`${missed} 项未采集`, `${missed} could not be collected`),
    unavailable > 0 && t(`${unavailable} 台机器无法读取`, `${unavailable} unavailable ${unavailable === 1 ? "machine" : "machines"}`),
  ].filter(Boolean).join(" · ");
}

export const experimentStagedMessage = restoreMessage;
