import { useState } from "react";
import { ArrowRight, BookOpen, ChevronRight, Code2, DoorOpen, SquareDashed, type LucideIcon } from "lucide-react";
import type { Coordination } from "./coordination";
import { defaultCharter, workflowTasks, type RoomCall, type RoomGroup } from "./tied-room";
import { mapRoles, roomTemplates, templateTasks } from "./tied-room-templates";
import { Avatar, memberOptions, Pick, radioKeys, Stepper, Switch } from "./tied-room-controls";
import { uiText as t, getUiLanguage } from "./ui-language";

const lines = (text: string) => text.split("\n").map(line => line.trim()).filter(Boolean);
const templateIcon: Record<string, LucideIcon> = { "paper-company": BookOpen, "software-team": Code2 };

/** Open a room for a Tied group: goal, deliverables, charter, budget and the first tasks (lead, template roles or workflow). */
export function RoomOpen({ g, coordination, call, close, meeting = false }: {
  g: RoomGroup; coordination?: Coordination; call: RoomCall; close?: () => void; meeting?: boolean;
}) {
  const members = g.members.map(m => ({ id: m.session.id, role: m.role || m.session.title || m.session.id }));
  const [templateId, setTemplateId] = useState("");
  const template = roomTemplates.find(item => item.id === templateId);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [goal, setGoal] = useState(coordination?.workflow.steps.length || meeting ? "" : g.line || "");
  const [deliverables, setDeliverables] = useState("");
  const [charter, setCharter] = useState(defaultCharter);
  const [extra, setExtra] = useState("");
  const [lead, setLead] = useState(members[0]?.id ?? "");
  const [wakes, setWakes] = useState(80);
  const [hours, setHours] = useState(12);
  const [floor, setFloor] = useState(10);
  const [pingPong, setPingPong] = useState(6);
  const flow = coordination?.workflow;
  const [fromWorkflow, setFromWorkflow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const zh = getUiLanguage() === "zh";
  function choose(id: string) {
    setTemplateId(id);
    const next = roomTemplates.find(item => item.id === id);
    if (!next) return;
    const roles = mapRoles(next, members);
    setMapping(roles);
    if (!goal.trim()) setGoal(next.goal);
    if (!deliverables.trim()) setDeliverables(next.deliverables.join("\n"));
    setExtra(next.charter.join("\n"));
    if (roles[next.lead]) setLead(roles[next.lead]!);
  }
  const tasks = fromWorkflow && flow ? workflowTasks(flow.steps.slice(flow.index), flow.mode === "sequence")
    : template ? templateTasks(template, mapping) : [];
  async function submit() {
    setBusy(true);
    setError("");
    try {
      await call(g.id, "room_open", { goal: goal.trim(), deliverables: lines(deliverables), charter: [...charter, ...lines(extra)],
        budget: { wakes, hours, warn: 0.8, quotaFloor: floor }, lead: lead || null, pingPong, template: template?.id ?? null, tasks });
      close?.();
    } catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  }
  const people = memberOptions(g);
  const member = (id: string) => g.members.find(item => item.session.id === id);
  const choices = [{ id: "", icon: SquareDashed, name: t("从目标开始", "Start from a goal"), roles: [t("指定负责人", "Pick a lead")] },
    ...roomTemplates.map(item => ({ id: item.id, icon: templateIcon[item.id] ?? BookOpen, name: zh ? item.name[0] : item.name[1],
      roles: item.roles.map(role => zh ? role.label[0] : role.label[1]) }))];
  // The lead meeting is a round of the coordinator's room: the topic is the goal and the coordinator leads. No templates.
  if (meeting) return <article className="room-open" data-meeting="">
    <header className="room-open-head">
      <strong>{t("开启负责人会议", "Start a lead meeting")}</strong>
      <p>{t("协调组只读各组的最近终端输出、Room、Monitor 和 Todos（疑似密钥自动遮蔽，每次读取留记录），在留言里汇报，向下的每个动作都以决策卡交给你逐张确认。开会时会刷新各组负责人，并静默恢复可恢复的会话，不发任何指令。",
        "The coordinator reads each group's recent terminal output, room, Monitor and Todos (likely secrets masked, every read logged), reports in comments, and brings each downward action to you as a card to confirm one by one. Starting refreshes every lead and quietly resumes sessions that can be resumed, without sending input.")}</p>
    </header>
    <label className="room-field"><span>{t("会议议题", "Meeting topic")}</span>
      <textarea rows={3} value={goal} maxLength={1200} placeholder={t("例如：统筹本周论文投稿、消融实验与闲置组清理", "For example: plan this week's submission, ablations and idle groups")}
        onChange={event => setGoal(event.target.value)} /></label>
    <div className="room-field"><span>{t("主持", "Host")}<small>{t("读取各组活动、汇报并提出动作", "Reads activity, reports and proposes actions")}</small></span>
      <Pick label={t("主持", "Host")} value={lead} onChange={setLead} options={people} /></div>
    {error && <p role="alert">{error}</p>}
    <div className="room-actions room-open-actions">
      {close && <button type="button" className="room-secondary" disabled={busy} onClick={close}>{t("取消", "Cancel")}</button>}
      <button type="button" className="room-primary room-wide" disabled={busy || !goal.trim() || !lead} onClick={() => void submit()}>
        <DoorOpen />{busy ? t("正在开启…", "Starting…") : t("开启负责人会议", "Start lead meeting")}</button>
    </div>
  </article>;
  return <article className="room-open">
    <header className="room-open-head">
      <strong>{t("开启 Room", "Open a room")}</strong>
      <p>{t("成员按任务自主协作，彼此的消息不再逐条审批，但只沿已设置的连线派活。重要决定会以决策卡交给你，回答后自动提交给成员。",
        "Members work through tasks on their own without per-message approval, only along the group's routes. Key decisions come to you as cards; your answers go back automatically.")}</p>
    </header>
    <div className="room-templates" role="radiogroup" aria-label={t("模板", "Template")}>
      {choices.map(({ id, icon: Icon, name, roles }) => <button key={id || "none"} type="button" role="radio" aria-checked={templateId === id}
        tabIndex={templateId === id ? 0 : -1} disabled={busy}
        onKeyDown={event => radioKeys(event, id, choices.map(choice => choice.id), next => next ? choose(next) : setTemplateId(""))}
        className="room-template" onClick={() => id ? choose(id) : setTemplateId("")}>
        <span className="room-template-icon"><Icon aria-hidden="true" /></span>
        <strong>{name}</strong>
        <small>{roles.join(" · ")}</small>
      </button>)}
    </div>
    {template && <section className="room-group-box" aria-label={t("角色对应的成员", "Members for each role")}>
      <h4>{t("角色对应的成员", "Who plays each role")}</h4>
      {template.roles.map(role => <div key={role.key} className="room-role-row">
        <span>{zh ? role.label[0] : role.label[1]}</span>
        <ArrowRight aria-hidden="true" />
        <Pick chip label={zh ? role.label[0] : role.label[1]} value={mapping[role.key] ?? ""} options={people} onChange={value => {
          setMapping({ ...mapping, [role.key]: value });
          if (role.key === template.lead) setLead(value);
        }} />
      </div>)}
    </section>}
    <label className="room-field"><span>{t("目标", "Goal")}</span>
      <textarea rows={3} value={goal} maxLength={1200} placeholder={t("房间要完成什么，怎样算完成", "What the room should achieve, and when it is done")} onChange={event => setGoal(event.target.value)} /></label>
    <label className="room-field"><span>{t("交付物", "Deliverables")}<small>{t("每行一项", "One per line")}</small></span>
      <textarea rows={3} value={deliverables} placeholder={t("例如：论文 PDF、实验脚本", "For example: paper PDF, experiment scripts")} onChange={event => setDeliverables(event.target.value)} /></label>
    <div className="room-field"><span>{t("负责人", "Lead")}<small>{t("拆分目标并派活", "Splits the goal and assigns work")}</small></span>
      <Pick label={t("负责人", "Lead")} value={lead} onChange={setLead}
        options={[{ value: "", label: t("不设负责人", "No lead"), description: t("按模板或工作流直接派活", "Tasks come from the template or workflow") }, ...people]} /></div>
    {!!flow?.steps.length && <Switch checked={fromWorkflow} onChange={setFromWorkflow} label={t("从工作流生成任务", "Create tasks from the workflow")}
      hint={t("负责人、顺序和验收要求照搬", "Keeps assignees, order and acceptance")} />}
    {!!tasks.length && <section className="room-group-box room-preview" aria-label={t("开启时创建的任务", "Tasks created on open")}>
      <h4>{t("开启时创建的任务", "Tasks created on open")}</h4>
      <ol>{tasks.map((task, index) => <li key={index}>
        <span className="room-preview-index">{index + 1}</span>
        <span className="room-preview-title">{task.title}{task.after.length ? <small>{t("等前置任务", "After earlier tasks")}</small> : null}</span>
        <Avatar member={member(task.to)} size="sm" /><small>{member(task.to)?.role || member(task.to)?.session.title}</small>
      </li>)}</ol>
    </section>}
    <details className="room-disclosure">
      <summary><ChevronRight aria-hidden="true" />{t("章程", "Charter")}<small>{t(`${charter.length + lines(extra).length} 项决定必须交给你`, `${charter.length + lines(extra).length} decisions come to you`)}</small></summary>
      {defaultCharter.map(item => <label key={item} className="room-option room-check">
        <input type="checkbox" checked={charter.includes(item)} onChange={event => setCharter(event.target.checked ? [...charter, item] : charter.filter(value => value !== item))} />
        <span>{item}</span></label>)}
      <label className="room-field"><span>{t("其他", "More")}<small>{t("每行一项", "One per line")}</small></span>
        <textarea rows={2} value={extra} onChange={event => setExtra(event.target.value)} /></label>
    </details>
    <details className="room-disclosure">
      <summary><ChevronRight aria-hidden="true" />{t("预算", "Budget")}<small>{t(`${wakes} 次唤醒 · ${hours} 小时`, `${wakes} wakes · ${hours} h`)}</small></summary>
      <Stepper label={t("唤醒次数", "Wakes")} value={wakes} min={1} max={5000} step={10} unit={t("次", "wakes")} onChange={setWakes} />
      <Stepper label={t("开启时长", "Open hours")} value={hours} min={0.25} max={720} step={0.25} unit={t("小时", "h")} onChange={setHours} />
      <Stepper label={t("额度下限", "Quota floor")} hint={t("低于此比例时暂停唤醒", "Pause wakes below this share")} value={floor} min={0} max={90} unit="%" onChange={setFloor} />
      <Stepper label={t("两人来回上限", "Back-and-forth limit")} hint={t("超过后请你选择方向", "Then you choose a direction")} value={pingPong} min={2} max={40} unit={t("轮", "turns")} onChange={setPingPong} />
      <small className="room-quiet">{t("用到 80% 时提醒，用完自动暂停。", "Warns at 80% and pauses when used up.")}</small>
    </details>
    {error && <p role="alert">{error}</p>}
    <div className="room-actions room-open-actions">
      {close && <button type="button" className="room-secondary" disabled={busy} onClick={close}>{t("取消", "Cancel")}</button>}
      <button type="button" className="room-primary room-wide" disabled={busy || !goal.trim() || (!lead && !tasks.length)} onClick={() => void submit()}>
        <DoorOpen />{busy ? t("正在开启…", "Opening…") : t("开启 Room", "Open room")}</button>
    </div>
  </article>;
}
