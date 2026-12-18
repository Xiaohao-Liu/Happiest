import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { currentWindowLabel } from "./multi-window";
import { archiveSpace, type Space } from "./spaces";

const distancePerSpace = 112;
const sidebar = ".sidebar, .archive-dashboard";
const wheelIdle = 135;
const sidebarPreviewDelay = 90;
const excluded = "dialog:modal, [popover]:popover-open, select, input, textarea, [contenteditable]";

type ScrollSample = { stage: "begin" | "move" | "end" | "cancel" | "wheel" | "momentum-start" | "momentum-end"; x: number | null; y: number | null; dx: number; dy: number };
type Gesture = {
  surface: HTMLElement;
  list: HTMLElement | null;
  source: Element;
  origin: string;
  axis: "horizontal" | "vertical" | null;
  distance: number;
  vertical: number;
  offset: number;
  target: string | null;
  native: boolean;
};

function canScrollHorizontally(target: Element, panel: HTMLElement, dx: number) {
  for (let element: Element | null = target; element && element !== panel; element = element.parentElement) {
    const range = element.scrollWidth - element.clientWidth;
    if (range <= 1) continue;
    const style = getComputedStyle(element);
    if (!["auto", "scroll", "overlay"].includes(style.overflowX)) continue;
    const left = style.direction === "rtl" ? element.scrollLeft + range : element.scrollLeft;
    if (dx < 0 ? left > 1 : left < range - 1) return true;
  }
  return false;
}

export function useTrackpadSpaces(spaces: Space[], active: string, keyboardPreview: string | null,
  preview: ((id: string | null) => void) | undefined, select: (id: string) => void) {
  const [highlight, setHighlight] = useState<string | null>(null);
  const enabled = Boolean(preview);
  const latest = useRef({ spaces, active, keyboardPreview, preview, select });
  latest.current = { spaces, active, keyboardPreview, preview, select };

  useEffect(() => {
    if (!enabled) return;
    let gesture: Gesture | undefined;
    let previewed: string | null = null;
    let frame = 0;
    let idle = 0;
    let dwell = 0;
    let suppressWheelUntil = 0;
    let followsNativeRelease = false;

    function finish(commit: boolean) {
      clearTimeout(idle);
      clearTimeout(dwell);
      cancelAnimationFrame(frame);
      frame = 0;
      const { active, keyboardPreview, preview, select } = latest.current;
      const target = commit && gesture?.origin === active && !keyboardPreview ? gesture.target : null;
      gesture?.surface.removeAttribute("data-trackpad-gesture");
      gesture?.list?.style.removeProperty("--space-swipe-offset");
      gesture = undefined;
      setHighlight(null);
      preview?.(null);
      previewed = null;
      if (target) {
        latest.current.active = target;
        select(target);
      }
    }

    function surfaceFor(element: Element) {
      const owner = element.closest<HTMLElement>(sidebar);
      return owner?.matches(".sidebar") ? owner.querySelector<HTMLElement>(".session-section") : owner;
    }

    function start(element: Element, native: boolean) {
      const surface = surfaceFor(element);
      const { active, spaces, keyboardPreview } = latest.current;
      if (!surface || keyboardPreview || spaces.length < (active === archiveSpace ? 1 : 2) ||
        element.closest(excluded) || document.querySelector("dialog:modal")) return;
      gesture = { surface, list: surface.querySelector(".space-session-list"), source: element, origin: active, axis: null, distance: 0, vertical: 0, offset: 0, target: null, native };
    }

    function waitForRelease() {
      clearTimeout(idle);
      idle = window.setTimeout(() => finish(true), wheelIdle);
    }

    // Prefer AppKit's ordered movement and release. WebKit's hit-tested wheel event
    // can also drive the sidebar when the native stream has no usable target.
    function onWheel(event: WheelEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || !(event.target instanceof Element)) return;
      const surface = surfaceFor(event.target);
      const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY) * 1.2;
      const continuing = gesture?.surface === surface;
      if (!surface || (!horizontal && !continuing)) return;
      const claimed = continuing && gesture?.axis === "horizontal" && gesture.source === event.target;
      if (!claimed && canScrollHorizontally(event.target, surface, event.deltaX)) return;
      if (event.cancelable && (horizontal || gesture?.axis === "horizontal")) event.preventDefault();
      if (performance.now() < suppressWheelUntil) return;
      if (gesture?.native) {
        const canRecover = horizontal && (gesture.axis === null ||
          gesture.axis === "vertical" && Math.abs(event.deltaX) >= 16 && Math.abs(event.deltaX) > Math.abs(event.deltaY) * 1.8);
        if (!canRecover) return;
        finish(false);
      }
      if (gesture && !continuing) finish(false);
      if (!gesture) start(event.target, false);
      if (!gesture) return;
      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? surface.clientWidth : 1;
      move(gesture, event.deltaX * scale, event.deltaY * scale);
      waitForRelease();
    }

    function move(current: Gesture, dx: number, dy: number) {
      const { spaces, active, keyboardPreview } = latest.current;
      if (current.origin !== active || keyboardPreview || !current.surface.isConnected) { finish(false); return; }
      if (current.axis === "vertical") return;
      current.distance += dx;
      current.vertical += dy;
      if (!current.axis) {
        if (Math.abs(current.vertical) > 16 && Math.abs(current.vertical) >= Math.abs(current.distance) * 1.25) {
          current.axis = "vertical";
          return;
        }
        if (Math.abs(current.distance) < 8 || Math.abs(current.distance) < Math.abs(current.vertical) * 1.2) return;
        if (canScrollHorizontally(current.source, current.surface, current.distance)) {
          current.axis = "vertical";
          return;
        }
        current.axis = "horizontal";
        current.surface.setAttribute("data-trackpad-gesture", "");
      }

      let displacement = 0;
      if (active === archiveSpace) {
        current.target = current.distance >= distancePerSpace / 2 ? spaces.at(-1)?.id ?? null : null;
      } else {
        const index = spaces.findIndex((space) => space.id === active);
        if (index < 0) { finish(false); return; }
        const min = -index * distancePerSpace, max = (spaces.length - 1 - index) * distancePerSpace;
        current.distance = Math.max(min - 32, Math.min(max + 32, current.distance));
        const bounded = Math.max(min, Math.min(max, current.distance));
        const offset = Math.round(bounded / distancePerSpace);
        current.target = offset === 0 ? null : spaces[index + offset]?.id ?? null;
        displacement = -24 * (bounded - offset * distancePerSpace) / distancePerSpace - (current.distance - bounded) * 0.18;
      }
      current.offset = displacement;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        current.list?.style.setProperty("--space-swipe-offset", current.offset + "px");
        if (current.target !== previewed) {
          previewed = current.target;
          const target = current.target;
          setHighlight(target);
          clearTimeout(dwell);
          // Crossing a boundary only repaints the switcher. Build the session
          // list if the finger stays on that target, or select it on release.
          dwell = window.setTimeout(() => {
            if (gesture === current && current.target === target && latest.current.active === current.origin && !latest.current.keyboardPreview) {
              latest.current.preview?.(target);
            }
          }, sidebarPreviewDelay);
        }
      });
    }

    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<ScrollSample>("trackpad-space-scroll", ({ payload }) => {
      if (disposed || document.hidden) return;
      const { stage, x, y, dx, dy } = payload;
      if (stage === "momentum-start") {
        if (followsNativeRelease) suppressWheelUntil = performance.now() + 1600;
        return;
      }
      if (stage === "momentum-end") {
        if (followsNativeRelease) suppressWheelUntil = performance.now() + wheelIdle;
        return;
      }
      if (stage === "end" || stage === "cancel") {
        if (gesture) {
          if (stage === "end" && gesture.native && (dx || dy)) move(gesture, dx, dy);
          followsNativeRelease = gesture?.axis === "horizontal";
          if (followsNativeRelease) suppressWheelUntil = performance.now() + wheelIdle;
          finish(stage === "end");
        }
        return;
      }
      if (stage === "begin") {
        followsNativeRelease = false;
        suppressWheelUntil = 0;
        if (gesture?.native) finish(false);
      }
      if (!gesture && x != null && y != null) {
        const element = document.elementFromPoint(x, y);
        if (element) start(element, true);
      }
      if (!gesture?.native) return;
      move(gesture, dx, dy);
      // A lost release packet should never leave the sidebar in preview mode.
      if (gesture) {
        clearTimeout(idle);
        idle = window.setTimeout(() => finish(true), stage === "wheel" ? wheelIdle : 500);
      }
    }, { target: currentWindowLabel() }).then((stop) => { if (disposed) stop(); else unlisten = stop; }).catch(() => {});
    function cancel() { finish(false); }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" || event.altKey) cancel();
    }
    window.addEventListener("wheel", onWheel, { capture: true, passive: false });
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      disposed = true;
      unlisten?.();
      window.removeEventListener("wheel", onWheel, true);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", onKeyDown, true);
      cancel();
    };
  }, [enabled]);
  return highlight;
}
