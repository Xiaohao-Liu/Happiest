import { uiText } from "./ui-language";
import { SessionDirectoryCopy, SessionIdCopy } from "./session-id-copy";
import { interfaceScale, layoutRect } from "./workbench-scale";
import type { Agent } from "./agents";
import { Archive, ArrowRightLeft, Bell, BellOff, DoorOpen, Ellipsis, Mail, Pencil, Repeat2, Pin, PinOff, Trash2 } from "lucide-react";
import { useId, useRef, type MouseEvent } from "react";

type Props = {
  title: string;
  cwd?: string;
  agent: Agent;
  agentSessionId?: string;
  pinned: boolean;
  tied?: boolean;
  disabled: boolean;
  onPin: () => void;
  onEdit: () => void;
  onRotate?: () => void;
  onEnd: () => void;
  onArchive: () => void;
  onMove: () => void;
  onUnread?: () => void;
  onMute?: () => void;
  muted?: boolean;
  /** A Tied member's menu doubles as its group's menu and opens the group's room panel first. */
  onRoom?: () => void;
};

export function SessionActions({ title, cwd, agent, agentSessionId, pinned, tied, disabled, onPin, onEdit, onRotate, onEnd, onArchive, onMove, onUnread, onMute, muted, onRoom }: Props) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);

  function place(event: MouseEvent<HTMLButtonElement>) {
    const panel = menu.current;
    if (!panel) return;
    const anchor = layoutRect(event.currentTarget);
    const scale = interfaceScale();
    panel.style.left = "auto";
    panel.style.right = Math.max(8, window.innerWidth / scale - anchor.right) + "px";
    panel.style.top = anchor.bottom + 4 + "px";
  }

  function fit() {
    const panel = menu.current;
    if (!panel?.matches(":popover-open")) return;
    const bounds = layoutRect(panel);
    if (bounds.left < 8) { panel.style.right = "auto"; panel.style.left = "8px"; }
    const top = window.innerHeight / interfaceScale() - bounds.height - 8;
    if (bounds.top > top) panel.style.top = Math.max(8, top) + "px";
  }

  function choose(action: () => void) {
    menu.current?.hidePopover();
    action();
  }

  return (
    <>
      <button type="button" className="icon-button session-more" aria-label={uiText("会话操作 ", "Session actions ") + title}
        title={uiText("会话操作", "Session actions")} popoverTarget={id} disabled={disabled} onClick={place}
        onContextMenu={(event) => { if (!disabled) { event.preventDefault(); place(event); menu.current?.showPopover(); } }}><Ellipsis /></button>
      <div id={id} ref={menu} onToggle={fit} popover="auto" className="session-action-menu" role="group" aria-label={uiText("会话操作", "Session actions")}>
        {onRoom && <button type="button" onClick={() => choose(onRoom)}><DoorOpen aria-hidden="true" />{uiText("打开 Room 面板", "Open room panel")}</button>}
        <button type="button" onClick={() => choose(onPin)}>
          {pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}{pinned ? uiText("取消置顶", "Unpin") : tied ? uiText("置顶 Tied 组", "Pin tied group") : uiText("置顶会话", "Pin session")}
        </button>
        <button type="button" onClick={() => choose(onEdit)} aria-label={uiText("编辑会话名称和标签 ", "Edit session name and tags ") + title}>
          <Pencil aria-hidden="true" />{uiText("编辑名称和标签", "Edit name and tags")}
        </button>
        {onRotate && <button type="button" onClick={() => choose(onRotate)}><Repeat2 aria-hidden="true" />{uiText("轮转 Agent", "Switch agent")}</button>}
        <button type="button" onClick={() => choose(onMove)}><ArrowRightLeft aria-hidden="true" />{tied ? uiText("移动 Tied 组", "Move tied group") : uiText("移到空间", "Move to space")}</button>
        {cwd && <SessionDirectoryCopy key={cwd} cwd={cwd} />}
        <SessionIdCopy key={agentSessionId ?? "none"} id={agentSessionId} agent={agent} />
        {onUnread && <button type="button" onClick={() => choose(onUnread)}><Mail aria-hidden="true" />{uiText("标为未读", "Mark as unread")}</button>}
        {onMute && <button type="button" onClick={() => choose(onMute)}>
          {muted ? <Bell /> : <BellOff />}{muted ? uiText("取消静音", "Unmute session") : uiText("静音会话", "Mute session")}
        </button>}
        <button type="button" onClick={() => choose(onArchive)}><Archive aria-hidden="true" />
          {tied ? uiText("归档 Tied 组", "Archive Tied group") : uiText("归档会话", "Archive session")}
        </button>
        <button type="button" onClick={() => choose(onEnd)}>
          <Trash2 aria-hidden="true" />{uiText("结束并移除", "End and remove")}
        </button>
      </div>
    </>
  );
}
