import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronsDownUp, ChevronsUpDown, Maximize2, Minus, Plus } from "lucide-react";
import { activeRoutes, pendingCards, type RoomGroup, type RoomSummary } from "./tied-room";
import { chartLayout, fitChart, nodeStatus, userNode } from "./tied-room-chart";
import { Avatar, nodeStatusName } from "./tied-room-controls";
import { flagName } from "./tied-room-view";
import { uiText as t } from "./ui-language";

type View = { scale: number; x: number; y: number };
const clamp = (scale: number) => Math.min(1.6, Math.max(0.25, scale));

/** The room's org chart: the user on top, members as cards under their senders. Drag or scroll to pan, pinch or
 * use the buttons to zoom. Clicking a member shows its session in the terminal; routes that carried a task or a
 * message in the last two minutes flow toward the receiver. Collapsed, the chart becomes a strip of avatars. */
export function RoomCanvas({ g, room, current, open, user, now, compact, setCompact }: {
  g: RoomGroup; room?: RoomSummary; current?: string | null; open: (key: string) => void; user: () => void; now: number;
  compact: boolean; setCompact: (compact: boolean) => void;
}) {
  const ids = g.members.map((member) => member.session.id);
  const byKey = new Map(g.members.map((member) => [member.session.key, member.session.id]));
  const routes = g.routes?.flatMap(({ from, to }) => {
    const a = byKey.get(from), b = byKey.get(to);
    return a && b ? [[a, b] as const] : [];
  });
  const signature = JSON.stringify([ids, routes, room?.lead ?? null]);
  const layout = useMemo(() => chartLayout(ids, routes, room?.lead ?? null), [signature]);
  const viewport = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>();
  const manual = useRef(false);
  const drag = useRef<{ x: number; y: number; view: View; moved: boolean }>(null);
  const collapsed = useRef(compact);
  collapsed.current = compact;
  const fit = () => {
    const element = viewport.current;
    if (!element?.clientWidth) return;
    manual.current = false;
    setView(fitChart(layout, { width: element.clientWidth, height: element.clientHeight }, 18));
  };
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const observer = new ResizeObserver(() => { if (!manual.current) fit(); });
    observer.observe(element);
    fit();
    return () => observer.disconnect();
  }, [layout]);
  const zoom = (factor: number, cx?: number, cy?: number) => setView((previous) => {
    const element = viewport.current;
    if (!previous || !element) return previous;
    manual.current = true;
    const scale = clamp(previous.scale * factor);
    const px = cx ?? element.clientWidth / 2, py = cy ?? element.clientHeight / 2;
    return { scale, x: px - (px - previous.x) * (scale / previous.scale), y: py - (py - previous.y) * (scale / previous.scale) };
  });
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    // Pinch (ctrl + wheel) zooms toward the pointer; two-finger scroll pans. Non-passive so the panel does not scroll.
    const wheel = (event: WheelEvent) => {
      if (collapsed.current) return;
      event.preventDefault();
      const box = element.getBoundingClientRect();
      if (event.ctrlKey || event.metaKey) zoom(Math.exp(-event.deltaY * 0.01), event.clientX - box.left, event.clientY - box.top);
      else {
        manual.current = true;
        setView((previous) => previous && { ...previous, x: previous.x - event.deltaX, y: previous.y - event.deltaY });
      }
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);
  const down = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (compact || !view || event.button !== 0 || (event.target as Element).closest("button")) return;
    drag.current = { x: event.clientX, y: event.clientY, view, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 4) return;
    start.moved = true;
    manual.current = true;
    setView({ ...start.view, x: start.view.x + dx, y: start.view.y + dy });
  };
  const active = room ? activeRoutes(room.activity, now) : new Set<string>();
  const pending = pendingCards(room).length + (room?.hiddenAsks ?? 0);
  const member = new Map(g.members.map((item) => [item.session.id, item]));
  const toggle = <button type="button" className="icon-button" aria-label={compact ? t("展开组织图", "Expand the org chart") : t("收起为头像条", "Collapse to avatars")}
    title={compact ? t("展开组织图", "Expand the org chart") : t("收起为头像条", "Collapse to avatars")} onClick={() => setCompact(!compact)}>
    {compact ? <ChevronsUpDown /> : <ChevronsDownUp />}</button>;
  if (compact) return <div ref={viewport} className="room-canvas" data-compact="" role="group" aria-label={t("Room 成员", "Room members")}>
    <div className="room-strip">
      <button type="button" className="room-strip-user" data-pending={pending > 0 || undefined} onClick={user}>
        {t("你", "You")}{pending > 0 && <em>{pending}</em>}</button>
      {layout.nodes.filter((node) => node.id !== userNode).map((node) => {
        const item = member.get(node.id)!;
        const status = nodeStatus(room, node.id, item.session);
        const info = room?.members[node.id];
        return <button key={node.id} type="button" className="room-strip-node" data-status={status} aria-current={current === item.session.key || undefined}
          title={[item.role || item.session.title, status === "attention" && info?.flag ? flagName(info.flag) : nodeStatusName(status)].join(" · ")}
          onClick={() => open(item.session.key)}>
          <Avatar member={item} status={status} size="sm" /><span>{item.role || item.session.title}</span>
          {!!info?.queued && <em>{info.queued}</em>}
        </button>;
      })}
    </div>
    <div className="room-strip-tools">{toggle}</div>
  </div>;
  return <div ref={viewport} className="room-canvas" data-dragging={drag.current?.moved || undefined}
    onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
    onDoubleClick={(event) => { if (!(event.target as Element).closest("button")) fit(); }}
    role="group" aria-label={t("Room 组织图", "Room org chart")}>
    {view && <div className="room-canvas-layer" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
      <svg className="room-edges" width={layout.width} height={layout.height} aria-hidden="true">
        {layout.edges.map((edge) => <path key={edge.from + ">" + edge.to} d={edge.path}
          data-kind={edge.from === userNode ? "user" : edge.tree ? "tree" : "cross"} />)}
        {layout.edges.filter((edge) => active.has(edge.from + ">" + edge.to)).map((edge) =>
          <path key={"flow" + edge.from + ">" + edge.to} d={edge.path} data-kind="flow" />)}
      </svg>
      {layout.nodes.map((node) => {
        const style = { left: node.x, top: node.y, width: node.width, height: node.height };
        if (node.id === userNode) return <button key={node.id} type="button" className="room-node room-user" style={style} data-pending={pending > 0 || undefined}
          onClick={user} title={t("你决定章程里的事项；成员的决策卡会送到这里。", "You decide charter items; members' cards come here.")}>
          <span className="room-user-mark">{t("你", "You")}</span>
          <small>{pending ? t(`${pending} 项待决定`, `${pending} to decide`) : t("董事会", "Board")}</small>
        </button>;
        const item = member.get(node.id)!;
        const status = nodeStatus(room, node.id, item.session);
        const info = room?.members[node.id];
        const task = room?.tasks.find((entry) => entry.id === info?.task);
        const role = item.role || item.session.title;
        const detail = status === "attention" && info?.flag ? flagName(info.flag) : nodeStatusName(status);
        return <button key={node.id} type="button" className="room-node" style={style} data-status={status} data-lead={node.lead || undefined}
          aria-current={current === item.session.key || undefined} onClick={() => open(item.session.key)}
          title={[role, item.session.title, detail, task && task.id + " · " + task.title, info?.queued ? t(`${info.queued} 条待唤醒`, `${info.queued} queued`) : ""].filter(Boolean).join("\n")}>
          <Avatar member={item} status={status} />
          <span className="room-node-text">
            <strong>{role}{node.lead && <em>{t("负责", "Lead")}</em>}</strong>
            <small><b>{detail}</b>{task ? " · " + task.id + " " + task.title : ""}</small>
          </span>
          {!!info?.queued && <span className="room-node-count" aria-label={t("待唤醒", "Queued")}>{info.queued}</span>}
        </button>;
      })}
    </div>}
    <div className="room-canvas-tools">
      <button type="button" className="icon-button" aria-label={t("放大", "Zoom in")} title={t("放大", "Zoom in")} onClick={() => zoom(1.2)}><Plus /></button>
      <button type="button" className="icon-button" aria-label={t("缩小", "Zoom out")} title={t("缩小", "Zoom out")} onClick={() => zoom(1 / 1.2)}><Minus /></button>
      <button type="button" className="icon-button" aria-label={t("适应窗口", "Fit to view")} title={t("适应窗口", "Fit to view")} onClick={fit}><Maximize2 /></button>
      {toggle}
    </div>
    {layout.free && <small className="room-canvas-note">{t("自由模式 · 成员互通", "Free mode · everyone connected")}</small>}
  </div>;
}
