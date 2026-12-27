import { useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { DoorOpen, Layers, Network, Rows3, Search, Settings2, UserRound, UsersRound, X } from "lucide-react";
import { meetingProgress, type MeetingRow } from "./council-meetings";
import { useCouncilSetup } from "./council-setup";
import { councilView, Items, meetingLines, OrgChart, OrgOutline, phaseText, seatLabel, type OrgActions, type Seat } from "./overview-org";
import { decisionTally, meetingWaits } from "./room-decisions";
import { clock, participationIssue, monitorText, progressText, roomState, roundLabel, syncText, whereLabels, type Where } from "./overview-rooms-text";
import type { OverviewSource } from "./overview-data";
import { roomsData, type OrgModel, type RoomRow, type RoomsFilter } from "./rooms-data";
import { SelectField } from "./select-field";
import { uiText as t } from "./ui-language";
import "./overview-rooms.css";

/** Kept by the overview while it is hidden, so the mode, filters, selection and expanded groups survive. */
export type RoomsState = {
  mode: "list" | "org"; state?: RoomsFilter["state"]; group: string; lead: string; search: string;
  selected: string[]; open: Record<string, boolean>;
};
export const useRoomsState = () => useState<RoomsState>({ mode: "list", group: "", lead: "", search: "", selected: [], open: {} });

type Act = { openRoom?: (id: string, roomId?: string) => void; open: (key: string) => void; settings: (id: string, tab?: "external") => void; needsMe: () => void };
type Props = {
  source: OverviewSource; now: number; scope: string; setScope: (id: string) => void; query: string;
  ui: [RoomsState, Dispatch<SetStateAction<RoomsState>>]; act: Act;
  /** Starts a lead meeting with the selected rounds. */
  meeting?: (rows: RoomRow[]) => void;
  /** Live lead meetings (council.meetings) and how to open one. */
  meetings?: readonly MeetingRow[]; openMeeting?: (id: string) => void;
};

const chips: [RoomsFilter["state"], string, string][] = [
  [undefined, "当前", "Current"], ["open", "进行中", "Open"], ["blocked", "阻塞", "Blocked"], ["pending", "待我决策", "Needs me"],
  ["paused", "暂停", "Paused"], ["closed", "已结束", "Closed"], ["all", "全部", "All"],
];
export const selectable = (row: RoomRow) => !row.coordinator && !participationIssue(row);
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

function RoomItem({ row, where, now, selected, select, act, seat }: {
  row: RoomRow; where?: Where; now: number; selected: boolean; select: (row: RoomRow) => void; act: OrgActions; seat?: Seat;
}) {
  const state = roomState(row), round = roundLabel(row), monitor = monitorText(row), progress = progressText(row);
  const settings = t("在设置中编辑", "Edit in settings");
  const action = state.tone === "closed" ? t("只读查看 ", "View read-only ") + round : row.state === "none" ? t("开启 Room", "Open a room")
    : row.offline ? t("查看缓存", "View cache") : t("打开房间", "Open room");
  const ok = selectable(row), issue = participationIssue(row);
  return <article className="rooms-row" data-tone={state.tone} data-offline={row.offline || undefined} data-selected={selected || undefined}>
    <input type="checkbox" checked={selected} disabled={!ok} onChange={() => select(row)} aria-label={t("选择 ", "Select ") + row.name}
      title={issue?.text} />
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
        {seat && <span className="org-seat" data-state={seat.state} title={t("负责人会议：", "Lead meeting: ") + seat.title}>
          {t("会议 · ", "Meeting · ")}{seatLabel(seat)}{seat.role && (seat.state === "joined" || seat.state === "submitted") ? t("（代表 ", " (rep ") + seat.role + t("）", ")") : ""}</span>}
      </span>
      {/* An idle group's line already names its liaison, so the liaison is not repeated below. */}
      <span className="rooms-goal">{row.goal || (row.state === "none" ? ok && t(`未开 Room · 已设对接人 ${row.liaisonRole}，可直接参加负责人会议`, `No open Room · ${row.liaisonRole} can participate`)
        : row.state === "unknown" ? t("还没有读到这个组的房间数据。", "No room data has been read for this group yet.") : "")}</span>
      <span className="rooms-meta">
        {row.leadRole && <span>{t("负责人 ", "Lead ")}<b>{row.leadRole}</b></span>}
        {row.liaisonRole && !(!row.goal && row.state === "none" && ok) && <span>{t("对接人 ", "Liaison ")}<b>{row.liaisonRole}</b></span>}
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
    {issue && (issue.setup ? <button type="button" className="rooms-appoint" onClick={() => act.settings(row,"external")}>{issue.text}</button>
      : <small className="rooms-reason">{issue.text}</small>)}
    </div>
    <div className="rooms-row-side">
      <time data-stale={row.stale || undefined}>{syncText(row, now)}</time>
      <button type="button" className="compact" onClick={() => act.room(row)}><DoorOpen />{action}</button>
      <button type="button" className="icon-button" aria-label={settings} title={settings} onClick={() => act.settings(row)}><Settings2 /></button>
    </div>
  </article>;
}

export function RoomsView({ source, now, scope, setScope, query, ui: [ui, setUi], act, meeting, meetings, openMeeting }: Props) {
  const [root, narrow] = useNarrow(560);
  const filter: RoomsFilter = { search: [query, ui.search].filter(Boolean).join(" ") || undefined, space: scope || undefined,
    group: ui.group || undefined, lead: ui.lead || undefined, state: ui.state };
  const model = roomsData(source, now, filter);
  const every = roomsData(source, now, { state: "all" });
  const where = whereLabels([...every.rows, ...model.rows.filter(row => row.historical)]);
  const council = councilView(meetings ?? [], model);
  // Needs me counts items, not rooms: each room decision card and each meeting waiting for the user is 1, as on the
  // "you" node, Needs me in the sidebar and each Room capsule.
  const need = decisionTally((ui.state === "pending" ? model : roomsData(source, now, { ...filter, state: "pending" })).rows, council.meetings);
  const counts = new Map(chips.map(([state]) => [state, state === "pending" ? need.total
    : state === ui.state ? model.rows.length : roomsData(source, now, { ...filter, state }).rows.length]));
  const live = council.meetings.filter(view => ui.state !== "pending" || view.phase === "preview" || view.phase === "decision");
  const set = (patch: Partial<RoomsState>) => setUi(current => ({ ...current, ...patch }));
  const chosen = new Set(ui.selected);
  const select = (row: RoomRow) => setUi(current => ({ ...current, selected: current.selected.includes(row.key)
    ? current.selected.filter(key => key !== row.key) : [...current.selected, row.key] }));
  const expanded = (row: RoomRow) => ui.open[row.key] ?? row.expanded;
  const toggle = (row: RoomRow) => setUi(current => ({ ...current, open: { ...current.open, [row.key]: !(current.open[row.key] ?? row.expanded) } }));
  const expandAll = (open: boolean) => set({ open: { ...ui.open, ...Object.fromEntries(groupsOf(model).map(row => [row.key, open])) } });
  const setup = useCouncilSetup(source, every, id => act.settings(id, "external"), row =>
    setUi(current => current.selected.includes(row.key) ? current : { ...current, selected: [...current.selected, row.key] }));
  const actions: OrgActions = {
    room: row => act.openRoom?.(row.id, row.roomId), settings: (row, tab) => tab === "external" && !row.coordinator ? setup.repair(row) : act.settings(row.id, tab), you: act.needsMe,
    member: (_row, member) => act.open(member.key), meeting: openMeeting,
  };
  const current = new Map(every.rows.map(row => [row.key, row]));
  const shown = new Set(groupsOf(model).map(row => row.key));
  // The selection always lists its real targets: rows filtered out stay visible here, rounds that changed drop out.
  const selection = ui.selected.map(key => ({ key, row: current.get(key), hidden: !shown.has(key) }));
  const targets = selection.flatMap(item => item.row && selectable(item.row) ? [item.row] : []);
  const leads = [...new Set(every.rows.map(row => row.leadRole).filter(Boolean))].sort();
  const list = model.rows.filter(row => row !== model.coordinator);
  const unopened = ui.state ? [] : groupsOf(model).filter(row => row !== model.coordinator && (row.state === "none" || row.state === "unknown"));
  const filtered = !!(filter.search || scope || ui.group || ui.lead || ui.state);
  const clear = () => { set({ search: "", group: "", lead: "", state: undefined }); setScope(""); };
  const empty = !live.length && (ui.mode === "list" ? !list.length && !unopened.length && !model.coordinator : !groupsOf(model).length);
  const search = t("按名称、标签或目标搜索", "Search names, tags and goals");
  const launch = () => {
    if (!every.coordinator) return setup.chooseHost();
    if (!every.coordinator.liaison) return act.settings(every.coordinator.id, "external");
    meeting?.(targets);
  };
  const launcher = t("发起负责人会议", "New council meeting") + (targets.length ? t(`（${targets.length}）`, ` (${targets.length})`) : "");
  const shared = { model, now, where, expanded, toggle, selected: chosen, select, selectable, act: actions, council: { ...council, meetings:live, need } };
  return <div className="rooms" ref={root} data-mode={ui.mode} data-narrow={narrow || undefined}>
    {setup.dialog}
    <div className="rooms-bar">
      <div className="rooms-mode" role="group" aria-label={t("视图", "View")}>
        <button type="button" aria-pressed={ui.mode === "list"} onClick={() => set({ mode: "list" })}><Rows3 />{t("列表", "List")}</button>
        <button type="button" aria-pressed={ui.mode === "org"} onClick={() => set({ mode: "org" })}><Network />{t("组织架构", "Org chart")}</button>
      </div>
      <label className="rooms-search"><Search /><input type="search" value={ui.search} placeholder={search} aria-label={search}
        onChange={event => set({ search: event.target.value })} onKeyDown={event => { if (event.key === "Escape") set({ search: "" }); }} />
        {ui.search && <button type="button" className="icon-button" aria-label={t("清除搜索", "Clear search")} onClick={() => set({ search: "" })}><X /></button>}</label>
      {!!source.ties.length && <button type="button" className="text-button rooms-check" onClick={setup.check}>{t("批量检查对接人", "Check liaisons")}</button>}
      {!narrow && <button type="button" className="primary compact rooms-launch" disabled={!source.ties.length || !meeting} onClick={launch}><UsersRound />{launcher}</button>}
    </div>
    {!every.coordinator && source.ties.length > 0 && <div className="rooms-guide">
      <div><strong>{t("尚未指定全局协调组","Choose a global coordinator")}</strong>
        <small>{t("选择一个组主持会议，已设置对接人的组均可受邀。","Choose a host to invite groups with a liaison.")}</small></div>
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
    {selection.length > 0 && <div className="rooms-selection" role="region" aria-label={t("已选项目组", "Selected groups")}>
      <strong>{t(`已选 ${targets.length} 个项目组`, `${targets.length} groups selected`)}</strong>
      {selection.map(({ key, row, hidden }) => <span key={key} className="rooms-chip" data-hidden={hidden || undefined} data-gone={!row || undefined}>
        {row ? row.name + " · " + (where.get(key)?.text ?? "") : t("已换轮或移除", "Round changed or removed")}
        {row && hidden && <small>{t("不在当前筛选中", "outside the filter")}</small>}
        <button type="button" className="icon-button" aria-label={t("取消选择", "Deselect")}
          onClick={() => set({ selected: ui.selected.filter(item => item !== key) })}><X /></button>
      </span>)}
      <button type="button" className="text-button" onClick={() => set({ selected: [] })}>{t("清空", "Clear")}</button>
      {!narrow && <button type="button" className="compact" disabled={!meeting || !targets.length} onClick={launch}>{t("发起负责人会议", "Start meeting")}</button>}
    </div>}
      {ui.state !== "closed" && live.map(view => {
        const [joined, out] = meetingLines(view);
        const progress = meetingProgress(meetings?.find(m => m.id === view.id));
        return <article key={view.id} className="rooms-coordinator rooms-meeting" data-phase={view.phase}>
          <UsersRound />
          <span><span className="rooms-coordinator-title"><strong>{view.title}</strong><em className="org-badge">{t("负责人会议", "Lead meeting")} · {phaseText(view.phase)}</em>
            {meetingWaits(view) && <span className="org-state" data-tone="accent">{t("待决策 1", "1 to decide")}</span>}</span>
            <small><b className="rooms-step">{t(`第 ${progress.step} 步 / 共 5 步`, `Step ${progress.step} of 5`)}</b> · {joined}</small>{out && <small data-away>{out}</small>}</span>
          {openMeeting && <div className="rooms-actions"><button type="button" className="compact" onClick={() => openMeeting(view.id)}>{t("打开会议", "Open meeting")}</button></div>}
        </article>;
      })}
    {empty ? <div className="ov-empty rooms-empty"><DoorOpen />
      <h3>{filtered ? t("没有匹配的房间", "No matching rooms") : t("还没有 Tied 组", "No Tied groups yet")}</h3>
      {filtered && <button type="button" className="compact" onClick={clear}>{t("清除筛选", "Clear filters")}</button>}
    </div> : ui.mode === "org" ? narrow ? <OrgOutline {...shared} />
      : <OrgChart {...shared} expandAll={() => expandAll(true)} collapseAll={() => expandAll(false)} />
    : <div className="rooms-list">
      {model.coordinator && ui.state !== "closed" && <article className="rooms-coordinator">
        <Network />
        <span><span className="rooms-coordinator-title"><strong>{model.coordinator.name}</strong><em className="org-badge">{t("全局协调组", "Coordinator")}</em></span>
          <small><Items items={[where.get(model.coordinator.key)?.text, t(`可联系 ${model.links.filter(link => link.kind === "coordination").length} 个项目组`,
            `Reaches ${model.links.filter(link => link.kind === "coordination").length} groups`),
            model.coordinator.liaisonRole && t("对接人 ", "Liaison ") + model.coordinator.liaisonRole, syncText(model.coordinator, now)]} /></small>
          {model.coordinator.liaison
            ? <small>{t("只读取可联系范围内各组的公开资料和获准共享的摘要。", "Reads only public profiles and approved summaries of groups in scope.")}</small>
            : <button type="button" className="rooms-appoint" onClick={() => actions.settings(model.coordinator!,"external")}>{participationIssue(model.coordinator)?.text}</button>}</span>
        <div className="rooms-actions">
          {model.coordinator.liaison && <button type="button" className="compact rooms-host-start" onClick={launch}>{t("发起会议", "Start meeting")}</button>}
          <button type="button" className="compact" onClick={() => actions.room(model.coordinator!)}><DoorOpen />{t("打开房间", "Open room")}</button>
          <button type="button" className="compact" onClick={() => actions.settings(model.coordinator!,"external")}><Settings2 />{t("协调设置", "Coordination settings")}</button>
        </div>
      </article>}
      {list.map(row => <RoomItem key={row.key} row={row} where={where.get(row.key)} now={now} selected={chosen.has(row.key)} select={select} act={actions}
        seat={council.seats[row.key]} />)}
      {!live.length && !list.length && !unopened.length && <p className="rooms-hint">{t("当前筛选下没有房间。", "No rooms under this filter.")}</p>}
      {unopened.length > 0 && <>
        <h4>{t("空闲或无法读取", "Idle or unavailable")}<small>{unopened.length}</small></h4>
        {unopened.map(row => <RoomItem key={row.key} row={row} where={where.get(row.key)} now={now} selected={chosen.has(row.key)} select={select} act={actions} seat={council.seats[row.key]} />)}
      </>}
    </div>}
    {narrow && <div className="rooms-dock">
      {selection.length > 0 && <><strong>{t(`已选 ${targets.length} 组`, `${targets.length} selected`)}</strong>
        <button type="button" className="text-button" onClick={() => set({selected:[]})}>{t("清空","Clear")}</button></>}
      <button type="button" className="primary rooms-launch" disabled={!source.ties.length || !meeting} onClick={launch}>
        <UsersRound />{selection.length ? t("发起会议","Start meeting") : launcher}</button>
    </div>}
  </div>;
}

/** Count for the overview's navigation: rooms that are open or paused. */
export const roomsCount = (source: OverviewSource, now: number) => roomsData(source, now).rows.length;
