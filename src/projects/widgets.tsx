import { Activity, AlertCircle, ArrowUpRight, CalendarPlus, CheckCheck, CircleDashed, DoorOpen, FileText, Gauge, Inbox, ListTodo, RefreshCw, Server, Settings2, Sparkles, SquareTerminal, StickyNote, Workflow } from "lucide-react";
import { useEffect, useState } from "react";
import { useActivity } from "../activity-state";
import { AgentLogo } from "../agent-logo";
import { agentNames } from "../agents";
import { spaceQuota } from "../agent-usage";
import { experimentKey, metricValues, type Experiment } from "../experiments-controller";
import { machineStateLabels } from "../machine-state";
import { BriefPanel, type Digest } from "../overview-brief";
import { taskKey } from "../overview-data";
import { IgnoreButton } from "../overview-ignore";
import { machineStatus, type FleetMachine, type MachineStatus } from "../remote-details";
import { roomDecisionCards } from "../room-decisions";
import { remaining, useQuotaReadings, type SpaceQuotaTarget } from "../space-quotas";
import { StateLabel, relative } from "../tied-board";
import { uiText as t } from "../ui-language";
import { sizeLabel } from "./file-source";
import { roomTaskLabel, type Item } from "./graph";
import { Sparkline } from "./home";
import { clamp, fileName } from "./model";
import { errorMessage, seconds, when, type Context } from "./types";

export function Icon({ node }: { node: Item }) {
  if (node.kind === "agent") return <AgentLogo agent={node.member!.session.agent} />;
  const Symbol = { goal: CheckCheck, jobs: SquareTerminal, run: Activity, note: StickyNote, machine: Server, quota: Gauge,
    file: FileText, todo: ListTodo, workflow: Workflow, room: DoorOpen, brief: Sparkles }[node.kind];
  return <Symbol />;
}

export function Status({ node, now }: { node: Item; now: number }) {
  if (node.kind === "agent") return <StateLabel state={node.member!.state} since={node.member!.since} now={now} />;
  return <small data-tone={node.tone}>{node.machine ? machineStateLabels[node.machine.state] : node.status || (node.at ? relative(now, node.at) : null)}</small>;
}

function Run({ run, full }: { run: Experiment; full: boolean }) {
  const progress = run.sample?.progress;
  const metrics = Object.entries(metricValues(run));
  const value = metrics.find(([k]) => k === run.metricKey) || metrics[0];
  return <div className="pc-experiment">
    {progress && <div className="pc-progress">
      <span><b>{progress.cur.toLocaleString()}</b>{progress.total > 0 && " / " + progress.total.toLocaleString()} {progress.unit}</span>
      {progress.total > 0 && <progress max={progress.total} value={clamp(progress.cur, 0, progress.total)} />}
    </div>}
    {value && <div><span>{value[0]}</span><b>{value[1]}</b></div>}
    {run.history?.length > 1 && <Sparkline values={run.history} />}
    {!progress && !value && <p>{run.meta.goal || run.meta.watch || t("暂无采样数据", "No sample yet")}</p>}
    {full && <>
      {metrics.filter(([k]) => k !== value?.[0]).map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}
      {run.meta.commit && <code>{run.meta.commit}{run.meta.dirty ? " · " + t("有未提交改动", "Local changes") : ""}</code>}
      {run.meta.command && <pre>{run.meta.command}</pre>}
      {!!run.sample?.lines?.length && <pre>{run.sample.lines.slice(-30).join("\n")}</pre>}
      {run.events.flatMap(e => e.artifacts || []).map((file, i) => <code key={i}>{file}</code>)}
    </>}
  </div>;
}

function Quota({ ctx, full }: { ctx: Context; full: boolean }) {
  const { source, project } = ctx;
  const targets = new Map<string, SpaceQuotaTarget>();
  for (const { session: s } of project.members) {
    if (!s.machineId || s.offline || (s.paired && !source.resources.pairedReady)) continue;
    const key = JSON.stringify([s.machineId, s.agent]);
    targets.set(key, { agent: s.agent, machineId: s.machineId, name: s.machine, pairedMac: !!s.paired, online: true });
  }
  const rows = [...targets.values()];
  const showMachine = full || new Set(rows.map(row => row.machineId)).size > 1;
  const { manual, refreshing } = useQuotaReadings({ targets: rows, desktop: ctx.desktop,
    enabled: source.active && source.writable && (full || !ctx.inspectingQuota) });
  return <div className="pc-limits">
    {rows.slice(0, full ? undefined : 3).map(target => {
      const quota = spaceQuota(target.machineId, target.pairedMac, target.agent);
      const pct = (amount?: number) => amount == null ? "—" : Math.round(remaining(amount)) + "%";
      return <div key={JSON.stringify([target.machineId, target.agent])}><AgentLogo agent={target.agent} />
        <span>{agentNames[target.agent]}{showMachine && " · " + target.name}</span>
        <small>5h {pct(quota.fiveHour?.usedPercent)} · 7d {pct(quota.weekly?.usedPercent)}{quota.creditPercent != null && " · " + t("额度 ", "Credit ") + pct(quota.creditPercent)}</small>
        {quota.failed && <AlertCircle />}</div>;
    })}
    {!rows.length && <p>{t("没有在线读数", "No online readings")}</p>}
    {full && <button className="text-button" disabled={!!refreshing || !source.writable} onClick={() => void manual()}><RefreshCw />{t("刷新余量", "Refresh limits")}</button>}
  </div>;
}

function Machine({ ctx, machine }: { ctx: Context; machine: FleetMachine }) {
  const [status, received] = useState<{ value: MachineStatus; at: number }>();
  const [error, fail] = useState("");
  const [refresh, reload] = useState(0);
  const [busy, loading] = useState(false);
  const { id, pairedMac } = machine;
  const active = useActivity() === "foreground" && machine.state === "online" && ctx.source.active && ctx.source.writable &&
    (!pairedMac || ctx.source.resources.pairedReady);
  useEffect(() => {
    if (!active) return;
    let current = true;
    loading(true); fail("");
    void machineStatus(id, pairedMac).then(value => { if (current) received({ value, at: seconds() }); })
      .catch(e => { if (current) fail(errorMessage(e)); }).finally(() => { if (current) loading(false); });
    return () => { current = false; };
  }, [id, pairedMac, active, refresh]);
  const s = status?.value;
  return <div className="pc-vitals">
    {status && s && <>
      <small>{when(status.at)} · {s.os} · {s.arch}</small>
      <div>CPU · {s.cores ?? "—"} {t("核", "cores")} · {t("负载", "Load")} {s.load?.toFixed(2) ?? "—"}</div>
      {!!s.memoryTotal && s.memoryUsed != null && <div>{t("内存", "Memory")} · {Math.round(s.memoryUsed / s.memoryTotal * 100)}%</div>}
      {s.gpus.map((gpu, i) => <div key={i}>{gpu.name} · {gpu.utilization != null ? gpu.utilization + "%" : "—"}
        {gpu.mine?.map(proc => {
          const m = ctx.project.members.find(m => m.session.machineId === id && m.session.id === proc.sessionId);
          return m && <button key={proc.pid} onClick={() => ctx.actions.open(m.session.key)}>
            {m.session.title} · PID {proc.pid} · {proc.name}<ArrowUpRight /></button>;
        })}
      </div>)}
    </>}
    {error && <p role="alert">{error}</p>}
    <button className="text-button" disabled={!active || busy} onClick={() => reload(refresh + 1)}><RefreshCw />{t("更新读数", "Refresh vitals")}</button>
  </div>;
}

/** Observe one existing surface, only on explicit request. Never attach, resize,
 * focus or send input while reading a preview. A replaced pane loses its mirror. */
export function TerminalMirror({ ctx, sessionKey }: { ctx: Context; sessionKey: string }) {
  const pane = ctx.source.terminal(sessionKey);
  const xterm = pane?.terminal.current, lease = pane?.active.current;
  const [lines, set] = useState("");
  const active = useActivity() === "foreground" && ctx.source.active && ctx.source.writable;
  useEffect(() => {
    set("");
    if (!active || !xterm || !pane || !lease) return;
    let timer = 0;
    const sample = () => {
      timer = 0;
      if (pane.active.current !== lease || pane.terminal.current !== xterm || !lease.ready || lease.sessionKey !== sessionKey) {
        set(""); return;
      }
      const buffer = xterm.buffer.active, output = [];
      for (let i = Math.max(0, buffer.length - Math.min(xterm.rows, 28)); i < buffer.length; i++)
        output.push(buffer.getLine(i)?.translateToString(true) || "");
      set(output.join("\n").trimEnd());
    };
    const schedule = () => { if (!timer) timer = window.setTimeout(sample, 200); };
    const parsed = xterm.onWriteParsed(schedule), resized = xterm.onResize(schedule);
    sample();
    return () => { window.clearTimeout(timer); parsed.dispose(); resized.dispose(); };
  }, [active, pane, xterm, lease, sessionKey]);
  return <div className="pc-terminal">
    <small>{t("已有终端 · 只读预览", "Existing terminal · read-only preview")}</small>
    {active && lines && lease?.sessionKey === sessionKey ? <pre>{lines}</pre> :
      <p>{t("暂无可预览画面，打开原终端可继续操作。", "No retained output. Open the original terminal to continue.")}</p>}
    <button className="compact" onClick={() => ctx.actions.open(sessionKey)}><SquareTerminal />{t("打开原终端", "Open terminal")}</button>
  </div>;
}

type Props = { node: Item; ctx: Context; full?: boolean };
export function Contents({ node, ctx, full = false }: Props) {
  const { actions: a } = ctx;
  const g = node.group;
  // Keep cards inexpensive even with hundreds of notes. Rich Markdown, links
  // and diagrams belong to the explicit detail preview.
  if (node.note) return <p>{node.detail.slice(0, 480).split(/(\*\*[^*\n]+\*\*)/g).map((part, i) =>
    i % 2 ? <strong key={i}>{part.slice(2,-2)}</strong> : part)}</p>;
  if (node.kind === "goal") return <p className="pc-goal">{node.detail}</p>;
  if (node.run) return <Run run={node.run} full={full} />;
  if (node.kind === "quota") return <Quota ctx={ctx} full={full} />;
  if (node.kind === "todo" && g) return <div className="pc-tasks">
    {g.todo.slice(0, full ? undefined : 3).map(card => {
      const member = g.members.find(m => m.session.id === card.member);
      return <div key={taskKey(g.id, card)}><CircleDashed />
        <button disabled={!member} title={card.text} onClick={() => member && a.open(member.session.key)}>
          {card.stale && t("待核实 · ", "Verify · ")}{card.title || card.text}</button>
        {full && a.plan && <button className="icon-button" title={t("带入 Todos 草稿", "Add to Todos draft")}
          onClick={() => a.plan!(g.name, card.text)}><CalendarPlus /></button>}
        {full && <IgnoreButton id={taskKey(g.id, card)} ignore={a.ignore} />}
      </div>;
    })}
    {!g.todo.length && <p>{t("暂无待做", "No open tasks")}</p>}
    {full && g.done.map(c => <div key={taskKey(g.id, c)}><CheckCheck />{c.title || c.text}<small>{relative(a.now, c.last)}</small></div>)}
  </div>;
  if (node.kind === "jobs") return <div className="pc-jobs">{node.member!.jobs.slice(0, full ? undefined : 2).map((job, i) =>
    <div key={i}><code>{job.name || job.cmd}</code><small>PID {job.pid} · {job.minutes}m {job.host}</small>
      {full && job.name && <pre>{job.cmd}</pre>}</div>)}</div>;
  if (node.kind === "room" && g) {
    const room = node.room;
    const { cards, held } = roomDecisionCards(room);
    return <div className="pc-room-data">
      <p>{node.detail}</p>
      {!full && !!cards.length && <span className="pc-ask"><Inbox />{cards[0].title}</span>}
      {room && <small>{room.doneCount ?? room.tasks.filter(task => task.status === "done").length} / {room.taskCount ?? room.tasks.length} {t("已完成", "done")}
        {room.lead && " · " + (g.members.find(m => m.session.id === room.lead)?.role || room.lead)}</small>}
      {full && <>
        {[...cards].map(card => <button className="pc-choice" key={card.id} onClick={() => a.room(g.id)}><Inbox />{card.title}</button>)}
        {!!held && <small>{t("另有 " + held + " 项待下发", held + " more to follow")}</small>}
        {room?.deliverables.map((delivery, i) => <div key={i}>{typeof delivery === "string" ? delivery : delivery.title + " · " + (delivery.status === "pending" ? t("待处理", "Pending") : roomTaskLabel(delivery.status))}</div>)}
        {room?.tasks.map(task => <button className="pc-choice" key={task.id} onClick={() => a.room(g.id)}>{task.title}<small>{roomTaskLabel(task.status)}</small></button>)}
      </>}
    </div>;
  }
  if (node.file) {
    const sample = node.member && !node.member.session.offline && !node.member.session.exited && ctx.samples?.get(node.id);
    return <div className="pc-file-ref">
      {sample && sample.revision === node.version ? <pre>{sample.text}</pre> : <code>{node.detail}</code>}
      <small>{sizeLabel(node.file.size)} · {node.file.modifiedAt ? when(node.file.modifiedAt) : "—"}</small>
    </div>;
  }
  if (node.kind === "brief" && full) return <Brief ctx={ctx} />;
  return <>
    <p>{node.detail || (node.member ? node.member.session.title : t("暂无监控摘要", "No monitor summary"))}</p>
    {full && node.machine && <Machine ctx={ctx} machine={node.machine} />}
    {full && g && node.kind === "workflow" && ctx.source.inboxes[g.id]?.coordination?.workflow.steps.map((s, i) =>
      <div key={i}>{i + 1}. {s.text} · {g.members.find(m => m.session.id === s.member)?.role || s.member}</div>)}
  </>;
}

function Brief({ ctx }: { ctx: Context }) {
  const [digest, set] = useState<Digest>({ provider: "codex" });
  return <BriefPanel projects={ctx.project.groups} scope={ctx.project.doc.id} active={ctx.source.active} desktop={ctx.desktop && ctx.source.writable}
    searching={false} digest={digest} change={set} plan={ctx.actions.plan} />;
}

export function OpenSource({ node: n, ctx, inspect }: Props & { inspect: () => void }) {
  const { actions: a } = ctx;
  if (n.kind === "goal") return <button onClick={() => ctx.edit(ctx.project.doc)}><Settings2 />{t("项目设置", "Project settings")}</button>;
  if (n.run) return <button onClick={() => ctx.source.experiments.show(experimentKey(n.run!))}><Activity />{t("实验详情", "Experiment")}</button>;
  if (n.kind === "agent" || n.kind === "jobs") return <button onClick={() => a.open(n.member!.session.key)}><SquareTerminal />{t("原终端", "Terminal")}</button>;
  if (n.kind === "room") return <button onClick={() => a.room(n.group!.id)}><DoorOpen />Room</button>;
  if (n.kind === "workflow") return <button onClick={() => a.workflow(n.group!.id)}><Workflow />{t("查看工作流", "Open workflow")}</button>;
  if (n.machine) return <button onClick={() => ctx.source.resources.details(n.machine!.id)}><Server />{t("机器详情", "Machine details")}</button>;
  if (n.kind === "quota") return <button onClick={ctx.resources}><Gauge />{t("全部余量", "All limits")}</button>;
  return <button onClick={inspect}><ArrowUpRight />{n.file ? t("预览", "Preview") : n.note ? t("编辑", "Edit") : t("详情", "Details")}</button>;
}

export function GroupLinks({ node: n, ctx }: Props) {
  const { actions: a } = ctx;
  const g = n.group || ctx.project.groups.find(g => n.member?.group?.id === g.id);
  if (!g) return null;
  return <div className="pc-actions">
    {n.kind !== "room" && <button onClick={() => a.room(g.id)}><DoorOpen />Room</button>}
    {n.kind !== "workflow" && <button onClick={() => a.workflow(g.id)}><Workflow />{t("工作流", "Workflow")}</button>}
    <button onClick={() => a.group(g.id)}><Settings2 />{t("Tied 设置", "Tied settings")}</button>
    {!!g.pending && <button onClick={() => a.group(g.id, "inbox")}><Inbox />{t("审批", "Review")} · {g.pending}</button>}
    {a.plan && <button onClick={() => a.plan!(g.name, n.detail || g.line || "")}><CalendarPlus />{t("带入计划草稿", "Draft plan")}</button>}
  </div>;
}
