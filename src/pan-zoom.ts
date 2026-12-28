import { useEffect, useLayoutEffect, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { fitChart } from "./tied-room-chart";

export type PanZoomView = { scale: number; x: number; y: number };
type Options = { margin?: number; min?: number; max?: number; disabled?: boolean };

/** Pan and zoom for a chart drawn at its natural size inside `layer`. Drag, or scroll with two fingers, to pan; pinch
 * (ctrl or cmd + wheel, or two touches) zooms around the pointer; double-click on empty space fits. A press that moves
 * less than 4 px stays a click, so cards inside the chart remain buttons. The hook writes one transform on the layer
 * and never sets React state, so panning and zooming do not re-render the chart. It refits when the chart's size or
 * the viewport changes, until the user pans or zooms by hand. */
export function usePanZoom(size: { width: number; height: number }, { margin = 18, min = 0.25, max = 1.6, disabled = false }: Options = {}) {
  const viewport = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const view = useRef<PanZoomView | undefined>(undefined);
  const manual = useRef(false);
  const off = useRef(disabled);
  off.current = disabled;
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ view: PanZoomView; x: number; y: number; distance: number; moved: boolean } | null>(null);
  const dragged = useRef(-Infinity);
  const clamp = (scale: number) => Math.min(max, Math.max(min, scale));
  const apply = (next: PanZoomView) => {
    view.current = next;
    if (layer.current) layer.current.style.transform = `translate(${next.x}px, ${next.y}px) scale(${next.scale})`;
  };
  const box = () => viewport.current?.getBoundingClientRect();
  const fit = () => {
    const element = viewport.current;
    if (!element?.clientWidth) return;
    manual.current = false;
    apply(fitChart(size, { width: element.clientWidth, height: element.clientHeight }, margin));
  };
  const zoom = (factor: number, cx?: number, cy?: number) => {
    const element = viewport.current, previous = view.current;
    if (!previous || !element) return;
    manual.current = true;
    const scale = clamp(previous.scale * factor);
    const px = cx ?? element.clientWidth / 2, py = cy ?? element.clientHeight / 2;
    apply({ scale, x: px - (px - previous.x) * (scale / previous.scale), y: py - (py - previous.y) * (scale / previous.scale) });
  };
  /** Keeps the current view through the next size change, as if the user had panned. */
  const hold = () => { if (view.current) manual.current = true; };
  /** Brings a rectangle in chart coordinates into view without changing the scale. */
  const reveal = (rect: { x: number; y: number; width: number; height: number }) => {
    const element = viewport.current, current = view.current;
    if (!element || !current) return;
    const left = rect.x * current.scale + current.x, top = rect.y * current.scale + current.y;
    const right = left + rect.width * current.scale, bottom = top + rect.height * current.scale;
    const pad = 24;
    let { x, y } = current;
    if (left < pad || right > element.clientWidth - pad) x += element.clientWidth / 2 - (left + right) / 2;
    if (top < pad || bottom > element.clientHeight - pad) y += element.clientHeight / 2 - (top + bottom) / 2;
    if (x !== current.x || y !== current.y) { manual.current = true; apply({ ...current, x, y }); }
  };
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element || disabled) return;
    if (manual.current && view.current) apply(view.current);
    else fit();
    const observer = new ResizeObserver(() => { if (!manual.current || !view.current) fit(); });
    observer.observe(element);
    return () => observer.disconnect();
  }, [size.width, size.height, disabled]);
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (off.current || !view.current) return;
      // Non-passive so the page behind the chart does not scroll.
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      if (event.ctrlKey || event.metaKey) zoom(Math.exp(-event.deltaY * 0.01), event.clientX - rect.left, event.clientY - rect.top);
      else {
        manual.current = true;
        apply({ ...view.current, x: view.current.x - event.deltaX, y: view.current.y - event.deltaY });
      }
    };
    // Focus moving to a card outside the view would scroll the clipped viewport; pan to the card instead.
    const focus = (event: FocusEvent) => {
      if (off.current) return;
      const target = event.target as HTMLElement;
      if (element.scrollLeft || element.scrollTop) { element.scrollLeft = 0; element.scrollTop = 0; }
      if (!layer.current?.contains(target) || !view.current) return;
      const scale = view.current.scale, outer = element.getBoundingClientRect(), inner = target.getBoundingClientRect();
      reveal({ x: (inner.left - outer.left - view.current.x) / scale, y: (inner.top - outer.top - view.current.y) / scale,
        width: inner.width / scale, height: inner.height / scale });
    };
    // A drag that ends over a card must not click it.
    const click = (event: MouseEvent) => {
      if (performance.now() - dragged.current > 400) return;
      dragged.current = -Infinity;
      event.stopPropagation();
      event.preventDefault();
    };
    element.addEventListener("wheel", wheel, { passive: false });
    element.addEventListener("focusin", focus);
    element.addEventListener("click", click, true);
    return () => {
      element.removeEventListener("wheel", wheel);
      element.removeEventListener("focusin", focus);
      element.removeEventListener("click", click, true);
    };
  }, []);
  const start = () => {
    const points = [...pointers.current.values()];
    const current = view.current;
    if (!current || !points.length) { gesture.current = null; return; }
    const x = points.reduce((sum, p) => sum + p.x, 0) / points.length, y = points.reduce((sum, p) => sum + p.y, 0) / points.length;
    const distance = points.length > 1 ? Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) : 0;
    gesture.current = { view: current, x, y, distance, moved: gesture.current?.moved ?? false };
  };
  const end = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(event.pointerId)) return;
    if (!pointers.current.size) {
      if (gesture.current?.moved && event.type === "pointerup") dragged.current = performance.now();
      gesture.current = null;
      delete event.currentTarget.dataset.dragging;
    } else start();
  };
  const handlers = {
    onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
      dragged.current = -Infinity;
      if (off.current || !view.current || (event.pointerType === "mouse" && event.button !== 0)) return;
      const rect = box()!;
      pointers.current.set(event.pointerId, { x: event.clientX - rect.left, y: event.clientY - rect.top });
      start();
    },
    onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
      const state = gesture.current;
      if (!state || !pointers.current.has(event.pointerId)) return;
      const rect = box()!;
      pointers.current.set(event.pointerId, { x: event.clientX - rect.left, y: event.clientY - rect.top });
      const points = [...pointers.current.values()];
      const x = points.reduce((sum, p) => sum + p.x, 0) / points.length, y = points.reduce((sum, p) => sum + p.y, 0) / points.length;
      if (!state.moved && Math.hypot(x - state.x, y - state.y) < 4 && points.length < 2) return;
      if (!state.moved) {
        state.moved = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.dataset.dragging = "";
      }
      manual.current = true;
      const scale = points.length > 1 && state.distance
        ? clamp(state.view.scale * Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) / state.distance) : state.view.scale;
      const ratio = scale / state.view.scale;
      apply({ scale, x: x - (state.x - state.view.x) * ratio, y: y - (state.y - state.view.y) * ratio });
    },
    onPointerUp: end,
    onPointerCancel: end,
    onDoubleClick(event: ReactMouseEvent<HTMLDivElement>) {
      if (!off.current && !(event.target as Element).closest("button, a, input, label")) fit();
    },
  };
  return { viewport, layer, fit, zoom, reveal, hold, handlers, view };
}
