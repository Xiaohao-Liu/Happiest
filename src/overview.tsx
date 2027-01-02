import { useCouncilRecords, type RecordsOptions } from "./council-records";
import { Workflow, DoorOpen } from "lucide-react";
import { RoomCardView } from "./tied-room-cards";
import { ArtifactSource, roomArtifactSource } from "./room-artifacts";
import { type RoomCall } from "./tied-room";
import { roomDecisionCards } from "./room-decisions";
import { Board } from "./workflow";
import { checks, useAutopilot } from "./autopilot";
import { type Controls } from "./coordination";
import { DecisionActions, decisionTokens, decisionKey, markOf, useDecisionMarks, type Decision } from "./decisions";
import "./coordination.css";
import { OverviewIcon } from "./overview-icon";
import { Server, Maximize2, Activity, ArrowLeft, ArrowUpRight, CalendarDays, CalendarPlus, CheckCheck, ChevronDown, ChevronRight, CircleAlert,
  CircleCheck, CircleDashed, Inbox, Layers, ListFilter, Search, Settings2, X } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { BriefPanel, RefreshButton, type Digest, type Refresh } from "./overview-brief";
import { Metrics, type Metric } from "./overview-metrics";
import { AgentLogo } from "./agent-logo";
import { OverviewResources, type Resources } from "./overview-resources";
import { Agenda, type Composer } from "./overview-agenda";
import { IgnoreButton, IgnoredList, useIgnoredTasks } from "./overview-ignore";
import { taskKey, collectOverview, planInstruction, type OverviewGroup, type OverviewMember, type OverviewSource } from "./overview-data";
import { archiveSpace, overviewId } from "./spaces";
import { relative, StateLabel, useTiedBoardClock } from "./tied-board";
import type { TodosController } from "./todos-controller";
import { getUiLanguage, uiText as t } from "./ui-language";
import { RoomsView, roomsCount, useRoomsState } from "./overview-rooms";
import { useRoomsRequest } from "./rooms-entry";
import { activeSummary, IdleShelf, NeedCard, SessionCard } from "./overview-active";
import { splitOverview } from "./overview-split";


export { overviewId };
export const overviewSpace = () => ({ id: overviewId, name: t("总览", "Overview") });

export function OverviewButton({ active, selected, select }: { active: boolean; selected: boolean; select: (id: string) => void }) {
  const label = overviewSpace().name;
  return <button className="overview-button" aria-current={active} data-selected={selected} title={label}
    aria-label={label} onClick={() => select(overviewId)} onKeyDown={event => {
      if (event.key !== "ArrowRight" || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      event.currentTarget.nextElementSibling?.querySelector("button")?.focus();
    }}><OverviewIcon /></button>;
}

/** "board" is no longer a tab: it is one group's workflow, opened from that project or a workflow alert. */
type View = "all" | "board" | "rooms" | Metric;
type Options = OverviewSource & Pick<RecordsOptions, "endpointOf"> & {
  controls: Controls;
  resources: Resources; active: boolean; focus?: () => void; refresh: Refresh;
  visible: boolean; rail: boolean; compact: boolean; native: boolean;
  todo: TodosController; open: (key: string) => void; group: (id: string, tab?: "inbox" | "external") => void;
  settings: () => void; back: () => void; room?: RoomCall;
  /** Shows a group's room beside the terminal in the workspace. */
  /** inPlace keeps the overview and opens the panel beside it, without switching space or terminal. */
  openRoom?: (id: string, roomId?: string, inPlace?: boolean) => void;
};
type Actions = Pick<Options, "open" | "group"> & { workflow: (id: string) => void; room: (id: string) => void; now: number; ignore: (id: string) => void; plan?: (title: string, text: string) => void };

function PlanButton({ title, text, plan }: { title: string; text: string; plan: Actions["plan"] }) {
  const label = t("带入 Todos 草稿", "Add to Todos draft");
  return plan && <button className="ov-plan icon-button" title={label} aria-label={label}
    onClick={() => plan(title, text)}><CalendarPlus /></button>;
}

function MemberRow({ item, actions, standalone }: { item: OverviewMember; actions: Actions; standalone?: boolean }) {
  const { session, role, state, since, detail } = item;
  const context = standalone && (item.group?.external?.name || item.group?.tags[0] || item.spaceName);
  return <div className="ov-member">
    <button onClick={() => actions.open(session.key)} title={[session.title, detail].filter(Boolean).join(" · ")}>
      <AgentLogo agent={session.agent} /><strong>{role || session.title}</strong>
      <span>{context && <small>{context} · </small>}{detail || session.machine}</span>
      <StateLabel state={state} since={since} now={actions.now} />
    </button>
  </div>;
}

function Project({ project: p, actions, expanded, toggle, chip }: {
  project: OverviewGroup; actions: Actions; expanded: boolean; toggle: () => void; chip?: boolean;
}) {
  const { board } = p;
  const alert = !!(p.pending || p.issues.length);
  const status = board?.monitor.lastError ? t("更新失败", "Update failed") : board?.updatedAt ? relative(actions.now, board.updatedAt)
    : !p.connected ? t("暂无数据", "No data") : !p.monitor?.enabled ? t("未启用监控", "Monitor off") : t("等待更新", "Awaiting update");
  const settings = t("Tied 设置", "Tied settings");
  return <article className="ov-project" data-expanded={expanded}>
    <button className="ov-summary" aria-expanded={expanded} onClick={toggle}>
      <span className="ov-chevron">{expanded ? <ChevronDown /> : <ChevronRight />}</span>
      <span className="ov-project-copy">
        <span className="ov-title">{chip && <span className="ov-chip" data-kind="tied">Tied</span>}<strong>{p.name}</strong><small>{p.spaceName}</small></span>
        <span className="ov-line">{p.line || p.members.map(m => m.role || m.session.title).join(" · ")}</span>
        <span className="ov-meta">
          <span className="ov-avatars">{p.members.slice(0, 5).map(m => <AgentLogo key={m.session.key} agent={m.session.agent} tooltip={false} />)}
            {p.members.length > 5 && "+" + (p.members.length - 5)}</span>
          {p.running.length > 0 && <span className="ov-live">{t(p.running.length + " 运行中", p.running.length + " running")}</span>}
          {!!p.todo.length && <span>{t(p.todo.length + " 待做", p.todo.length + " open")}</span>}
          {!!p.done.length && <span>{t("24h 完成 " + p.done.length, p.done.length + " done in 24h")}</span>}
          {alert && <span className="ov-warn">{t("需处理", "Needs input")}</span>}
        </span>
      </span>
      <time title={board?.monitor.lastError || undefined}>{status}</time>
    </button>
    {expanded && <div className="ov-detail">
      {board?.monitor.lastError && <p role="alert">{board.monitor.lastError}</p>}
      {board?.mainline.summary && board.mainline.summary !== p.line && <p>{board.mainline.summary}</p>}
      {p.members.map(m => <MemberRow key={m.session.key} item={m} actions={actions} />)}
      {[...p.todo, ...p.done].map(card => {
        const member = p.members.find(m => m.session.id === card.member);
        return <div className="ov-card" key={card.id}>
          {card.col === "done" ? <CircleCheck /> : <CircleDashed />}
          <button title={card.text} onClick={() => member && actions.open(member.session.key)}>
            {card.stale && card.col === "todo" && t("待核实 · ", "Verify · ")}{card.title || card.text}
          </button>
          {card.col === "todo" && <PlanButton plan={actions.plan} title={p.name} text={card.text} />}
          {card.col === "todo" && <IgnoreButton id={taskKey(p.id, card)} ignore={actions.ignore} />}
        </div>;
      })}
      <footer>
        <button onClick={() => actions.workflow(p.id)}><Workflow />{t("工作流", "Workflow")}</button>
        <button onClick={() => actions.room(p.id)}><DoorOpen />Room</button>
        <button onClick={() => actions.group(p.id)}><Settings2 />{settings}</button>
        {!!p.pending && <button onClick={() => actions.group(p.id, "inbox")}><Inbox />{p.pending}</button>}
        {actions.plan && <button onClick={() => actions.plan!(p.name, p.line || "")}><CalendarPlus />{t("带入计划草稿", "Draft plan")}</button>}
      </footer>
    </div>}
  </article>;
}

export function useOverview(options: Options) {
  const refreshLimits = useRef<(() => Promise<void>) | null>(null);
  useAutopilot(options);
  const local = useDecisionMarks();
  const pilots = checks.useRows();
  const { ignored, ignore, restore, notice } = useIgnoredTasks(options);
  const { controls } = options;
  const [digest, setDigest] = useState<Digest>({ provider: "codex" });
  const [view, setView] = useState<View>("all");
  const [projectId, setProjectId] = useState("");
  const [scope, setScope] = useState("");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string>();
  const [showSearch, setShowSearch] = useState(false);
  const rooms = useRoomsState();
  useRoomsRequest(() => { setProjectId(""); setExpanded(undefined); setView("rooms"); rooms[1](ui => ({ ...ui, mode: "org" })); });
  // Keep drafts across Space switches, but never transfer one to another writer.
  const composer = useMemo<Composer>(() => ({ text: "" }), [options.todo.settings.writer]);
  const now = useTiedBoardClock(options.visible);
  // On narrow screens the feed and the resource rail share a scroll container.
  const layout = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (layout.current) layout.current.scrollTop = 0;
    const tab = layout.current?.parentElement?.querySelector<HTMLElement>(".ov-tab-scroll [aria-pressed=true]");
    if (tab) tab.parentElement!.scrollLeft = tab.offsetLeft - (tab.parentElement!.clientWidth - tab.offsetWidth) / 2;
  }, [view, scope, query, options.visible]);
  const council = useCouncilRecords(options);
  const meetingControls = { attention: () => { setScope(""); setQuery(""); setProjectId(""); setExpanded(undefined); setView("attention"); }, councilPanel: council.panel, openCouncilSource: council.source };
  if (!options.visible) return { ...meetingControls, index: undefined, content: undefined };
  const { spaces, todo, group, open, compact, rail, back } = options;
  const { groups, members } = collectOverview(options, now, ignored);
  function workflow(id: string) { setProjectId(id); choose("board"); }
  const room = (id: string) => options.openRoom?.(id, options.inboxes[id]?.room?.id);
  const actions: Actions = { open, group, now, ignore, workflow, room, plan: todo.settings.enabled ?
    (title, text) => composer.fill?.(planInstruction(title, text)) : undefined };
  const activeScope = spaces.find(s => s.id === scope);
  const terms = query.trim().toLocaleLowerCase().split(/\s+/);
  const matches = (...values: (string | undefined)[]) => {
    const haystack = values.join(" ").toLocaleLowerCase();
    return terms.every(term => haystack.includes(term));
  };
  const searchable = (m: OverviewMember) => [m.session.title, m.role, m.detail, m.session.machine, m.spaceName, m.issue];
  const inScope = (space?: string) => !activeScope || activeScope.id === space;
  const projects = groups.filter(g => inScope(g.space) && (!query || matches(g.name, g.line, g.board?.mainline.summary, g.spaceName, ...g.group.tags,
    ...g.members.flatMap(searchable), ...g.todo.map(card => card.text), ...g.done.map(card => card.text))));
  const visible = members.filter(m => inScope(m.session.space) &&
    (!query || matches(...searchable(m), ...(m.group?.tags ?? []), m.group?.external?.name)));
  const working = visible.filter(m => m.running);
  const tasks = projects.flatMap(g => g.todo.map(card => ({ g, card })));
  const completed = projects.flatMap(g => g.done.map(card => ({ g, card }))).sort((a, b) => b.card.last - a.card.last);
  // Room decision cards, the lead meeting's action cards among them; filled below and counted as "to decide".
  const deciding: Decision[] = [];
  const decisions: Decision[] = [
    ...deciding,
    ...projects.filter(g => g.pending).map(g => ({ key: g.id, project: g, groupId: g.id, token: decisionTokens(g, options), label: t("Tied 收件箱", "Tied inbox"), name: g.name,
      text: t(g.pending + " 条请求待审批", g.pending + " requests to review"), click: () => group(g.id, "inbox") })),
    ...visible.filter(m => m.issue).map(m => ({ key: m.session.key, member: m, groupId: m.group?.id, token: decisionKey(m), label: m.issue,
      name: [m.group?.external?.name || m.group?.tags[0] || m.spaceName, m.role || m.session.title].filter(Boolean).join(" · "),
      text: m.detail || m.session.title, click: () => open(m.session.key) })),
    ...projects.flatMap(g => {
      const summary = options.inboxes[g.id]?.room;
      const name = (id: string) => g.members.find(m => m.session.id === id)?.role || id.slice(0, 14);
      const { cards: shown, held } = roomDecisionCards(summary);
      const source = shown.length ? roomArtifactSource(options.endpointOf?.(g.group)) : undefined;
      const cards: Decision[] = !summary ? [] : shown.map(card => ({ key: JSON.stringify(["room", g.id, summary.id, card.id]), groupId: g.id, token: "room:" + summary.id + ":" + card.id,
        label: t("Room 决策卡", "Room decision"), name: g.name + " · " + (card.source === "agent" ? name(card.createdBy) : card.source), text: card.title, click: () => room(g.id),
        inline: options.room && <ArtifactSource.Provider key={summary.id + card.id} value={source}>
          <RoomCardView roomId={summary.id} group={g.id} card={card} call={options.room} name={name} />
        </ArtifactSource.Provider> }));
      const needs = (summary?.state === "closed" ? [] : summary?.needs ?? []).map(need => ({ key: "room-need:" + g.id + ":" + need.kind + ("member" in need ? need.member : ""), groupId: g.id,
        token: "room-need:" + g.id + ":" + need.kind + ("member" in need ? need.member : "") + ("at" in need ? need.at : ""), label: "Room", name: g.name, click: () => room(g.id),
        text: need.kind === "budget" ? t("预算用完，Room 已暂停", "Budget used up; the room is paused") : need.kind === "quiet" ? t("Room 已静止，看门狗已核验", "The room is quiet; the watchdog checked it")
          : need.kind === "stalled" ? name(need.member) + t(" 连续多轮没有进展", " made no progress for several turns") : name("member" in need ? need.member : "") + t(" 的唤醒结果待核实，请检查终端", ": check the terminal for the last wake") }));
      // Cards the room holds back still count, so Needs me agrees with the "you" node and the Room capsule.
      if (summary && held) cards.push({ key: "room-held:" + g.id, groupId: g.id, token: "room-held:" + summary.id + ":" + held, count: held,
        label: t("Room 决策卡", "Room decision"), name: g.name, click: () => room(g.id),
        text: t(`另有 ${held} 张决策卡，处理上面的之后下发`, `${held} more card${held === 1 ? "" : "s"} follow once these are settled`) });
      deciding.push(...cards);
      return [...cards, ...needs];
    }),
  ];
  const mark = (item: Decision) => markOf(item, options, local);
  const hidden = decisions.filter(a => mark(a) === -2 || mark(a) > now);
  const attention = decisions.filter(a => !hidden.includes(a));
  // Counted in items, so each room card and each meeting waiting for the user is 1 here as on the "you" node.
  const items = (list: Decision[]) => list.reduce((count, item) => count + (item.count ?? 1), 0);
  const waiting = items(attention), toDecide = items(attention.filter(a => deciding.includes(a)));
  const gates = projects.filter(p => {
    const flow = options.inboxes[p.id]?.coordination?.workflow;
    return flow?.steps[flow.index]?.gate;
  });
  const alerts = pilots.filter(check => projects.some(p => p.id === check.id) && check.history[0] && check.history[0].status !== "ok");
  const views = [
    { key: "all", name: t("工作概览", "Overview"), icon: OverviewIcon, count: null },
    { key: "attention", name: t("等我处理", "Needs me"), icon: Inbox, count: waiting },
    { key: "rooms", name: "Rooms", icon: DoorOpen, count: roomsCount(options, now) },
    { key: "working", name: t("运行中", "Running"), icon: Activity, count: working.length },
    { key: "open", name: t("项目待做", "Open tasks"), icon: CircleDashed, count: tasks.length },
    { key: "finished", name: t("最近完成", "Recently done"), icon: CheckCheck, count: completed.length },
  ] as const;
  const title = views.find(v => v.key === view)?.name ?? t("工作流", "Workflow");
  const counts = spaces.filter(s => s.id !== archiveSpace).map(s => {
    const rows = members.filter(m => m.session.space === s.id);
    return { ...s, count: rows.length, active: rows.filter(m => m.running).length };
  });
  const choose = (next: View) => {
    if (next === view && layout.current) layout.current.scrollTop = 0;
    if (next !== "board") setProjectId("");
    setView(next);
    setExpanded(undefined);
  };
  const reveal = (id: string) => {
    setView("all");
    setExpanded(id);
    requestAnimationFrame(() => document.querySelector(".ov-project[data-expanded=true]")?.scrollIntoView({ block: "nearest" }));
  };
  const viewButtons = views.map(({ key, name, icon: Icon, count }) =>
    <button key={key} data-view={key} title={name} aria-pressed={view === key} onClick={() => choose(key)}>
      <Icon /><span>{name}</span>{count !== null && <small>{count}</small>}
    </button>);
  const index = <div className="ov-index space-session-list" data-rail={rail}>
    <nav>{viewButtons}</nav>
    {!rail && <><h3>{t("按空间筛选", "Filter by space")}</h3>
      <nav><button aria-pressed={!activeScope} onClick={() => setScope("")}><Layers /><span>{t("全部空间", "All spaces")}</span><small>{members.length}</small></button>
        {counts.map(s => <button key={s.id} data-filter={s.id} aria-pressed={s.id === activeScope?.id}
          title={t(s.active + " 运行中，共 " + s.count + " 个会话", s.active + " running of " + s.count + " sessions")}
          onClick={() => setScope(s.id === activeScope?.id ? "" : s.id)}>
          <i data-space-color={s.color ?? "default"} /><span>{s.name}</span><small>{s.count}</small>
        </button>)}
      </nav>
      <h3>{t("Tied 项目", "Tied projects")}</h3>
      <nav>{groups.map(g => <button key={g.id} aria-pressed={view === "all" && expanded === g.id && projects.includes(g)} title={g.name}
        onClick={() => { setScope(""); setQuery(""); reveal(g.id); }}>
        <i className="ov-dot" data-attention={!!(g.pending || g.issues.length)} data-running={!!g.running.length} />
        <span>{g.name}</span><small>{g.members.length}</small>
      </button>)}</nav></>}
    <button className="ov-return" onClick={back} title={t("返回工作区", "Back to workspace")}><ArrowLeft /><span>{t("返回工作区", "Back to workspace")}</span></button>
  </div>;
  const today = new Date(now * 1000).toLocaleDateString(getUiLanguage() === "zh" ? "zh-CN" : "en-US",
    { month: "long", day: "numeric", weekday: "long" });
  const overview = view === "all";
  const search = t("搜索项目、成员和进展", "Search projects, people and updates");
  const running = overview ? working.filter(m => !m.group) : working;
  const showMembers = running;
  const split = splitOverview(projects, visible, options.inboxes);
  const content = <div className="ov-body">
    <header className="ov-head" data-tauri-drag-region={options.native ? "deep" : undefined}>
      {compact && <button className="icon-button" title={t("返回工作区", "Back to workspace")} onClick={back}><ArrowLeft /></button>}
      <h2>{title}</h2>
      {activeScope && <button className="ov-scope" onClick={() => setScope("")}>{activeScope.name}<X /></button>}
      <time>{today}</time>
      <RefreshButton refresh={async () => {
        const [result] = await Promise.all([options.refresh(), refreshLimits.current?.(), council.refresh()]);
        return result;
      }} />
      {options.focus && <button className="icon-button ov-immersive" aria-label={t("看板大屏", "Expand dashboard")}
        title={t("看板大屏", "Expand dashboard")} onClick={options.focus}><Maximize2 /></button>}
      <button className="icon-button ov-open-resources" aria-label={t("查看余量和机器", "View limits and machines")} onClick={event => {
        event.currentTarget.closest(".ov-body")?.querySelector(".ov-resources")?.scrollIntoView({ block: "start" });
      }}><Server /></button>
      <button className="icon-button ov-open-agenda" aria-label={t("查看计划", "View plan")} onClick={event => {
        event.currentTarget.closest(".ov-body")?.querySelector(".ov-day")?.scrollIntoView({ block: "start" });
      }}><CalendarDays /></button>
      {showSearch ? <div className="ov-search"><Search /><input type="search" autoFocus aria-label={search} value={query} placeholder={search}
        onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === "Escape") { setQuery(""); setShowSearch(false); } }} />
        <button className="icon-button" aria-label={t("关闭搜索", "Close search")} onClick={() => { setShowSearch(false); setQuery(""); }}><X /></button></div> :
        <button className="icon-button" title={search} aria-label={search} onClick={() => setShowSearch(true)}><Search /></button>}
    </header>
    {compact && <nav className="ov-tabs"><div className="ov-tab-scroll">{viewButtons}</div><label><ListFilter /><select aria-label={t("按空间筛选", "Filter by space")}
      value={activeScope?.id ?? ""} onChange={e => setScope(e.target.value)}><option value="">{t("全部空间", "All spaces")}</option>
      {counts.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label></nav>}
    <div className="ov-layout" ref={layout} data-view={view}>
      <div className="ov-feed" key={JSON.stringify([view, scope, query])}>
        {view === "board" && <Board id={projectId} projects={projects} fleet={members} controls={controls} inboxes={options.inboxes} settings={group}
          back={() => choose("all")} />}
        {view === "rooms" && <RoomsView source={options} now={now}
          records={{ count: council.count, open: council.open }} scope={scope} setScope={setScope} query={query} ui={rooms}
          act={{ openRoom: options.openRoom, open, settings: group, needsMe: () => choose("attention") }} />}
        {overview && !!(visible.length || projects.length) && <>
          <Metrics projects={projects} working={working.length} attention={waiting} open={tasks.length}
            dates={completed.map(({ card }) => card.last)} now={now} choose={choose} reveal={reveal} />
          <BriefPanel scope={activeScope?.id || ""} projects={projects} active={options.active} desktop={!todo.shared} searching={!!query}
            digest={digest} change={setDigest} plan={actions.plan} />
        </>}
        {overview && !!(gates.length || alerts.length) && <section className="co">
          <h3><Workflow />{t("协作提醒", "Workflow alerts")}</h3>
          {gates.map(g => <button key={g.id} onClick={() => workflow(g.id)}>{g.name} · {t("待验收", "Verify")}</button>)}
          {alerts.map(c => <button key={c.id} onClick={() => workflow(c.id)}>Autopilot · {projects.find(g => g.id === c.id)?.name} · {c.history[0].summary}</button>)}
        </section>}
        {overview && !!attention.length && <section className="ov-needs">
          <h3><Inbox />{t("等我处理", "Needs me")}<small>{waiting}{toDecide > 0 && toDecide < waiting ? " · " + t(`待决定 ${toDecide} 项`, `${toDecide} to decide`) : ""}</small>
            {attention.length > 6 && <button className="text-button" onClick={() => choose("attention")}>{t("查看全部", "Show all")} {waiting}</button>}</h3>
          <div className="ov-need-grid">{attention.slice(0, 6).map(a => <NeedCard key={a.key} item={a} until={mark(a)} controls={controls} now={now} plan={actions.plan} />)}</div>
          {controls.error && <p role="alert">{controls.error}</p>}
        </section>}
        {view === "attention" && <section className="ov-attention">
          <h3><Inbox />{t("等我处理", "Needs me")}<small>{waiting}{toDecide > 0 && toDecide < waiting ? " · " + t(`待决定 ${toDecide} 项`, `${toDecide} to decide`) : ""}</small></h3>
          {attention.map(a => <div key={a.key}><div className="ov-alert">
            <button onClick={a.click}><CircleAlert /><span><strong>{a.text}</strong><small>{a.name} · {a.label}</small></span><ArrowUpRight /></button>
            <PlanButton plan={actions.plan} title={a.name} text={a.text} />
          </div>
          {a.inline ? <div className="co">{a.inline}</div> : <DecisionActions item={a} until={mark(a)} controls={controls} now={now} />}</div>)}
          {controls.error && <p role="alert">{controls.error}</p>}
          {!!hidden.length && <details><summary>{t("稍后与归档", "Snoozed and archived")} · {hidden.length}</summary>
            {hidden.map(a => <DecisionActions key={a.key} item={a} until={mark(a)} controls={controls} now={now} restore />)}</details>}
          {!attention.length && <p>{t("当前没有待处理事项。", "Nothing needs your input.")}</p>}
        </section>}
        {overview && (!!projects.length || !!visible.length) && <section className="ov-active">
          <h3><Activity />{t("进行中", "Active now")}<small>{activeSummary(split.active)}</small></h3>
          {split.active.length ? <div className="ov-projects ov-active-grid">{split.active.map(item => item.kind === "group"
            ? <Project key={item.group.id} project={item.group} actions={actions} expanded={expanded === item.group.id} chip
              toggle={() => setExpanded(expanded === item.group.id ? undefined : item.group.id)} />
            : <SessionCard key={item.member.session.key} member={item.member} now={now} open={open} />)}</div>
            : <p className="ov-active-empty">{t("此刻全部空闲，正在等待新任务。", "Everything is idle, waiting for new work.")}</p>}
        </section>}
        {view === "working" && <section>
          <h3><Activity />{t("运行中", "Running")}<small>{showMembers.length}</small></h3>
          {showMembers.map(m => <MemberRow key={m.session.key} item={m} actions={actions} standalone />)}
          {!showMembers.length && <p>{t("当前没有运行中的会话。", "No sessions are running.")}</p>}
        </section>}
        {view === "open" && <section>
          <h3><CircleDashed />{title}<small>{tasks.length}</small></h3>
          {tasks.map(({ g, card }) => <div key={taskKey(g.id, card)} className="ov-alert">
            <button onClick={() => open(g.members.find(m => m.session.id === card.member)!.session.key)}>
              <CircleDashed /><span><strong>{card.title || card.text}</strong><small>{g.name} · {card.stale && t("待核实 · ", "Verify · ")}{relative(now, card.last)}</small></span><ArrowUpRight />
            </button>
            <PlanButton title={g.name} text={card.text} plan={actions.plan} />
            <IgnoreButton id={taskKey(g.id, card)} ignore={ignore} />
          </div>)}
          {!tasks.length && <p>{t("当前没有待做任务。", "No open tasks.")}</p>}
          <IgnoredList projects={groups.filter(g => inScope(g.space) && (!query || matches(g.name, ...g.hidden.map(card => card.text))))} restore={restore} />
        </section>}
        {(overview && !!completed.length || view === "finished") && <section>
          <h3><CheckCheck />{t("近 24 小时完成", "Done in the last 24 hours")}<small>{completed.length}</small></h3>
          {completed.slice(0, overview ? 4 : undefined).map(({ g, card }) => <button key={g.id + card.id} className="ov-finished"
            title={card.text} onClick={() => open(g.members.find(m => m.session.id === card.member)!.session.key)}>
            <CircleCheck /><span>{card.title || card.text}</span><small>{g.name}</small><time>{relative(now, card.last)}</time>
          </button>)}
          {overview && completed.length > 4 && <button className="text-button" onClick={() => choose("finished")}>{t("查看全部", "Show all")} {completed.length}</button>}
          {!completed.length && <p>{t("没有近期完成记录。", "No recent completions.")}</p>}
        </section>}
        {overview && <IdleShelf groups={split.idleGroups} sessions={split.idleSessions} now={now} preview={!split.active.length} expanded={expanded}
          open={open} toggleGroup={id => setExpanded(expanded === id ? undefined : id)}
          renderGroup={g => <Project project={g} actions={actions} expanded toggle={() => setExpanded(undefined)} />} />}
        {overview && !projects.length && !visible.length && <div className="ov-empty"><Layers />
          <h3>{query || activeScope ? t("没有匹配的项目或会话", "No matching projects or sessions") : t("还没有会话", "No sessions yet")}</h3>
          <button className="compact" onClick={() => { if (query || activeScope) { setQuery(""); setScope(""); } else back(); }}>
            {query || activeScope ? t("清除筛选", "Clear filters") : t("返回工作区", "Back to workspace")}</button>
        </div>}
      </div>
      {notice}
      <Agenda meeting={council.source} key={todo.settings.writer} {...{ todo, ties: options.ties, settings: options.settings, composer, open }}>
        <OverviewResources resources={options.resources} active={options.active} desktop={!todo.shared} refreshRef={refreshLimits} />
      </Agenda>
    </div>
  </div>;
  return { ...meetingControls, index, content };
}
