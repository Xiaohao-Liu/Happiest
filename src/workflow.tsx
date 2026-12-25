import { MemoryPanel } from "./memory-panel";
import { useExperience } from "./recall";
import { useState } from "react";
import { ChevronLeft, Workflow } from "lucide-react";
import { Autopilot, checks } from "./autopilot";
import { briefing, column, fields, initial, type Controls, type Coordination, type Flow, type Memory, type Step } from "./coordination";
import { Composer, rank } from "./dispatch";
import type { OverviewGroup, OverviewMember, OverviewSource } from "./overview-data";
import { uiText as t } from "./ui-language";
import { mobileClient } from "./native";

type Props = { g: OverviewGroup; state: Coordination; controls: Controls; fleet: OverviewMember[] };
function Editor({ g, state, controls, fleet }: Props) {
  const { workflow: flow, proposal, memory } = state;
  const [draft, setDraft] = useState<{ revision: number; flow: Flow }>();
  const [notes, setNotes] = useState<{ revision: number; memory: Memory }>();
  const [error, report] = useState("");
  const [note, comment] = useState("");
  const [tab, select] = useState("workflow");
  const choices = rank(g.members, fleet);
  const experience = useExperience({group:g.id,query:[g.name,memory.goal].join(" "),enabled:tab === "workflow" && !!g.monitor?.enabled});
  const name = (id: string) => {
    const member = g.members.find(m => m.session.id === id);
    return member?.role || member?.session.title || id;
  };
  const step = flow.steps[flow.index];
  const next = g.members.find(m => m.session.id === step?.member);
  const fresh = (): Step => ({ member: choices[0]?.s.id || g.members[0]?.session.id || "", text: "", gate: false });
  const save = async (kind: string, data = {}, done?: () => void) => {
    report("");
    try { await controls.save(g.group, { kind, revision: state.revision, ...data }); done?.(); }
    catch (error) { report(String(error)); }
  };
  const draftFlow = draft?.flow;
  function change(steps: Step[]) {
    if (draft) setDraft({ ...draft, flow: { ...draft.flow, steps } });
  }
  const pending = proposal.pending && Date.now()/1000 - (proposal.at || 0) < 420;
  const tabs = { workflow: t("工作流", "Workflow"), memory: t("项目记忆", "Memory"),
    ...(!mobileClient && { autopilot: "Autopilot" }), history: t("变更记录", "History") };
  const actions: Record<string,string> = { workflow: t("设置工作流", "Workflow changed"), memory: t("更新记忆", "Memory updated"),
    verify: t("验收通过", "Verified"), advance: t("推进", "Advanced"), return: t("退回", "Returned") };
  return <article className="co-stack">
    <div className="co-row">{Object.entries(tabs).map(([id, label]) =>
      <button key={id} aria-pressed={tab === id} onClick={() => select(id)}>{label}</button>)}</div>
    {(error || controls.error) && <p role="alert">{controls.error || error}</p>}
    {tab === "workflow" && <>
      <div className="co-row">
        {!draft && <button onClick={() => setDraft({ revision: state.revision, flow })}>{t("编辑工作流", "Edit workflow")}</button>}
        <button disabled={!g.monitor?.enabled || controls.busy || pending} onClick={() => void save("generate",{experience:experience.text}, () => experience.record("Monitor · "+g.name))}>
          {pending ? t("Monitor 制定中…", "Drafting…") : t("让 Monitor 制定", "Ask Monitor to draft")}</button>
        {proposal.draft && <button onClick={() => setDraft({ revision: state.revision, flow: proposal.draft! })}>
          {t("载入草稿", "Load draft")} · {new Date(proposal.at! * 1000).toLocaleTimeString()}</button>}
        {!g.monitor?.enabled && <small>{t("请先在 Tied 设置启用 Monitor", "Enable Monitor in Tied settings first")}</small>}
        {proposal.error && <small>{proposal.error}</small>}
      </div>
      {g.monitor?.enabled && experience.panel && <div><small>Monitor</small>{experience.panel}</div>}
      {draft && draftFlow ? <>
        <select value={draftFlow.mode} aria-label={t("协作方式", "Workflow mode")} onChange={e => {
          const mode = e.target.value as Flow["mode"];
          setDraft({ ...draft, flow: { mode, index: 0, steps: mode === "free" ? [] : mode === "lead" ? [draftFlow.steps[0] || fresh()] :
            draftFlow.steps.length ? draftFlow.steps : [fresh()] } });
        }}>
          <option value="free">{t("自由协作", "Free collaboration")}</option>
          <option value="lead">{t("负责人统筹", "Lead agent")}</option>
          <option value="sequence">{t("顺序执行", "Sequential")}</option>
        </select>
        {draftFlow.steps.map((s,i,steps) => {
          const update = (p: Partial<Step>) => change(steps.map((r,j) => i === j ? { ...s, ...p } : r));
          return <article key={i}>
            <div className="co-row"><strong>#{i+1}</strong><label><input type="checkbox" checked={s.gate} onChange={e => update({ gate: e.target.checked })} /> {t("人工验收", "Manual gate")}</label>
              {i > 0 && <button onClick={() => { const reordered = [...steps]; reordered.splice(i,1); reordered.splice(i-1,0,s); change(reordered); }}>{t("上移", "Move up")}</button>}
              {steps.length > 1 && <button onClick={() => change(steps.filter((_,j) => i !== j))}>{t("移除", "Remove")}</button>}
            </div>
            <select aria-label={t("执行成员", "Assignee")} value={s.member} onChange={e => update({ member: e.target.value })}>
              {!choices.some(c => c.s.id === s.member) && <option value={s.member}>{name(s.member)} · {t("不可用", "Unavailable")}</option>}
              {choices.map(({ s, label }, j) => <option key={s.id} value={s.id}>{j ? "" : t("推荐 · ", "Suggested · ")}{label}</option>)}
            </select>
            <textarea rows={2} value={s.text} maxLength={400} placeholder={t("要求与验收条件", "Instructions and acceptance criteria")} onChange={e => update({ text: e.target.value })} />
          </article>;
        })}
        <div className="co-row">
          {draftFlow.mode === "sequence" && draftFlow.steps.length < 12 && <button onClick={() => change([...draftFlow.steps, fresh()])}>{t("＋ 步骤", "+ Step")}</button>}
          <button disabled={!g.connected || controls.busy || draftFlow.steps.some(s => !s.text.trim() || !s.member)}
            onClick={() => void save("workflow", { revision: draft.revision, workflow: draftFlow }, () => setDraft(undefined))}>{t("保存并从头开始", "Save and restart")}</button>
          <button onClick={() => setDraft(undefined)}>{t("取消", "Cancel")}</button>
        </div>
      </> : <>
        <small>{flow.mode === "free" ? t("自由协作", "Free collaboration") : flow.mode === "lead" ? t("负责人统筹", "Lead agent") : t("顺序执行", "Sequential")} · {t("保留现有 Tied 通信权限", "Existing Tied routing permissions apply")}</small>
        {flow.mode !== "free" && <small>{t("自动填入只面向当前负责人，验收时暂停。操作不会自动提交。", "Auto-fill follows the current assignee and pauses at gates. Submission stays manual.")}</small>}
        {flow.steps.map((s,i) => <div key={i} className="co-step" data-current={i === flow.index}>
          <small>{i < flow.index ? "✓" : i+1} · {name(s.member)} {s.gate && t(" · 人工验收", " · Manual gate")}</small>
          <p>{s.text}</p>
        </div>)}
        {!step && flow.steps.length > 0 && <strong>{t("工作流已完成", "Workflow complete")}</strong>}
        {step && !next && <small>{t("成员已变化，请编辑工作流。", "Member missing. Edit workflow.")}</small>}
        {(flow.mode === "free" || next) && <Composer memoryGroup={g.id} memoryQuery={step?.text || g.name} key={state.revision} members={g.members} fleet={fleet} controls={controls} fixed={!!next} target={next?.session.key}
          text={step ? [step.text, state.history.at(-1)?.note, briefing(memory)].filter(Boolean).join("\n\n") : ""} />}
        {!!flow.steps.length && <>
          <input maxLength={200} value={note} placeholder={t("交接说明、验证证据或退回原因", "Handoff, evidence or reason for return")} onChange={e => comment(e.target.value)} />
          <div className="co-row">
            {!!flow.index && <button disabled={controls.busy} onClick={() => void save("return", { note }, () => comment(""))}>{t("退回上一步", "Previous step")}</button>}
            {step && <button disabled={controls.busy || !next || (step.gate && !note.trim())} onClick={() => void save(step.gate ? "verify" : "advance", { note }, () => comment(""))}>
              {step.gate ? t("验收通过", "Verify") : t("完成此步", "Complete step")}</button>}
          </div>
        </>}
      </>}
    </>}
    {tab === "memory" && <>
      <small>{t("工作流、轮转和成员启动时使用。Monitor 不会改写这些内容。", "Used for handoffs, rotation and member startup. Only you can edit these notes.")}</small>
      {Object.entries(fields()).map(([key,label]) => <label key={key}>{label}
        <textarea rows={2} maxLength={400} value={(notes?.memory || memory)[key as keyof Memory] || ""} onChange={e =>
          setNotes({ revision: notes?.revision ?? state.revision, memory: { ...(notes?.memory || memory), [key]: e.target.value } })} /></label>)}
      <div className="co-row">
        <button disabled={!notes || controls.busy || !g.connected} onClick={() => void save("memory", notes, () => setNotes(undefined))}>{t("保存记忆", "Save memory")}</button>
        <button disabled={!notes} onClick={() => setNotes(undefined)}>{t("放弃更改", "Discard")}</button>
      </div>
      <MemoryPanel embedded projects={[g]} members={g.members}/>
    </>}
    {tab === "autopilot" && <Autopilot g={g} controls={controls} />}
    {tab === "history" && (!state.history.length ? t("暂无变更", "No changes") : [...state.history].reverse().map((r,i) =>
      <div key={i}><small>{new Date(r.at*1000).toLocaleString()} · {actions[r.kind]} · {r.index}</small><p>{r.note}</p></div>))}
  </article>;
}

export function Board({ projects, fleet, controls, inboxes, settings, initialId }: {
  initialId: string;
  projects: OverviewGroup[]; fleet: OverviewMember[]; controls: Controls; inboxes: OverviewSource["inboxes"]; settings: (id: string) => void;
}) {
  const [id, choose] = useState(initialId);
  const [list, toggle] = useState(false);
  const rows = checks.useRows();
  const active = projects.find(g => g.id === id);
  const state = (g: OverviewGroup) => inboxes[g.id]?.coordination || initial;
  const columns = [t("等待", "Waiting"), t("进行中", "Working"), t("阻塞", "Blocked"), t("待验收", "Verify"), t("已完成", "Done")];
  const card = (g: OverviewGroup) => {
    const flow = state(g).workflow;
    const check = rows.find(c => c.id === g.id);
    return <button key={g.id} className="co-tile" onClick={() => choose(g.id)}>
      <strong>{g.name}</strong><small>{g.spaceName} · {g.running.length}/{g.members.length} {t("运行", "active")}</small>
      <span>{flow.steps[flow.index]?.text || g.line || g.members[0]?.session.title}</span>
      {(list || !!(g.pending + g.issues.length) || !!flow.steps.length) && <small>
        {list && columns[column(g,flow)] + " · "}{g.pending + g.issues.length} {t("待处理", "requests")}{flow.steps.length ? " · " + flow.index + "/" + flow.steps.length : ""}</small>}
      {check && <small>Autopilot · {check.interval ? check.interval + " min" : t("暂停", "Paused")} · {check.history[0]?.status}</small>}
    </button>;
  };
  return <section className="co">
    <h3><Workflow />{active ? active.name : t("Tied 看板", "Tied board")}
      {active ? <><button onClick={() => choose("")}><ChevronLeft />{t("全部", "All")}</button>
        <button onClick={() => settings(id)}>Tied {t("设置", "settings")}</button></> :
      <button onClick={() => toggle(!list)}>{list ? t("看板", "Board") : t("列表", "List")}</button>}</h3>
    {!projects.length && <small>{t("当前范围没有 Tied 组", "No Tied groups in this scope")}</small>}
    {active ? <Editor key={active.id} {...{ g: active, state: state(active), controls, fleet }} /> :
      list ? projects.map(card) : <div className="co-board">{columns.map((title,i) => {
        const group = projects.filter(g => column(g,state(g).workflow) === i);
        return <div key={title}><h3>{title} <small>{group.length}</small></h3>{group.map(card)}</div>;
      })}</div>}
  </section>;
}
