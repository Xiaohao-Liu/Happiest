import { uiText } from "./ui-language";
import { useEffect, useRef, useState, type RefObject } from "react";

export type SidebarWidths = { left?: number; right?: number };

export function PanelResize({ side, panel, onResize }: {
  side: keyof SidebarWidths;
  panel: RefObject<HTMLElement | null>;
  onResize: (size?: number) => void;
}) {
  const left = side === "left";
  const name = left ? uiText("调整左侧栏宽度", "Resize left sidebar") : uiText("调整右侧栏宽度", "Resize right sidebar");
  const minimum = left ? 148 : 240;
  const drag = useRef<{ start: number; width: number } | null>(null);
  const [width, setWidth] = useState(left ? 252 : 320);
  const [maximum, setMaximum] = useState(() => left ? 430 : Math.max(minimum, Math.floor(window.innerWidth / 2)));

  useEffect(() => {
    const element = panel.current;
    if (!element?.matches(left ? ".sidebar" : ".detail-docked")) return;
    const app = element.closest<HTMLElement>(".app");
    const sidebar = left ? null : app?.querySelector<HTMLElement>(".sidebar");
    const measure = () => {
      setWidth(Math.round(element.getBoundingClientRect().width));
      if (left || !app) return;
      const terminalMinimum = parseFloat(getComputedStyle(app).getPropertyValue("--terminal-min"));
      const available = app.clientWidth - (sidebar?.getBoundingClientRect().width ?? 0) - terminalMinimum;
      setMaximum(Math.max(minimum, Math.floor(Math.min(app.clientWidth / 2, available))));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (!left && app) observer.observe(app);
    if (sidebar) observer.observe(sidebar);
    measure();
    return () => observer.disconnect();
  }, [left, minimum, panel]);

  const set = (next: number) => onResize(Math.max(minimum, Math.min(maximum, Math.round(next))));
  const measuredWidth = () => panel.current?.getBoundingClientRect().width ?? width;
  const direction = left ? 1 : -1;

  return <div className={"panel-resize panel-resize-" + side} role="separator" tabIndex={0}
    aria-label={name} aria-orientation="vertical" aria-valuenow={width}
    aria-valuemin={minimum} aria-valuemax={maximum} title={name + uiText("，双击重置", ", double-click to reset")}
    onPointerDown={(event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      drag.current = { start: event.clientX, width: measuredWidth() };
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.dataset.dragging = "true";
    }}
    onPointerMove={(event) => {
      if (drag.current && event.currentTarget.hasPointerCapture(event.pointerId)) {
        set(drag.current.width + direction * (event.clientX - drag.current.start));
      }
    }}
    onLostPointerCapture={(event) => {
      drag.current = null;
      delete event.currentTarget.dataset.dragging;
    }}
    onDoubleClick={() => onResize(undefined)}
    onKeyDown={(event) => {
      if (event.key === "Home") {
        event.preventDefault();
        onResize(undefined);
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        set(measuredWidth() + direction * (event.key === "ArrowLeft" ? -16 : 16));
      }
    }} />;
}
