import { workspaceStorage as localStorage } from "./workspace-storage";
import { useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { ChevronRight, Archive, LayoutDashboard, DoorOpen, Layers, Network, Rows3, Search, Settings2, UserRound, UsersRound, X } from "lucide-react";
import { useCoordinatorHost } from "./council-setup";
import { HostState, Items, OrgChart, OrgOutline, type OrgActions } from "./overview-org";
import { decisionTally } from "./room-decisions";
import { clock, monitorText, progressText, roomState, roundLabel, syncText, whereLabels, type Where } from "./overview-rooms-text";
import type { OverviewSource } from "./overview-data";
import { roomsData, type OrgModel, type RoomRow, type RoomsFilter } from "./rooms-data";
import { SelectField } from "./select-field";
import { uiText as t } from "./ui-language";
import "./overview-rooms.css";
import { projectOrg } from "./overview-org-idle";

/** Kept by the overview while it is hidden, so the mode, filters and expanded groups survive. */
export type RoomsState = {
  idleSpaces?: string[]; idleList?: boolean;
  mode: "list" | "org"; state?: RoomsFilter["state"]; group: string; lead: string; search: string; open: Record<string, boolean>;
};
export const useRoomsState = () => useState<RoomsState>({ mode: "list", group: "", lead: "", search: "", open: {} });

type Act = { canvas?: (id: string) => void; openRoom?: (id: string, roomId?: string, inPlace?: boolean) => void; open: (key: string) => void; settings: (id: string, tab?: "external") => void; needsMe: () => void };
type Props = {
  source: OverviewSource; now: number; scope: string; setScope: (id: string) => void; query: string;
  ui: [RoomsState, Dispatch<SetStateAction<RoomsState>>]; act: Act;
  /** Read-only records of lead meetings held with the old invitation flow. */
  records?: { count: number; open: () => void };
};

const chips: [RoomsFilter["state"], string, string][] = [
  [undefined, "当前", "Current"], ["open", "进行中", "Open"], ["blocked", "阻塞", "Blocked"], ["pending", "待我决策", "Needs me"],
  ["paused", "暂停", "Paused"], ["closed", "已结束", "Closed"], ["all", "全部", "All"],
];
const groupsOf = (model: OrgModel) => [...(model.coordinator ? [model.coordinator] : []), ...model.spaces.flatMap(space => space.groups)];

/** The org chart needs room for a canvas; below this width the hierarchy is an indented list. */
function useNarrow(limit: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setNarrow(!!element.closest(".mobile-workbench.layout-phone") ||
      (element.clientWidth > 0 && element.clientWidth < limit));
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [limit]);
  return [ref, narrow] as const;
}

function RoomItem({ row, where, now, act }: { row: RoomRow; where?: Where; now: number; act: OrgActions }) {
  const state = roomState(row), round = roundLabel(row), monitor = monitorText(row), progress = progressText(row);
  const settings = t("在设置中编辑", "Edit in settings");
  const action = state.tone === "closed" ? t("只读查看 ", "View read-only ") + round : row.state === "none" ? t("开启 Room", "Open a room")
    : row.offline ? t("查看缓存", "View cache") : t("打开房间", "Open room");
  return <article className="rooms-row" data-tone={state.tone} data-offline={row.offline || undefined}>
    <div className="rooms-row-info">
    <button type="button" className="rooms-row-main" onClick={() => act.room(row)} title={row.roomId ? t("房间 ", "Room ") + row.roomId : undefined}>
      <span className="rooms-row-title">
        <strong>{row.name}</strong>
        <span className="rooms-where" data-ambiguous={where?.ambiguous || undefined}>{where?.ambiguous && t("同名区分：", "Same name: ")}{where?.text}</span>
        {round && <small>{t("轮次 ", "Round ")}{round}</small>}
        <span className="org-state" data-tone={state.tone}>{state.text}</span>
        {!!row.blocked && state.tone !== "closed" && <span className="org-state" data-tone="warn">{t(`${row.blocked} 阻塞`, `${row.blocked} blocked`)}</span>}
        {row.pending > 0 && <span className="org-state" data-tone="accent">{t(`待决策 ${row.pending}`, `${row.pending} to decide`)}</span>}
        {monitor && <span className="org-state" data-tone={row.monitor === "stale" ? "warn" : "unknown"}>{monitor}</span>}
      </span>
      <span className="rooms-goal">{row.goal || (row.state === "unknown" ? t("还没有读到这个组的房间数据。", "No room data has been read for this group yet.") : "")}</span>
      <span className="rooms-meta">
        {row.leadRole && <span>{t("负责人 ", "Lead ")}<b>{row.leadRole}</b></span>}
        {row.liaisonRole && <span>{t("对接人 ", "Liaison ")}<b>{row.liaisonRole}</b></span>}
        {progress && <span><b>{progress}</b>{row.done === undefined && t("（统计未知）", " (count unknown)")}</span>}
        {row.next && <span>{t("下一交付物 ", "Next ")}<b>{row.next.title}</b>{row.next.due && t(`（截止 ${row.next.due}）`, ` (due ${row.next.due})`)}</span>}
      </span>
      {row.blocker && state.tone !== "closed" && <span className="rooms-note" data-tone="warn">{t("阻塞原因：", "Blocked: ")}{row.blocker}</span>}
      {row.offline ? <span className="rooms-note" data-tone="warn">{row.syncedAt
        ? t(`${row.machine} 当前离线 · 最后成功同步 ${clock(row.syncedAt, now)} · 显示缓存，成员状态未知`, `${row.machine} is offline · last good read ${clock(row.syncedAt, now)} · showing the cache; member states unknown`)
        : t(`${row.machine} 当前离线 · 没有缓存`, `${row.machine} is offline · no cache`)}</span>
        : row.failed && <span className="rooms-note" data-tone="warn">{row.syncedAt
          ? t(`读取失败 · 显示 ${clock(row.syncedAt, now)} 的缓存`, `Read failed · showing the cache from ${clock(row.syncedAt, now)}`)
          : t("读取失败 · 没有缓存", "Read failed · no cache")}</span>}
    </button>
    </div>
    <div className="rooms-row-side">
      <time data-stale={row.stale || undefined}>{syncText(row, now)}</time>
      <button type="button" className="compact" onClick={() => act.room(row)}><DoorOpen />{action}</button>
      {act.canvas && <button type="button" className="icon-button rooms-canvas" aria-label={t("在画布查看", "Show on canvas")} title={t("在画布查看", "Show on canvas")} onClick={() => act.canvas!(row)}><LayoutDashboard /></button>}
      <button type="button" className="icon-button" aria-label={settings} title={settings} onClick={() => act.settings(row)}><Settings2 /></button>
    </div>
  </article>;
}

export function RoomsView({ source, now, scope, setScope, query, ui: [ui, setUi], act, records }: Props) {
  const [root, narrow] = useNarrow(560);
  const filter: RoomsFilter = { search: [query, ui.search].filter(Boolean).join(" ") || undefined, space: scope || undefined,
    group: ui.group || undefined, lead: ui.lead || undefined, state: ui.state };
  const model = roomsData(source, now, filter);
  const every = roomsData(source, now, { state: "all" });
  const where = whereLabels([...every.rows, ...model.rows.filter(row => row.historical)]);
  // Needs me counts items, not rooms: each room decision card is 1, as on the "you" node, Needs me in the sidebar and
  // each Room capsule. The lead meeting's action cards are cards of the coordinator's room.
  const need = decisionTally((ui.state === "pending" ? model : roomsData(source, now, { ...filter, state: "pending" })).rows);
  const counts = new Map(chips.map(([state]) => [state, state === "pending" ? need.total
    : state === ui.state ? model.rows.length : roomsData(source, now, { ...filter, state }).rows.length]));
  const set = (patch: Partial<RoomsState>) => setUi(current => ({ ...current, ...patch }));
  const expanded = (row: RoomRow) => ui.open[row.key] ?? row.expanded;
  const toggle = (row: RoomRow) => setUi(current => ({ ...current, open: { ...current.open, [row.key]: !(current.open[row.key] ?? row.expanded) } }));
  const expandAll = (open: boolean) => set({ open: { ...ui.open, ...Object.fromEntries(groupsOf(model).map(row => [row.key, open])) } });
  const setup = useCoordinatorHost(source, every, id => act.settings(id, "external"));
  const actions: OrgActions = {
    canvas: act.canvas && (row => act.canvas!(row.id)),
    room: row => act.openRoom?.(row.id, row.roomId), settings: row => act.settings(row.id), you: act.needsMe,
    member: (_row, member) => act.open(member.key),
  };
  const leads = [...new Set(every.rows.map(row => row.leadRole).filter(Boolean))].sort();
  const extra = ui.state ? [] : groupsOf(model).filter(row => row !== model.coordinator && (row.state === "none" || row.state === "unknown"));
  const list = [...model.rows.filter(row => row !== model.coordinator), ...extra.filter(row => row.activity === "running")];
  const unopened = extra.filter(row => row.activity !== "running");
  const filtered = !!(filter.search || scope || ui.group || ui.lead || ui.state);
  const clear = () => { set({ search: "", group: "", lead: "", state: undefined }); setScope(""); };
  const empty = (ui.mode === "list" ? !list.length && !unopened.length && !model.coordinator : !groupsOf(model).length);
  const search = t("按名称、标签或目标搜索", "Search names, tags and goals");
  // The lead meeting is the coordinator's own room: opening it (or the form to start a round) is the whole entry. No
  // invitations; the leads need not be present, and the Mac refreshes them when the round opens. The meeting opens in
  // place beside the overview; nodes in the chart still jump to their group or session.
  const meetingOpen = every.coordinator?.state === "open" || every.coordinator?.state === "paused";
  const launch = () => every.coordinator ? act.openRoom?.(every.coordinator.id, every.coordinator.roomId, true) : setup.chooseHost();
  const launcher = meetingOpen ? t("进入负责人会议", "Go to lead meeting") : t("开启负责人会议", "Start lead meeting");
  const [allIdle, setAllIdle] = useState(() => localStorage.getItem("happiest.rooms.allIdle") === "1");
  const forced = !!(ui.state || filter.search?.trim() || ui.group || ui.lead);
  const chart = ui.mode === "org" ? projectOrg(model, forced || allIdle, ui.idleSpaces ?? []) : {model,idle:[]};
  const idleCount = chart.idle.reduce((sum, space) => sum + space.count, 0);
  const listOpen = forced || !!ui.idleList;
  const toggleIdle = (id:string) => setUi(current => {
    const ids = current.idleSpaces ?? [];
    return { ...current, idleSpaces: ids.includes(id) ? ids.filter(key => key !== id) : [...ids,id] };
  });
  const fitKey = JSON.stringify([filter,allIdle,ui.idleSpaces]);
  const shared = { fitKey, model:chart.model, now, where, expanded, toggle, act: actions, need, toggleIdle,
    reach:model.links.filter(link=>link.kind === "coordination").length, idle:forced || allIdle ? [] : chart.idle };
  return <div className="rooms" ref={root} data-mode={ui.mode} data-narrow={narrow || undefined}>
    {setup.dialog}
    <div className="rooms-bar">
      <div className="rooms-mode" role="group" aria-label={t("视图", "View")}>
        <button type="button" aria-pressed={ui.mode === "list"} onClick={() => set({ mode: "list" })}><Rows3 />{t("列表", "List")}</button>
        <button type="button" aria-pressed={ui.mode === "org"} onClick={() => set({ mode: "org" })}><Network />{t("组织架构", "Org chart")}</button>
      </div>
      {ui.mode === "org" && !forced && idleCount > 0 && <div className="rooms-mode org-density" role="group" aria-label={t("空闲组织","Idle groups")}>
        {[false,true].map(all => <button type="button" key={String(all)} aria-pressed={all === allIdle}
          onClick={() => { setAllIdle(all); set({idleSpaces:[]}); localStorage.setItem("happiest.rooms.allIdle",all ? "1":"0"); }}>
          {all ? t(`展开全部空闲 ${idleCount}`,`Show all idle (${idleCount})`) : t("活跃优先","Active first")}
        </button>)}
      </div>}
      <label className="rooms-search"><Search /><input type="search" value={ui.search} placeholder={search} aria-label={search}
        onChange={event => set({ search: event.target.value })} onKeyDown={event => { if (event.key === "Escape") set({ search: "" }); }} />
        {ui.search && <button type="button" className="icon-button" aria-label={t("清除搜索", "Clear search")} onClick={() => set({ search: "" })}><X /></button>}</label>
      {!narrow && <button type="button" className="primary compact rooms-launch" disabled={!source.ties.length || !act.openRoom} onClick={launch}><UsersRound />{launcher}</button>}
    </div>
    {!every.coordinator && source.ties.length > 0 && <div className="rooms-guide">
      <div><strong>{t("尚未指定全局协调组","Choose a global coordinator")}</strong>
        <small>{t("选择一个组主持负责人会议：它只读范围内各组的活动，向你汇报并提出动作。","Choose a group to host lead meetings: it reads groups in scope, reports to you and proposes actions.")}</small></div>
      <button type="button" className="compact" onClick={setup.chooseHost}>{t("选择协调组","Choose coordinator")}</button>
    </div>}
    <div className="rooms-filters">
      <div className="rooms-chips" role="group" aria-label={t("状态", "State")}>
        {chips.map(([state, zh, en]) => <button type="button" key={state ?? "current"} aria-pressed={ui.state === state}
          onClick={() => set({ state })}>{t(zh, en)}<small>{counts.get(state)}</small></button>)}
      </div>
      <small className="rooms-scope">{t("本 Mac 工作区", "This Mac’s workspace")} · {t(`共 ${every.rows.length} 组`, `${every.rows.length} groups`)}</small>
      <SelectField className="rooms-select" icon={Layers} label={t("空间", "Space")} value={scope} onChange={setScope}
        options={[{ value: "", label: t("全部空间", "All spaces") }, ...source.spaces.filter(space => every.rows.some(row => row.space === space.id))
          .map(space => ({ value: space.id, label: space.name }))]} />
      <SelectField className="rooms-select" icon={DoorOpen} label={t("项目", "Project")} value={ui.group} onChange={group => set({ group })} search={t("搜索项目", "Search projects")}
        options={[{ value: "", label: t("全部项目", "All projects") }, ...every.rows.map(row => ({ value: row.id, label: row.name,
          description: where.get(row.key)?.text }))]} />
      <SelectField className="rooms-select" icon={UserRound} label={t("负责人", "Lead")} value={ui.lead} onChange={lead => set({ lead })}
        options={[{ value: "", label: t("全部负责人", "All leads") }, ...leads.map(lead => ({ value: lead, label: lead }))]} />
    </div>
    {empty ? <div className="ov-empty rooms-empty"><DoorOpen />
      <h3>{filtered ? t("没有匹配的房间", "No matching rooms") : t("还没有 Tied 组", "No Tied groups yet")}</h3>
      {filtered && <button type="button" className="compact" onClick={clear}>{t("清除筛选", "Clear filters")}</button>}
    </div> : ui.mode === "org" ? narrow ? <OrgOutline {...shared} />
      : <OrgChart {...shared} expandAll={() => expandAll(true)} collapseAll={() => expandAll(false)} />
    : <div className="rooms-list">
      {model.coordinator && ui.state !== "closed" && <article className="rooms-coordinator">
        <Network />
        <span><span className="rooms-coordinator-title"><strong>{model.coordinator.name}</strong><em className="org-badge">{t("全局协调组", "Coordinator")}</em>
          <HostState activity={model.coordinator.activity} /></span>
          <small><Items items={[where.get(model.coordinator.key)?.text, t(`可联系 ${model.links.filter(link => link.kind === "coordination").length} 个项目组`,
            `Reaches ${model.links.filter(link => link.kind === "coordination").length} groups`),
            syncText(model.coordinator, now)]} /></small>
          <small>{t("开会时只读范围内各组的最近终端输出、Room、Monitor 和 Todos，疑似密钥自动遮蔽，每次读取留记录。", "In a meeting it reads recent terminal output, rooms, Monitor and Todos of groups in scope; likely secrets are masked and every read is logged.")}</small></span>
        <div className="rooms-actions">
          <button type="button" className="primary compact rooms-host-start" onClick={launch}><UsersRound />{launcher}</button>
          {!!records?.count && <button type="button" className="compact rooms-records" onClick={records.open}><Archive />{t(`旧会议记录（${records.count}）`, `Past meetings (${records.count})`)}</button>}
          <button type="button" className="compact" onClick={() => act.settings(model.coordinator!.id, "external")}><Settings2 />{t("协调设置", "Coordination settings")}</button>
        </div>
      </article>}
      {list.map(row => <RoomItem key={row.key} row={row} where={where.get(row.key)} now={now} act={actions} />)}
      {!list.length && !unopened.length && <p className="rooms-hint">{t("当前筛选下没有房间。", "No rooms under this filter.")}</p>}
      {unopened.length > 0 && <>
        <button className="rooms-idle-toggle" type="button" aria-expanded={listOpen} disabled={forced}
          onClick={()=>set({idleList:!listOpen})}><ChevronRight />{t("空闲或无法读取","Idle or unavailable")} · {unopened.length}</button>
        {listOpen && <div>{unopened.map(row => <article key={row.key} className="rooms-row rooms-idle-row">
          <button type="button" className="rooms-row-title" onClick={()=>actions.room(row)} title={[row.name,where.get(row.key)?.text,syncText(row,now)].join(" · ")}>
            <strong>{row.name}</strong><small>{where.get(row.key)?.text}</small>
            <span>{row.offline ? t("离线","Offline") : row.failed ? t("读取失败","Read failed") : roomState(row).text}</span>
          </button>
          {actions.canvas && <button type="button" className="icon-button rooms-canvas" aria-label={t("在画布查看", "Show on canvas")} onClick={() => actions.canvas!(row)}><LayoutDashboard /></button>}
          <button type="button" className="icon-button" aria-label={t("在设置中编辑","Edit in settings")} onClick={()=>actions.settings(row)}><Settings2 /></button>
        </article>)}</div>}
      </>}
    </div>}
    {narrow && <div className="rooms-dock">
      <button type="button" className="primary rooms-launch" disabled={!source.ties.length || !act.openRoom} onClick={launch}>
        <UsersRound />{launcher}</button>
    </div>}
  </div>;
}

/** Count for the overview's navigation: rooms that are open or paused. */
export const roomsCount = (source: OverviewSource, now: number) => roomsData(source, now).rows.length;
