import { uiText } from "./ui-language";
import { SessionDirectoryCopy, SessionIdCopy } from "./session-id-copy";
import { interfaceScale, layoutRect } from "./workbench-scale";
import type { Agent } from "./agents";
import { Archive, ArrowRightLeft, Bell, BellOff, Ellipsis, Mail, Pencil, Repeat2, Pin, PinOff, Trash2 } from "lucide-react";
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
};

export function SessionActions({ title, cwd, agent, agentSessionId, pinned, tied, disabled, onPin, onEdit, onRotate, onEnd, onArchive, onMove, onUnread, onMute, muted }: Props) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);

  function place(event: MouseEvent<HTMLButtonElement>) {
    const panel = menu.current;
    if (!panel) return;
    const anchor = layoutRect(event.currentTarget);
    panel.style.left = Math.max(8, anchor.right - 172) + "px";
    const count = panel.querySelectorAll("button").length;
    const height = count * 34 + 10;
    panel.style.top = Math.max(8, Math.min(anchor.bottom + 4, window.innerHeight / interfaceScale() - height)) + "px";
  }

  function choose(action: () => void) {
    menu.current?.hidePopover();
    action();
  }

  return (
    <>
      <button type="button" className="icon-button session-more" aria-label={"会话操作 " + title}
        title={uiText("会话操作", "Session actions")} popoverTarget={id} disabled={disabled} onClick={place}
        onContextMenu={(event) => { if (!disabled) { event.preventDefault(); place(event); menu.current?.showPopover(); } }}><Ellipsis /></button>
      <div id={id} ref={menu} popover="auto" className="session-action-menu" role="group" aria-label={uiText("会话操作", "Session actions")}>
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
