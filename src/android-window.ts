import { isTauri } from "@tauri-apps/api/core";
import { useEffect, useLayoutEffect, type RefObject } from "react";
import { androidClient, invoke } from "./native";
import { applyCorners, readCorners } from "./android-corners";

// Let the WebView resolve color-mix and CSS Color 4 to the same sRGB bytes it paints.
function surfaceColor(element: HTMLElement) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d");
  if (!context) return;
  context.fillStyle = getComputedStyle(element).backgroundColor;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  if (a === 255) return (r << 16) | (g << 8) | b;
}

export function useAndroidWindow(panel: RefObject<HTMLElement | null>, theme: string, tint: string) {
  useLayoutEffect(() => {
    if (androidClient) applyCorners(readCorners());
  }, []);
  useEffect(() => {
    const app = panel.current;
    if (!androidClient || !isTauri() || !app) return;
    let revision = 0;
    let timer: number | undefined;
    function sync() {
      if (!app) return;
      const background = surfaceColor(app);
      if (background === undefined) return;
      const request = ++revision;
      void invoke<{ radii: number[]; insets: number[] }>("android_system_bars", { background }).then(({ radii, insets }) => {
        if (request !== revision) return;
        // A circular arc fits the two inset edges best at their mean offset.
        // Native padding is in dp. The CSS margins are applied after interface zoom.
        for (const [index, corner] of ["tl", "tr", "br", "bl"].entries()) {
          const key = "--device-" + corner;
          const inset = (insets[index] + insets[(index + 1) % 4]) / 2;
          const radius = radii[index] - inset;
          if (Number.isFinite(radius) && radius > 0) app.style.setProperty(key, radius + "px");
          else app.style.removeProperty(key);
        }
      }).catch(() => {});
    }
    function resized() {
      window.clearTimeout(timer);
      timer = window.setTimeout(sync, 100);
    }
    function settled(event: TransitionEvent) {
      if (event.target === app && event.propertyName === "--space-sidebar") sync();
    }
    sync();
    app.addEventListener("transitionend", settled);
    window.addEventListener("resize", resized);
    screen.orientation?.addEventListener("change", resized);
    return () => {
      revision++;
      window.clearTimeout(timer);
      app.removeEventListener("transitionend", settled);
      window.removeEventListener("resize", resized);
      screen.orientation?.removeEventListener("change", resized);
    };
  }, [panel, theme, tint]);
}
