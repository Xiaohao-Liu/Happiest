import { uiText } from "./ui-language";
import { interfaceScale } from "./workbench-scale";
import { useEffect, useRef, type RefObject } from "react";

export type SidebarWidths = { left?: number; right?: number };

// Include both gutters. Hiding the sidebar adds a left margin to the workspace.
function panelWidth(element: HTMLElement) {
  const style = getComputedStyle(element);
  return element.offsetWidth + (parseFloat(style.marginLeft) || 0) + (parseFloat(style.marginRight) || 0);
}

export function PanelResize({ side, panel, onResize, collapsed = false, onCollapseChange }: {
  side: keyof SidebarWidths;
  panel: RefObject<HTMLElement | null>;
  onResize: (size?: number) => void;
  collapsed?: boolean;
  onCollapseChange?: (collapsed: boolean) => void;
}) {
  const left = side === "left";
  const name = left ? uiText("调整左侧栏宽度", "Resize left sidebar") : uiText("调整右侧栏宽度", "Resize right sidebar");
  const handle = useRef<HTMLDivElement>(null);
  const canCollapse = left && !!onCollapseChange;
  const limits = useRef({ minimum: 148, maximum: 430 });
  const collapseThreshold = 112;
  const expandThreshold = 118;
  const drag = useRef<{ start: number; width: number; collapsed: boolean } | null>(null);

  useEffect(() => {
    const grip = handle.current;
    // Preview tabs can replace the dock element without replacing the divider.
    // Measure its share from the stable workspace on the other side of the split.
    const element = left ? panel.current : grip?.closest(".retained-space-view")?.querySelector<HTMLElement>(".workspace");
    const app = grip?.closest<HTMLElement>(".app");
    if (!grip || !app || !element) return;
    const sidebar = left ? null : app.querySelector<HTMLElement>(".sidebar");
    const measure = () => {
      if (!grip.getClientRects().length) return;
      let width = panelWidth(element);
      if (!left) {
        const sidebarWidth = app.classList.contains("sidebar-hidden") ? 0 : sidebar?.offsetWidth ?? 0;
        const available = app.clientWidth - sidebarWidth;
        const third = available / 3;
        width = available - width;
        limits.current = { minimum: Math.round(third), maximum: Math.round(2 * third) };
      }
      const { minimum, maximum } = limits.current;
      const min = canCollapse ? parseFloat(getComputedStyle(app).getPropertyValue("--rail-width")) || 76 : minimum;
      // Report the rendered track without scheduling a React render for each drag frame.
      grip.setAttribute("aria-valuemin", String(min));
      grip.setAttribute("aria-valuemax", String(maximum));
      grip.setAttribute("aria-valuenow", String(Math.max(min, Math.min(maximum, width))));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(app);
    if (sidebar) observer.observe(sidebar);
    measure();
    return () => observer.disconnect();
  }, [left, panel, canCollapse]);

  const set = (next: number) => {
    const { minimum, maximum } = limits.current;
    onResize(Math.max(minimum, Math.min(maximum, Math.round(next))));
  };
  const measuredWidth = () => panel.current ? panelWidth(panel.current) : limits.current.minimum;
  const direction = left ? 1 : -1;

  return <div ref={handle} className={"panel-resize panel-resize-" + side} role="separator" tabIndex={0}
    aria-label={name} aria-orientation="vertical"
    title={left && onCollapseChange
      ? (collapsed ? uiText("向右拖动或双击展开侧栏", "Drag right or double-click to expand sidebar") : name + uiText("，向左拖到底收起为窄栏，双击重置", ", drag left to collapse to rail, double-click to reset"))
      : name + uiText("，双击重置", ", double-click to reset")}
    onPointerDown={(event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      // A drag focuses the handle for the arrow keys but should not leave the keyboard highlight on (T-7).
      event.currentTarget.dataset.pointer = "true";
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
              set(raw);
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
    onBlur={(event) => { delete event.currentTarget.dataset.pointer; }}
    onKeyDown={(event) => {
      delete event.currentTarget.dataset.pointer;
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
          if (!collapsed && event.key === "ArrowLeft" && measuredWidth() <= limits.current.minimum) {
            onCollapseChange(true);
            return;
          }
          if (collapsed) return;
        }
        set(measuredWidth() + direction * (event.key === "ArrowLeft" ? -16 : 16));
      }
    }} />;
}
