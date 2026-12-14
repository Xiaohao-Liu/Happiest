import { uiText } from "./ui-language";
import { interfaceScale } from "./workbench-scale";
import { useEffect, useRef, useState, type RefObject } from "react";

export type SidebarWidths = { left?: number; right?: number };

export function PanelResize({ side, panel, onResize, collapsed = false, onCollapseChange }: {
  side: keyof SidebarWidths;
  panel: RefObject<HTMLElement | null>;
  onResize: (size?: number) => void;
  collapsed?: boolean;
  onCollapseChange?: (collapsed: boolean) => void;
}) {
  const left = side === "left";
  const name = left ? uiText("调整左侧栏宽度", "Resize left sidebar") : uiText("调整右侧栏宽度", "Resize right sidebar");
  const minimum = left ? 148 : 240;
  const collapseThreshold = 112;
  const expandThreshold = 118;
  const drag = useRef<{ start: number; width: number; collapsed: boolean } | null>(null);
  const [width, setWidth] = useState(left ? 252 : 320);
  const [maximum, setMaximum] = useState(() => left ? 430 : Math.max(minimum, Math.floor(window.innerWidth / 2)));

  useEffect(() => {
    const element = panel.current;
    if (!element?.matches(left ? ".sidebar" : ".detail-docked")) return;
    const app = element.closest<HTMLElement>(".app");
    const sidebar = left ? null : app?.querySelector<HTMLElement>(".sidebar");
    const measure = () => {
      setWidth(element.offsetWidth);
      if (left || !app) return;
      const terminalMinimum = parseFloat(getComputedStyle(app).getPropertyValue("--terminal-min"));
      const sidebarWidth = app.classList.contains("sidebar-hidden") ? 0 : sidebar?.offsetWidth ?? 0;
      const available = app.clientWidth - sidebarWidth - terminalMinimum;
      setMaximum(Math.max(minimum, Math.floor(Math.min(app.clientWidth / 2, available))));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (app) observer.observe(app);
    if (sidebar) observer.observe(sidebar);
    const workspace = app?.querySelector(".workspace");
    if (!left && workspace) observer.observe(workspace);
    measure();
    return () => observer.disconnect();
  }, [left, minimum, panel]);

  const set = (next: number) => onResize(Math.max(minimum, Math.min(maximum, Math.round(next))));
  const measuredWidth = () => panel.current?.offsetWidth ?? width;
  const direction = left ? 1 : -1;

  return <div className={"panel-resize panel-resize-" + side} role="separator" tabIndex={0}
    aria-label={name} aria-orientation="vertical" aria-valuenow={width}
    aria-valuemin={left && onCollapseChange ? 76 : minimum} aria-valuemax={maximum}
    title={left && onCollapseChange
      ? (collapsed ? uiText("向右拖动或双击展开侧栏", "Drag right or double-click to expand sidebar") : name + uiText("，向左拖到底收起为窄栏，双击重置", ", drag left to collapse to rail, double-click to reset"))
      : name + uiText("，双击重置", ", double-click to reset")}
    onPointerDown={(event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      drag.current = { start: event.clientX, width: measuredWidth(), collapsed: Boolean(left && collapsed) };
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.dataset.dragging = "true";
    }}
    onPointerMove={(event) => {
      if (drag.current && event.currentTarget.hasPointerCapture(event.pointerId)) {
        const raw = drag.current.width + direction * (event.clientX - drag.current.start) / interfaceScale();
        if (left && onCollapseChange) {
          if (!drag.current.collapsed && raw < collapseThreshold) {
            drag.current.collapsed = true;
            onCollapseChange(true);
            return;
          }
          if (drag.current.collapsed) {
            if (raw >= expandThreshold) {
              drag.current.collapsed = false;
              onCollapseChange(false);
              set(Math.max(minimum, raw));
            }
            return;
          }
        }
        set(raw);
      }
    }}
    onLostPointerCapture={(event) => {
      drag.current = null;
      delete event.currentTarget.dataset.dragging;
    }}
    onDoubleClick={() => {
      if (left && collapsed && onCollapseChange) onCollapseChange(false);
      onResize(undefined);
    }}
    onKeyDown={(event) => {
      if (event.key === "Home") {
        event.preventDefault();
        if (left && collapsed && onCollapseChange) onCollapseChange(false);
        onResize(undefined);
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        if (left && onCollapseChange) {
          if (collapsed && event.key === "ArrowRight") {
            onCollapseChange(false);
            return;
          }
          if (!collapsed && event.key === "ArrowLeft" && measuredWidth() <= minimum) {
            onCollapseChange(true);
            return;
          }
          if (collapsed) return;
        }
        set(measuredWidth() + direction * (event.key === "ArrowLeft" ? -16 : 16));
      }
    }} />;
}
