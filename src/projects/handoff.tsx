import { Check, ClipboardCheck, Copy, File, Send, Terminal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AgentLogo } from "../agent-logo";
import { agentNames } from "../agents";
import { uiText as t } from "../ui-language";
import { workspaceState } from "../workspace-client";
import { blank, changeReferences, copyFile, deliver, draftKey, draftText, material, readDraft, storeDraft, validDraft, type Draft, type Material, type Saved } from "./delivery";
import { limit, sizeLabel } from "./file-source";
import { isMaterial, type Graph } from "./graph";
import { sessionIdentity, type ProjectFile } from "./model";
import { errorMessage, when, type Context } from "./types";

export type Selection = { items: Material[]; recipient?: string };
type Props = { projectPicker?:(items:Material[])=>React.ReactNode; ctx: Context; graph: Graph; selection: Selection; change: (selection: Selection) => void; done: () => void };
export function Handoff(props: Props) {
  const { ctx, graph, selection } = props;
  const [failure, report] = useState("");
  const { members, doc } = ctx.project;
  const targets = members.map(m => m.session);
  const target = targets.find(s => sessionIdentity(s) === selection.recipient);
  const materials = graph.nodes.filter(isMaterial);
  const { items } = selection;
  function change(next: Selection) {
    if (target && next.recipient === selection.recipient && !changeReferences({ items, target, project: doc.id, epoch: workspaceState().epoch }, next.items)) {
      report(t("无法保存草稿，已保留原选择。", "Unable to save draft. Original selection kept.")); return;
    }
    report(""); props.change(next);
  }
  const choose = <div className="pc-target">
    {failure && <p role="alert">{failure}</p>}
    {props.projectPicker?.(items)}
    <label>{t("接收会话", "Recipient")}
      <select value={selection.recipient || ""} onChange={e => change({ ...selection, recipient: e.target.value })}>
        <option value="">{t("选择一名 Agent", "Choose an agent")}</option>
        {targets.map(s => <option key={s.key} value={sessionIdentity(s)} disabled={s.exited || s.offline}>
          {s.title} · {s.machine} · {agentNames[s.agent]}</option>)}
      </select>
    </label>
    {target ? <div title={target.id}><AgentLogo agent={target.agent} />{target.machine}{ctx.source.writable && <small>{target.cwd}</small>}</div> :
      selection.recipient && <p role="alert">{t("原接收会话已变化，请重新选择。", "The previous session changed. Reselect the recipient.")}</p>}
    <details className="pc-attach"><summary>{t("选择资料", "Choose references")} · {items.length}</summary>
      {materials.map(n => <label key={n.id}><input type="checkbox" checked={items.some(m => m.id === n.id)}
        onChange={e => change({ ...selection, items: e.target.checked ? [...items, material(n)] : items.filter(m => m.id !== n.id) })} />
        <span>{n.title} · {n.note ? n.note.text.slice(0, 36) : n.subtitle}</span></label>)}
      {!materials.length && <small>{t("先固定文件或写一条便签。", "Pin a file or write a note first.")}</small>}
    </details>
  </div>;
  if (!target) return choose;
  const draft: Draft = { items, epoch: workspaceState().epoch, project: doc.id, target };
  return <Review key={draftKey(draft).scope} {...props} change={change} draft={draft}>{choose}</Review>;
}

function Review({ ctx, graph, selection, change, draft, done, children }: Props & { draft: Draft; children: React.ReactNode }) {
  const { items, target } = draft;
  const [saved, update] = useState(() => readDraft(draft));
  const [error, fail] = useState("");
  const [confirm, ask] = useState("");
  const [copies, put] = useState<Record<string, ProjectFile>>({});
  const [copying, setCopying] = useState(false);
  const mounted = useRef(true), lock = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const uncertain = saved.state === "uncertain";
  const busy = copying || saved.state === "sending";
  const cross = (m: Material) => !!m.file && graph.byId.get(m.id)?.member?.session.machineId !== target.machineId;
  const missing = items.some(m => cross(m) && !copies[m.id] && !saved.excerpts[m.id]?.trim());
  const changed = items.some(m => {
    const node = graph.byId.get(m.id);
    return !node || node.version !== m.version || (m.run && material(node).text !== m.text) || (m.note && m.text !== node.note?.text) || (m.file && !node.member) ||
      (m.ownerIdentity && (!node.member || sessionIdentity(node.member.session) !== m.ownerIdentity));
  });
  const text = draftText(draft, saved, copies);
  const canSend = !busy && !uncertain && !missing && !changed && !confirm && validDraft(text) && ctx.source.writable &&
    !ctx.project.doc.archived && !target.exited && !target.offline && !ctx.source.controls.busy && saved.state === "editing";
  function edit(next: Saved) {
    if (lock.current) return;
    update(next);
    fail(storeDraft(draft, next) ? "" : t("未保存草稿，请检查本机存储。", "Draft not saved. Check device storage."));
  }
  async function transfer(m: Material) {
    if (lock.current || confirm !== m.id) return;
    lock.current = true; setCopying(true); fail("");
    try {
      const copy = await copyFile(draft, m, ctx, () => mounted.current);
      if (mounted.current) put({ ...copies, [m.id]: copy });
    } catch (e) { fail(errorMessage(e)); }
    finally { lock.current = false; setCopying(false); ask(""); }
  }
  async function stage() {
    if (lock.current || !canSend) return;
    lock.current = true; fail("");
    try {
      await deliver(draft, ctx, text, copies, saved, next => {
        update(next);
        if (next.state === "filled") done();
      }, () => mounted.current);
    } finally { lock.current = false; }
  }
  return <div className="pc-handoff">
    <fieldset disabled={busy || uncertain}>{children}
      {items.map(m => <div className="pc-reference" key={m.id}>
        <div><File /><b>{m.title}</b><small>{m.file ? sizeLabel(m.file.size) : null}</small>
          <button className="icon-button" aria-label={t("移除", "Remove") + " " + m.title}
            onClick={() => change({ ...selection, items: items.filter(item => item.id !== m.id) })}><X /></button>
        </div>
        {m.file && <small>{graph.byId.get(m.id)?.member?.session.machine} · {m.file.path} · {m.file.modifiedAt && when(m.file.modifiedAt)}</small>}
        {cross(m) && m.file && (copies[m.id] ? <p><Check />{t("副本已核对", "Copy verified")} · {copies[m.id].path}</p> :
          <>
            <textarea rows={2} aria-label={t("跨机摘录", "Cross-machine excerpt")} placeholder={t("仅传这段摘录，原路径不会发送", "Excerpt only. Original path stays private.")}
              value={saved.excerpts[m.id] || ""} onChange={e => edit({ ...saved, excerpts: { ...saved.excerpts, [m.id]: e.target.value } })} />
            {!target.paired && m.file.size != null && m.file.size <= limit && (confirm === m.id ? <div className="pc-copy">
              <p>{t("将完整文件复制到", "Copy the full file to")} {target.machine} · {target.cwd} · {sizeLabel(m.file.size)}。
                {t("会创建独立副本，取消草稿后副本仍保留。", "A separate copy will remain even if this draft is cancelled.")}</p>
              <button className="compact" onClick={() => ask("")}>{t("取消", "Cancel")}</button>
              <button className="primary compact" onClick={() => void transfer(m)}>{copying ? t("复制中…", "Copying…") : t("确认复制", "Confirm copy")}</button>
            </div> : <button className="text-button" onClick={() => ask(m.id)}><Copy />{t("复制原文件…", "Copy original…")}</button>)}
          </>)}
      </div>)}
      <label>{t("给 Agent 的指令", "Instructions")}
        <textarea rows={4} value={saved.instruction} onChange={e => edit({ ...saved, instruction: e.target.value, error: "" })}
          placeholder={t("希望它核对或完成什么？", "What should the agent check or do?")} /></label>
    </fieldset>
    <div className="pc-review"><strong>{t("将填入 CLI 的完整文本", "Exact CLI draft")}</strong><small>{Array.from(text).length} / 2400</small></div>
    <pre>{text || "—"}</pre>
    {text && !validDraft(text) && <p role="alert">{t("请缩短草稿到 2,400 字以内，并移除空白指令或控制字符。", "Use up to 2,400 characters with text and no terminal control codes.")}</p>}
    {missing && <p>{t("跨机器文件需要填写摘录或先确认复制。", "Add an excerpt or confirm a copy for each remote file.")}</p>}
    {changed && <p role="alert">{t("有资料已变化或失联，请移除后重新选择。", "A reference changed or disconnected. Remove and reselect it.")}</p>}
    {ctx.project.doc.archived && <p role="alert">{t("项目已归档，恢复后可交给 Agent。", "Restore this archived project to hand off to an agent.")}</p>}
    {!ctx.source.writable && <p role="alert">{t("工作区只读或离线。", "Workspace is read-only or offline.")}</p>}
    {(error || saved.error) && <p role="alert">{error || saved.error}</p>}
    <small>{t("私人草稿仅保存在本机。填入后由你按回车。", "Private draft on this device. Press Enter yourself after reviewing.")}</small>
    {uncertain ? <div className="pc-actions">
      <button className="compact" onClick={() => ctx.actions.open(target.key)}><Terminal />{t("核对终端", "Check CLI")}</button>
      <button className="compact" onClick={() => edit({ ...saved, state: "editing", error: "" })}><ClipboardCheck />{t("我已核对，继续编辑", "Checked, edit draft")}</button>
      <button className="text-button" onClick={() => { edit(blank()); done(); }}>{t("已填入，清除本地草稿", "Already filled, clear draft")}</button>
    </div> : <div className="pc-submit"><button className="primary pc-stage" disabled={!canSend} onClick={() => void stage()}><Send />
      {saved.state === "sending" ? t("核对并填入中…", "Checking and filling…") : t("填入 CLI，等待回车", "Fill CLI without submitting")}</button></div>}
  </div>;
}
