import { Fragment, memo, useId, useMemo, useState, type FocusEvent, type MouseEvent, type PointerEvent } from "react";
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Maximize2, Minus, Plus, Settings2 } from "lucide-react";
import { AgentLogo } from "./agent-logo";
import type { MeetingRow, Participation } from "./council-meetings";
import { orgLayout, orgUser, type OrgLayout, type OrgMeeting, type OrgNode, type OrgReply } from "./overview-org-chart";
import { participationIssue, memberState, monitorText, progressText, roomState, roundLabel, syncText, type Where } from "./overview-rooms-text";
import { usePanZoom } from "./pan-zoom";
import type { OrgMember, OrgModel, RoomRow } from "./rooms-data";
import { decisionTally, decisionText, type DecisionTally } from "./room-decisions";
import { uiText as t } from "./ui-language";

/** What the chart can do. Navigation always goes by the row's stable ids, never by its name. */
export type OrgActions = {
  room: (row: RoomRow) => void; member: (row: RoomRow, member: OrgMember) => void; settings: (row: RoomRow, tab?: "external") => void; you: () => void;
  /** Opens a lead meeting by its id. */
  meeting?: (id: string) => void;
};
/** A live lead meeting as the chart shows it. `groups` are the invited groups with a card here (same group and round). */
export type MeetingView = OrgMeeting & { title: string; phase: MeetingRow["state"]; total: number; counts: [OrgReply, number][] };
/** Where a group card stands in a meeting: its reply and confirmed representative role. */
export type Seat = { meeting: string; title: string; state: OrgReply; needsLiaison?: boolean; role?: string };
/** `need` is the tally behind the Needs-me chip; without it the "you" node counts the rooms on the chart. */
export type Council = { meetings: MeetingView[]; seats: Record<string, Seat>; need?: DecisionTally };
type Props = {
  model: OrgModel; now: number; where: Map<string, Where>; expanded: (row: RoomRow) => boolean; toggle: (row: RoomRow) => void;
  selected: Set<string>; select: (row: RoomRow) => void; selectable: (row: RoomRow) => boolean; act: OrgActions; council: Council;
};

const edgeName: Record<string, [string, string]> = {
  tree: ["组内定向", "Directed route"], cross: ["组内定向（不在树上）", "Directed route off the tree"], bridge: ["跨组允许发送", "Cross-group send"],
  coordination: ["协调授权", "Coordination"], meeting: ["负责人会议", "Lead meeting"],
};
export const replyName: Record<OrgReply, [string, string]> = {
  preview: ["待发出", "Not sent"], invited: ["已邀请", "Invited"], joined: ["已代表", "Represented"], submitted: ["已提交", "Submitted"],
  absent: ["缺席", "Absent"], declined: ["已拒绝", "Declined"], offline: ["离线", "Offline"], revoked: ["已撤权", "Revoked"],
};
const phaseName: Record<string, [string, string]> = {
  preview: ["预览，未发出邀请", "Preview, not sent"], collecting: ["收集意见", "Collecting input"], decision: ["待你决定", "Awaiting you"],
  returned: ["退回补充", "Returned"],
};
export const phaseText = (phase: string) => t(...(phaseName[phase] ?? ["进行中", "Live"]));
/** What waits for the user, counted as room-decisions.ts does everywhere: each room card (held-back ones included) and
 * each lead meeting at the invitation preview or the decision card is one item. */
export function needsYou(model: OrgModel, council: Council) {
  const need = council.need ?? decisionTally([{ pending: model.pending }], council.meetings);
  return { ...need, text: decisionText(need, t) };
}
const replyOf: Record<Participation["status"], OrgReply> = {
  preview: "preview", invited: "invited", represented: "joined", incomplete: "joined", submitted: "submitted",
  declined: "declined", offline: "offline", absent: "absent", revoked: "revoked",
};
const away: OrgReply[] = ["absent", "declined", "offline", "revoked"];
const allRows = (model: OrgModel) => [...(model.coordinator ? [model.coordinator] : []), ...model.spaces.flatMap(space => space.groups)];

/** Lays the live meetings onto the chart's cards. A project counts as a card only with the same group and round, so an
 * invitation to a round that has since changed draws no line. A card in several meetings shows the newest. */
export function councilView(meetings: readonly MeetingRow[], model: OrgModel): Council {
  const rows = model.spaces.flatMap(space => space.groups).filter(row => !row.historical);
  const seats: Record<string, Seat> = {};
  const views = meetings.map((meeting): MeetingView => {
    const groups: MeetingView["groups"] = [], counts = new Map<OrgReply, number>();
    for (const project of Object.values(meeting.projects ?? {})) {
      const state = replyOf[project.status] ?? "invited";
      counts.set(state, (counts.get(state) ?? 0) + 1);
      const row = rows.find(item => item.id === project.group && (!project.roomId || item.roomId === project.roomId));
      if (!row || groups.some(item => item.id === row.id)) continue;
      groups.push({ id: row.id, state });
      seats[row.key] ??= { meeting: meeting.id, title: meeting.topic, state, needsLiaison:project.needsLiaison, role: project.role };
    }
    return { id: meeting.id, title: meeting.topic, phase: meeting.state, total: Object.keys(meeting.projects ?? {}).length, groups,
      counts: (Object.keys(replyName) as OrgReply[]).filter(state => counts.has(state)).map(state => [state, counts.get(state)!]) };
  });
  return { meetings: views, seats };
}
/** Two short lines for a meeting: who is in, then who is not and how many invited groups have no card here. */
export function meetingLines(view: MeetingView): [string, string] {
  const part = (states: (s: OrgReply) => boolean) => view.counts.filter(([state]) => states(state)).map(([state, n]) => t(...replyName[state]) + " " + n);
  const missing = view.total - view.groups.length;
  return [[t(`受邀 ${view.total} 组`, `${view.total} invited`), ...part(state => !away.includes(state))].join(" · "),
    [...part(state => away.includes(state)), missing > 0 ? t(`${missing} 组不在图上`, `${missing} not on this chart`) : ""].filter(Boolean).join(" · ")];
}
/** Items joined by " · " that keep their own words together; lines break only between items. */
export const Items = ({ items }: { items: unknown[] }) => <>{items.filter(Boolean).map((item, i) =>
  <Fragment key={i}>{i > 0 && " · "}<span className="org-item">{String(item)}</span></Fragment>)}</>;
/** Only a confirmed representative counts; the lead is not the representative until the group says so. */
export const seatLabel = (seat:Seat) => seat.needsLiaison ? t("需要设置对接人","Liaison required") : t(...replyName[seat.state]);
const represents = (seat: Seat | undefined, member: OrgMember) => !!seat?.role && seat.role === member.role && (seat.state === "joined" || seat.state === "submitted");

/** Everything a card shows, as plain values. The scene re-renders only when this changes, so hovering, panning and
 * the overview clock leave the chart's DOM alone. */
// Loose on purpose: a flat bag of the values one card shows, compared as JSON.
type Card = { id: string; kind: string; [field: string]: any };
function display(model: OrgModel, layout: OrgLayout, props: Props): Card[] {
  const rows = new Map(allRows(model).map(row => [row.key, row]));
  const scope = model.links.filter(link => link.kind === "coordination").length;
  return layout.nodes.map(node => {
    const row = node.key ? rows.get(node.key) : undefined;
    if (node.kind === "user") { const need = needsYou(model, props.council); return { id: node.id, kind: node.kind, pending: need.total, text: need.text }; }
    if (node.kind === "meeting") {
      const view = props.council.meetings.find(item => "meeting:" + item.id === node.id);
      return { id: node.id, kind: node.kind, meeting: view?.id, title: view?.title ?? "", phase: view?.phase, phaseText: phaseText(view?.phase ?? ""),
        lines: view ? meetingLines(view) : [], open: !!props.act.meeting };
    }
    if (!row) return { id: node.id, kind: node.kind };
    if (node.kind === "member") {
      const member = row.members.find(item => item.id === node.member)!;
      return { id: node.id, kind: node.kind, key: row.key, member: member.id, role: member.role, title: member.title, agent: member.agent,
        status: member.status, state: memberState(member), task: member.task, queued: member.queued, lead: member.id === row.lead,
        liaison: member.id === row.liaison, rep: represents(props.council.seats[row.key], member), offline: row.offline };
    }
    const where = props.where.get(row.key), seat = props.council.seats[row.key];
    return { id: node.id, kind: node.kind, key: row.key, name: row.name, where: where?.text, seat: seat && { state: seat.state, title: seat.title, text: seatLabel(seat) }, ambiguous: where?.ambiguous, round: roundLabel(row),
      state: roomState(row), lead: row.leadRole, liaison: row.liaisonRole, progress: progressText(row), blocked: row.blocked ?? 0,
      pending: row.pending, monitor: monitorText(row), full: syncText(row, props.now), stale: row.stale, offline: row.offline, failed: row.failed,
      expanded: node.expanded, members: row.members.length, selected: props.selected.has(row.key), selectable: props.selectable(row), issue:participationIssue(row), scope };
  });
}

function GroupCard({ node, card }: { node: OrgNode; card: Card }) {
  const coordinator = node.kind === "coordinator";
  const style = { left: node.x, top: node.y, width: node.width, height: node.height };
  const settings = t("在设置中编辑", "Edit in settings");
  return <div className="org-group" style={style} data-tip={node.id} data-kind={node.kind} data-tone={card.state.tone}
    data-offline={card.offline || undefined} data-selected={card.selected || undefined} data-meeting={card.seat?.state}>
    <header>
      {!coordinator && <input type="checkbox" data-act="select" data-key={card.key} checked={card.selected} disabled={!card.selectable} readOnly
        aria-label={t("选择 ", "Select ") + card.name} title={card.issue?.text} />}
      <button type="button" className="org-group-name" data-act="room" data-key={card.key} title={t("打开房间", "Open room")}>{card.name}</button>
      {coordinator ? <em className="org-badge">{t("全局协调组", "Coordinator")}</em>
        : card.offline || card.failed ? <span className="org-state" data-tone="warn">{card.offline ? t("机器离线", "Offline") : t("读取失败", "Read failed")}</span>
        : <span className="org-state" data-tone={card.state.tone}>{card.state.text}</span>}
      <button type="button" className="icon-button" data-act="settings" data-key={card.key} aria-label={settings} title={settings}><Settings2 /></button>
    </header>
    <p className="org-where" data-ambiguous={card.ambiguous || undefined} title={[card.where, card.round].filter(Boolean).join(" · ")}>
      <span>{[card.where, card.round].filter(Boolean).join(" · ")}</span>
      {card.seat && <span className="org-seat" data-state={card.seat.state} title={t("负责人会议：", "Lead meeting: ") + card.seat.title}>
        {t("会议 · ", "Meeting · ")}{card.seat.text}</span>}</p>
    {card.issue?.setup ? <button type="button" className="rooms-appoint" data-act="liaison" data-key={card.key}>{card.issue.text}</button>
      : card.issue ? <p className="org-people" title={card.issue.text}>{card.issue.text}</p>
      : <p className="org-people">{coordinator ? <>{t("可联系 ", "Reaches ")}<b>{card.scope}</b>{t(" 个项目组", " groups")}{card.liaison && <> · {t("对接人 ", "Liaison ")}<b>{card.liaison}</b></>}</>
      : <>{t("负责 ", "Lead ")}<b>{card.lead || "—"}</b>{card.liaison && <> · {t("对接 ", "Liaison ")}<b>{card.liaison}</b></>}</>}</p>}
    <div className="org-stats">
      {(card.offline || card.failed) && (coordinator ? <span data-tone="warn">{card.offline ? t("机器离线", "Offline") : t("读取失败", "Read failed")}</span>
        : <span>{card.state.text}</span>)}
      {card.progress && <span>{card.progress}</span>}
      {card.blocked > 0 && <span data-tone="warn">{t("阻塞 ", "Blocked ")}{card.blocked}</span>}
      {card.pending > 0 && <span data-tone="accent">{t("待决策 ", "To decide ")}{card.pending}</span>}
      {!card.offline && !card.failed && card.monitor && <span>{card.monitor}</span>}
    </div>
    <footer>
      {/* The sync time has its own row, so it is never cut short. */}
      <time data-stale={card.stale || undefined} data-cached={card.offline || card.failed || undefined}>{card.full}</time>
      {!coordinator && card.members > 0 && <button type="button" className="org-toggle" data-act="toggle" data-key={card.key} aria-expanded={!!card.expanded}
        title={card.expanded ? t("折叠成员", "Collapse members") : t("展开成员", "Expand members")}>
        {card.expanded ? <ChevronDown /> : <ChevronRight />}{card.members}</button>}
    </footer>
  </div>;
}

function Scene({ layout, cards, marker }: { layout: OrgLayout; cards: Card[]; marker: string; signature: string }) {
  const columns = layout.columns;
  return <>
    {columns.map(column => <div key={column.id} className="org-column" aria-hidden="true"
      style={{ left: column.x, top: column.y, width: column.width, height: column.height }}>
      <span>{column.name || t("未分配空间", "No space")}<small>{column.count}</small></span>
    </div>)}
    <svg className="org-edges" width={layout.width} height={layout.height}>
      <defs><marker id={marker} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0,0L8,4L0,8z" /></marker></defs>
      {layout.edges.map(edge => <path key={edge.id} d={edge.path} data-kind={edge.kind} data-state={edge.state}
        markerEnd={edge.kind === "bridge" ? `url(#${marker})` : undefined} />)}
      {layout.edges.filter(edge => edge.kind !== "space").map(edge => <path key={"hit" + edge.id} className="org-hit" d={edge.path} data-tip={edge.id}
        tabIndex={edge.kind === "tree" || edge.kind === "cross" ? undefined : 0} role="img" aria-label={t(...edgeName[edge.kind])} />)}
    </svg>
    {layout.nodes.map((node, index) => {
      const card = cards[index];
      const style = { left: node.x, top: node.y, width: node.width, height: node.height };
      if (node.kind === "user") return <button key={node.id} type="button" className="room-node room-user org-user" style={style} data-act="you"
        data-tip={node.id} data-pending={card.pending > 0 || undefined}>
        <span className="room-user-mark">{t("你 · 董事会", "You · Board")}</span>
        <small>{card.text}</small>
      </button>;
      if (node.kind === "meeting") {
        const body = <>
          <em className="org-badge">{t("负责人会议", "Lead meeting")} · {card.phaseText}</em><strong>{card.title}</strong>
          {card.lines.filter(Boolean).map((line: string, i: number) => <small key={i} data-away={i === 1 || undefined}>{line}</small>)}
        </>;
        return card.open ? <button key={node.id} type="button" className="org-meeting" style={style} data-tip={node.id} data-phase={card.phase}
          data-act="meeting" data-key={card.meeting} title={t("打开会议", "Open meeting")}>{body}</button>
          : <div key={node.id} className="org-meeting" style={style} data-tip={node.id} data-phase={card.phase}>{body}</div>;
      }
      if (node.kind !== "member") return card.key ? <GroupCard key={node.id} node={node} card={card} /> : null;
      return <button key={node.id} type="button" className="room-node org-member" style={style} data-status={card.status} data-lead={card.lead || undefined} data-rep={card.rep || undefined}
        data-act="member" data-key={card.key} data-member={card.member} data-tip={node.id} disabled={card.offline}>
        <span className="room-avatar" data-status={card.status}>{card.agent && <AgentLogo agent={card.agent} tooltip={false} />}<i aria-hidden="true" /></span>
        <span className="room-node-text">
          {/* Roles sit on their own line, so neither the name nor a tag is cut: lead and liaison share one capsule, a meeting
              representative gets a warm one. */}
          <strong><span className="org-role" title={card.role}>{card.role}</span></strong>
          {(card.lead || card.liaison || card.rep) && <span className="org-tags">
            {(card.lead || card.liaison) && <em>{[card.lead && t("负责", "Lead"), card.liaison && t("对接", "Liaison")].filter(Boolean)
              .map((tag, i) => <Fragment key={i}>{i > 0 && " · "}{tag}</Fragment>)}</em>}
            {card.rep && <em data-kind="rep">{t("会议代表", "Rep")}</em>}</span>}
          <small><b>{card.state}</b>{card.task ? " · " + card.task : ""}</small>
        </span>
        {card.queued > 0 && <span className="room-node-count" aria-label={t("待唤醒", "Queued")}>{card.queued}</span>}
      </button>;
    })}
  </>;
}
const StableScene = memo(Scene, (a, b) => a.layout === b.layout && a.signature === b.signature);

/** One line on what the hovered or focused card or line means. */
function describe(id: string | undefined, model: OrgModel, layout: OrgLayout, now: number, council: Council) {
  if (!id) return "";
  const venue = (nodeId: string) => council.meetings.find(item => "meeting:" + item.id === nodeId);
  const rows = new Map(allRows(model).map(row => [row.key, row]));
  const named = (nodeId: string) => {
    const node = layout.nodes.find(item => item.id === nodeId);
    const row = node?.key ? rows.get(node.key) : undefined;
    if (!node || !row) return nodeId === orgUser ? t("你", "You") : "";
    return node.kind === "member" ? row.name + " · " + (row.members.find(m => m.id === node.member)?.role ?? "") : row.name;
  };
  if (id === orgUser) {
    const need = needsYou(model, council);
    return need.total ? t(`待决定 ${need.text}：房间决策卡每张算 1 项（含暂未下发的），负责人会议每场待你发出邀请或决定算 1 项。点击查看「等我处理」。`,
      `To decide: ${need.text}. Each room decision card counts 1 (held-back ones included), and so does each lead meeting waiting for you to send or decide. Click for Needs me.`)
      : t("暂无待决定。点击查看「等我处理」。", "Nothing to decide. Click for Needs me.");
  }
  const edge = layout.edges.find(item => item.id === id);
  if (edge) {
    const a = named(edge.from), b = named(edge.to);
    if (edge.kind === "bridge") return t(`跨组允许发送：${a} → ${b}。来自「允许发送到」，撤销后连线立即消失。`, `Cross-group send: ${a} → ${b}, from "Allowed to send to". Revoking removes the line.`);
    if (edge.kind === "coordination") return t(`协调授权：${a} 可联系 ${b}，只读公开资料和获准共享的摘要，不含发送权限。`, `Coordination: ${a} may contact ${b} and read its public profile and shared summary only. No send permission.`);
    if (edge.kind === "meeting") {
      const view = venue(edge.from) ?? venue(edge.to), node = layout.nodes.find(item => item.id === edge.to);
      if (!node?.key) return t(`负责人会议「${view?.title ?? ""}」`, `Lead meeting "${view?.title ?? ""}"`);
      const seat = council.seats[node.key], role = seat?.meeting === view?.id && seat?.role && (seat.state === "joined" || seat.state === "submitted") ? seat.role : "";
      const state = edge.state ? t(...replyName[edge.state as OrgReply]) : "";
      return t(`负责人会议「${view?.title ?? ""}」：${b} · ${state}${role ? "，代表 " + role : ""}`, `Lead meeting "${view?.title ?? ""}": ${b} · ${state}${role ? ", rep " + role : ""}`);
    }
    if (edge.kind === "cross") return t(`组内定向（不在树上）：${a} → ${b}`, `Directed route off the tree: ${a} → ${b}`);
    return t(`组内定向：${a} → ${b}`, `Directed route: ${a} → ${b}`);
  }
  const node = layout.nodes.find(item => item.id === id);
  const view = node?.kind === "meeting" ? venue(node.id) : undefined;
  if (view) return [t(`负责人会议「${view.title}」`, `Lead meeting "${view.title}"`), phaseText(view.phase), ...meetingLines(view).filter(Boolean),
    t("点击打开会议", "Click to open")].join(" · ");
  const row = node?.key ? rows.get(node.key) : undefined;
  if (!node || !row) return "";
  if (node.kind === "member") {
    const member = row.members.find(m => m.id === node.member)!;
    return [row.name, member.role, member.title, memberState(member), member.task].filter(Boolean).join(" · ");
  }
  const latest = row.latest ? t("最近动态：", "Latest: ") + row.latest : t("暂无最近动态", "No recent activity");
  return [row.name, roomState(row).text, row.goal, latest, syncText(row, now)].filter(Boolean).join(" · ");
}

export function OrgChart(props: Props & { expandAll: () => void; collapseAll: () => void }) {
  const { model, now, expanded, council } = props;
  const marker = useId().replace(/:/g, "") + "-arrow";
  const structure = JSON.stringify([model.spaces.map(space => [space.id, space.name, space.groups.map(group =>
    [group.key, group.id, group.lead, group.routes, group.members.map(member => member.id), expanded(group)])]),
    model.coordinator?.key, model.links, council.meetings.map(view => [view.id, view.groups])]);
  const layout = useMemo(() => orgLayout(model, expanded, council.meetings), [structure]);
  const cards = display(model, layout, props);
  const signature = JSON.stringify(cards);
  const { viewport, layer, fit, zoom, hold, handlers } = usePanZoom(layout, { min: 0.15 });
  const [tip, setTip] = useState<string>();
  const rows = new Map(allRows(model).map(row => [row.key, row]));
  const act = (event: MouseEvent<HTMLDivElement>) => {
    const target = (event.target as Element).closest<HTMLElement>("[data-act]");
    if (!target || target.matches(":disabled")) return;
    const row = target.dataset.key ? rows.get(target.dataset.key) : undefined;
    const kind = target.dataset.act;
    if (kind === "you") return props.act.you();
    if (kind === "meeting") return target.dataset.key && props.act.meeting?.(target.dataset.key);
    if (!row) return;
    if (kind === "room") props.act.room(row);
    else if (kind === "settings") props.act.settings(row);
    else if (kind === "liaison") props.act.settings(row,"external");
    else if (kind === "toggle") { hold(); props.toggle(row); }
    else if (kind === "select") props.select(row);
    else if (kind === "member") {
      const member = row.members.find(item => item.id === target.dataset.member);
      if (member) props.act.member(row, member);
    }
  };
  const hover = (event: PointerEvent<HTMLDivElement> | FocusEvent<HTMLDivElement>) => {
    const next = (event.target as Element).closest<HTMLElement | SVGElement>("[data-tip]")?.dataset.tip;
    if (next !== tip) setTip(next);
  };
  // Everything open collapses; otherwise the button opens every group.
  const open = model.spaces.every(space => space.groups.every(group => !group.members.length || expanded(group)));
  return <div className="org-chart">
    <div ref={viewport} className="room-canvas org-canvas" {...handlers} onClick={act} onPointerOver={hover} onFocus={hover}
      onPointerLeave={() => setTip(undefined)} onBlur={() => setTip(undefined)} role="group" aria-label={t("组织架构", "Org chart")}>
      <div ref={layer} className="room-canvas-layer"><StableScene layout={layout} cards={cards} marker={marker} signature={signature} /></div>
      <div className="room-canvas-tools">
        <button type="button" className="icon-button" aria-label={t("放大", "Zoom in")} title={t("放大", "Zoom in")} onClick={() => zoom(1.2)}><Plus /></button>
        <button type="button" className="icon-button" aria-label={t("缩小", "Zoom out")} title={t("缩小", "Zoom out")} onClick={() => zoom(1 / 1.2)}><Minus /></button>
        <button type="button" className="icon-button" aria-label={t("适应窗口", "Fit to view")} title={t("适应窗口", "Fit to view")} onClick={fit}><Maximize2 /></button>
        <button type="button" className="icon-button" aria-label={open ? t("全部折叠", "Collapse all") : t("全部展开", "Expand all")}
          title={open ? t("全部折叠", "Collapse all") : t("全部展开", "Expand all")} onClick={open ? props.collapseAll : props.expandAll}>
          {open ? <ChevronsDownUp /> : <ChevronsUpDown />}</button>
      </div>
      {tip && <p className="org-tip" role="status">{describe(tip, model, layout, now, council)}</p>}
    </div>
    <footer className="org-legend">
      {/* Each sample is a short path styled by the canvas's own rules, so the key always matches the lines. */}
      {([["tree", t("组内定向（直角为树，曲线不在树上）", "Directed in group (elbows: tree; curves: off tree)")], ["bridge", t("跨组允许发送", "Cross-group send")],
        ["coordination", t("协调授权", "Coordination")], ["meeting", t("负责人会议", "Lead meeting")]] as const).map(([kind, text]) =>
        <span key={kind} data-kind={kind}><svg className="org-key" width="30" height="8" aria-hidden="true">
          <path d="M1,4H27" data-kind={kind} markerEnd={kind === "bridge" ? `url(#${marker})` : undefined} /></svg>{text}</span>)}
      <small>{t("仅你可见；Agent 只读取按授权裁剪的视图。", "Only you see this; agents read a view cut to their grants.")}</small>
    </footer>
  </div>;
}

/** Phone: the same hierarchy as a collapsible indented list. Collapsed groups render no members. */
export function OrgOutline(props: Props) {
  const { model, now, where, expanded, toggle, selected, select, selectable, act, council } = props;
  const targets = (row: RoomRow) => model.links.filter(link => link.kind === "bridge" && link.from === row.id)
    .map(link => allRows(model).find(item => item.id === link.to)?.name).filter(Boolean);
  const coordinated = new Set(model.links.filter(link => link.kind === "coordination").map(link => link.to));
  const group = (row: RoomRow, coordinator = false) => {
    const open = !coordinator && expanded(row) && row.members.length > 0;
    const state = roomState(row), place = where.get(row.key), sends = targets(row), seat = council.seats[row.key];
    const issue = participationIssue(row);
    return <li key={row.key} className="org-outline-group" data-kind={coordinator ? "coordinator" : "group"} data-offline={row.offline || undefined}
      data-selected={selected.has(row.key) || undefined} data-meeting={seat?.state}>
      <div className="org-outline-card">
        {!coordinator && <input type="checkbox" checked={selected.has(row.key)} disabled={!selectable(row)} onChange={() => select(row)}
          aria-label={t("选择 ", "Select ") + row.name} />}
        <div className="org-outline-info">
        <button type="button" className="org-outline-main" onClick={() => act.room(row)}>
          <strong>{row.name}{coordinator ? <em className="org-badge">{t("全局协调组", "Coordinator")}</em>
            : <span className="org-state" data-tone={state.tone}>{state.text}</span>}</strong>
          <small data-ambiguous={place?.ambiguous || undefined}>{[place?.text, roundLabel(row)].filter(Boolean).join(" · ")}</small>
          <small><Items items={[coordinator && t(`可联系 ${coordinated.size} 个项目组`, `Reaches ${coordinated.size} groups`), row.leadRole && t("负责 ", "Lead ") + row.leadRole,
            row.liaisonRole && t("对接 ", "Liaison ") + row.liaisonRole, progressText(row), row.blocked ? t("阻塞 ", "Blocked ") + row.blocked : "",
            row.pending ? t("待决策 ", "To decide ") + row.pending : "", row.offline ? t("机器离线", "Offline") : row.failed ? t("读取失败", "Read failed") : monitorText(row),
            syncText(row, now)]} /></small>
          {(sends.length > 0 || coordinated.has(row.id) || seat) && <small className="org-outline-links">
            {sends.length > 0 && <span data-kind="bridge">{t("跨组允许发送 → ", "Sends to → ") + sends.join("、")}</span>}
            {coordinated.has(row.id) && <span data-kind="coordination">{t("在协调范围内", "In coordination scope")}</span>}
            {seat && <span data-kind="meeting" data-state={seat.state}>{t(`会议「${seat.title}」· `, `Meeting "${seat.title}" · `) + seatLabel(seat)}</span>}</small>}
        </button>
        {issue?.setup ? <button type="button" className="rooms-appoint" onClick={() => act.settings(row, "external")}>{issue.text}</button>
          : issue && <small className="rooms-reason">{issue.text}</small>}
        </div>
        {!coordinator && row.members.length > 0 && <button type="button" className="icon-button" aria-expanded={open}
          aria-label={open ? t("折叠成员", "Collapse members") : t("展开成员", "Expand members")} onClick={() => toggle(row)}>
          {open ? <ChevronDown /> : <ChevronRight />}</button>}
      </div>
      {open && <ul>{row.members.map(member => <li key={member.id}>
        <button type="button" className="org-outline-member" data-status={member.status} disabled={row.offline} onClick={() => act.member(row, member)}>
          <span className="room-avatar" data-size="sm" data-status={member.status}>{member.agent && <AgentLogo agent={member.agent} tooltip={false} />}<i aria-hidden="true" /></span>
          <span><strong>{member.role}{represents(seat, member) && <em data-kind="rep">{t("代表", "Rep")}</em>}{member.id === row.lead && <em>{t("负责", "Lead")}</em>}{member.id === row.liaison && <em>{t("对接", "Liaison")}</em>}</strong>
            <small><b>{memberState(member)}</b>{member.task ? " · " + member.task : ""}</small></span>
        </button></li>)}</ul>}
    </li>;
  };
  return <div className="org-outline">
    <button type="button" className="org-outline-you" onClick={act.you} data-pending={needsYou(model, council).total > 0 || undefined}>
      <strong>{t("你 · 董事会", "You · Board")}</strong>
      <em>{needsYou(model, council).text}</em>
    </button>
    <ul>
      {model.coordinator && group(model.coordinator, true)}
      {council.meetings.map(view => {
        const [joined, out] = meetingLines(view);
        return <li key={view.id} className="org-outline-meeting">
          <button type="button" className="org-outline-main" disabled={!act.meeting} onClick={() => act.meeting?.(view.id)}>
            <strong>{view.title}<em className="org-badge">{t("负责人会议", "Lead meeting")} · {phaseText(view.phase)}</em></strong>
            <small>{joined}</small>{out && <small data-away>{out}</small>}
          </button></li>;
      })}
      {model.spaces.map(space => <li key={space.id} className="org-outline-space">
        <h4>{space.name || t("未分配空间", "No space")}<small>{space.groups.length}</small></h4>
        <ul>{space.groups.map(row => group(row))}</ul>
      </li>)}
    </ul>
  </div>;
}
