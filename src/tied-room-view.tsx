import { useRoomAttachments } from "./room-attachments";
import { Fragment } from "react";
import { useCouncilThread } from "./council-task-target";
import { useSpaceVisibility } from "./retained-space";
import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowUp, Check, ClipboardCheck, ListTodo, MessageSquare, RotateCcw, StickyNote, X } from "lucide-react";
import { RoomArchive } from "./coord-archive";
import { RoomArtifacts } from "./room-artifacts";
import type { TaskHeader } from "./room-history";
import { roomStatusName, type RoomActivity, type RoomCall, type RoomGroup, type RoomSummary, type RoomTask } from "./tied-room";
import { relative } from "./tied-board";
import { memberOptions, Pick, Segmented, Stepper, TaskMark, taskOptions } from "./tied-room-controls";
import { uiText as t, getUiLanguage } from "./ui-language";
import "./tied-room.css";

// Parts of the Room panel: task thread, activity feed, composer and budget settings.

export const statusName = (status: RoomTask["status"]) => getUiLanguage() === "zh" ? roomStatusName[status][0] : roomStatusName[status][1];

export const flagName = (flag: string) => ({ stalled: t("连续无进展", "No progress"), uncertain: t("唤醒结果待核实", "Check the terminal"),
  filled: t("你正在输入，唤醒已填入未提交", "You were typing; the wake is filled, not sent"), attached: t("你正在查看，暂不唤醒", "You are viewing it"), quota: t("额度不足，暂停唤醒", "Low quota, wakes paused"),
  busy: t("等待 CLI 输入区可用（请检查草稿、提示或正在处理的操作）", "Waiting for an available CLI composer; check drafts, prompts or running work"), readonly: t("终端只读接管中", "Terminal is read-only") }[flag] ?? flag);

type Who = (id: string) => ReactNode;
const sendKey = (event: KeyboardEvent, send: () => void) => {
  if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing && event.keyCode !== 229) { event.preventDefault(); send(); }
};
const rowsFor = (text: string, max: number) => Math.min(max, Math.max(1, text.split("\n").length));

type Render = (text: string, by: string) => ReactNode;

export function Thread({ g, room, task: header, call, close, name, who, render }: { g: RoomGroup; room: RoomSummary; task: TaskHeader; call: RoomCall; close: () => void; name: (id: string) => string; who: Who; render?: Render }) {
  const visible = useSpaceVisibility();
  const thread = useCouncilThread(g.id, room.id, header.id, visible);
  const [rows, setRows] = useState<{ t: number; by: string; kind: string; text: string; attachments?: string[] }[]>();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<RoomTask>();
  const [olderComments, setOlderComments] = useState(false);
  const [readError, setReadError] = useState("");
  const [attempt, retry] = useState(0);
  const task = detail && detail.updatedAt >= header.updatedAt ? detail : header;
  const revision = header.updatedAt + ":" + room.activity.length + ":" + room.activity.at(-1)?.t;
  useEffect(() => {
    if (!visible) return;
    let live = true;
    setReadError("");
    call<{ task?: RoomTask; thread?: typeof rows; olderComments?: boolean }>(g.id, "room_view", { roomId: room.id, task: header.id }).then(result => {
      if (!live) return;
      if (result.task && result.task.id !== header.id) throw Error(t("任务已变更。", "Task changed."));
      setDetail(result.task);
      setOlderComments(!!result.olderComments);
      setRows(result.thread ?? []);
    }).catch(reason => { if (live) setReadError(String(reason)); });
    return () => { live = false; };
  }, [g.id, room.id, header.id, revision, call, visible, attempt]);
  const files = useRoomAttachments(call, g.id, visible && room.state !== "closed", busy, setError);
  const say = async () => {
    const body = text.trim() || files.fallback;
    if (!body || files.loading || busy || !visible) return;
    setBusy(true);
    setError("");
    try { await files.send({ roomId: room.id, kind: "say", task: task.id, text: body }); setText(""); retry(n => n + 1); }
    catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  };
  const status = async (next: string) => {
    if (!visible || busy) return;
    setBusy(true);
    try { await call(g.id, "room_user", { roomId: room.id, kind: "status", task: task.id, status: next }); }
    catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  };
  const finished = task.status === "done" || task.status === "cancelled";
  return <aside ref={thread} className="room-thread" aria-label={task.id}>
    <header>
      <button type="button" className="icon-button" aria-label={t("返回任务列表", "Back to tasks")} onClick={close}><ArrowLeft /></button>
      <span className="room-chip room-mono">{task.id}</span>
      <span className="room-thread-status" data-status={task.status}><TaskMark status={task.status} name={statusName(task.status)} />{statusName(task.status)}</span>
    </header>
    <h3 className="room-thread-title">{task.title}</h3>
    <div className="room-thread-meta">
      {task.assignee ? <>{who(task.assignee)}<span>{name(task.assignee)}</span></> : <span>{t("未指派", "Unassigned")}</span>}
      {!!task.blockedBy?.length && <span className="room-chip" data-tone="warning">{t("等待 ", "Waits on ") + task.blockedBy.join(", ")}</span>}
    </div>
    {task.accept && <div className="room-callout"><ClipboardCheck aria-hidden="true" /><div><small>{t("验收标准", "Acceptance")}</small><p>{task.accept}</p></div></div>}
    {readError && <div role="alert" className="room-read-error">{t("未能读取完整任务。", "Could not load the full task.")} {readError}
      <button type="button" className="room-secondary" onClick={() => retry(attempt + 1)}>{t("重试", "Retry")}</button></div>}
    <RoomArchive group={g.id} round={room.id} task={task.id} call={call} note={task.note} />
    {task.artifacts?.length ? <RoomArtifacts group={g.id} roomId={room.id} task={task.id} paths={task.artifacts} />
      : finished && rows && !readError && !task.note?.includes('"archive":') && <small className="room-quiet">{t("未登记交付物。", "No registered deliverables.")}</small>}
    {olderComments && <small className="room-quiet">{t("仅显示最近的留言。", "Only recent comments are shown.")}</small>}
    <div className="room-messages">{rows === undefined ? !readError && <small className="room-quiet">{t("正在读取…", "Loading…")}</small> : rows.map((row, index) =>
      <Fragment key={index}>{row.kind === "status" || row.kind === "system"
        ? <p key={index} className="room-msg-system"><span>{name(row.by)} · {row.text}</span></p>
        : <div key={index} className="room-msg" data-kind={row.kind} data-own={row.by === "user" || undefined}>
          {row.by !== "user" && who(row.by)}
          <div className="room-bubble"><small>{name(row.by)} · {new Date(row.t * 1000).toLocaleString([], { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</small><p>{render ? render(row.text, row.by) : row.text}</p></div>
        </div>}
        {!!row.attachments?.length && <RoomArtifacts attached group={g.id} roomId={room.id} task={task.id} paths={row.attachments} />}
      </Fragment>)}
      {rows?.length === 0 && <small className="room-quiet">{t("还没有留言。", "No comments yet.")}</small>}</div>
    {room.state !== "closed" && <>
      <div className="room-compose-shell" {...files.props}>
        {files.tray}
        <textarea className="room-compose-text" rows={rowsFor(text, 5)} value={text} disabled={busy} aria-label={t("在任务里留言", "Comment on the task")}
          placeholder={t("留言会唤醒负责人 · ⌘↵ 发送", "Comments wake the assignee · ⌘↵ to send")}
          onChange={event => setText(event.target.value)} onKeyDown={event => sendKey(event, () => void say())} />
        <div className="room-compose-foot">
          {files.button}
          {!finished ? <>
            <button type="button" className="room-ghost" disabled={busy} onClick={() => void status("done")}><Check />{t("标为完成", "Mark done")}</button>
            {task.id !== "T-1" && <button type="button" className="room-ghost" disabled={busy} onClick={() => void status("cancelled")}><X />{t("取消任务", "Cancel task")}</button>}
          </> : <button type="button" className="room-ghost" disabled={busy} onClick={() => void status("todo")}><RotateCcw />{t("重新打开", "Reopen")}</button>}
          <button type="button" className="room-send" aria-label={t("留言", "Comment")} title={t("留言（⌘↵）", "Comment (⌘↵)")} disabled={busy || files.loading || !(text.trim() || files.fallback)} onClick={() => void say()}><ArrowUp /></button>
        </div>
      </div>
    </>}
    {error && <p role="alert">{error}</p>}
  </aside>;
}

export function Feed({ group, roomId, rows, name, who, openTask, now, render }: { group: string; roomId: string; rows: RoomActivity[]; name: (id: string) => string; who: Who; openTask: (id: string) => void; now: number; render?: Render }) {
  return <ol className="room-feed">{[...rows].reverse().map((row, index) => <li key={index} data-kind={row.kind}>
    {who(row.by)}
    <div>
      <small><b>{name(row.by)}</b> · {relative(now, row.t)}</small>
      {row.task ? <button type="button" className="room-link" onClick={() => openTask(row.task!)}>{row.text}</button> : <span>{render ? render(row.text, row.by) : row.text}</span>}
      {!!row.attachments?.length && <RoomArtifacts attached group={group} roomId={roomId} task={row.task} paths={row.attachments} />}
    </div>
  </li>)}{!rows.length && <li className="room-quiet">{t("还没有动态。", "No activity yet.")}</li>}</ol>;
}

type Mode = "task" | "say" | "note";

/** Assign a task, comment on one, or write on the whiteboard. Sends with ⌘↵; the room wakes members itself. */
export function Composer({ g, room, call, hidden = false, compact = false, expanded = true, expand }: {
  g: RoomGroup; room: RoomSummary; call: RoomCall; hidden?: boolean; compact?: boolean; expanded?: boolean; expand?: (value: boolean) => void;
}) {
  const visible = useSpaceVisibility() && !hidden;
  const [mode, setMode] = useState<Mode>("task");
  const [text, setText] = useState("");
  const [accept, setAccept] = useState("");
  const [withAccept, setWithAccept] = useState(false);
  const [to, setTo] = useState(room.lead ?? g.members[0]?.session.id ?? "");
  const [task, setTask] = useState("T-1");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const target = g.members.find(m => m.session.id === to);
  const files = useRoomAttachments(call, g.id, visible && expanded, busy, setError);
  const send = async () => {
    const body = text.trim() || files.fallback;
    if (!body || files.loading || busy || !visible) return;
    setBusy(true);
    setError("");
    try {
      if (mode === "task") await files.send({ roomId: room.id, kind: "task", to, title: body.split("\n")[0]!.slice(0, 120), body, accept: withAccept ? accept.trim() : "" });
      else if (mode === "note") await files.send({ roomId: room.id, kind: "note", text: body });
      else await files.send({ roomId: room.id, kind: "say", task, text: body });
      setText("");
      setAccept("");
      setWithAccept(false);
    } catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  };
  const placeholder = mode === "task" ? t(`给${target ? " " + (target.role || target.session.title) + " " : ""}派任务，第一行是标题`, `A task for ${target ? target.role || target.session.title : "a member"}; the first line is the title`)
    : mode === "note" ? t("写在白板上，不唤醒任何人", "Write on the whiteboard; nobody is woken")
    : t(`在 ${task} 里留言，会唤醒负责人`, `Comment on ${task}; the assignee wakes`);
  return <div className="room-composer" data-mode={mode} hidden={hidden}>
    {compact && <button type="button" className="room-ghost room-compose-toggle" aria-expanded={expanded} onClick={() => expand?.(!expanded)}>
      {expanded ? t("收起输入（保留草稿）", "Collapse input (keep draft)") : t("任务、留言或白板笔记", "Task, comment or note")}{!!(text.trim() || files.fallback) && <small>{t("有草稿", "Draft")}</small>}
    </button>}
    <div className="room-composer-fields" hidden={!expanded}>
    <Segmented label={t("输入类型", "Input type")} value={mode} onChange={setMode} disabled={busy} options={[
      { value: "task", label: t("任务", "Task"), icon: ListTodo }, { value: "say", label: t("留言", "Comment"), icon: MessageSquare },
      { value: "note", label: t("白板", "Note"), icon: StickyNote }]} />
    <div className="room-compose-shell" {...files.props}>
        {files.tray}
      <textarea className="room-compose-text" rows={rowsFor(text, 6)} value={text} disabled={busy} maxLength={2400} aria-label={t("内容", "Text")}
        placeholder={placeholder} onChange={event => setText(event.target.value)} onKeyDown={event => sendKey(event, () => void send())} />
      {mode === "task" && withAccept && <input className="room-compose-accept" value={accept} disabled={busy} maxLength={800} autoFocus
        aria-label={t("验收标准", "Acceptance criteria")} placeholder={t("怎样算完成：文件、测试或截图", "Done when: files, tests or screenshots")} onChange={event => setAccept(event.target.value)} />}
      <div className="room-compose-foot">
          {files.button}
        {mode === "task" && <>
          <Pick chip label={t("指派给", "Assign to")} value={to} onChange={setTo} options={memberOptions(g, room)} disabled={busy} />
          <button type="button" className="room-ghost" aria-pressed={withAccept} disabled={busy} onClick={() => setWithAccept(!withAccept)}><ClipboardCheck />{t("验收", "Acceptance")}</button>
        </>}
        {mode === "say" && <Pick chip label={t("任务", "Task")} value={task} onChange={setTask} options={taskOptions(room.tasks, statusName)} disabled={busy} />}
        {mode === "note" && <small className="room-quiet">{t("成员可在白板上看到", "Members see it on the whiteboard")}</small>}
        <button type="button" className="room-send" aria-label={t("发送", "Send")} title={t("发送（⌘↵）", "Send (⌘↵)")} disabled={busy || files.loading || !(text.trim() || files.fallback)} onClick={() => void send()}><ArrowUp /></button>
      </div>
    </div>
    {error && <p role="alert">{error}</p>}
    </div>
  </div>;
}

export function BudgetEditor({ g, room, call }: { g: RoomGroup; room: RoomSummary; call: RoomCall }) {
  const [wakes, setWakes] = useState(room.budget.wakes ?? 0);
  const [hours, setHours] = useState(room.budget.hours ?? 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const changed = wakes !== (room.budget.wakes ?? 0) || hours !== (room.budget.hours ?? 0);
  const save = async () => {
    setBusy(true);
    setError("");
    try { await call(g.id, "room_settings", { roomId: room.id, budget: { ...room.budget, wakes: wakes || null, hours: hours || null } }); setSaved(true); }
    catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  };
  return <div className="room-budget">
    <Stepper label={t("唤醒次数上限", "Wake limit")} hint={t("0 为不限", "0 = no limit")} value={wakes} min={0} max={5000} step={10} unit={t("次", "wakes")}
      onChange={value => { setWakes(value); setSaved(false); }} />
    <Stepper label={t("开启时长上限", "Open-hours limit")} hint={t("0 为不限", "0 = no limit")} value={hours} min={0} max={720} step={0.5} unit={t("小时", "h")}
      onChange={value => { setHours(value); setSaved(false); }} />
    <div className="room-actions">
      {saved && !changed && <small className="room-quiet" role="status">{t("已保存", "Saved")}</small>}
      <button type="button" className="room-secondary" disabled={busy || !changed} onClick={() => void save()}>{t("保存预算", "Save budget")}</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </div>;
}
