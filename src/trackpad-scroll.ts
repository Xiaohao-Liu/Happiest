import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef } from "react";
import type { Space } from "./spaces";

const distancePerSpace = 112;

export function useTrackpadSpaces(enabled: boolean, spaces: Space[], active: string,
  keyboardPreview: string | null, preview: (id: string | null) => void, select: (id: string) => void) {
  const latest = useRef({ spaces, active, keyboardPreview, preview, select });
  latest.current = { spaces, active, keyboardPreview, preview, select };

  useEffect(() => {
    if (!enabled) return;
    let touching = false;
    let axis: "horizontal" | "vertical" | null = null;
    let distance = 0;
    let verticalDistance = 0;
    let destination: string | null = null;
    let origin: string | null = null;
    let surface: HTMLElement | null = null;

    function finish(commit: boolean) {
      const { active, keyboardPreview, preview, select } = latest.current;
      const target = commit && origin === active && !keyboardPreview ? destination : null;
      if (destination) preview(null);
      surface?.removeAttribute("data-trackpad-gesture");
      surface?.style.removeProperty("--space-swipe-offset");
      touching = false;
      axis = null;
      distance = verticalDistance = 0;
      destination = origin = null;
      surface = null;
      if (target) select(target);
    }

    function onWheel(event: WheelEvent) {
      if (event.ctrlKey) return;
      const path = event.composedPath().filter((element): element is HTMLElement => element instanceof HTMLElement);
      const panel = path.find((element) => element.matches(".sidebar .session-section"));
      const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY) * 1.2;
      const tracking = touching && panel && panel === surface;

      let scrollers: HTMLElement[] = [];
      if (horizontal || (tracking && axis === "horizontal")) {
        scrollers = path.filter((element) => {
          if (element.matches("html, body, .sidebar") || element.scrollWidth - element.clientWidth <= 1) return false;
          return ["auto", "scroll", "overlay"].includes(getComputedStyle(element).overflowX);
        });
        if (scrollers.some((element) => {
          const range = element.scrollWidth - element.clientWidth;
          const left = getComputedStyle(element).direction === "rtl" ? element.scrollLeft + range : element.scrollLeft;
          return event.deltaX < 0 ? left > 1 : left < range - 1;
        })) return;
        if (event.cancelable) event.preventDefault();
      }

      if (!touching || axis === "vertical") return;
      const { spaces, active, keyboardPreview, preview } = latest.current;
      if (!panel || scrollers.length || event.metaKey || event.altKey || keyboardPreview || spaces.length < 2 ||
        path.some((element) => element.matches("dialog:modal, [popover], select, input, [contenteditable]"))) {
        finish(false);
        return;
      }
      if (origin && (origin !== active || surface !== panel)) { finish(false); return; }

      origin ??= active;
      surface ??= panel;
      const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? panel.clientWidth : 1;
      distance += event.deltaX * multiplier;
      verticalDistance += event.deltaY * multiplier;
      if (axis === null) {
        if (Math.abs(verticalDistance) > 8 && Math.abs(verticalDistance) >= Math.abs(distance)) {
          axis = "vertical";
          return;
        }
        if (Math.abs(distance) < 8 || Math.abs(distance) < Math.abs(verticalDistance) * 1.2) return;
        axis = "horizontal";
        panel.setAttribute("data-trackpad-gesture", "");
      }

      const index = spaces.findIndex((space) => space.id === origin);
      if (index < 0) { finish(false); return; }
      distance = Math.max(-index * distancePerSpace, Math.min((spaces.length - 1 - index) * distancePerSpace, distance));
      const offset = Math.round(distance / distancePerSpace);
      const next = offset === 0 ? null : spaces[index + offset]?.id ?? null;
      const residual = distance - offset * distancePerSpace;
      panel.style.setProperty("--space-swipe-offset", (-24 * residual / distancePerSpace) + "px");
      if (next !== destination) {
        destination = next;
        preview(next);
      }
    }

    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<"begin" | "end" | "cancel">("trackpad-scroll-phase", ({ payload }) => {
      if (disposed) return;
      if (payload === "begin") {
        finish(false);
        touching = true;
      } else {
        finish(payload === "end");
      }
    }).then((stop) => { if (disposed) stop(); else unlisten = stop; }).catch(() => {});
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
}
