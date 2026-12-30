import { CalendarDays, ChevronUp, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type MouseEvent } from "react";
import type { OpenMeeting } from "./council-source";
import { openSidebarDrawer, useSidebarDrawer } from "./sidebar-drawers";
import type { TodosController } from "./todos-controller";
import { TodosBoard, todosSummary } from "./todos";
import { uiText } from "./ui-language";
import { interfaceScale, layoutRect } from "./workbench-scale";

const shown = (element: Element | null): element is HTMLElement =>
  element instanceof HTMLElement && element.checkVisibility?.({ visibilityProperty: true } as CheckVisibilityOptions) !== false
  && element.getClientRects().length > 0;

let focusOnOpen = false;

/** Opens Todos from ⌘T or the menu bar: the sidebar drawer where the sidebar shows, otherwise the narrow sidebar's or
 * title bar's popover. Returns false when this page has no Todos entry (the phone's terminal, for example). */
export function openTodos() {
  if (shown(document.querySelector(".sidebar-todos-toggle"))) {
    focusOnOpen = true;
    openSidebarDrawer("todos");
    return true;
  }
  const button = [...document.querySelectorAll(".todos-popover-button")].find(shown);
  const panel = button && document.getElementById(button.getAttribute("popovertarget") ?? "");
  if (!button || !panel) return false;
  // ⌘T calls this while its own dialog is still closing, which would light-dismiss a popover opened at once.
  setTimeout(() => { if (panel.isConnected && !panel.matches(":popover-open")) panel.showPopover(); });
  return true;
}

function takeFocus() {
  const focus = focusOnOpen;
  focusOnOpen = false;
  return focus;
}

function Summary({ todo }: { todo: TodosController }) {
  const { status, time, heading, progress } = todosSummary(todo);
  return <>
    <span className="todos-status-dot" data-status={status} aria-hidden="true" />
    {time && <span className="sidebar-todos-time">{time}</span>}
    <span className="sidebar-todos-title">{heading}</span>
    {progress && <span className="sidebar-todos-progress">{progress}</span>}
  </>;
}

/** How long the card takes to fold back; it matches the CSS transition so the plan stays mounted while it fades. */
const foldMs = 160;

/** Todos as a rounded card above session activity at the bottom of the sidebar (T-10). Expanded, the card floats
 * upwards over the session list without moving it and only its timeline scrolls; on the phone it opens as a
 * half-screen sheet. A click outside or Esc folds it. */
export function SidebarTodos({ todo, meeting }: { todo: TodosController; meeting?: OpenMeeting }) {
  const id = useId();
  const [expanded, setExpanded] = useSidebarDrawer("todos");
  const [mounted, setMounted] = useState(expanded);
  const toggle = useRef<HTMLButtonElement>(null);
  const section = useRef<HTMLElement>(null);
  // Each opening starts from today, even when it reopens a card that is still folding away.
  const opening = useRef({ expanded, count: 0 });
  if (expanded && !opening.current.expanded) opening.current.count++;
  opening.current.expanded = expanded;
  useEffect(() => {
    if (expanded) { setMounted(true); return; }
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setMounted(false), reduced ? 0 : foldMs);
    return () => clearTimeout(timer);
  }, [expanded]);
  useEffect(() => {
    if (!expanded) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !section.current?.contains(event.target)) setExpanded(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [expanded, setExpanded]);
  if (!todo.settings.enabled) return null;
  const summary = todosSummary(todo);
  const close = () => { setExpanded(false); toggle.current?.focus({ preventScroll: true }); };
  const open = expanded || mounted;
  return <section ref={section} className="sidebar-todos" aria-label="Todos" data-expanded={expanded || undefined}
    onKeyDown={(event) => { if (expanded && event.key === "Escape") { event.stopPropagation(); close(); } }}>
    <div className="sidebar-todos-card" data-state={expanded ? "open" : mounted ? "closing" : undefined}>
    <button ref={toggle} type="button" className="sidebar-todos-toggle" aria-expanded={expanded} aria-controls={id}
      aria-label={summary.label} title={expanded ? uiText("收起 Todos", "Collapse Todos") : summary.title}
      onClick={() => setExpanded(!expanded)}>
      <Summary todo={todo} />
      <ChevronUp className="sidebar-todos-chevron" aria-hidden="true" />
    </button>
    {expanded && <button type="button" className="sidebar-todos-scrim" tabIndex={-1} aria-hidden="true" onClick={close} />}
    <div id={id} className="sidebar-todos-body" hidden={!open} data-state={expanded ? "open" : open ? "closing" : undefined}>
      {open && <>
        <header className="sidebar-todos-sheet-head">
          <strong>Todos</strong>
          <button type="button" className="icon-button" aria-label={uiText("收起 Todos", "Collapse Todos")} onClick={close}><X aria-hidden="true" /></button>
        </header>
        <TodosBoard key={opening.current.count} todo={todo} meeting={meeting} autoFocus={expanded && takeFocus()} close={() => setExpanded(false)} />
      </>}
    </div>
    </div>
  </section>;
}

/** The Todos entry where the sidebar has no room for the drawer: a capsule in the narrow sidebar's footer, or an icon
 * in the title bar while the sidebar is hidden. Both open the same plan in a popover. */
export function TodosPopover({ todo, meeting, placement }: { todo: TodosController; meeting?: OpenMeeting; placement: "side" | "below" }) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  if (!todo.settings.enabled) return null;
  const summary = todosSummary(todo);
  const place = (event?: MouseEvent<HTMLButtonElement>) => {
    const target = event?.currentTarget ?? button.current, element = panel.current;
    if (!target || !element) return;
    const anchor = layoutRect(target), height = window.innerHeight / interfaceScale();
    if (placement === "below") {
      element.style.left = Math.round(Math.max(8, anchor.left)) + "px";
      element.style.top = Math.round(anchor.bottom + 8) + "px";
      element.style.bottom = "";
    } else {
      element.style.left = Math.round(anchor.right + 8) + "px";
      element.style.top = "";
      element.style.bottom = Math.round(Math.max(8, height - anchor.bottom)) + "px";
    }
  };
  return <>
    <button ref={button} type="button" className="todos-popover-button" data-placement={placement} popoverTarget={id}
      aria-label={summary.label} title={summary.title} onClick={place}>
      {placement === "below" ? <CalendarDays aria-hidden="true" /> : <span className="todos-status-dot" data-status={summary.status} aria-hidden="true" />}
      {placement === "side" && <span className="sidebar-todos-progress">{summary.progress || summary.time || "Todos"}</span>}
    </button>
    <div id={id} ref={panel} className="todos-panel" data-placement={placement} popover="auto" role="region" aria-label="Todos"
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); panel.current?.hidePopover(); button.current?.focus(); } }}
      onToggle={(event) => { const next = event.newState === "open"; if (next) place(); setOpen(next); }}>
      {open && <TodosBoard todo={todo} meeting={meeting} autoFocus close={() => panel.current?.hidePopover()} />}
    </div>
  </>;
}
