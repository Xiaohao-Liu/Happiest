import { useLayoutEffect, useRef, type RefObject } from "react";
import { getActivity, subscribeActivity } from "./activity-state";
import { invoke } from "./native";

// ResizeObserver reports layout changes, not terminal output. Keep at most one
// native request in flight and skip intermediate widths during a live drag.
export function useSidebarMaterial(panel: RefObject<HTMLElement | null>, native: boolean, enabled: boolean) {
  const state = useRef({ width: -1, pending: false });
  useLayoutEffect(() => {
    const sidebar = panel.current;
    if (!native || !sidebar) return;
    const root = document.documentElement;
    const reduced = matchMedia("(prefers-reduced-transparency: reduce)");
    const current = state.current;
    async function apply() {
      if (current.pending) return;
      current.pending = true;
      for (;;) {
        const width = current.width;
        const active = await invoke<boolean>("mac_sidebar_material", { width }).catch(() => false);
        if (width !== current.width) continue;
        root.toggleAttribute("data-vibrant", width > 0 && active === true);
        current.pending = false;
        return;
      }
    }
    const update = () => {
      const width = enabled && !reduced.matches && getActivity() === "foreground" ? sidebar.offsetWidth : 0;
      if (width === current.width) return;
      current.width = width;
      if (!width) root.removeAttribute("data-vibrant");
      void apply();
    };
    update();
    if (!enabled) return;
    const resize = new ResizeObserver(update);
    resize.observe(sidebar);
    const unsubscribe = subscribeActivity(update);
    reduced.addEventListener("change", update);
    return () => {
      resize.disconnect();
      unsubscribe();
      reduced.removeEventListener("change", update);
    };
  }, [panel, native, enabled]);
}
