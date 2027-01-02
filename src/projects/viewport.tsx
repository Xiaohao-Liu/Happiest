import { ArrowUpRight, Check, Grip, Lock, Maximize, Minus, Plus, Send } from "lucide-react";
import { memo, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type Ref } from "react";
import { uiText as t } from "../ui-language";
import { highlight, clamp, fit, keepContent, visibleIn, zoomAt, type Camera, type Frame, type Point, type Wire } from "./model";
import { isMaterial, type Graph, type Item } from "./graph";
import { route, rounded } from "./wires";
import { Contents, Icon, OpenSource, Status } from "./widgets";
import type { Context } from "./types";

export type PickNode = (n: Item, action: "select" | "add" | "open" | "draft" | "inspect") => void;
type CardProps = { ctx: Context; node: Item; pick: PickNode; selected: boolean; added: boolean; locked: boolean;
  muted: boolean; simple: boolean; detail: boolean; list?: boolean; frame?: Frame; move?: (id: string, rect: Frame) => void };
export const Card = memo(function Card({ ctx, node: n, selected, added, muted, simple, detail, list, pick, locked, frame, move }: CardProps) {
  const attach = isMaterial(n);
  const action = added ? t("取消选材", "Deselect") : t("加入选材", "Select reference");
  const zoom = n.kind === "agent" || n.kind === "run" ? "open" : "inspect";
  return <article className="pc-node" data-id={n.id} data-kind={n.kind} data-locked={locked} data-simple={simple}
    data-selected={selected} data-added={added} data-muted={muted} data-tone={n.tone}
    style={frame && { left: frame.x, top: frame.y, width: frame.w, height: frame.h }}
    onDoubleClick={e => { if (!(e.target as Element).closest("button")) pick(n, zoom); }}
    onClick={e => { if (!(e.target as Element).closest("button")) pick(n, e.shiftKey ? "add" : "select"); }}>
    <header className="pc-caption" data-handle={!list && !locked ? "move" : undefined} tabIndex={0} role="button"
      aria-label={n.title + " · " + n.subtitle} title={[n.title, n.subtitle].join(" · ")}
      onKeyDown={e => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(n, e.shiftKey ? "add" : e.metaKey ? zoom : "select"); return; }
        if (!frame || !move || locked) return;
        const x = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
        const y = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
        if (x || y) {
          e.preventDefault();
          const step = e.shiftKey ? 30 : 8;
          move(n.id, e.altKey ? { ...frame, w: clamp(frame.w + x * step, 220, 1080), h: clamp(frame.h + y * step, 120, 960) }
            : { ...frame, x: frame.x + x * step, y: frame.y + y * step });
        }
      }}>
      <Icon node={n} /><strong>{n.title}</strong>{locked && <Lock />}<Status node={n} now={ctx.actions.now} />
    </header>
    <small className="pc-subtitle">{n.subtitle}</small>
    {!simple && <>
      <div className="pc-node-content"><Contents node={n} ctx={ctx} />
        {detail && ctx.source.writable && n.member && n.kind === "agent" && <small>{n.member.session.title} · {n.member.session.cwd}</small>}
      </div>
      <footer>
        <OpenSource node={n} ctx={ctx} inspect={() => pick(n, "inspect")} />
        {attach && <button aria-pressed={added} title={action} onClick={() => pick(n, "add")}>{added ? <Check /> : <Plus />}{action}</button>}
        {n.kind === "agent" && <button className="pc-hand" onClick={() => pick(n, "draft")}><Send />{t("交给 Agent", "Hand off")}</button>}
        {!attach && n.kind !== "agent" && n.kind !== "brief" && <button aria-label={t("查看详情", "Details")} onClick={() => pick(n, "select")}><ArrowUpRight /></button>}
      </footer>
    </>}
    {!list && !locked && <i className="pc-grip" data-handle="size"><Grip /></i>}
  </article>;
});

export type ViewportHandle = { fit: (only?: string[]) => void; reveal: (id: string) => void; current: () => Camera; restore: (camera: Camera) => void };
type Props = {
  ref: Ref<ViewportHandle>; ctx: Context; graph: Graph; nodes: Item[]; frames: Map<string, Frame>;
  selected?: string; scope: string; added: string[]; pick: PickNode; move: (id: string, frame: Frame) => void;
  hand: (material: Item, recipient: Item) => void; blank: () => void; saveCamera: (v: Camera) => void;
};
type Ghost = { id: string; frame: Frame; drop?: string };
type Gesture = { pending?: Ghost; start: Point; distance: number; camera: Camera; moved: boolean; id?: string; mode?: string; frame?: Frame };
const gesture = (points: Point[]) => {
  const a = points[0], b = points[1] || a;
  return { start: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.hypot(a.x - b.x, a.y - b.y) };
};

const endpointsOnly: Frame[] = [];
function Edge({ a, b, boxes, link, marker, hot }: { a: Frame; b: Frame; boxes: Frame[]; link: Wire; marker: string; hot: boolean }) {
  const { d, label, width } = useMemo(() => rounded(route(a, b, boxes)), [a, b, boxes]);
  return <g data-hot={hot}>
    <path d={d} markerEnd={"url(#" + marker + (hot ? "-hot" : "") + ")"} />
    {hot && label && width && width > link.label.length * 11 + 18 && <text {...label} textAnchor="middle">{link.label}</text>}
  </g>;
}

export function Viewport({ ref, ctx, graph, frames, nodes, selected, scope, added, pick, move, hand, blank, saveCamera }: Props) {
  const host = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null);
  const marker = useId().replaceAll(":", "");
  const points = useRef(new Map<number, Point>());
  const active = useRef<Gesture | null>(null);
  const preventClick = useRef(false);
  const camera = useRef<Camera>(ctx.project.doc.layout.camera || { x: 0, y: 0, z: 1 });
  const [view, setView] = useState(camera.current);
  const [size, resize] = useState({ w: 0, h: 0 });
  const [floating, float] = useState<Ghost>();
  const timer = useRef(0), render = useRef(0);
  const latest = useRef({ frames, saveCamera });
  latest.current = { frames, saveCamera };
  const initial = useRef(!ctx.project.doc.layout.camera);
  const automatic = useRef(initial.current);
  const local = (e: { clientX: number; clientY: number }) => {
    const el = host.current!, r = el.getBoundingClientRect();
    return { x: (e.clientX - r.x) * el.clientWidth / (r.width || 1), y: (e.clientY - r.y) * el.clientHeight / (r.height || 1) };
  };
  const sync = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = 0;
    latest.current.saveCamera(camera.current);
  };
  const apply = (v: Camera, persist = true) => {
    const el = host.current;
    if (el && v.z !== camera.current.z && el.clientWidth && el.clientHeight > 48)
      v = keepContent(v, latest.current.frames.values(), el.clientWidth, el.clientHeight);
    camera.current = v;
    if (stage.current) stage.current.style.transform = "translate(" + v.x + "px," + v.y + "px) scale(" + v.z + ")";
    if (host.current) {
      host.current.style.backgroundPosition = v.x + "px " + v.y + "px";
      const spacing = v.z * (v.z < .4 ? 60 : 24) + "px";
      host.current.style.backgroundSize = spacing + " " + spacing;
    }
    if (!render.current) render.current = requestAnimationFrame(() => { render.current = 0; setView(camera.current); });
    if (persist) {
      automatic.current = false;
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(sync, 175);
    }
  };
  const center = (ids?: string[], first = false) => {
    const el = host.current;
    if (!el?.clientWidth) return;
    const map = latest.current.frames;
    const boxes = ids?.length ? ids.flatMap(id => map.get(id) || []) : [...map.values()];
    const v = fit(first && boxes.length > 10 ? boxes.slice(0, 9) : boxes, el.clientWidth, el.clientHeight);
    apply(v, !first);
  };
  const zoom = (n: number) => apply(zoomAt(camera.current, n, { x: size.w/2, y: size.h/2 }));
  useImperativeHandle(ref, () => ({
    fit: center, current: () => camera.current, restore: apply,
    reveal(id) {
      const frame = latest.current.frames.get(id);
      if (!frame) return;
      const v = camera.current;
      const z = clamp(v.z, .78, 1.35);
      const w = host.current?.clientWidth || size.w, h = host.current?.clientHeight || size.h;
      if (visibleIn(frame, v, w, h, -Math.min(frame.w, frame.h) * .8) && v.z > .72 &&
          frame.x * v.z + v.x >= 4 && (frame.x + frame.w) * v.z + v.x < w && frame.y * v.z + v.y >= 4 && (frame.y + frame.h) * v.z + v.y < h - 40) return;
      apply({ x: w/2 - (frame.x + frame.w/2) * z, y: h/2 - (frame.y + frame.h/2) * z - 16, z });
    },
  }));
  useLayoutEffect(() => {
    const el = host.current!;
    const measure = () => {
      if (!el.clientWidth) return;
      resize({ w: el.clientWidth, h: el.clientHeight });
      if (automatic.current || initial.current) { initial.current = false; center(undefined, true); }
      else apply(camera.current, false);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    const wheel = (event: WheelEvent) => {
      event.stopPropagation(); event.preventDefault();
      const v = camera.current;
      const factor = event.deltaMode === 1 ? 16 : 1;
      if (event.ctrlKey || event.metaKey) apply(zoomAt(v, Math.exp(-event.deltaY * factor * .01), local(event)));
      else apply({ ...v, x: v.x - event.deltaX * factor, y: v.y - event.deltaY * factor });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect(); el.removeEventListener("wheel", wheel);
      cancelAnimationFrame(render.current); render.current = 0;
      if (timer.current) sync();
    };
  }, []);
  useLayoutEffect(() => {
    if (!selected || automatic.current) return;
    const frame = frames.get(selected), v = camera.current;
    if (!frame || size.w === 0) return;
    const gap = 20;
    const dx = Math.min(0, size.w - gap - v.x - (frame.x + frame.w)*v.z);
    const dy = Math.min(0, size.h - 58 - v.y - (frame.y + frame.h)*v.z);
    if (dx || dy) apply({ x: v.x + dx, y: v.y + dy, z: v.z }, false);
  }, [size.w, size.h, selected]);
  const begin = (e: PointerEvent<HTMLDivElement>) => {
    preventClick.current = false;
    if (e.button !== 0 || (e.target as Element).closest("button, input, textarea, select")) return;
    const handle = (e.target as Element).closest<HTMLElement>("[data-handle]");
    const id = handle?.closest<HTMLElement>(".pc-node")?.dataset.id;
    points.current.set(e.pointerId, local(e));
    if (points.current.size > 1) float(undefined);
    active.current = { ...gesture([...points.current.values()]), moved: points.current.size > 1, camera: camera.current,
      ...points.current.size === 1 && id && { id, frame: frames.get(id), mode: handle?.dataset.handle } };
  };
  const update = (e: PointerEvent<HTMLDivElement>) => {
    const g = active.current;
    if (!g || !points.current.has(e.pointerId)) return;
    if (e.pointerType === "mouse" && !e.buttons) { points.current.clear(); active.current = null; float(undefined); return; }
    points.current.set(e.pointerId, local(e));
    const { start, distance } = gesture([...points.current.values()]);
    const x = start.x - g.start.x, y = start.y - g.start.y;
    if (!g.moved && Math.hypot(x, y) < 4) return;
    g.moved = true;
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId);
    const z = g.camera.z;
    if (g.frame && g.id) {
      const frame = g.mode === "size" ? { ...g.frame, w: clamp(g.frame.w + x/z, 220, 1080), h: clamp(g.frame.h + y/z, 120, 960) }
        : { ...g.frame, x: g.frame.x + x/z, y: g.frame.y + y/z };
      const item = graph.byId.get(g.id);
      const drop = item && g.mode === "move" && isMaterial(item) ? nodes.find(n => {
        const box = frames.get(n.id);
        const px = (start.x - g.camera.x)/z, py = (start.y - g.camera.y)/z;
        return n.kind === "agent" && box && px >= box.x && px <= box.x + box.w && py >= box.y && py <= box.y + box.h;
      })?.id : undefined;
      g.pending = { id: g.id, frame, drop };
      float(g.pending);
    } else {
      const v = g.distance && distance ? zoomAt(g.camera, distance / g.distance, g.start) : g.camera;
      apply({ ...v, x: v.x + x, y: v.y + y });
    }
  };
  const end = (e: PointerEvent<HTMLDivElement>) => {
    const g = active.current;
    if (!g || !points.current.delete(e.pointerId)) return;
    if (g.moved) preventClick.current = true;
    if (points.current.size) {
      active.current = { ...gesture([...points.current.values()]), moved: true, camera: camera.current }; return;
    }
    active.current = null; float(undefined);
    // A pointerup may be delivered before React has committed the final pointermove.
    const floating = g.pending;
    if (e.type === "pointerup" && g.moved && floating && g.id === floating.id) {
      const material = graph.byId.get(floating.id), agent = floating.drop && graph.byId.get(floating.drop);
      if (agent && material) hand(material, agent);
      else move(floating.id, floating.frame);
    }
  };
  const boxes = useMemo(() => [...frames.values()], [frames]);
  const get = (id: string) => floating?.id === id ? floating.frame : frames.get(id);
  const focus = selected ? highlight(selected, graph.wires) : undefined;
  const simple = view.z < .60;
  return <div className="pc-viewport" ref={host} tabIndex={0} role="region" aria-label={t("项目画布", "Project canvas")}
    onPointerDown={begin} onPointerMove={update} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
    onClickCapture={e => { if (preventClick.current && e.detail) { preventClick.current = false; e.stopPropagation(); e.preventDefault(); } }}
    onClick={e => { if (e.target === host.current || e.target === stage.current) blank(); }}
    onDoubleClick={e => { if (e.target === host.current || e.target === stage.current) center(); }}
    onKeyDown={e => {
      if (e.target !== e.currentTarget) return;
      if (e.key === "+" || e.key === "=") zoom(1.2);
      else if (e.key === "-") zoom(1/1.2);
      else if (e.key === "0") center();
      else if (["ArrowRight","ArrowLeft","ArrowDown","ArrowUp"].includes(e.key)) {
        const v = camera.current;
        apply({ ...v, x: v.x + 90 * (Number(e.key === "ArrowLeft") - Number(e.key === "ArrowRight")),
          y: v.y + 90 * (Number(e.key === "ArrowUp") - Number(e.key === "ArrowDown")) });
      }
      else return;
      e.preventDefault();
    }}>
    <div className="pc-stage-layer" ref={stage}>
      <svg className="pc-wires" aria-hidden="true">
        <defs>{["", "-hot"].map(s => <marker key={s} id={marker + s} viewBox="0 0 8 8" markerWidth="6" markerHeight="6"
          refX="8" refY="4" orient="auto-start-reverse"><path d="M0 0L8 4L0 8Z" fill={s ? "var(--accent)" : "var(--edge-strong)"} /></marker>)}</defs>
        {graph.wires.map((wire, i) => {
          const a = get(wire.from), b = get(wire.to);
          const hot = !!(focus?.has(wire.from) && focus.has(wire.to));
          if (!a || !b || (!hot && simple)) return null;
          if (!visibleIn(a, view, size.w, size.h, 190) && !visibleIn(b, view, size.w, size.h, 190)) return null;
          const dragging = floating?.id === wire.from || floating?.id === wire.to;
          return <Edge key={i} boxes={dragging ? endpointsOnly : boxes} {...{ a, b, link: wire, hot, marker }} />;
        })}
      </svg>
      {nodes.map(n => {
        const frame = get(n.id);
        if (!frame || !visibleIn(frame, view, size.w, size.h, 160)) return null;
        const inScope = !scope || n.member?.session.space === scope || n.group?.members.some(m => m.session.space === scope);
        return <Card key={n.id} node={n} {...{ frame, ctx, pick, move, simple }} selected={n.id === selected || n.id === floating?.drop}
          added={added.includes(n.id)} detail={view.z > 1.12} locked={ctx.project.doc.layout.locked.includes(n.id)}
          muted={!inScope || !!focus && !focus.has(n.id) && !added.includes(n.id)} />;
      })}
    </div>
    {!!frames.size && !!size.w && !boxes.some(b => visibleIn(b, view, size.w, size.h, 0)) &&
      <button className="pc-recenter compact" onClick={() => center()}><Maximize />{t("找回画布节点", "Show all nodes")}</button>}
    <div className="pc-zoom">
      <button aria-label={t("缩小", "Zoom out")} onClick={() => zoom(1/1.2)}><Minus /></button>
      <button onClick={() => zoom(1/view.z)}>{Math.round(view.z * 100)}%</button>
      <button aria-label={t("放大", "Zoom in")} onClick={() => zoom(1.2)}><Plus /></button>
      <button title={t("适应画布", "Fit canvas")} aria-label={t("适应画布", "Fit canvas")} onClick={() => center()}><Maximize /></button>
    </div>
  </div>;
}
