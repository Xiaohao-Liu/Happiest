import { useId, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { ChevronDown, Ellipsis, LayoutGrid, Network, PanelLeft, PanelLeftOpen, Plus, RefreshCw, Settings, SlidersHorizontal, Terminal } from "lucide-react";
import { interfaceScale, layoutRect } from "./workbench-scale";
import { uiText as t } from "./ui-language";

type Command = () => void;
type Props = {
  native: boolean;
  rail: boolean;
  hidden: boolean;
  toggle?: Command;
  toggleKey: string;
  name: string;
  previewing: boolean;
  navigation: ReactNode;
  editSpace?: Command;
  tools: ReactNode;
};

type ToolProps = {
  expand?: Command;
  /** Opens Rooms and the org chart in the overview. */
  rooms?: Command;
  search: ReactNode;
  extra?: ReactNode;
  actions?: ReactNode;
  update?: boolean;
  newSession?: Command;
  temporary?: Command;
  fleet?: Command;
  refresh?: Command;
  settings: Command;
};

// Let the browser place the panel in the top layer and dismiss on outside click.
// Read the anchor only on open, never on terminal updates or during a swipe.
export function useToolbarPanel() {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  function place(event: MouseEvent<HTMLButtonElement>) {
    const panel = ref.current;
    if (!panel || panel.matches(":popover-open")) return;
    const rect = layoutRect(event.currentTarget);
    panel.style.setProperty("--menu-right", Math.round(rect.right) + "px");
    panel.style.setProperty("--menu-top", Math.round(rect.bottom + 6) + "px");
    panel.style.setProperty("--menu-bottom", Math.round(window.innerHeight / interfaceScale() - rect.top + 6) + "px");
    event.currentTarget.focus({ preventScroll: true });
  }
  function keyDown(event: KeyboardEvent) {
    const panel = ref.current;
    if (!panel || !["ArrowDown", "ArrowUp", "Escape"].includes(event.key)) return;
    if (panel.querySelector(":popover-open")) return;
    if (event.key === "Escape" && !panel.matches(":popover-open")) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      panel.hidePopover();
      trigger.current?.focus();
      return;
    }
    if (!panel.matches(":popover-open")) trigger.current?.click();
    const items = [...panel.querySelectorAll<HTMLButtonElement>("button:enabled")].filter(b => b.getClientRects().length);
    if (!items.length) return;
    const index = items.findIndex(button => button === document.activeElement);
    const selected = items.findIndex(item => item.getAttribute("aria-current") === "true");
    const next = index < 0 && selected >= 0 ? selected : event.key === "ArrowDown" ? index + 1 : (index < 0 ? -1 : index - 1);
    items[(next + items.length) % items.length]?.focus();
  }
  return {
    button: { ref: trigger, popoverTarget: id, onClick: place, onKeyDown: keyDown },
    panel: { id, ref, popover: "auto" as const, "data-tauri-drag-region": "false", onKeyDown: keyDown,
      onClickCapture(event: MouseEvent) {
        if ((event.target as Element).closest("button")) ref.current?.hidePopover();
      } },
  };
}

export function SidebarToolbar(props: Props) {
  const spaces = useToolbarPanel();
  const drag = props.native ? "deep" : undefined;
  const toggle = props.rail ? t("展开侧栏", "Expand sidebar")
    : props.hidden ? t("固定侧栏", "Pin sidebar") : t("收起侧栏", "Hide sidebar");
  const switchSpace = props.name + " · " + t("切换空间", "Switch space");
  return <header className="brand sidebar-toolbar" data-tauri-drag-region={drag}>
    <div className="space-titlebar" data-tauri-drag-region={drag}>
      {props.toggle && <button type="button" className="icon-button rail-toggle" aria-label={toggle}
        title={toggle + " (" + props.toggleKey + ")"} onClick={props.toggle}>
        {props.hidden || props.rail ? <PanelLeftOpen /> : <PanelLeft />}</button>}
      <h2 id="sessions-title" data-tauri-drag-region={drag}>
        <button type="button" className="space-picker" {...spaces.button}
          data-preview={props.previewing || undefined}
          disabled={props.previewing} title={switchSpace} aria-label={switchSpace}
          aria-description={props.editSpace ? t("右键打开空间设置", "Right-click for space settings") : undefined}
          onContextMenu={event => {
            if (!props.editSpace) return;
            event.preventDefault();
            props.editSpace();
          }}>
          {props.previewing && <i className="space-dot" aria-hidden="true" />}
          <span className="space-name">{props.name}</span>
          {!props.previewing && <ChevronDown aria-hidden="true" />}
        </button>
      </h2>
      <div {...spaces.panel} className="toolbar-panel space-panel" role="group" aria-label={t("空间", "Spaces")}
        onToggle={event => {
          if (event.newState === "open") event.currentTarget.querySelector(".space-item[aria-current=true]")?.scrollIntoView({ block: "nearest" });
        }}>
        {props.navigation}
        {props.editSpace && <button type="button" className="toolbar-item space-settings-toggle" onClick={props.editSpace}>
          <SlidersHorizontal />{t("空间设置", "Space settings")}
        </button>}
      </div>
    </div>
    {!props.rail && props.tools}
  </header>;
}

export function SidebarTools(props: ToolProps) {
  const tools = useToolbarPanel();
  const more = t("更多操作", "More actions");
  const create = t("新建会话", "New session");
  const add = <button type="button" className="icon-button toolbar-create" title={create} aria-label={create}
    disabled={!props.newSession} onClick={props.newSession}><Plus /></button>;
  return <div className={props.expand ? "rail-actions" : "sidebar-tools"} role="group" aria-label={t("快捷操作", "Quick actions")}>
    {props.extra}
    {props.expand ? add : props.search}
    <button type="button" className="icon-button toolbar-more" data-update={props.update} {...tools.button} title={more} aria-label={more}>
      <Ellipsis />
    </button>
    <div {...tools.panel} className="toolbar-panel tools-panel" role="group" aria-label={more}>
      {props.search}
      {props.actions}
      {props.rooms && <button type="button" className="toolbar-item" onClick={props.rooms}>
        <Network />{t("Rooms 与组织架构", "Rooms and org chart")}</button>}
      <button type="button" className="toolbar-item" disabled={!props.temporary} onClick={props.temporary}>
        <Terminal />{t("临时终端", "Temporary terminal")}</button>
      <button type="button" className="toolbar-item" disabled={!props.fleet} onClick={props.fleet}>
        <LayoutGrid />{t("机器概览", "Machine overview")}</button>
      <button type="button" className="toolbar-item" disabled={!props.refresh} onClick={props.refresh}>
        <RefreshCw />{t("刷新会话", "Refresh sessions")}</button>
      <button type="button" className="toolbar-item settings-toggle" onClick={props.settings}>
        <Settings />{t("设置", "Settings")}</button>
      {props.expand && <button type="button" className="toolbar-item" onClick={props.expand}>
        <PanelLeftOpen />{t("展开侧栏", "Expand sidebar")}</button>}
    </div>
    {!props.expand && add}
  </div>;
}
