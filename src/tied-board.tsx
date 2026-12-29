import { Activity, Columns3, Info, Route, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { SessionActivity } from "./machines";
import { monitorModels, type TiedBoard } from "./tied-monitor";
import { uiText } from "./ui-language";
import { interfaceScale, layoutRect } from "./workbench-scale";

export type TiedBoardSession = {
  id: string; title: string; role?: string; activity?: SessionActivity; instruction?: string;
  exited?: boolean; offline?: boolean; resumable?: boolean;
};
type State = "running" | "background" | "approval" | "waiting" | "decision" | "collaboration" | "blocked" | "idle" | "exited" | "offline" | "unknown";
type Card = TiedBoard["cards"][number];
type BoardInput = { board?: TiedBoard; session: TiedBoardSession; monitor: boolean; now: number };
const day = 86400;

export function useTiedBoardClock(active: boolean) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    if (!active) return;
    const read = () => setNow(Math.floor(Date.now() / 1000));
    read();
    const timer = window.setInterval(read, 15_000);
    return () => window.clearInterval(timer);
  }, [active]);
  return now;
}

export function relative(now: number, at: number) {
  const minutes = Math.floor(Math.max(0, now - at) / 60);
  if (!minutes) return uiText("刚刚", "just now");
  if (minutes < 60) return uiText(`${minutes}分钟前`, `${minutes}m ago`);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return uiText(`${hours}小时前`, `${hours}h ago`);
  const days = Math.floor(hours / 24);
  return uiText(`${days}天前`, `${days}d ago`);
}

function duration(seconds: number) {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  if (minutes < 1) return uiText("<1分", "<1m");
  if (minutes < 60) return uiText(`${minutes}分`, `${minutes}m`);
  const hours = (minutes / 60).toFixed(1).replace(/\.0$/, "");
  return uiText(`${hours}小时`, `${hours}h`);
}

export function memberView({ board, session, monitor, now }: BoardInput) {
  const member = board?.members.find(({ id }) => id === session.id);
  const approval = monitor && board?.alerts.find((item) => item.member === session.id && item.kind === "approval");
  const blocker = monitor && board?.alerts.find((item) => item.member === session.id && item.kind === "blocker" && item.confirmed);
  const dependencies = monitor ? board?.alerts.filter((item) => item.member === session.id && item.kind === "collaboration") ?? [] : [];
  const waitingOn = dependencies.map(({ ref, targetRole, text }) => ({
    ref, text: uiText(`等 ${targetRole || "队友"}交付`, `Waiting for ${targetRole || "teammate"}`) + (text ? " · " + text : ""),
  }));
  const observed = session.activity === "unknown" ? undefined : session.activity;
  const live = observed ?? (monitor ? member?.state : undefined) ?? "unknown";
  const state: State = session.offline ? "offline" : session.exited || live === "offline" ? "exited"
    : approval || live === "approval" ? "approval"
    : live === "waiting" || live === "running" ? live
    : member?.state === "decision" ? "decision"
    : live === "background" ? live
    : blocker ? "blocked" : waitingOn.length ? "collaboration" : live;
  const role = session.role || member?.role || "";
  const since = state === "running" ? member?.turnStartedAt : state === "background" ? member?.backgroundSince
    : state === "decision" ? member?.decisionSince : 0;
  const today = member?.todaySeconds ?? 0;
  const jobs = monitor ? member?.jobs ?? [] : [];
  const resolvedDoing = member?.doing || session.instruction || "";
  const action = state === "decision" ? member?.question || "" : monitor ? state === "background" ? jobs[0]?.cmd || resolvedDoing
    : state === "waiting" ? session.instruction || resolvedDoing
      : state === "approval" ? (approval ? approval.text.split(" · ").slice(1).join(" · ") || approval.text : resolvedDoing)
        : state === "blocked" ? (blocker ? blocker.text : resolvedDoing)
          : state === "collaboration" ? waitingOn[0]?.text ?? ""
          : state === "idle" ? [resolvedDoing && uiText("上次：", "Last: ") + resolvedDoing,
            today > 0 && uiText("今日 ", "Today ") + duration(today)].filter(Boolean).join(" · ")
            : state === "exited" ? (session.resumable ? uiText("点击继续", "Click to resume") : "")
              : state === "offline" ? "" : resolvedDoing : "";
  const cards = monitor ? board?.cards.filter((card) => card.member === session.id) ?? [] : [];
  const todo = cards.filter(({ col }) => col === "todo").sort((a, b) => b.last - a.last);
  const done = cards.filter(({ col, last }) => col === "done" && now - last <= day).sort((a, b) => b.last - a.last);
  return { session, role, state, since, today, action, jobs, todo, done, waitingOn };
}
type MemberView = ReturnType<typeof memberView>;

export function StateLabel({ state, since, now }: { state: State; since?: number; now: number }) {
  const labels: Record<State, string> = {
    running: uiText("运行", "Running"), background: uiText("后台", "Background"),
    approval: uiText("等批准", "Pending"), waiting: uiText("待确认", "Needs input"),
    decision: uiText("待你决定", "Your decision needed"),
    collaboration: uiText("等协作", "Waiting on team"),
    blocked: uiText("阻塞", "Blocked"), idle: uiText("空闲", "Idle"), exited: uiText("已退出", "Exited"),
    offline: uiText("离线", "Offline"), unknown: uiText("未知", "Unknown"),
  };
  const minutes = Math.floor(Math.max(0, now - (since ?? now)) / 60);
  const time = since ? state === "decision" ? uiText(`${minutes}分`, `${minutes}m`) : duration(now - since) : "";
  return <span className="tied-state-label" data-state={state}>
    {state === "decision" && <span className="session-status waiting" aria-hidden="true" />}
    {labels[state]}{time && " " + time}
  </span>;
}

function Counts({ todo, done }: { todo: number; done: number }) {
  if (!todo && !done) return null;
  return <span className="tied-board-counts" aria-label={[todo && uiText(`待做 ${todo}`, `${todo} to do`),
    done && uiText(`完成 ${done}`, `${done} done`)].filter(Boolean).join(" · ")}>
    {todo > 0 && <span>☐{todo}</span>}{done > 0 && <span>✓{done}</span>}
  </span>;
}

function place(anchor: HTMLElement, popup: HTMLElement, preferred: number) {
  const viewport = window.visualViewport;
  const scale = interfaceScale();
  const viewportWidth = (viewport?.width ?? window.innerWidth) / scale;
  const viewportHeight = (viewport?.height ?? window.innerHeight) / scale;
  const viewportLeft = (viewport?.offsetLeft ?? 0) / scale;
  const viewportTop = (viewport?.offsetTop ?? 0) / scale;
  const windowHeight = window.innerHeight / scale;
  const edge = 8;
  const left = viewportLeft + edge;
  const top = viewportTop + edge;
  const width = Math.min(preferred, viewportWidth - edge * 2);
  const bottom = top + viewportHeight - edge * 2;
  const height = Math.max(0, bottom - top);
  popup.style.width = width + "px";
  if (popup.classList.contains("tied-member-popup") && matchMedia("(max-width: 600px), (pointer: coarse)").matches) {
    popup.style.width = viewportWidth + "px";
    popup.style.left = viewportLeft + "px";
    popup.style.top = "auto";
    popup.style.bottom = Math.max(0, windowHeight - bottom - edge) + "px";
    popup.style.maxHeight = Math.round(height * 0.58) + "px";
    return Math.round(height * 0.58);
  }
  const rect = layoutRect(anchor);
  const right = left + viewportWidth - edge * 2;
  const beside = rect.right + edge + width <= right;
  const maxHeight = Math.min(610, height);
  const below = bottom - rect.bottom - edge;
  const above = rect.top - edge - top;
  const useAbove = below < Math.min(380, maxHeight) && above > below;
  const allocated = Math.max(0, beside ? maxHeight : Math.min(maxHeight, useAbove ? above : below));
  popup.style.left = (beside ? rect.right + edge : Math.max(left, Math.min(rect.left, right - width))) + "px";
  popup.style.top = beside ? Math.max(top, Math.min(rect.top, bottom - Math.min(maxHeight, 410))) + "px"
    : useAbove ? "auto" : Math.max(top, rect.bottom + edge) + "px";
  popup.style.bottom = !beside && useAbove ? Math.max(edge, windowHeight - rect.top + edge) + "px" : "auto";
  popup.style.maxHeight = (beside ? Math.min(allocated, bottom - parseFloat(popup.style.top)) : allocated) + "px";
  return Number.parseFloat(popup.style.maxHeight);
}

function usePopup(width: number, hidden = false) {
  const id = useId();
  const anchor = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(true);
  const [open, setOpen] = useState(false);
  const [height, setHeight] = useState(0);

  function reposition() {
    if (anchor.current && popup.current) setHeight(place(anchor.current, popup.current, width));
  }

  useEffect(() => {
    if (hidden && popup.current?.matches(":popover-open")) popup.current.hidePopover();
  }, [hidden]);

  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", reposition);
    window.visualViewport?.addEventListener("resize", reposition);
    function escape(event: KeyboardEvent) {
      if (event.defaultPrevented || event.key !== "Escape" ||
        Array.from(document.querySelectorAll(":popover-open")).at(-1) !== popup.current) return;
      event.preventDefault();
      close();
    }
    function scroll(event: Event) {
      if (event.target instanceof Node && popup.current?.contains(event.target)) return;
      reposition();
    }
    window.addEventListener("keydown", escape, true);
    window.addEventListener("scroll", scroll, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.visualViewport?.removeEventListener("resize", reposition);
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("scroll", scroll, true);
    };
  }, [open, width]);

  function close(restore = true) {
    restoreFocus.current = restore;
    popup.current?.hidePopover();
    if (restore) anchor.current?.focus({ preventScroll: true });
  }

  return {
    open, height, close,
    trigger: { ref: anchor, popoverTarget: id, onClick: () => {
      if (!popup.current?.matches(":popover-open")) anchor.current?.focus({ preventScroll: true });
      reposition();
    }, "aria-expanded": open },
    layer: { ref: popup, id, popover: "auto" as const, onToggle: (event: React.ToggleEvent<HTMLDivElement>) => {
      if (event.target !== event.currentTarget) return;
      const showing = event.newState === "open";
      setOpen(showing);
      if (showing) {
        restoreFocus.current = true;
        reposition();
      } else if (restoreFocus.current && !hidden &&
        (document.activeElement === document.body || popup.current?.contains(document.activeElement))) {
        anchor.current?.focus({ preventScroll: true });
      }
    } },
  };
}

function MemberPopup({ view, board, now, height, openMember, close }: {
  view: MemberView; board?: TiedBoard; now: number; height: number; openMember: () => void; close: () => void;
}) {
  const name = [view.role, view.session.title].filter(Boolean).join(" · ");
  const tight = height < 410;
  const jobs = view.jobs.slice(0, tight ? 1 : 3);
  const waitingOn = view.waitingOn.slice(view.state === "collaboration" ? 1 : 0, 3);
  const reserved = 111 + (jobs.length + waitingOn.length) * 15
    + Number(view.todo.length > 0) * 35 + Number(view.done.length > 0) * 35;
  const budget = Math.max(0, Math.floor((height - reserved) / 35));
  const todoCount = Math.min(view.todo.length, 5, Math.max(0, budget - Math.min(view.done.length, Math.ceil(budget / 3))));
  const doneCount = Math.min(view.done.length, 5, Math.max(0, budget - todoCount));

  function items(cards: Card[], limit: number, isDone: boolean) {
    if (!cards.length) return null;
    return <section className="tied-member-section">
      <h4>{isDone ? uiText("完成 · 24 小时内", "Done · last 24h") : uiText("待做", "To do")} {cards.length}</h4>
      {cards.slice(0, limit).map((card) => <button key={card.id} type="button" className="tied-member-card" onClick={openMember}
        title={card.text}>
        <span aria-hidden="true">{isDone ? "✓" : "☐"}</span>
        <span className="tied-two-lines">{!isDone && card.stale && <span className="tied-stale">{uiText("过期？", "Stale?")} </span>}{card.title || card.text}</span>
        <small>{relative(now, card.last)}</small>
      </button>)}
      {cards.length > limit && <button type="button" className="tied-member-more" onClick={openMember}>
        {uiText(`还有 ${cards.length - limit} 条`, `${cards.length - limit} more`)}
      </button>}
    </section>;
  }

  return <>
    <header><strong className="tied-ellipsis" title={name}>{name}</strong>
      <small>{uiText("今日 ", "Today ")}{view.today ? duration(view.today) : uiText("0分", "0m")}</small>
      <button className="icon-button" type="button" aria-label={uiText("关闭", "Close")} onClick={close}><X aria-hidden="true" /></button>
    </header>
    <div className="tied-popup-content" data-tight={tight || undefined}>
      <button type="button" className="tied-member-current" onClick={openMember} title={view.action}>
        <StateLabel state={view.state} since={view.since} now={now} />
        {view.action && <span className="tied-two-lines">{view.action}</span>}
      </button>
      {waitingOn.map(({ ref, text }) => <div key={ref} className="tied-member-job">
        <span className="tied-ellipsis" title={text}>{text}</span>
      </div>)}
      {jobs.map((job) => <div className="tied-member-job" key={job.host ? job.host + ":" + job.name : job.pid}>
        <span className="tied-ellipsis" title={job.cmd}>{uiText("后台：", "Background: ")}{job.cmd}</span>
        <small>{duration(job.minutes * 60)}</small>
      </div>)}
      {items(view.todo, todoCount, false)}
      {items(view.done, doneCount, true)}
      {board?.updatedAt && <footer className="tied-ellipsis" title={uiText("Monitor 从终端回复中摘取", "Monitor extracts from terminal replies")}>
        {uiText("Monitor 从终端回复中摘取", "Monitor extracts from terminal replies")} · {relative(now, board.updatedAt)}
      </footer>}
    </div>
  </>;
}

function MemberDetailsButton({ view, board, now, disabled, openMember, strip }: {
  view: MemberView; board?: TiedBoard; now: number; disabled?: boolean; openMember: () => void; strip?: boolean;
}) {
  const popup = usePopup(300, disabled);
  return <>
    <button type="button" className={strip ? "tied-member-strip" : "tied-summary-counts"} {...popup.trigger}
      disabled={disabled} title={view.action || view.session.title}
      aria-label={uiText("成员详情 ", "Member details ") + view.session.title}>
      {strip && <>
        <StateLabel state={view.state} since={view.since} now={now} />
        <span className="tied-ellipsis tied-member-action">{view.action}</span>
      </>}
      <Counts todo={view.todo.length} done={view.done.length} />
      {!strip && !view.todo.length && !view.done.length && <Info aria-hidden="true" />}
    </button>
    <div {...popup.layer} className="tied-board-popover tied-member-popup" role="region" aria-label={uiText("成员详情", "Member details")}>
      {popup.open && <MemberPopup view={view} board={board} now={now} height={popup.height}
        openMember={() => { popup.close(false); openMember(); }} close={() => popup.close()} />}
    </div>
  </>;
}

export function TiedMemberStrip({ board, session, monitor, now, hidden, openMember }: BoardInput & {
  hidden: boolean; openMember: () => void;
}) {
  const observed = useRef({ activity: session.activity, since: Math.floor(Date.now() / 1000) });
  if (observed.current.activity !== session.activity) {
    observed.current = { activity: session.activity, since: Math.floor(Date.now() / 1000) };
  }
  const view = memberView({ board, session, monitor, now });
  if (!view.since && (view.state === "running" || view.state === "background")) view.since = observed.current.since;
  return <div className="tied-member-strip-track" inert={hidden || undefined} aria-hidden={hidden || undefined}>
    <div className="tied-member-strip-inner">
      <MemberDetailsButton view={view} board={monitor ? board : undefined} now={now} disabled={hidden} strip openMember={openMember} />
    </div>
  </div>;
}

const order: Record<State, number> = { waiting: 0, approval: 0, decision: 0, collaboration: 0, blocked: 0, running: 1, background: 2, idle: 3, exited: 3, offline: 3, unknown: 3 };

export function TiedMonitorSummary({ board, sessions, approvals, openMember, openInbox, mainline, hidden, bridge }: {
  board?: TiedBoard; sessions: TiedBoardSession[]; approvals: number; mainline?: string; hidden?: boolean; bridge?: { sent: number; completed: number; received: number };
  openMember: (id: string) => void; openInbox: () => void;
}) {
  const popup = usePopup(400, hidden);
  const now = useTiedBoardClock(popup.open);
  const title = uiText("Tied 看板", "Tied board");
  const line = board?.mainline.line ?? board?.mainline.summary;
  const views = popup.open ? sessions.map((session) => memberView({ board, session, monitor: Boolean(board?.monitor.enabled), now }))
    .sort((a, b) => order[a.state] - order[b.state]) : [];
  const blocked = views.filter(({ state }) => state === "blocked");
  const decisions = views.filter(({ state }) => state === "decision");
  const offline = views.filter(({ state }) => state === "offline" || state === "exited");
  const notice = [approvals && uiText(`${approvals} 待批准`, `${approvals} pending`),
    decisions.length && uiText(`${decisions.length} 位待你决定`, `${decisions.length} need your decision`),
    blocked.length && uiText(`${blocked.length} 阻塞`, `${blocked.length} blocked`),
    offline.length && uiText(`${offline.length} 离线或已退出`, `${offline.length} unavailable`)].filter(Boolean).join(" · ");
  const updated = board?.updatedAt ? relative(now, board.updatedAt) : "";
  const bridged = bridge && (bridge.sent > 0 || bridge.received > 0);
  const overhead = 67 + (notice ? 26 : 0) + (line ? 40 : 0) + (bridged ? 20 : 0);
  const rowsHeight = views.reduce((sum, view) => sum + (order[view.state] < 3 ? 42 : 27), 0);
  const compact = overhead + rowsHeight > popup.height;
  const visible = compact && overhead + views.length * 27 > popup.height
    ? views.slice(0, Math.max(0, Math.floor((popup.height - overhead - 22) / 27))) : views;
  const monitor = board?.monitor.enabled ? board.monitor : undefined;

  function selectMember(id: string) {
    popup.close(false);
    openMember(id);
  }

  return <>
    <button type="button" className={mainline ? "tied-mainline-button" : "tied-board-button"} {...popup.trigger} disabled={hidden}
      title={mainline ?? title} aria-label={mainline ? uiText("打开 Tied 看板，主线 ", "Open Tied board, mainline ") + mainline : title}>
      {mainline ? <><Route aria-hidden="true" /><span className="tied-ellipsis">{mainline}</span></>
        : <Columns3 aria-hidden="true" />}
    </button>
    <div {...popup.layer} className="tied-board-popover tied-summary-popup" role="region" aria-label={title}>
      {popup.open && <>
        <header><strong className="tied-ellipsis">{title} · {uiText(`${views.length} 人`, `${views.length} members`)}</strong>
          {updated && <small>{uiText("更新于 ", "Updated ")}{updated}</small>}
          <button className="icon-button" type="button" aria-label={uiText("关闭", "Close")} onClick={() => popup.close()}><X aria-hidden="true" /></button>
        </header>
        <div className="tied-popup-content">
          {notice && <button type="button" className="tied-summary-alert tied-ellipsis" title={notice} onClick={() => {
            const issue = decisions[0] ?? blocked[0] ?? offline[0];
            if (approvals) { popup.close(false); openInbox(); }
            else if (issue) selectMember(issue.session.id);
          }}>{notice}</button>}
          {line && <p className={compact ? "tied-ellipsis tied-summary-line" : "tied-two-lines tied-summary-line"} title={line}>
            <strong>{uiText("主线", "Mainline")}</strong> {line}
          </p>}
          {bridged && <p className="tied-summary-line tied-ellipsis">{uiText(
            `跨组：发出 ${bridge.sent}（${bridge.completed} 完成）· 收到 ${bridge.received}`,
            `Cross-group: ${bridge.sent} sent (${bridge.completed} complete) · ${bridge.received} received`)}</p>}
          <div className="tied-summary-members">
            {visible.map((view) => {
              const single = compact || order[view.state] >= 3;
              return <div key={view.session.id} className="tied-summary-member" data-single={single || undefined} data-quiet={order[view.state] >= 3 || undefined}>
                <button type="button" className="tied-summary-member-target" onClick={() => selectMember(view.session.id)}
                  title={[view.role || view.session.title, view.action].filter(Boolean).join(" · ")}>
                  <strong className="tied-ellipsis">{view.role || view.session.title}</strong>
                  <StateLabel state={view.state} since={view.since} now={now} />
                  {single && <span className="tied-ellipsis">{view.action}</span>}
                </button>
                {(view.state === "decision" || view.todo.length > 0 || view.done.length > 0 || view.waitingOn.length > (view.state === "collaboration" ? 1 : 0)) &&
                  <MemberDetailsButton view={view} board={board} now={now} openMember={() => selectMember(view.session.id)} />}
                {!single && view.action && <span className="tied-summary-doing tied-ellipsis" title={view.action}>{view.action}</span>}
              </div>;
            })}
          </div>
          {visible.length < views.length && <p className="tied-summary-more">{uiText(`还有 ${views.length - visible.length} 位成员`, `${views.length - visible.length} more members`)}</p>}
          {monitor && <footer className="tied-ellipsis" title={monitor.lastError ?? undefined}>
            Monitor · {monitorModels[monitor.provider]}
            {monitor.lastRunAt > 0 && " · " + relative(now, monitor.lastRunAt)}
            {" · " + uiText(`${monitor.calls} 次调用`, `${monitor.calls} calls`)}
            {monitor.errors > 0 && " · " + uiText(`${monitor.errors} 次失败`, `${monitor.errors} failed`)}
          </footer>}
        </div>
      </>}
    </div>
  </>;
}

export function TiedMonitorTime({ board, now }: { board?: TiedBoard; now: number }) {
  const at = board?.updatedAt ?? 0;
  const error = board?.monitor.lastError;
  // A small icon in the crowded group row, so the group's name keeps its room; the time and any error are in the title.
  const text = "Monitor" + (at ? " · " + relative(now, at) : "");
  return <small className="tied-monitor-time" data-error={Boolean(error) || undefined} title={error ? text + " · " + error : text}>
    <Activity aria-label={text} role="img" />
  </small>;
}

export function TiedBranches({ members, folded }: { members: string[]; folded: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  const [positions, setPositions] = useState<number[]>([]);
  const signature = JSON.stringify(members);
  useLayoutEffect(() => {
    const svg = ref.current;
    const connector = svg?.parentElement;
    const block = connector?.parentElement;
    if (folded || !connector || !block) return;
    const rows = [...block.querySelectorAll<HTMLButtonElement>(".tied-session-members .session-row")];
    const measure = () => {
      const bounds = connector.getBoundingClientRect();
      if (!bounds.height) return;
      const next = rows.map((row) => {
        const position = row.getBoundingClientRect();
        return (position.top + position.height / 2 - bounds.top) * 100 / bounds.height;
      });
      if (next.length) connector.style.setProperty("--tied-junction", `${(next[0]! + next.at(-1)!) / 2}%`);
      setPositions((current) => current.length === next.length && next.every((value, index) => Math.abs(value - current[index]!) < .1) ? current : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(connector);
    // An equal-height swap of two strips can move a branch without resizing the connector.
    rows.forEach((row) => {
      observer.observe(row);
      if (row.parentElement) observer.observe(row.parentElement);
    });
    return () => observer.disconnect();
  }, [signature, folded]);
  const centers = members.map((_, index) => positions[index] ?? (index + .5) * 100 / members.length);
  return <svg ref={ref} className="tied-branches" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    {centers.length > 1 && <line x1="50" y1={centers[0]} x2="50" y2={centers.at(-1)} vectorEffect="non-scaling-stroke" />}
    {members.map((id, index) => <line key={id} x1="50" y1={centers[index]} x2="100" y2={centers[index]} vectorEffect="non-scaling-stroke" />)}
  </svg>;
}
