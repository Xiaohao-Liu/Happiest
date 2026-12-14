import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

type Pinch = MouseEvent & { scale: number };
type NativePinch = { x: number; y: number; delta: number; start: boolean; end: boolean };

export function watchPdfPinch(element: HTMLElement, getZoom: () => number,
  onZoom: (zoom: number, x: number, y: number) => void, finish: () => void) {
  let initialZoom: number | undefined;
  let origin: { x: number; y: number } | undefined;
  let nativeOrigin: { x: number; y: number } | undefined;
  let nativeUntil = 0;
  let disposed = false;
  let unlisten: (() => void) | undefined;
  if (isTauri() && navigator.platform.startsWith("Mac")) {
    void listen<NativePinch>("trackpad-pinch", ({ payload }) => {
      if (disposed) return;
      const now = performance.now();
      if (payload.start || now >= nativeUntil) {
        nativeOrigin = undefined;
        const bounds = element.getBoundingClientRect();
        if (payload.x >= bounds.left && payload.x < bounds.right &&
            payload.y >= bounds.top && payload.y < bounds.bottom) {
          nativeOrigin = { x: payload.x, y: payload.y };
        }
      }
      nativeUntil = now + 350;
      if (!nativeOrigin) return;
      if (Number.isFinite(payload.delta) && payload.delta !== 0) {
        onZoom(getZoom() * Math.max(0.1, 1 + payload.delta), nativeOrigin.x, nativeOrigin.y);
      }
      if (payload.end) {
        nativeOrigin = undefined;
        finish();
      }
    }).then((stop) => { if (disposed) stop(); else unlisten = stop; }).catch(() => {});
  }
  const options = { passive: false };
  const started = (event: Event) => {
    event.preventDefault();
    if (unlisten) return;
    const { clientX, clientY } = event as Pinch;
    initialZoom = getZoom();
    origin = { x: clientX, y: clientY };
  };
  const changed = (event: Event) => {
    if (initialZoom === undefined || !origin) return;
    event.preventDefault();
    const scale = (event as Pinch).scale;
    if (Number.isFinite(scale) && scale > 0) onZoom(initialZoom * scale, origin.x, origin.y);
  };
  const ended = (event: Event) => {
    if (initialZoom === undefined) return;
    event.preventDefault();
    initialZoom = undefined;
    origin = undefined;
    finish();
  };
  const wheel = (event: WheelEvent) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    if (initialZoom !== undefined || performance.now() < nativeUntil) return;
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1);
    onZoom(getZoom() * Math.exp(-pixels / 120), event.clientX, event.clientY);
  };
  element.addEventListener("gesturestart", started, options);
  element.addEventListener("gesturechange", changed, options);
  element.addEventListener("gestureend", ended, options);
  element.addEventListener("wheel", wheel, options);
  return () => {
    disposed = true;
    unlisten?.();
    element.removeEventListener("gesturestart", started);
    element.removeEventListener("gesturechange", changed);
    element.removeEventListener("gestureend", ended);
    element.removeEventListener("wheel", wheel);
  };
}
