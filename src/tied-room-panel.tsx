import { workspaceStorage as localStorage } from "./workspace-storage";
import { Fragment, useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { Activity, ChevronRight, CircleCheck, DoorOpen, Eye, Gauge, ListTodo, Pause, Play, Power, Settings2, ShieldCheck, Sparkles, StickyNote, Timer, TriangleAlert, X, Zap } from "lucide-react";
import type { Agent } from "./agents";
import { Dialog } from "./dialog";
import { mobileClient } from "./native";
import type { TiedInbox } from "./tied-exchange";
import type { TiedGroup } from "./tied-sessions";
import { pendingCards, taskTree, type RoomCall, type RoomGroup, type RoomSummary } from "./tied-room";
import { roomDecisions } from "./room-decisions";
import { RoomNotes, useRoomIndex } from "./room-history";
import { RoomCanvas } from "./tied-room-canvas";
import { RoomCardView } from "./tied-room-cards";
import { useCouncilTaskTarget } from "./council-task-target";
import { Avatar, TaskMark } from "./tied-room-controls";
import { nodeStatus } from "./tied-room-chart";
import { RoomDeliveries } from "./room-deliveries";
import { RoomOpen } from "./tied-room-open";
import { BudgetEditor, Composer, Feed, flagName, statusName, Thread } from "./tied-room-view";
import { relative } from "./tied-board";
import { pollWhileVisible } from "./activity-state";
import { CoordPlace, coordPlace, isMeeting, MeetingLeads, MeetingChart, MeetingReceipt, MeetingText, readNotes, useLeads } from "./meeting-room";
import { uiText as t } from "./ui-language";

type Session = { id: string; agent: Agent; activity?: string; exited?: boolean };
type Lookup<S extends Session> = { sessions: S[]; keyOf: (session: S) => string; titleOf: (session: S) => string; place?: (group: TiedGroup) => { machine?: string; spaceName?: string } };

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
export { requestRooms } from "./rooms-entry";
export { RoomPanels } from "./retained-room-panels";

/** The Room entry of a Tied group in the sidebar and the terminal header: a capsule that says "Room", with a dot while the
 * room runs and "Room · N" while decisions wait. Groups without a room show it too, faded, so the room can always be found.
 * A narrow terminal or sidebar shrinks it to the door icon with a count badge. */
export function RoomButton({ room, active, toggle, header }: { room?: RoomSummary; active: boolean; toggle: () => void; header?: boolean }) {
  const pending = roomDecisions(room);
  const state = room?.state ?? "none";
  const label = [active ? t("收起 Room 面板", "Hide the room panel") : t("打开 Room 面板", "Open the room panel"),
    { open: t("运行中", "running"), paused: t("已暂停", "paused"), closed: t("已关闭", "closed"), none: t("未开启", "not open") }[state],
    pending > 0 && t(`${pending} 项待决定`, `${pending} to decide`)].filter(Boolean).join(" · ");
  return <button type="button" className={(header ? "room-header-button" : "tied-board-button room-button") + " room-pill"} aria-pressed={active}
    data-state={state} data-pending={pending > 0 || undefined} aria-label={label} title={label} onClick={toggle}>
    <DoorOpen aria-hidden="true" /><span className="room-pill-text">Room</span>{pending > 0 && <span className="room-button-count">{pending}</span>}
  </button>;
}

type Tab = "tasks" | "feed" | "notes" | "settings";
const compactKey = (group: string) => `happiest.room.compactChart.${group}`;
const tabIcon = { tasks: ListTodo, feed: Activity, notes: StickyNote, settings: Settings2 };

/** The room beside the terminal: an org chart of the members, the decisions waiting for the user, then tasks,
 * activity, whiteboard and settings. On a phone it opens as a sheet. */
export function RoomPanel<S extends Session>({ group, lookup, inbox, call, current, open, close, panelRef, visible = true, historical = false, groups = [], openRoom }: {
  group: TiedGroup; lookup: Lookup<S>; inbox?: TiedInbox; call: RoomCall; current?: string | null; open: (key: string) => void; close: () => void;
  panelRef: RefObject<HTMLElement | null>; visible?: boolean; historical?: boolean; groups?: TiedGroup[]; openRoom?: (id: string, roomId?: string) => void;
}) {
  const g = roomGroup(group, lookup);
  // The coordinator group's Room is the lead meeting: leads of the groups in reach appear as members.
  const meeting = isMeeting(group);
  const leads = useLeads(meeting ? groups : [], group, lookup as never);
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
  const reveal = (target: () => HTMLElement | null | undefined) => {
    if (short) { setShortChart(false); setComposeOpen(false); }
    requestAnimationFrame(() => {
      target()?.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
      target()?.focus({ preventScroll: true });
    });
  };
  const showDecisions = () => reveal(() => decisions.current);
  // A phone starts with the avatar strip, so alerts and the first decision card are on the first screen; an explicit choice sticks.
  const [compact, setCompact] = useState(() => { const stored = localStorage.getItem(compactKey(group.id)); return stored ? stored === "1" : mobileClient; });
  const collapse = (value: boolean) => { setCompact(value); localStorage.setItem(compactKey(group.id), value ? "1" : "0"); };
  useEffect(() => {
    if (!visible) return;
    // The relative times refresh on the shared UI poll: never while the window is hidden, slower in the background.
    return pollWhileVisible(() => setNow(Math.floor(Date.now() / 1000)), 15_000);
  }, [visible]);
  useEffect(() => { setReopen(false); select(undefined); }, [group.id]);
  useCouncilTaskTarget(group.id, room, visible, select);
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
    try { await call(g.id, "room_state", { roomId: room?.id, state: next }); }
    catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  };
  const closed = room?.state === "closed";
  const render = meeting ? (text: string, by: string) => <MeetingText text={text} by={by} leads={leads} room={room} open={open} openRoom={openRoom}
    notes={() => { select(undefined); setTab("notes"); }} /> : undefined;
  const pending = pendingCards(room);
  const waiting = roomDecisions(room);
  const running = meeting ? leads.filter(lead => lead.state.state === "running").length
    : g.members.filter(item => nodeStatus(room, item.session.id, item.session) === "running").length;
  const { tasks, notice } = useRoomIndex(g.id, room, call, visible && !reopen);
  const task = tasks.find((item) => item.id === selected);
  const hours = room ? Math.round(room.usage.openSeconds / 360) / 10 : 0;
  const share = (used: number, limit: number | null) => limit ? Math.min(1, used / limit) * 100 : 0;
  const stateLabel = !room ? t("未开启", "Not open") : { open: t("自主协作中", "Running on its own"),
    paused: room.pauseReason === "budget" ? t("预算用完，已暂停", "Paused: budget used") : t("已暂停", "Paused"), closed: t("已关闭 · 只读档案", "Closed · read-only") }[room.state];
  const canOpen = !mobileClient && g.members.length >= 2;
  const open_ = tasks.filter((item) => item.status !== "done" && item.status !== "cancelled").length ?? 0;
  const header = (dismiss: boolean) => <header className="room-panel-head">
    <span className="room-panel-mark" data-state={room?.state}><DoorOpen aria-hidden="true" /></span>
    <div>{dismiss ? <strong>Room · {g.name}{meeting && <em className="room-meeting-badge">{t("负责人会议", "Lead meeting")}</em>}</strong>
      : meeting && <em className="room-meeting-badge">{t("负责人会议", "Lead meeting")}</em>}<span className="room-state" data-state={room?.state ?? "none"}><i aria-hidden="true" />{stateLabel}</span></div>
    {room && !closed && (room.state === "open"
      ? <button type="button" className="icon-button" disabled={busy} aria-label={t("暂停 Room", "Pause room")} title={t("暂停：不再唤醒成员", "Pause: stop waking members")} onClick={() => void state("paused")}><Pause /></button>
      : <button type="button" className="icon-button" disabled={busy} aria-label={t("继续 Room", "Resume room")} title={t("继续", "Resume")} onClick={() => void state("open")}><Play /></button>)}
    {dismiss && <button type="button" className="icon-button" aria-label={t("收起 Room", "Hide room")} title={t("收起", "Hide")} onClick={close}><X /></button>}
  </header>;
  const body = <>
    {room && <div className="room-panel-summary">
      <p className="room-goal" title={room.goal}>{room.goal}</p>
      {/* What needs the user first; the budget is secondary, on the right. Decisions and alerts jump to their cards. */}
      <div className="room-brief" role="group" aria-label={t("Room 摘要", "Room summary")}>
        <button type="button" className="room-brief-item" data-tone="decide" data-active={waiting > 0 || undefined} onClick={showDecisions}
          title={waiting ? t("直达第一张决策卡", "Go to the first decision card") : undefined}>{t("待你决定", "To decide")}<b>{waiting}</b></button>
        <button type="button" className="room-brief-item" data-tone="warn" data-active={room.needs.length > 0 || undefined} disabled={!room.needs.length}
          onClick={() => reveal(() => panelRef.current?.querySelector<HTMLElement>(".room-need"))}>{t("告警", "Alerts")}<b>{room.needs.length}</b></button>
        <span className="room-brief-item" data-tone="run" data-active={running > 0 || undefined}>{t("运行中", "Running")}<b>{running}</b></span>
        {meeting && <button type="button" className="room-brief-item" data-tone="read" onClick={() => { select(undefined); setTab("notes"); reveal(() => panelRef.current?.querySelector<HTMLElement>(".room-tabs")); }}
          title={t("协调组每次读取各组活动都记在白板上", "Each read of a group's activity is logged on the whiteboard")}>{t("读取记录", "Reads")}<b>{readNotes(room)}</b></button>}
        <span className="room-brief-budget" data-warn={room.warn || undefined}>
          <span role="meter" aria-label={t("唤醒预算", "Wake budget")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share(room.usage.wakes, room.budget.wakes))}
            title={t("唤醒预算", "Wake budget")}><Zap aria-hidden="true" />{room.usage.wakes}{room.budget.wakes ? "/" + room.budget.wakes : ""}</span>
          <span title={t("时长预算", "Time budget")}><Timer aria-hidden="true" />{hours}{room.budget.hours ? "/" + room.budget.hours : ""}h</span>
          {room.state === "open" && <span className="room-auto" role="img" aria-label={t("自动提交", "Auto-submit")} title={t("自动提交：成员自动提交唤醒和你的回答，只在决策卡处等你。你正在输入时不会提交。",
            "Auto-submit: members submit wakes and your answers automatically and stop only at decision cards. Nothing is submitted while you type.")}><Sparkles aria-hidden="true" /></span>}
        </span>
      </div>
    </div>}
    {(() => {
      const chartCompact = short ? !shortChart : compact;
      const setChartCompact = (value: boolean) => { if (short) { setShortChart(!value); if (!value) setComposeOpen(false); } else collapse(value); };
      return meeting ? <MeetingChart g={g} room={room} leads={leads} current={current} open={open} user={showDecisions} pending={pending.length + (room?.hiddenAsks ?? 0)}
        compact={chartCompact} setCompact={setChartCompact} />
        : <RoomCanvas g={g} room={room} current={current} open={open} now={now} compact={chartCompact} setCompact={setChartCompact} user={showDecisions} />;
    })()}
    <div className="room-panel-scroll">
      {error && <p role="alert">{error}</p>}
      {!room || reopen ? (canOpen ? <RoomOpen g={g} coordination={inbox?.coordination} call={call} close={reopen ? () => setReopen(false) : undefined} meeting={meeting} />
        : <p className="room-empty">{g.members.length < 2 ? t("Room 至少需要两名成员。", "A room needs at least two members.") : t("在 Mac 上开启这个组的 Room。", "Open this group's room on the Mac.")}</p>)
        : <>
        {room.needs.map((need, index) => <p key={index} className="room-need"><TriangleAlert aria-hidden="true" /><span>
          {need.kind === "quiet" ? t("房间已静止，看门狗已核验。给成员新任务，或在下方处理决策卡。", "The room is quiet and the watchdog has checked it. Assign work or settle the cards below.")
            : need.kind === "budget" ? t("预算用完，Room 已暂停。在设置里提高预算后继续。", "The budget is used up and the room paused. Raise it in settings, then resume.")
            : name(need.member) + " · " + flagName(need.kind)}</span></p>)}
        <section ref={decisions} tabIndex={-1} className="room-decisions" aria-label={t("等你决定", "Your decisions")}>
          <h3>{t("等你决定", "Your decisions")}{pending.length > 0 && <small>{pending.length + (room.hiddenAsks ?? 0)}</small>}</h3>
          <CoordPlace.Provider value={meeting ? coordPlace(group, lookup as never) : undefined}><MeetingLeads.Provider value={leads}>
            {pending.map(card => <div key={card.id} tabIndex={-1} data-menu-card={JSON.stringify([g.id,room.id,card.id])}><RoomCardView roomId={room.id} group={g.id} card={card} call={call} name={name} readOnly={closed} /></div>)}
          </MeetingLeads.Provider></CoordPlace.Provider>
          {!!room.hiddenAsks && <small className="room-quiet">{t(`还有 ${room.hiddenAsks} 张卡片，处理上面的之后显示。`, `${room.hiddenAsks} more cards appear after these are settled.`)}</small>}
          {!pending.length && <p className="room-calm"><CircleCheck aria-hidden="true" />{closed ? t("房间已关闭。", "The room is closed.") : t("没有要你决定的事，成员在内部协作。", "Nothing for you to decide; members are working it out.")}</p>}
        </section>
        {task ? <Thread key={task.id} g={g} room={room} task={task} call={call} close={() => select(undefined)} name={name} who={who} render={render} /> : <>
          <nav className="room-tabs" aria-label={t("Room 内容", "Room content")}>
            {(["tasks", "feed", "notes", "settings"] as const).map((key) => {
              const Icon = tabIcon[key];
              return <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>
                <Icon aria-hidden="true" />{{ tasks: t("任务", "Tasks"), feed: t("动态", "Activity"), notes: t("白板", "Whiteboard"), settings: t("设置", "Settings") }[key]}
                {key === "tasks" && open_ > 0 && <small>{open_}</small>}
              </button>;
            })}
          </nav>
          {tab === "tasks" && <div className="room-task-list">{notice}{taskTree(tasks).map(({ task: item, depth }) => <Fragment key={item.id}>
            <button type="button" className="room-task-row" data-depth={depth || undefined} data-status={item.status}
              style={{ "--depth": depth } as CSSProperties} onClick={() => select(item.id)}>
              <TaskMark status={item.status} name={statusName(item.status)} />
              <span className="room-task-title"><span className="room-mono">{item.id}</span>{item.title}</span>
              {item.assignee && <span className="room-task-who">{who(item.assignee)}<small>{name(item.assignee)}</small></span>}
            </button>
            {meeting && <div style={{ "--depth": depth } as CSSProperties}><MeetingReceipt task={room.tasks.find(full => full.id === item.id) ?? item} room={room} host={g.id} groups={groups} call={call} openRoom={openRoom} /></div>}
          </Fragment>)}</div>}
          {tab === "feed" && <Feed group={g.id} roomId={room.id} rows={room.activity} name={name} who={who} openTask={select} now={now} render={render} />}
          {tab === "notes" && <RoomNotes key={room.notesBefore} group={g.id} room={room} call={call} name={name} who={who} now={now} />}
          {tab === "settings" && <div className="room-settings">
            {!!room.deliverables.length && <RoomDeliveries group={g.id} room={room} call={call} />}
            <section className="room-group-box"><h4><ShieldCheck aria-hidden="true" />{t("章程：这些决定必须交给你", "Charter: decisions that come to you")}</h4>
              <ul>{room.charter.map((item) => <li key={item}>{item}</li>)}</ul></section>
            {room.watchdog.status && <section className="room-group-box"><h4><Eye aria-hidden="true" />{t("看门狗", "Watchdog")}<small>{room.watchdog.at ? relative(now, room.watchdog.at) : room.watchdog.status}</small></h4>
              {room.watchdog.error && <p role="alert">{room.watchdog.error}</p>}
              {!!room.watchdog.actions?.length && <ul>{room.watchdog.actions.map((item, index) => <li key={index}>{item.task} · {item.verdict}{item.comment ? " · " + item.comment : ""}</li>)}</ul>}</section>}
            {!closed && !mobileClient && <section className="room-group-box"><h4><Gauge aria-hidden="true" />{t("预算", "Budget")}</h4><BudgetEditor g={g} room={room} call={call} /></section>}
            {!!room.asks.filter((card) => card.state !== "pending").length && <details className="room-disclosure"><summary><ChevronRight aria-hidden="true" />{t("已处理的决策卡", "Resolved cards")}<small>{room.asks.filter((card) => card.state !== "pending").length}</small></summary>
              {room.asks.filter((card) => card.state !== "pending").reverse().map((card) => <RoomCardView roomId={room.id} key={card.id} group={g.id} card={card} call={call} name={name} readOnly />)}</details>}
            {!mobileClient && !historical && (closed ? <button type="button" className="room-secondary" onClick={() => setReopen(true)}><DoorOpen />{t("开启新 Room", "Open a new room")}</button>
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
