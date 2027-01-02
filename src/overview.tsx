import { workspaceState } from "./workspace-client";
import { useCouncilRecords, type RecordsOptions } from "./council-records";
import { Workflow, DoorOpen } from "lucide-react";
import { RoomCardView } from "./tied-room-cards";
import { ArtifactSource, roomArtifactSource } from "./room-artifacts";
import { type RoomCall } from "./tied-room";
import { roomDecisionCards } from "./room-decisions";
import { Board } from "./workflow";
import { checks, useAutopilot } from "./autopilot";
import { DecisionActions, decisionTokens, decisionKey, markOf, useDecisionMarks, type Decision } from "./decisions";
import "./coordination.css";
import { OverviewIcon } from "./overview-icon";
import { Server, Maximize2, Activity, ArrowLeft, ArrowUpRight, CalendarDays, CalendarPlus, CheckCheck, ChevronDown, LayoutDashboard, Sparkles, CircleAlert,
  CircleCheck, CircleDashed, Inbox, Layers, ListFilter, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BriefPanel, RefreshButton, type Digest, type Refresh } from "./overview-brief";
import { Metrics, type Metric } from "./overview-metrics";
import { AgentLogo } from "./agent-logo";
import { OverviewResources } from "./overview-resources";
import { Agenda, type Composer } from "./overview-agenda";
import { IgnoreButton, IgnoredList, useIgnoredTasks } from "./overview-ignore";
import { taskKey, collectOverview, planInstruction, type OverviewMember } from "./overview-data";
import { archiveSpace, overviewId } from "./spaces";
import { relative, StateLabel, useTiedBoardClock } from "./tied-board";
import type { TodosController } from "./todos-controller";
import { getUiLanguage, uiText as t } from "./ui-language";
import { RoomsView, roomsCount, useRoomsState } from "./overview-rooms";
import { useRoomsRequest } from "./rooms-entry";
import { ProjectWorld,projectTrees } from "./projects/world-view";
import { ProjectHome, ProjectEditor, type Filter } from "./projects/home";
import { ProjectCanvas, type CanvasHandle, type CanvasMemory } from "./projects/canvas";
import { useLibrary } from "./projects/library";
import { matchesProject, projectList, projectSettings, sessionIdentity, type Project, type ProjectDoc } from "./projects/model";
import { type ProjectSource, type ProjectActions as Actions } from "./projects/types";
import "./projects/projects.css";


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

type View = "all" | "rooms";
type Panel = Metric | "board" | "plan" | "resources" | "brief" | "edit" | "chooseRoom" | "chooseProject";
type Options = ProjectSource & Pick<RecordsOptions, "endpointOf"> & {
  focus?: () => void; refresh: Refresh; openSpace: (id: string) => void;
  visible: boolean; rail: boolean; compact: boolean; native: boolean;
  todo: TodosController; open: (key: string) => void; group: (id: string, tab?: "inbox" | "external") => void;
  settings: () => void; back: () => void; room?: RoomCall;
  /** inPlace opens a room inside the overview without switching terminals. */
  openRoom?: (id: string, roomId?: string, inPlace?: boolean) => void;
};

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

export function useOverview(options: Options) {
  const refreshLimits = useRef<(() => Promise<void>) | null>(null);
  useAutopilot(options);
  const local = useDecisionMarks();
  const pilots = checks.useRows();
  const { ignored, ignore, restore, notice } = useIgnoredTasks(options);
  const { controls } = options;
  const [digest, setDigest] = useState<Digest>({ provider: "codex" });
  const [view, setView] = useState<View>("all");
  const [mapMode,mapView]=useState(true);
  const [newFocus,focusNew]=useState("");
  const outline=useRef<(id:string)=>void>(null);
  const library = useLibrary(options.visible);
  const current = useRef<ProjectSource>(options);
  current.current = options;
  const [projectId, setProjectId] = useState("");
  const [choice, setChoice] = useState("");
  const [editing, setEditing] = useState<ProjectDoc>();
  const [panel, setPanel] = useState<Panel>();
  const [scope, setScope] = useState("");
  const [roomScope, setRoomScope] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const rooms = useRoomsState();
  const [receipt, setReceipt] = useState<import("./projects/delivery").Notice | {key:string; instance:string; attachment?:undefined; text:string; error:false}>();
  const canvas = useRef<CanvasHandle>(null);
  const memory = useRef(new Map<string, CanvasMemory>());
  const worldMemory=useMemo(()=>new Map<string,CanvasMemory>(),[workspaceState().epoch]);
  const feed = useRef<HTMLDivElement>(null);
  const scroll = useRef({ rooms: 0, all: 0 });
  const layer = useRef<HTMLDivElement>(null);
  function choose(next: View) { setPanel(undefined); setProjectId(""); setView(next); }
  useRoomsRequest(() => { choose("rooms"); rooms[1](ui => ({ ...ui, mode: "org" })); });
  const composer = useMemo<Composer>(() => ({ text: "" }), [options.todo.settings.writer]);
  const pending = useRef<{ target: Composer; value: string } | null>(null);
  const now = useTiedBoardClock(options.visible);
  const council = useCouncilRecords(options);
  const matchingReceipt = receipt && !options.active && options.sessions().some(s => s.key === receipt.key &&
    sessionIdentity(s) === receipt.instance && !s.exited && (!receipt.attachment || options.terminal(s.key)?.active.current?.id === receipt.attachment)) ? receipt : undefined;
  useEffect(() => { if (receipt && !matchingReceipt) setReceipt(undefined); }, [receipt, matchingReceipt]);
  const meetingControls = { receipt: matchingReceipt, dismiss: () => setReceipt(undefined), attention: () => setPanel("attention"), councilPanel: council.panel, openCouncilSource: council.source, goBack };
  function goBack() {
    if (panel) { setPanel(undefined); return true; }
    if (canvas.current?.back()) return true;
    if (projectId) { setProjectId(""); return true; }
    return false;
  }
  useLayoutEffect(() => {
    if (feed.current) feed.current.scrollTop = scroll.current[view];
  }, [view, options.visible, options.compact]);
  useLayoutEffect(() => {
    if (!options.active) return;
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || document.querySelector("dialog[open]")) return;
      if (goBack()) { event.preventDefault(); event.stopPropagation(); }
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  });
  useLayoutEffect(() => {
    if (!panel || !options.active) return;
    const previous = document.activeElement;
    const element = layer.current;
    if (element && !element.contains(previous)) element.focus({ preventScroll: true });
    if (panel === "plan" && pending.current?.target === composer) composer.fill?.(pending.current.value);
    pending.current = null;
    return () => { if (previous instanceof HTMLElement && previous.isConnected && element?.contains(document.activeElement)) previous.focus({ preventScroll: true }); };
  }, [panel, options.active, composer]);
  if (!options.visible) return { ...meetingControls, index: undefined, content: undefined };
  const { spaces, todo, group, open, compact, rail, back } = options;
  const { groups, members } = collectOverview(options, now, ignored);
  const catalog = projectList(library.documents, groups, members);
  const project = catalog.find(p => p.doc.id === projectId);
  const viewingRooms = view === "rooms";
  const mapping=mapMode&&!viewingRooms&&!project;
  const scopeId = viewingRooms ? roomScope : scope;
  const selectScope = viewingRooms ? setRoomScope : setScope;
  const activeScope = spaces.find(s => s.id === scopeId);
  const trees = mapping ? projectTrees(catalog.filter(p=>!activeScope||p.spaces.includes(activeScope.id)),options) : [];
  const nodeCounts = new Map(trees.map(({p,graph})=>[p.doc.id,graph.nodes.filter(n=>!p.doc.layout.hidden.includes(n.id)).length]));
  const workflow = (id: string) => { setChoice(id); setPanel("board"); };
  const room = (id: string) => { setPanel(undefined); options.openRoom?.(id, options.inboxes[id]?.room?.id, !!project || mapping); };
  const actions: Actions = { open, openSpace: options.openSpace, group, now, ignore, workflow, room, plan: todo.settings.enabled ?
    (title, text) => {
      const value = planInstruction(title, text);
      if (panel === "plan") composer.fill?.(value);
      else { pending.current = { target: composer, value }; setPanel("plan"); }
    } : undefined };
  function enter(p: Project) {
    if (!library.save(p.doc, d => ({ ...d, visited: Date.now() }))) return;
    setProjectId(p.doc.id);
    setPanel(undefined);
  }
  function edit(doc: ProjectDoc) {
    setEditing(doc);
    setPanel("edit");
  }
  function submit(next: ProjectDoc) {
    const isNew = !catalog.some(p => p.doc.id === next.id);
    if (!editing || !library.save(editing, doc => projectSettings(doc) !== projectSettings(editing) ? undefined : ({ ...doc, title: next.title, goal: next.goal, stage: next.stage, acceptance: next.acceptance, primary: next.primary, lead: next.lead, starred: next.starred,
      groups: next.groups, sessions: next.sessions, instances: next.instances, archived: next.archived, visited: doc.visited || Date.now() }))) return;
    if (next.archived && projectId === next.id) setProjectId("");
    if (isNew) { if(mapping){setScope(""); focusNew(next.id);}else setProjectId(next.id); }
    setPanel(undefined);
  }
  function recordHandoff(row: import("./projects/delivery").Notice, target: Project | undefined=project) {
    setReceipt(row);
    const { key, instance, at, count, result } = row;
    if (target) library.save(target.doc, d => ({
      ...d, history: [...d.history ?? [], { key, instance, at, count, result }].slice(-120),
    }));
  }
  function reveal(id: string) {
    const list = catalog.filter(p => p.doc.groups.includes(id));
    if (list.length === 1) enter(list[0]);
    else { setChoice(id); setPanel("chooseProject"); }
  }
  function openProjectRoom(p: Project) {
    if (p.groups.length === 1) return room(p.groups[0].id);
    setChoice(p.doc.id); setPanel("chooseRoom");
  }
  // Statistics, Room decisions and ignored tasks span the whole workspace.
  // Search, Space and archive filters only affect the project library.
  const working = members.filter(m => m.running);
  const tasks = groups.flatMap(g => g.todo.map(card => ({ g, card })));
  const completed = groups.flatMap(g => g.done.map(card => ({ g, card }))).sort((a, b) => b.card.last - a.card.last);
  // Room decision cards, the lead meeting's action cards among them; filled below and counted as "to decide".
  const deciding: Decision[] = [];
  const decisions: Decision[] = [
    ...groups.filter(g => g.pending).map(g => ({ key: g.id, project: g, groupId: g.id, token: decisionTokens(g, options), label: t("Tied 收件箱", "Tied inbox"), name: g.name,
      text: t(g.pending + " 条请求待审批", g.pending + " requests to review"), click: () => group(g.id, "inbox") })),
    ...members.filter(m => m.issue).map(m => ({ key: m.session.key, member: m, groupId: m.group?.id, token: decisionKey(m), label: m.issue,
      name: [m.group?.external?.name || m.group?.tags[0] || m.spaceName, m.role || m.session.title].filter(Boolean).join(" · "),
      text: m.detail || m.session.title, click: () => open(m.session.key) })),
    ...groups.flatMap(g => {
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
  const gates = groups.filter(p => {
    const flow = options.inboxes[p.id]?.coordination?.workflow;
    return flow?.steps[flow.index]?.gate;
  });
  const alerts = pilots.filter(check => groups.some(p => p.id === check.id) && check.history[0] && check.history[0].status !== "ok");

  const views = [
    { key: "all", name: t("项目", "Projects"), icon: LayoutDashboard, count: catalog.filter(p => !p.doc.archived).length },
    { key: "rooms", name: "Rooms", icon: DoorOpen, count: roomsCount(options, now) },
  ] as const;
  const counts = spaces.filter(s => s.id !== archiveSpace).map(s => {
    const rows = members.filter(m => m.session.space === s.id);
    return { ...s, count: rows.length, active: rows.filter(m => m.running).length };
  });
  const viewButtons = views.map(({ key, name, icon: Icon, count }) =>
    <button key={key} data-view={key} title={name} aria-pressed={project ? key === "all" : view === key} onClick={() => choose(key)}>
      <Icon /><span>{name}</span>{!rail && <small>{count}</small>}
    </button>);
  const index = <div className="ov-index space-session-list" data-rail={rail}>
    <nav>{viewButtons}</nav>
    {!rail && (project ? <>
      <h3>{project.name}</h3>
      <nav>
        <button onClick={() => canvas.current?.show("nodes")}><LayoutDashboard /><span>{t("画布节点", "Canvas nodes")}</span></button>
        <button onClick={() => canvas.current?.show("files")}><Layers /><span>{t("全部文件", "All files")}</span><small>{project.doc.files.length}</small></button>
        <button onClick={() => canvas.current?.show("timeline")}><Activity /><span>{t("项目记录", "Activity")}</span></button>
      </nav>
      <h3>{t("关联空间", "Spaces")}</h3><nav>
        {spaces.filter(s => project.spaces.includes(s.id)).map(s => <button key={s.id} onClick={() => canvas.current?.show("nodes", s.id)}>
          <i data-space-color={s.color ?? "default"} /><span>{s.name}</span>{(project.doc.primary || project.spaces[0]) === s.id && <small>{t("主空间", "Primary")}</small>}</button>)}
      </nav>
      {!!project.groups.length && <><h3>Rooms</h3><nav>{project.groups.map(g => <button key={g.id} onClick={() => room(g.id)}>
        <DoorOpen /><span>{g.name}</span>{g.pending > 0 && <small>{g.pending}</small>}</button>)}</nav></>}
      <h3>{t("项目成员", "Members")}</h3><nav>{project.members.map(m => <button key={m.session.key}
        onClick={() => canvas.current?.show("agent", m.session.key)} title={m.session.title + " · " + m.session.machine}>
        <AgentLogo agent={m.session.agent} /><span>{m.role || m.session.title}</span>
        <i className="ov-dot" data-attention={!!m.issue} data-running={m.running} />
      </button>)}</nav>
    </> : <>
      <h3>{t("按空间筛选", "Filter by space")}</h3>
      <nav><button aria-pressed={!activeScope} onClick={() => selectScope("")}><Layers /><span>{t("全部空间", "All spaces")}</span><small>{members.length}</small></button>
        {counts.map(s => <button key={s.id} data-filter={s.id} aria-pressed={s.id === activeScope?.id}
          title={t(s.active + " 运行中，共 " + s.count + " 个会话", s.active + " running of " + s.count + " sessions")}
          onClick={() => selectScope(s.id === activeScope?.id ? "" : s.id)}>
          <i data-space-color={s.color ?? "default"} /><span>{s.name}</span><small>{s.count}</small>
        </button>)}
      </nav>
      {(mapping?[true,false]:[true]).map(running=>{
        const list = mapping ? trees.filter(({p,warn,live})=>running===!!(p.doc.starred||warn||live)).map(v=>v.p)
          : catalog.filter(p=>!p.doc.archived && matchesProject(p,activeScope?.id||"",viewingRooms?"":query));
        return list.length?<div key={String(running)} className="mm-outline"><h3>{!mapping?t("项目","Projects"):running?t("进行中与置顶","Active & pinned"):t("空闲项目","Idle projects")}</h3>
      <nav>{list.map(p =>
        <button key={p.doc.id} title={p.name} onClick={() => mapping?outline.current?.(p.doc.id):enter(p)}>
          <i className="ov-dot" data-attention={p.groups.some(g => g.pending || g.issues.length)} data-running={p.members.some(m => m.running)} />
          <span>{p.name}</span><small>{nodeCounts.get(p.doc.id)??p.members.length}</small>
        </button>)}</nav></div>:null})}</>)}
    <button className="ov-return" onClick={back} title={t("返回工作区", "Back to workspace")}><ArrowLeft /><span>{t("返回工作区", "Back to workspace")}</span></button>
  </div>;
  const today = new Date(now * 1000).toLocaleDateString(getUiLanguage() === "zh" ? "zh-CN" : "en-US",
    { month: "long", day: "numeric", weekday: "long" });
  const labels = {
    attention: t("等我处理", "Needs me"), working: t("运行中", "Running"), open: t("项目待做", "Open tasks"), finished: t("最近完成", "Recently done"),
    plan: t("今日计划", "Today’s plan"), resources: t("余量和机器", "Limits and machines"), board: t("工作流", "Workflow"),
    brief: t("项目简报", "Project brief"), edit: t("项目设置", "Project settings"), chooseRoom: t("选择房间", "Choose a room"), chooseProject: t("选择项目", "Choose a project"),
  };
  const close = () => setPanel(undefined);
  const title = viewingRooms ? "Rooms" : mapping ? t("全局项目画布","Project map") : t("工作概览", "Overview");
  const refresh = async () => {
    const [result] = await Promise.all([options.refresh(), refreshLimits.current?.(), council.refresh()]);
    return result;
  };
  const showInbox = () => setPanel("attention");
  const showResources = () => setPanel("resources");
  const inboxButton = <button className="pc-inbox" data-empty={!waiting} data-panel="attention" aria-label={labels.attention + " " + waiting} title={labels.attention} onClick={showInbox}>
    <Inbox />{waiting || null}</button>;
  const content = <div className="ov-body pc-shell">
    <header className="ov-head" data-tauri-drag-region={options.native ? "deep" : undefined}>
      {(compact || project) && <button className="icon-button pc-back" title={project ? title : t("返回工作区", "Back to workspace")}
        onClick={project ? () => setProjectId("") : back}><ArrowLeft /></button>}
      {project ? <button className="pc-title" onClick={() => edit(project.doc)} title={project.summary}><h2>{project.name}</h2><ChevronDown /></button> :
        <><h2>{title}</h2>
          {activeScope && <button className="ov-scope" onClick={() => selectScope("")}>{activeScope.name}<X /></button>}
          <time>{today}</time></>}
      {!mapping&&!project&&!viewingRooms&&<button className="icon-button mm-return" title={t("全局画布","Project map")} onClick={()=>mapView(true)}><LayoutDashboard/></button>}
      <RefreshButton refresh={refresh} />
      {options.focus && <button className="icon-button ov-immersive" aria-label={t("看板大屏", "Expand dashboard")}
        title={t("看板大屏", "Expand dashboard")} onClick={options.focus}><Maximize2 /></button>}
      {inboxButton}
      <button className="icon-button ov-open-resources" title={labels.resources} aria-label={t("查看余量和机器", "View limits and machines")} onClick={showResources}><Server /></button>
      <button className="icon-button ov-open-agenda" title={labels.plan} aria-label={t("查看计划", "View plan")} onClick={() => setPanel("plan")}><CalendarDays /></button>
      {project && !!project.groups.length && <button className="icon-button" title="Room" aria-label="Room" onClick={() => openProjectRoom(project)}><DoorOpen /></button>}
    </header>
    {compact && !project && <nav className="ov-tabs"><div className="ov-tab-scroll">{viewButtons}</div><label><ListFilter /><select aria-label={t("按空间筛选", "Filter by space")}
      value={activeScope?.id ?? ""} onChange={e => selectScope(e.target.value)}><option value="">{t("全部空间", "All spaces")}</option>
      {counts.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label></nav>}
    <div className="ov-layout" data-view={view} inert={!!project || !!panel} data-covered={!!project}>
      {mapping?<ProjectWorld key={workspaceState().epoch} ref={canvas} memory={worldMemory} outline={outline} focusProject={newFocus}
        trees={trees} covered={!!panel}
        library={()=>mapView(false)} context={{source:options,current,actions:{...actions,open:key=>{
          const session=options.sessions().find(row=>row.key===key);
          if(session)setReceipt({key,instance:sessionIdentity(session),text:t("来自项目画布","From project map"),error:false});
          open(key);
        }},save:library.save,receipt:recordHandoff,
          desktop:!todo.shared,edit,resources:showResources,attention:showInbox}}/>:
      <div className="ov-feed" ref={feed} key={view} onScroll={e => { scroll.current[view] = e.currentTarget.scrollTop; }}>
        {viewingRooms ? <RoomsView source={options} now={now}
          records={{ count: council.count, open: council.open }} scope={roomScope} setScope={setRoomScope} query="" ui={rooms}
          act={{ openRoom: options.openRoom, open, settings: group, needsMe: showInbox, canvas: reveal }} /> :
          <div className="pc-main">
            <Metrics projects={groups} working={working.length} attention={waiting} open={tasks.length}
              dates={completed.map(({ card }) => card.last)} now={now} choose={setPanel} reveal={reveal} />
            {!!(gates.length || alerts.length) && <div className="pc-gates"><Workflow />
              {gates.map(g => <button key={g.id} onClick={() => workflow(g.id)}>{g.name} · {t("待验收", "Verify")}</button>)}
              {alerts.map(c => <button key={c.id} onClick={() => workflow(c.id)}>Autopilot · {groups.find(g => g.id === c.id)?.name} · {c.history[0].summary}</button>)}
            </div>}
            <ProjectHome {...{ members, now, query, setQuery, filter, setFilter, edit, enter, open }} scope={activeScope?.id || ""}
              source={options} projects={catalog} save={library.save} room={openProjectRoom}
              clear={() => { setScope(""); setQuery(""); setFilter("all"); }}
              brief={!!groups.length && <button className="pc-brief" title={labels.brief} aria-label={labels.brief} onClick={() => setPanel("brief")}>
                <Sparkles /><span>{labels.brief}</span></button>} />
          </div>}
      </div>}
    </div>
    {project && <ProjectCanvas key={project.doc.id} ref={canvas} memory={memory.current} context={{ project, source: options, current, actions,
      save: library.save, receipt: recordHandoff, desktop: !todo.shared, edit, resources: showResources, attention: showInbox }} covered={!!panel} />}
    {panel && <div className="pc-shade" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
      <div className="pc-drawer" role="dialog" aria-label={labels[panel]} tabIndex={-1} ref={layer} key={panel} data-panel={panel}>
        <header><strong>{labels[panel]}</strong><button className="icon-button pc-close" aria-label={t("关闭", "Close")} onClick={close}><X /></button></header>
        {panel === "plan" ? <Agenda meeting={council.source} key={todo.settings.writer}
          {...{ todo, ties: options.ties, settings: options.settings, composer, open }}>{null}</Agenda> :
          <div className="ov-feed">
            {panel === "resources" && <OverviewResources resources={options.resources} active={options.active} desktop={!todo.shared} refreshRef={refreshLimits} />}
            {panel === "brief" && <BriefPanel scope={scope} projects={groups.filter(g => (!scope || g.members.some(m => m.session.space === scope)))} active={options.active} desktop={!todo.shared && options.writable} searching={!!query}
              digest={digest} change={setDigest} plan={actions.plan} />}
            {panel === "board" && <Board id={choice} projects={groups} fleet={members} controls={controls} inboxes={options.inboxes} settings={group} back={close} />}
            {panel === "edit" && editing && <ProjectEditor doc={editing} current={catalog.find(p => p.doc.id === editing.id)} {...{ groups, members, submit, close }} source={options} />}
            {panel === "chooseRoom" && catalog.find(p => p.doc.id === choice)?.groups.map(g =>
              <button className="pc-choice" key={g.id} onClick={() => room(g.id)}><DoorOpen />{g.name}<small>{g.spaceName}</small></button>)}
            {panel === "chooseProject" && catalog.filter(p => p.doc.groups.includes(choice)).map(p =>
              <button className="pc-choice" key={p.doc.id} onClick={() => enter(p)}><LayoutDashboard />{p.name}</button>)}
            {panel === "attention" && <section className="ov-attention">
              <h3><Inbox />{t("等我处理", "Needs me")}<small>{waiting}{toDecide > 0 && toDecide < waiting ? " · " + t(`待决定 ${toDecide} 项`, `${toDecide} to decide`) : ""}</small></h3>
              {attention.map(a => <div key={a.key}><div className="ov-alert">
                <button onClick={a.click}><CircleAlert /><span><strong>{a.text}</strong><small>{a.name} · {a.label}</small></span><ArrowUpRight /></button>
                {a.groupId && <button className="icon-button" aria-label={t("在画布查看", "Show on canvas")} onClick={() => reveal(a.groupId!)}><LayoutDashboard /></button>}
                <PlanButton plan={actions.plan} title={a.name} text={a.text} />
              </div>
              {a.inline ? <div className="co">{a.inline}</div> : <DecisionActions item={a} until={mark(a)} controls={controls} now={now} />}</div>)}
              {controls.error && <p role="alert">{controls.error}</p>}
              {!!hidden.length && <details><summary>{t("稍后与归档", "Snoozed and archived")} · {hidden.length}</summary>
                {hidden.map(a => <DecisionActions key={a.key} item={a} until={mark(a)} controls={controls} now={now} restore />)}</details>}
              {!attention.length && <p>{t("当前没有待处理事项。", "Nothing needs your input.")}</p>}
            </section>}
            {panel === "working" && <section>
              <h3><Activity />{t("运行中", "Running")}<small>{working.length}</small></h3>
              {working.map(m => <MemberRow key={m.session.key} item={m} actions={actions} standalone />)}
              {!working.length && <p>{t("当前没有运行中的会话。", "No sessions are running.")}</p>}
            </section>}
            {panel === "open" && <section>
              <h3><CircleDashed />{labels.open}<small>{tasks.length}</small></h3>
              {tasks.map(({ g, card }) => <div key={taskKey(g.id, card)} className="ov-alert">
                <button onClick={() => open(g.members.find(m => m.session.id === card.member)!.session.key)}>
                  <CircleDashed /><span><strong>{card.title || card.text}</strong><small>{g.name} · {card.stale && t("待核实 · ", "Verify · ")}{relative(now, card.last)}</small></span><ArrowUpRight />
                </button>
                <PlanButton title={g.name} text={card.text} plan={actions.plan} />
                <IgnoreButton id={taskKey(g.id, card)} ignore={ignore} />
              </div>)}
              {!tasks.length && <p>{t("当前没有待做任务。", "No open tasks.")}</p>}
              <IgnoredList projects={groups} restore={restore} />
            </section>}
            {panel === "finished" && <section>
              <h3><CheckCheck />{t("近 24 小时完成", "Done in the last 24 hours")}<small>{completed.length}</small></h3>
              {completed.map(({ g, card }) => <button key={g.id + card.id} className="ov-finished"
                title={card.text} onClick={() => open(g.members.find(m => m.session.id === card.member)!.session.key)}>
                <CircleCheck /><span>{card.title || card.text}</span><small>{g.name}</small><time>{relative(now, card.last)}</time>
              </button>)}
              {!completed.length && <p>{t("没有近期完成记录。", "No recent completions.")}</p>}
            </section>}
          </div>}
      </div>
    </div>}
    {notice}
    {library.error && <div role="alert" className="pc-failure">{library.error}<button className="icon-button" onClick={library.clear}><X /></button></div>}
  </div>;
  return { ...meetingControls, index, content };
}
