import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { Activity, ChevronRight, CircleCheck, DoorOpen, Eye, FileText, Gauge, ListTodo, Pause, Play, Power, Settings2, ShieldCheck, Sparkles, StickyNote, Timer, TriangleAlert, X, Zap } from "lucide-react";
import type { Agent } from "./agents";
import { Dialog } from "./dialog";
import { mobileClient } from "./native";
import type { TiedInbox } from "./tied-exchange";
import type { TiedGroup } from "./tied-sessions";
import { pendingCards, taskTree, type RoomCall, type RoomGroup, type RoomSummary } from "./tied-room";
import { RoomCanvas } from "./tied-room-canvas";
import { RoomCardView } from "./tied-room-cards";
import { Avatar, TaskMark } from "./tied-room-controls";
import { nodeStatus } from "./tied-room-chart";
import { RoomOpen } from "./tied-room-open";
import { BudgetEditor, Composer, Feed, flagName, statusName, Thread } from "./tied-room-view";
import { relative } from "./tied-board";
import { uiText as t } from "./ui-language";

type Session = { id: string; agent: Agent; activity?: string; exited?: boolean };
type Lookup<S extends Session> = { sessions: S[]; keyOf: (session: S) => string; titleOf: (session: S) => string };

export const roomName = (group: TiedGroup) => group.external?.name || group.tags[0] || "Tied";

/** Members of a Tied group as the room sees them. Members without a known session are left out. */
export function roomGroup<S extends Session>(group: TiedGroup, { sessions, keyOf, titleOf }: Lookup<S>): RoomGroup {
  const known = new Map(sessions.map((session) => [keyOf(session), session]));
  return { id: group.id, name: roomName(group), routes: group.routes, members: group.members.flatMap(({ key, role }) => {
    const session = known.get(key);
    return session ? [{ role, session: { id: session.id, key, title: titleOf(session), agent: session.agent, activity: session.activity, exited: session.exited } }] : [];
  }) };
}

export { useRoomPanel } from "./room-layout";
export { RoomPanels } from "./retained-room-panels";

/** The Room button of a Tied group: opens the room beside the terminal and counts decisions waiting for the user. */
export function RoomButton({ room, active, toggle, header }: { room?: RoomSummary; active: boolean; toggle: () => void; header?: boolean }) {
  const pending = room?.state === "closed" ? 0 : pendingCards(room).length + (room?.hiddenAsks ?? 0);
  const label = active ? t("收起 Room", "Hide room") : room?.state === "open" ? t("打开 Room", "Show room") : t("Room", "Room");
  return <button type="button" className={header ? "icon-button room-header-button" : "tied-board-button room-button"} aria-pressed={active}
    data-state={room?.state} aria-label={label + (pending ? t(` · ${pending} 项待决定`, ` · ${pending} to decide`) : "")} title={label} onClick={toggle}>
    <DoorOpen aria-hidden="true" />{pending > 0 && <span className="room-button-count">{pending}</span>}
  </button>;
}

type Tab = "tasks" | "feed" | "notes" | "settings";
const compactKey = (group: string) => `happiest.room.compactChart.${group}`;
const tabIcon = { tasks: ListTodo, feed: Activity, notes: StickyNote, settings: Settings2 };

/** The room beside the terminal: an org chart of the members, the decisions waiting for the user, then tasks,
 * activity, whiteboard and settings. On a phone it opens as a sheet. */
export function RoomPanel<S extends Session>({ group, lookup, inbox, call, current, open, close, panelRef, visible = true }: {
  group: TiedGroup; lookup: Lookup<S>; inbox?: TiedInbox; call: RoomCall; current?: string | null; open: (key: string) => void; close: () => void;
  panelRef: RefObject<HTMLElement | null>; visible?: boolean;
}) {
  const g = roomGroup(group, lookup);
  const room = inbox?.room;
  const [tab, setTab] = useState<Tab>("tasks");
  const [selected, select] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reopen, setReopen] = useState(false);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const decisions = useRef<HTMLElement>(null);
  const [short, setShort] = useState(false);
  const [shortChart, setShortChart] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const observer = new ResizeObserver(() => { if (panel.clientHeight && panel.clientWidth) setShort(panel.clientHeight < 560); });
    observer.observe(panel);
    return () => observer.disconnect();
  }, [panelRef]);
  useEffect(() => {
    if (!short) return;
    setShortChart(false);
    const field = panelRef.current?.querySelector<HTMLTextAreaElement>(".room-compose-text");
    if (field?.value.trim() || field === document.activeElement) setComposeOpen(true);
  }, [short]);
  const showDecisions = () => {
    if (short) { setShortChart(false); setComposeOpen(false); }
    requestAnimationFrame(() => {
      decisions.current?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
      decisions.current?.focus({ preventScroll: true });
    });
  };
  const [compact, setCompact] = useState(() => localStorage.getItem(compactKey(group.id)) === "1");
  const collapse = (value: boolean) => { setCompact(value); localStorage.setItem(compactKey(group.id), value ? "1" : "0"); };
  useEffect(() => {
    if (!visible) return;
    setNow(Math.floor(Date.now() / 1000));
    const timer = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), 15_000);
    return () => window.clearInterval(timer);
  }, [visible]);
  useEffect(() => { setReopen(false); select(undefined); }, [group.id]);
  useEffect(() => {
    if (!visible) for (const popover of panelRef.current?.querySelectorAll<HTMLElement>("[popover]") ?? []) popover.hidePopover?.();
  }, [visible, panelRef]);
  const member = (id: string) => g.members.find((item) => item.session.id === id);
  const name = (id: string) => {
    if (id === "user") return t("你", "You");
    if (id === "watchdog") return t("看门狗", "Watchdog");
    if (id === "room") return t("房间", "Room");
    if (id === "monitor") return "Monitor";
    const item = member(id);
    return item?.role || item?.session.title || id.slice(0, 14);
  };
  /** A small avatar for whoever wrote a row: a member's agent, or a mark for you, the watchdog, Monitor or the room. */
  const who = (id: string) => {
    const item = member(id);
    if (item) return <Avatar member={item} status={nodeStatus(room, id, item.session)} size="sm" />;
    const Mark = id === "watchdog" ? Eye : id === "monitor" ? Sparkles : id === "room" ? DoorOpen : undefined;
    return <span className="room-avatar room-mark" data-size="sm" data-who={id}>{Mark ? <Mark aria-hidden="true" /> : t("你", "Y")}</span>;
  };
  const state = async (next: "open" | "paused" | "closed") => {
    setBusy(true);
    setError("");
    try { await call(g.id, "room_state", { state: next }); }
    catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  };
  const closed = room?.state === "closed";
  const pending = pendingCards(room);
  const task = room?.tasks.find((item) => item.id === selected);
  const hours = room ? Math.round(room.usage.openSeconds / 360) / 10 : 0;
  const share = (used: number, limit: number | null) => limit ? Math.min(1, used / limit) * 100 : 0;
  const stateLabel = !room ? t("未开启", "Not open") : { open: t("自主协作中", "Running on its own"),
    paused: room.pauseReason === "budget" ? t("预算用完，已暂停", "Paused: budget used") : t("已暂停", "Paused"), closed: t("已关闭 · 只读档案", "Closed · read-only") }[room.state];
  const canOpen = !mobileClient && g.members.length >= 2;
  const open_ = room?.tasks.filter((item) => item.status !== "done" && item.status !== "cancelled").length ?? 0;
  const header = (dismiss: boolean) => <header className="room-panel-head">
    <span className="room-panel-mark" data-state={room?.state}><DoorOpen aria-hidden="true" /></span>
    <div>{dismiss && <strong>Room · {g.name}</strong>}<span className="room-state" data-state={room?.state ?? "none"}><i aria-hidden="true" />{stateLabel}</span></div>
    {room && !closed && (room.state === "open"
      ? <button type="button" className="icon-button" disabled={busy} aria-label={t("暂停 Room", "Pause room")} title={t("暂停：不再唤醒成员", "Pause: stop waking members")} onClick={() => void state("paused")}><Pause /></button>
      : <button type="button" className="icon-button" disabled={busy} aria-label={t("继续 Room", "Resume room")} title={t("继续", "Resume")} onClick={() => void state("open")}><Play /></button>)}
    {dismiss && <button type="button" className="icon-button" aria-label={t("收起 Room", "Hide room")} title={t("收起", "Hide")} onClick={close}><X /></button>}
  </header>;
  const body = <>
    {room && <div className="room-panel-summary">
      <p className="room-goal" title={room.goal}>{room.goal}</p>
      <div className="room-stats">
        <span className="room-stat" data-warn={room.warn || undefined} role="meter" aria-label={t("唤醒预算", "Wake budget")} aria-valuemin={0} aria-valuemax={100}
          aria-valuenow={Math.round(share(room.usage.wakes, room.budget.wakes))}>
          <Zap aria-hidden="true" /><span><b>{room.usage.wakes}</b>{room.budget.wakes ? " / " + room.budget.wakes : ""} {t("次唤醒", "wakes")}</span>
          <i style={{ inlineSize: share(room.usage.wakes, room.budget.wakes) + "%" }} /></span>
        <span className="room-stat" data-warn={room.warn || undefined}>
          <Timer aria-hidden="true" /><span><b>{hours}</b>{room.budget.hours ? " / " + room.budget.hours : ""} h</span>
          <i style={{ inlineSize: share(hours, room.budget.hours) + "%" }} /></span>
        {room.state === "open" && <span className="room-stat room-auto" title={t("成员自动提交唤醒和你的回答，只在决策卡处等你。你正在输入时不会提交。",
          "Members submit wakes and your answers automatically and stop only at decision cards. Nothing is submitted while you type.")}>
          <Sparkles aria-hidden="true" />{t("自动提交", "Auto-submit")}</span>}
      </div>
    </div>}
    <RoomCanvas g={g} room={room} current={current} open={open} now={now} compact={short ? !shortChart : compact} setCompact={value => { if (short) { setShortChart(!value); if (!value) setComposeOpen(false); } else collapse(value); }}
      user={showDecisions} />
    <div className="room-panel-scroll">
      {error && <p role="alert">{error}</p>}
      {!room || reopen ? (canOpen ? <RoomOpen g={g} coordination={inbox?.coordination} call={call} close={reopen ? () => setReopen(false) : undefined} />
        : <p className="room-empty">{g.members.length < 2 ? t("Room 至少需要两名成员。", "A room needs at least two members.") : t("在 Mac 上开启这个组的 Room。", "Open this group's room on the Mac.")}</p>)
        : <>
        {room.needs.map((need, index) => <p key={index} className="room-need"><TriangleAlert aria-hidden="true" /><span>
          {need.kind === "quiet" ? t("房间已静止，看门狗已核验。给成员新任务，或在下方处理决策卡。", "The room is quiet and the watchdog has checked it. Assign work or settle the cards below.")
            : need.kind === "budget" ? t("预算用完，Room 已暂停。在设置里提高预算后继续。", "The budget is used up and the room paused. Raise it in settings, then resume.")
            : name(need.member) + " · " + flagName(need.kind)}</span></p>)}
        <section ref={decisions} tabIndex={-1} className="room-decisions" aria-label={t("等你决定", "Your decisions")}>
          <h3>{t("等你决定", "Your decisions")}{pending.length > 0 && <small>{pending.length + (room.hiddenAsks ?? 0)}</small>}</h3>
          {pending.map((card) => <RoomCardView key={card.id} group={g.id} card={card} call={call} name={name} readOnly={closed} />)}
          {!!room.hiddenAsks && <small className="room-quiet">{t(`还有 ${room.hiddenAsks} 张卡片，处理上面的之后显示。`, `${room.hiddenAsks} more cards appear after these are settled.`)}</small>}
          {!pending.length && <p className="room-calm"><CircleCheck aria-hidden="true" />{closed ? t("房间已关闭。", "The room is closed.") : t("没有要你决定的事，成员在内部协作。", "Nothing for you to decide; members are working it out.")}</p>}
        </section>
        {task ? <Thread g={g} room={room} task={task} call={call} close={() => select(undefined)} name={name} who={who} /> : <>
          <nav className="room-tabs" aria-label={t("Room 内容", "Room content")}>
            {(["tasks", "feed", "notes", "settings"] as const).map((key) => {
              const Icon = tabIcon[key];
              return <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>
                <Icon aria-hidden="true" />{{ tasks: t("任务", "Tasks"), feed: t("动态", "Activity"), notes: t("白板", "Whiteboard"), settings: t("设置", "Settings") }[key]}
                {key === "tasks" && open_ > 0 && <small>{open_}</small>}
              </button>;
            })}
          </nav>
          {tab === "tasks" && <div className="room-task-list">{taskTree(room.tasks).map(({ task: item, depth }) =>
            <button key={item.id} type="button" className="room-task-row" data-depth={depth || undefined} data-status={item.status}
              style={{ "--depth": depth } as CSSProperties} onClick={() => select(item.id)}>
              <TaskMark status={item.status} name={statusName(item.status)} />
              <span className="room-task-title"><span className="room-mono">{item.id}</span>{item.title}</span>
              {item.assignee && <span className="room-task-who">{who(item.assignee)}<small>{name(item.assignee)}</small></span>}
            </button>)}</div>}
          {tab === "feed" && <Feed rows={room.activity} name={name} who={who} openTask={select} now={now} />}
          {tab === "notes" && <div className="room-notes">{room.notes.length ? [...room.notes].reverse().map((note, index) =>
            <article key={index} className="room-note"><p>{note.text}</p>{note.artifact && <code className="room-file">{note.artifact}</code>}
              <footer>{who(note.by)}<small>{name(note.by)} · {relative(now, note.t)}</small></footer></article>)
            : <p className="room-calm"><StickyNote aria-hidden="true" />{t("白板还是空的。笔记不会唤醒任何人。", "The whiteboard is empty. Notes wake nobody.")}</p>}</div>}
          {tab === "settings" && <div className="room-settings">
            {!!room.deliverables.length && <section className="room-group-box"><h4><FileText aria-hidden="true" />{t("交付物", "Deliverables")}</h4>
              <ul>{room.deliverables.map((item) => <li key={item}>{item}</li>)}</ul></section>}
            <section className="room-group-box"><h4><ShieldCheck aria-hidden="true" />{t("章程：这些决定必须交给你", "Charter: decisions that come to you")}</h4>
              <ul>{room.charter.map((item) => <li key={item}>{item}</li>)}</ul></section>
            {room.watchdog.status && <section className="room-group-box"><h4><Eye aria-hidden="true" />{t("看门狗", "Watchdog")}<small>{room.watchdog.at ? relative(now, room.watchdog.at) : room.watchdog.status}</small></h4>
              {room.watchdog.error && <p role="alert">{room.watchdog.error}</p>}
              {!!room.watchdog.actions?.length && <ul>{room.watchdog.actions.map((item, index) => <li key={index}>{item.task} · {item.verdict}{item.comment ? " · " + item.comment : ""}</li>)}</ul>}</section>}
            {!closed && !mobileClient && <section className="room-group-box"><h4><Gauge aria-hidden="true" />{t("预算", "Budget")}</h4><BudgetEditor g={g} room={room} call={call} /></section>}
            {!!room.asks.filter((card) => card.state !== "pending").length && <details className="room-disclosure"><summary><ChevronRight aria-hidden="true" />{t("已处理的决策卡", "Resolved cards")}<small>{room.asks.filter((card) => card.state !== "pending").length}</small></summary>
              {room.asks.filter((card) => card.state !== "pending").reverse().map((card) => <RoomCardView key={card.id} group={g.id} card={card} call={call} name={name} readOnly />)}</details>}
            {!mobileClient && (closed ? <button type="button" className="room-secondary" onClick={() => setReopen(true)}><DoorOpen />{t("开启新 Room", "Open a new room")}</button>
              : <button type="button" className="room-danger" disabled={busy} onClick={() => void state("closed")}><Power />{t("关闭 Room 并存档", "Close and archive the room")}</button>)}
          </div>}
        </>}
      </>}
    </div>
    {room && !closed && !reopen && <Composer g={g} room={room} call={call} hidden={Boolean(task)} compact={short}
      expanded={!short || composeOpen} expand={value => { setComposeOpen(value); if (value) setShortChart(false); }} />}
  </>;
  if (mobileClient) return <Dialog title={"Room · " + g.name} busy={busy} close={close} back={selected ? () => select(undefined) : undefined} wide drawer>
    <div ref={element => { panelRef.current = element; }} className="room-panel room-sheet" data-short={short || undefined} data-compose-open={short && composeOpen || undefined}>{header(false)}{body}</div>
  </Dialog>;
  return <aside ref={panelRef} hidden={!visible} data-room-group={group.id} data-short={short || undefined} data-compose-open={short && composeOpen || undefined} className="detail-docked room-panel" aria-label={"Room · " + g.name}>{header(true)}{body}</aside>;
}
