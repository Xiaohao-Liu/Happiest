import { useLayoutEffect, useRef, useState, useImperativeHandle, type Ref, type PointerEvent } from "react";
import { Check, ChevronDown, Folder, Minus, Plus, Maximize, Map as MapIcon, Send, Link2 } from "lucide-react";
import { uiText as t } from "../ui-language";
import { Icon } from "./widgets";
import { isMaterial } from "./graph";
import { clamp, fit, type Frame, type Camera, type Point } from "./model";
import { bounds, caption, farRoots, labelScale, lod, touches, uid, type Box, type Cluster, type World } from "./world";
import { route, rounded } from "./wires";

type Props = {
  all: Map<string, Box>;
  clusters: Cluster[];
  world: World;
  list: boolean;
  selected: string;
  picked: string[];
  hits: string[];
  pick: (b: Box, action: "focus" | "open" | "toggle" | "add" | "send" | "select" | "fit") => void;
  drop: (b: Box, delta: Point, target?: Box, wire?: boolean) => void;
  box: boolean;
  select: (keys: string[]) => void;
  persist: (c: Camera) => void;
  toggleMap: () => void;
  ref: Ref<StageHandle>;
};
export type StageHandle = { focus: (key: string, center?: boolean) => void; fit: (key?: string) => void };
const mid = (b: Frame) => b.y + b.h / 2;
function curve(a: Frame, b: Frame) {
  const x = a.x + a.w,
    c = (x + b.x) / 2;
  return "M" + x + " " + mid(a) + " C" + c + " " + mid(a) + " " + c + " " + mid(b) + " " + b.x + " " + mid(b);
}
function Badge({ b, far }: { b: Box; far: boolean }) {
  const n = b.item;
  if (!n) {
    const { warn, live } = b.tree;
    return (far ? !warn && !live : b.folded) ? (
      <b>+{b.count}</b>
    ) : !b.branch && (warn || live) ? (
      <b data-tone={warn ? "warn" : "live"}>
        {warn || live} {warn ? t("待处理", "pending") : t("运行中", "live")}
      </b>
    ) : null;
  }
  const progress = n.run?.sample?.progress;
  const count =
    progress && progress.total > 0
      ? Math.round((progress.cur / progress.total) * 100) + "%"
      : n.note?.done
      ? "✓"
      : n.kind === "room"
      ? n.status?.match(/^\d+/)?.[0]
      : n.status;
  return count && count !== "0" ? <b data-tone={n.tone}>{count}</b> : null;
}
type Drag = {
  start: Point;
  camera: Camera;
  key?: string;
  wire?: boolean;
  box: boolean;
  distance: number;
  moved: boolean;
};
export function WorldStage({
  all,
  clusters,
  world,
  list,
  selected,
  picked,
  hits,
  pick,
  drop,
  box,
  select,
  persist,
  toggleMap,
  ref,
}: Props) {
  const host = useRef<HTMLDivElement>(null),
    stage = useRef<HTMLDivElement>(null),
    mini = useRef<SVGRectElement>(null);
  const [size, resize] = useState({ w: 0, h: 0 });
  const { w, h } = size;
  const [view, render] = useState<Camera>(world.camera || { x: 24, y: 24, z: 1 });
  const camera = useRef(view),
    timer = useRef(0),
    save = useRef(persist);
  save.current = persist;
  const [ghost, show] = useState<Frame & { key?: string; wire?: boolean }>();
  const pointers = useRef(new Map<number, Point>()),
    gesture = useRef<Drag | null>(null),
    skip = useRef(false);
  const level = list ? "near" : lod(view.z),
    far = level === "far",
    near = level === "near";
  const scale = list ? 1 : labelScale(view.z);
  const roots = far ? farRoots(clusters, view.z) : [];
  const map = bounds(far && roots.length ? roots : clusters.length ? clusters : [{ x: 0, y: 0, w: 1, h: 1 }]);
  const ratio = Math.min(144 / map.w, 80 / map.h),
    mx = (156 - map.w * ratio) / 2 - map.x * ratio,
    my = (92 - map.h * ratio) / 2 - map.y * ratio;
  function paint(c: Camera) {
    if (stage.current) stage.current.style.transform = "translate3d(" + c.x + "px," + c.y + "px,0) scale(" + c.z + ")";
    if (mini.current)
      for (const [k, v] of Object.entries({
        x: mx - (c.x * ratio) / c.z,
        y: my - (c.y * ratio) / c.z,
        width: (w * ratio) / c.z,
        height: (h * ratio) / c.z,
      }))
        mini.current.setAttribute(k, String(v));
  }
  function apply(c: Camera, immediate = false) {
    const el = host.current!;
    const pad = Math.min(70, el.clientWidth / 3, el.clientHeight / 3);
    // Clamp against the destination geometry, including when jumping out of a compact overview.
    const area =
      !list && clusters.length && c.z !== view.z && (far || lod(c.z) === "far")
        ? bounds(lod(c.z) === "far" ? farRoots(clusters, c.z) : clusters)
        : map;
    c.x = clamp(c.x, pad - (area.x + area.w) * c.z, el.clientWidth - pad - area.x * c.z);
    c.y = clamp(c.y, pad - (area.y + area.h) * c.z, el.clientHeight - pad - area.y * c.z);
    camera.current = c;
    paint(c);
    if (
      immediate ||
      (!list && c.z !== view.z && (c.z < 0.85 || view.z < 0.85)) ||
      Math.max(Math.abs(c.x - view.x), Math.abs(c.y - view.y)) > 125 ||
      Math.abs(c.z / view.z - 1) > 0.13
    )
      render(c);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      render(c);
      save.current(c);
      timer.current = 0;
    }, 175);
  }
  function zoom(z: number, point = { x: w / 2, y: h / 2 }, start = point, c = camera.current) {
    z = clamp(z, 0.12, 2.5);
    apply({ x: point.x - ((start.x - c.x) * z) / c.z, y: point.y - ((start.y - c.y) * z) / c.z, z });
  }
  const fitAll = (key?: string) => {
    const cluster = clusters.find((c) => c.root.key === key);
    const rects = cluster ? [cluster] : clusters;
    const { clientWidth: width, clientHeight: height } = host.current!;
    const next = fit(rects, width, height);
    if (!cluster && clusters.length && lod(next.z) === "far") {
      const area = bounds(farRoots(clusters, next.z));
      next.x = width / 2 - (area.x + area.w / 2) * next.z;
      next.y = (height - 44) / 2 - (area.y + area.h / 2) * next.z;
    }
    apply(next, true);
  };
  function focus(key: string, center = false) {
    const b = (!center && roots.find((r) => r.key === key)) || all.get(key),
      el = host.current;
    if (!b || !el) return;
    if (list) {
      Array.from(el.querySelectorAll<HTMLElement>("[data-key]"))
        .find((n) => n.dataset.key === key)
        ?.scrollIntoView({ block: "nearest" });
      return;
    }
    const c = camera.current,
      z = center ? Math.max(0.89, c.z) : c.z;
    const left = b.x * z + c.x,
      top = b.y * z + c.y;
    const x = center ? (el.clientWidth - b.w * z) / 2 : clamp(left, 12, Math.max(12, el.clientWidth - 12 - b.w * z));
    const y = center ? (el.clientHeight - b.h * z) / 2 : clamp(top, 12, Math.max(12, el.clientHeight - 52 - b.h * z));
    if (x !== left || y !== top || z !== c.z) {
      const layer = stage.current;
      if (layer && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        layer.style.transition = "transform 150ms ease-out";
        setTimeout(() => {
          layer.style.transition = "";
        }, 160);
      }
      apply({ x: x - b.x * z, y: y - b.y * z, z }, true);
    }
  }
  useImperativeHandle(ref, () => ({ focus, fit: fitAll }));
  useLayoutEffect(() => {
    const el = host.current!;
    const ro = new ResizeObserver(() => resize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => {
      ro.disconnect();
      clearTimeout(timer.current);
      if (timer.current) save.current(camera.current);
    };
  }, []);
  const started = useRef(false);
  useLayoutEffect(() => {
    if (selected && w && h) focus(selected);
  }, [w, h]);
  useLayoutEffect(() => {
    if (!list && w && h && clusters.length && !started.current) {
      started.current = true;
      if (!world.camera)
        apply(
          {
            ...fit(clusters, w, h),
            z: Math.max(0.86, Math.min(1, fit(clusters, w, h).z)),
            x: 26 - map.x,
            y: 26 - map.y,
          },
          true
        );
    }
  }, [list, w, h, clusters.length]);
  useLayoutEffect(() => {
    const el = host.current!;
    paint(camera.current);
    if (list) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const c = camera.current,
        r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey)
        zoom(c.z * Math.exp(-e.deltaY * 0.009), { x: e.clientX - r.left, y: e.clientY - r.top });
      else apply({ ...c, x: c.x - (e.shiftKey ? e.deltaY : e.deltaX), y: c.y - (e.shiftKey ? 0 : e.deltaY) });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  });
  function point(e: PointerEvent) {
    const r = host.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function pair() {
    const [a, b = a] = [...pointers.current.values()];
    return { start: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.hypot(a.x - b.x, a.y - b.y) };
  }
  function down(e: PointerEvent) {
    if (list) skip.current = false;
    if (list || e.button !== 0 || (e.target as Element).closest(".mm-controls,.mm-map,button:not(.mm-port)")) return;
    host.current!.focus({ preventScroll: true });
    skip.current = false;
    pointers.current.set(e.pointerId, point(e));
    const key = (e.target as Element).closest<HTMLElement>("[data-key]")?.dataset.key;
    gesture.current = {
      ...pair(),
      key: pointers.current.size === 1 ? key : undefined,
      wire: !!(e.target as Element).closest(".mm-port"),
      box: !key && (box || e.shiftKey),
      camera: camera.current,
      moved: pointers.current.size > 1,
    };
  }
  function move(e: PointerEvent) {
    const g = gesture.current;
    if (!g || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, point(e));
    const { start, distance } = pair(),
      dx = start.x - g.start.x,
      dy = start.y - g.start.y,
      c = g.camera;
    if (!g.moved && Math.hypot(dx, dy) < 4) return;
    g.moved = skip.current = true;
    host.current!.setPointerCapture(e.pointerId);
    if (g.distance) return zoom((c.z * distance) / g.distance, start, g.start, c);
    if (g.box || g.key)
      show({
        x: (g.start.x - c.x) / c.z,
        y: (g.start.y - c.y) / c.z,
        w: dx / c.z,
        h: dy / c.z,
        key: g.key,
        wire: g.wire,
      });
    else apply({ ...c, x: c.x + dx, y: c.y + dy });
  }
  function up(e: PointerEvent) {
    const g = gesture.current;
    if (!pointers.current.delete(e.pointerId)) return;
    gesture.current = null;
    show(undefined);
    if (!g?.moved || g.distance || e.type === "pointercancel") return;
    const c = g.camera,
      end = point(e),
      x = (end.x - c.x) / c.z,
      y = (end.y - c.y) / c.z;
    const dx = (end.x - g.start.x) / c.z,
      dy = (end.y - g.start.y) / c.z;
    if (g.box)
      select(
        visible
          .filter(
            (b) =>
              (b.item ? isMaterial(b.item) : !b.branch) &&
              touches(b, { x: x - Math.max(0, dx), y: y - Math.max(0, dy), w: Math.abs(dx), h: Math.abs(dy) })
          )
          .map((b) => b.key)
      );
    if (g.key && all.has(g.key))
      drop(
        all.get(g.key)!,
        { x: dx, y: dy },
        visible.find((b) => b.key !== g.key && touches(b, { x, y, w: 1, h: 1 })),
        g.wire
      );
  }

  const clip = {
    x: (-view.x - 140) / view.z,
    y: (-view.y - 140) / view.z,
    w: (w + 280) / view.z,
    h: (h + 280) / view.z,
  };
  const active = clusters.filter((c) => list || far || touches(clip, c));
  const visible = far ? roots : active.flatMap((c) => c.boxes.filter((b) => list || touches(clip, b)));
  const hit = new Set(hits);
  const parents = new Set(hits.map((key) => all.get(key)?.tree.p.doc.id));
  function pill(b: Box) {
    const n = b.item,
      p = b.tree.p,
      root = !b.parent,
      added = picked.includes(b.key);
    const title = n ? caption(n) : b.branch || p.name;
    const tone = n?.tone || (root ? (b.tree.warn ? "warn" : b.tree.live ? "live" : "muted") : "");
    const drag = ghost?.key === b.key && !ghost.wire;
    return (
      <div
        className={"mm-pill " + (root ? "mm-root" : n ? "mm-node" : "mm-branch")}
        key={b.key}
        role="button"
        tabIndex={list ? 0 : -1}
        data-key={b.key}
        data-kind={n?.kind}
        data-tone={tone}
        aria-pressed={selected === b.key}
        data-hit={hits.length ? hit.has(b.key) : undefined}
        data-context={(root && parents.has(p.doc.id)) || undefined}
        title={
          n
            ? [n.title, n.subtitle, n.note?.text, n.at && new Date(n.at * 1000).toLocaleString()]
                .filter(Boolean)
                .join(" · ")
            : title
        }
        style={
          list
            ? { marginLeft: root ? 0 : b.branch ? 12 : 24 }
            : {
                left: b.x,
                top: b.y,
                width: far ? b.w / scale : level === "mid" && n ? Math.min(220, b.w * scale) : b.w,
                height: far ? b.h / scale : b.h,
                transform:
                  (drag ? "translate(" + ghost.w + "px," + ghost.h + "px) " : "") + (far ? "scale(" + scale + ")" : ""),
                fontSize: level === "mid" ? (root ? 12.5 : b.branch ? 10 : 11.5) * scale : undefined,
              }
        }
        onClick={(e) => {
          if ((!skip.current || e.detail === 0) && e.detail < 2)
            pick(b, e.shiftKey ? "add" : b.branch ? "toggle" : "select");
        }}
        onDoubleClick={(e) => {
          if (!b.branch) pick(b, root ? (e.altKey ? "fit" : "toggle") : "open");
        }}
      >
        {!b.branch && <i className="mm-icon">{n ? <Icon node={n} /> : <Folder />}</i>}
        <span>{title}</span>
        {(near || far) && <Badge b={b} far={far} />}
        {n?.tone && <i className="mm-dot" />}
        {!n && !far && !!b.count && (
          <button
            className="mm-fold"
            aria-expanded={!b.folded}
            aria-label={t("展开或折叠", "Toggle branch")}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              pick(b, "toggle");
            }}
          >
            <ChevronDown />
          </button>
        )}
        {added && near && <Check className="mm-picked" />}
        {near && n && !list && (
          <div className="mm-short" onDoubleClick={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
            {isMaterial(n) && (
              <button title={t("选材", "Select")} onClick={() => pick(b, "add")}>
                <Plus />
              </button>
            )}
            {(isMaterial(n) || n.kind === "agent") && (
              <button title={t("交给 Agent", "Hand off")} onClick={() => pick(b, "send")}>
                <Send />
              </button>
            )}
            <button className="mm-port" title={t("拖动以关联", "Drag to link")}>
              <Link2 />
            </button>
          </div>
        )}
      </div>
    );
  }
  const jump = (e: PointerEvent<SVGSVGElement>) => {
    if (e.type === "pointerdown") e.currentTarget.setPointerCapture(e.pointerId);
    if (!e.buttons) return;
    const r = e.currentTarget.getBoundingClientRect(),
      z = camera.current.z;
    apply({ x: w / 2 - ((e.clientX - r.x - mx) * z) / ratio, y: h / 2 - ((e.clientY - r.y - my) * z) / ratio, z });
  };
  const links = active
    .flatMap(({ root: { tree } }) =>
      tree.graph.wires
        .filter(
          (l) =>
            tree.p.doc.layout.links.includes(l) ||
            tree.graph.byId.get(l.to)?.note ||
            [l.from, l.to].some((i) => uid(tree.p.doc.id, i) === selected)
        )
        .map((l) => ({ ...l, from: uid(tree.p.doc.id, l.from), to: uid(tree.p.doc.id, l.to) }))
    )
    .concat(world.links);
  return (
    <div
      className="mm-host"
      data-list={list}
      data-lod={level}
      data-dense={(level === "mid" && view.z < 0.68) || undefined}
      ref={host}
      tabIndex={0}
      onPointerDown={down}
      onLostPointerCapture={(e) => {
        pointers.current.delete(e.pointerId);
        if (!pointers.current.size) {
          gesture.current = null;
          show(undefined);
        }
      }}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
    >
      <div className="mm-stage" ref={stage}>
        {!list && !far && (
          <svg className="mm-edges">
            {active.flatMap((c) =>
              c.boxes.map((b) => b.parent && <path key={b.key} d={curve(all.get(b.parent)!, b)} />)
            )}
            {links.map(({ from, to, label }, i) => {
              const a = all.get(from),
                b = all.get(to);
              if (!a || !b || !touches(bounds([a, b]), clip)) return null;
              const hot = selected === from || selected === to;
              const line = rounded(route(a, b, visible));
              return (
                <g key={i} data-hot={hot} className={b.item?.note ? "mm-annotation" : "mm-link"}>
                  <path d={line.d} />
                  {near && hot && (
                    <text x={line.label?.x ?? (a.x + b.x) / 2} y={(line.label?.y ?? (a.y + b.y) / 2) - 4}>
                      {label}
                    </text>
                  )}
                </g>
              );
            })}
            {ghost?.key && ghost.wire && <path d={`M${ghost.x} ${ghost.y}l${ghost.w} ${ghost.h}`} />}
          </svg>
        )}
        {visible.map(pill)}
        {ghost && !ghost.key && (
          <div
            className="mm-box"
            style={{
              left: ghost.x + Math.min(0, ghost.w),
              top: ghost.y + Math.min(0, ghost.h),
              width: Math.abs(ghost.w),
              height: Math.abs(ghost.h),
            }}
          />
        )}
      </div>
      {!list && (
        <>
          {world.map && clusters.length > 0 && (
            <svg className="mm-map" width="156" height="92" onPointerDown={jump} onPointerMove={jump}>
              {(far ? roots.map((root) => ({ ...root, root })) : clusters).map((c) => (
                <rect
                  key={c.root.key}
                  data-tone={c.root.tree.warn ? "warn" : c.root.tree.live ? "live" : "muted"}
                  x={mx + c.x * ratio}
                  y={my + c.y * ratio}
                  width={Math.max(2, c.w * ratio)}
                  height={Math.max(2, c.h * ratio)}
                  rx="2"
                />
              ))}
              <rect ref={mini} className="mm-window" />
            </svg>
          )}
          <div className="mm-controls">
            <button title={t("缩小", "Zoom out")} onClick={() => zoom(camera.current.z / 1.2)}>
              <Minus />
            </button>
            <button title={t("原始大小", "Actual size")} onClick={() => zoom(1)}>
              {Math.round(view.z * 100)}%
            </button>
            <button title={t("放大", "Zoom in")} onClick={() => zoom(camera.current.z * 1.2)}>
              <Plus />
            </button>
            <button title={t("适应画布", "Fit canvas")} onClick={() => fitAll()}>
              <Maximize />
            </button>
            <button title={t("小地图", "Minimap")} aria-pressed={world.map} onClick={toggleMap}>
              <MapIcon />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
