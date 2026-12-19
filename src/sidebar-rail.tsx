import { sessionDragType } from "./terminal-deck";
import { waitingIcon, waitingLabel, type WaitingReason } from "./agent-attention";
import { isUnreadActivityNotice, type AgentNotice } from "./agent-completions";
import { Archive, ArrowRightLeft, Bell, BellOff, Check, CheckCheck, Circle, CircleAlert, CircleStop, ClipboardCheck, Ellipsis, Ghost, LayoutGrid, Link2, LoaderCircle, Mail, PanelLeftOpen, Pencil, Pin, PinOff, RefreshCw, Repeat2, Server, Settings, Terminal as TerminalIcon, Trash2, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { AgentLogo } from "./agent-logo";
import { agentNames, type Agent } from "./agents";
import { SessionDirectoryCopy, SessionIdCopy } from "./session-id-copy";
import { uiText } from "./ui-language";
import { interfaceScale, layoutRect } from "./workbench-scale";

export type RailStatus = "running" | "background" | "waiting" | "idle" | "unknown" | "unavailable";

export type RailTiedMemberSummary = {
  key: string;
  label: string;
  agent: Agent;
  status: RailStatus;
  current?: boolean;
};

export type RailTiedInfo = {
  id: string;
  mode: "open" | "directed";
  machineLabel: string;
  tags: string[];
  members: RailTiedMemberSummary[];
  hostsTotal: number;
  hostsReady: number;
  approvals: number;
  mainline?: string;
  onOpenSettings: () => void;
  onOpenInbox?: () => void;
};

export type RailCardSession = {
  kind: "session";
  key: string;
  title: string;
  role?: string;
  agent: Agent;
  agentSessionId?: string;
  machineLabel: string;
  machineAddress?: string;
  cwd?: string;
  tags: string[];
  status: RailStatus;
  statusLabel: string;
  waitingReason?: WaitingReason;
  muted: boolean;
  onMute: () => void;
  onUnread: () => void;
  needsReview: boolean;
  pinned: boolean;
  tied: boolean;
  tiedInfo?: RailTiedInfo;
  resumable: boolean;
  disabled: boolean;
  onSelect: () => void;
  onPin: () => void;
  onEdit: () => void;
  onRotate?: () => void;
  onMove: () => void;
  onEnd: () => void;
  onArchive: () => void;
};

export type RailCardTiedGroup = {
  kind: "tied-group";
  key: string;
  title: string;
  status: RailStatus;
  statusLabel: string;
  needsReview: boolean;
  tiedInfo: RailTiedInfo;
  onExpand: () => void;
};

export type RailCardTemporary = {
  kind: "temporary";
  key: string;
  title: string;
  machineLabel: string;
  agent?: Agent;
  cwd?: string;
  disabled: boolean;
  onSelect: () => void;
  onClose: () => void;
};

export type RailCardData = RailCardSession | RailCardTiedGroup | RailCardTemporary;

export type RailCardState = {
  data: RailCardData;
  anchor: HTMLElement;
  pinned: boolean;
};

export function RailStatusIcon({ status, animate, label, waitingReason }: {
  status: RailStatus;
  animate?: boolean;
  label?: string;
  waitingReason?: WaitingReason;
}) {
  const common = label ? { role: "img" as const, "aria-label": label, title: label } : { "aria-hidden": true as const };
  if (status === "running") {
    return <span className={"rail-status running" + (animate ? " animated" : "")} {...common}><LoaderCircle aria-hidden="true" /></span>;
  }
  if (status === "background") {
    return <span className="rail-status background" {...common}><Circle aria-hidden="true" /></span>;
  }
  if (status === "waiting") {
    const WaitGlyph = waitingIcon(waitingReason);
    return <span className={"rail-status waiting" + (animate ? " animated" : "")} {...common}><WaitGlyph aria-hidden="true" /></span>;
  }
  if (status === "unavailable") {
    return <span className="rail-status unavailable" {...common}><CircleStop aria-hidden="true" /></span>;
  }
  return <span className={"rail-status " + status} {...common}><span className="rail-status-dot" aria-hidden="true" /></span>;
}

const LONG_PRESS_MS = 450;
const MOVE_CANCEL_PX = 10;

export function RailSessionTile({
  data,
  shortLabel,
  disambig,
  current,
  paneOpen,
  animate,
  onSelect,
  onHoverOpen,
  onHoverClose,
  onPinOpen,
}: {
  data: RailCardSession | RailCardTemporary;
  shortLabel: string;
  disambig?: string;
  current: boolean;
  paneOpen?: boolean;
  animate: boolean;
  onSelect: () => void;
  onHoverOpen: (anchor: HTMLElement, data: RailCardData) => void;
  onHoverClose: () => void;
  onPinOpen: (anchor: HTMLElement, data: RailCardData) => void;
}) {
  const longPress = useRef<{ timer: number; x: number; y: number; fired: boolean } | null>(null);
  const suppressClick = useRef(false);

  const clearLongPress = () => {
    if (longPress.current) {
      window.clearTimeout(longPress.current.timer);
      longPress.current = null;
    }
  };

  useEffect(() => clearLongPress, []);

  const isSession = data.kind === "session";
  const status: RailStatus = isSession ? data.status : "idle";
  const needsReview = isSession && data.needsReview;
  const needsAttention = status === "waiting" || needsReview;

  const accessibleName = isSession
    ? [
        data.role,
        data.title,
        agentNames[data.agent],
        data.machineLabel,
        data.statusLabel,
        data.needsReview && uiText("未读活动", "Unread activity"),
        data.pinned && uiText("已置顶", "Pinned"),
      ].filter(Boolean).join(" · ")
    : [data.title, data.machineLabel].filter(Boolean).join(" · ");

  function handlePointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerType !== "touch") return;
    clearLongPress();
    const target = event.currentTarget;
    const x = event.clientX;
    const y = event.clientY;
    const timer = window.setTimeout(() => {
      if (longPress.current) longPress.current.fired = true;
      suppressClick.current = true;
      onPinOpen(target, data);
    }, LONG_PRESS_MS);
    longPress.current = { timer, x, y, fired: false };
  }

  function handlePointerMove(event: PointerEvent<HTMLButtonElement>) {
    if (!longPress.current || event.pointerType !== "touch") return;
    if (Math.hypot(event.clientX - longPress.current.x, event.clientY - longPress.current.y) > MOVE_CANCEL_PX) {
      clearLongPress();
    }
  }

  function handlePointerEnd() {
    clearLongPress();
  }

  function handleClick() {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    onSelect();
  }

  function handleContextMenu(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    onPinOpen(event.currentTarget, data);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      onPinOpen(event.currentTarget, data);
    }
  }

  return (
    <button
      type="button"
      className="rail-tile"
      data-session-key={data.key}
      draggable={data.kind === "session"}
      onDragStart={(event) => {
        if (data.kind !== "session") return;
        event.dataTransfer.setData(sessionDragType, data.key);
        event.dataTransfer.effectAllowed = "move";
      }}
      data-status={status}
      data-review={needsReview || undefined}
      data-attention={needsAttention || undefined}
      aria-current={current || undefined}
      data-pane-open={paneOpen || undefined}
      aria-label={accessibleName}
      disabled={data.disabled}
      onClick={handleClick}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") onHoverOpen(event.currentTarget, data);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") onHoverClose();
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onContextMenu={handleContextMenu}
      onKeyDown={handleKeyDown}
    >
      <span className="rail-tile-status" aria-hidden="true">
        <RailStatusIcon status={status} animate={animate} waitingReason={data.kind === "session" ? data.waitingReason : undefined} />
      </span>
      {(needsReview || (isSession && data.pinned) || (!isSession && data.agent)) && (
        <span className="rail-tile-badge" aria-hidden="true">
          {needsReview
            ? <span className="rail-review-badge"><ClipboardCheck /></span>
            : isSession && data.pinned
              ? <span className="rail-pin-badge"><Pin /></span>
              : <span className="rail-pin-badge"><Ghost /></span>}
        </span>
      )}
      <span className="rail-tile-agent" aria-hidden="true">
        {isSession ? <AgentLogo agent={data.agent} /> : data.agent ? <AgentLogo agent={data.agent} /> : <TerminalIcon />}
      </span>
      <span className="rail-tile-label">
        <span className="rail-tile-name">{shortLabel}</span>
        {disambig && <span className="rail-tile-id">·{disambig}</span>}
      </span>
    </button>
  );
}

function RailTiedSection({ info, activeKey, animate, runAction }: {
  info: RailTiedInfo;
  activeKey?: string;
  animate: boolean;
  runAction: (action: () => void) => void;
}) {
  return (
    <section className="rail-card-tied" aria-label={uiText("Tied 组信息", "Tied group info")}>
      <div className="rail-card-tied-head">
        <span><Link2 aria-hidden="true" />{uiText("Tied 组", "Tied group")} · {info.mode === "directed" ? uiText("定向协作", "Directed") : uiText("自由协作", "Open")}</span>
        <button type="button" className="text-button" onClick={() => runAction(info.onOpenSettings)}>
          {uiText("设置", "Settings")}
        </button>
      </div>
      {info.mainline && <p className="rail-card-mainline">{info.mainline}</p>}
      <div className="rail-card-members">
        {info.members.map((member) => (
          <span key={member.key} className="rail-card-member" data-current={member.key === activeKey || undefined}>
            <RailStatusIcon status={member.status} animate={animate} />
            <AgentLogo agent={member.agent} />
            <span>{member.label}</span>
          </span>
        ))}
      </div>
      {(info.hostsTotal > 0 || info.approvals > 0) && (
        <div className="rail-card-tied-meta">
          {info.hostsTotal > 0 && (
            <span className="rail-card-hosts" data-issue={info.hostsReady < info.hostsTotal || undefined}>
              <Server aria-hidden="true" />{uiText(`远程主机 ${info.hostsReady}/${info.hostsTotal} 可用`, `${info.hostsReady}/${info.hostsTotal} remote hosts ready`)}
            </span>
          )}
          {info.approvals > 0 && info.onOpenInbox && (
            <button type="button" className="text-button" onClick={() => runAction(info.onOpenInbox!)}>
              {uiText(`${info.approvals} 项待批准`, `${info.approvals} pending`)}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function RailHoverCard({
  card,
  animate,
  onClose,
  onKeepOpen,
  onScheduleClose,
}: {
  card: RailCardState;
  animate: boolean;
  onClose: () => void;
  onKeepOpen: () => void;
  onScheduleClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ left: 84, top: 60, visibility: "hidden" });

  useLayoutEffect(() => {
    const panel = ref.current;
    if (!panel || !card.anchor.isConnected) return;
    const rect = layoutRect(card.anchor);
    const scale = interfaceScale();
    const viewportHeight = window.innerHeight / scale;
    const viewportWidth = window.innerWidth / scale;
    const panelHeight = panel.offsetHeight || 220;
    const panelWidth = panel.offsetWidth || 276;
    const left = Math.min(rect.right + 8, Math.max(8, viewportWidth - panelWidth - 8));
    const top = Math.max(8, Math.min(rect.top, viewportHeight - panelHeight - 8));
    setStyle({ left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, visibility: "visible" });
  }, [card]);

  useEffect(() => {
    if (!card.pinned) return;
    function onPointerDown(event: globalThis.PointerEvent) {
      const target = event.target;
      if (target instanceof Node && (ref.current?.contains(target) || card.anchor.contains(target))) return;
      onClose();
    }
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        card.anchor.focus({ preventScroll: true });
      }
    }
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [card, onClose]);

  const { data } = card;
  const runAction = (action: () => void) => {
    onClose();
    action();
  };

  return (
    <div
      ref={ref}
      className="rail-hover-card"
      role={card.pinned ? "dialog" : "region"}
      aria-label={data.title}
      style={style}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") onKeepOpen();
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse" && !card.pinned) onScheduleClose();
      }}
    >
      {data.kind === "session" ? <>
        <header className="rail-card-header">
          <div className="rail-card-title-row">
            <AgentLogo agent={data.agent} />
            <strong>{data.title}</strong>
            {data.role && <span className="tied-member-role">{data.role}</span>}
          </div>
          {card.pinned && <button type="button" className="icon-button rail-card-close"
            aria-label={uiText("关闭卡片", "Close card")} onClick={onClose}><X /></button>}
        </header>
        <div className="rail-card-status">
          <RailStatusIcon status={data.status} animate={animate} waitingReason={data.waitingReason} />
          <span>{data.statusLabel}</span>
          {data.needsReview && <span className="rail-card-review">
            <ClipboardCheck aria-hidden="true" />{uiText("未读活动", "Unread activity")}
          </span>}
        </div>
        <dl className="rail-card-meta">
          <div>
            <dt>{uiText("机器", "Machine")}</dt>
            <dd title={data.machineAddress}>{data.machineLabel}</dd>
          </div>
          {data.cwd && <div>
            <dt>{uiText("目录", "Folder")}</dt>
            <dd className="rail-card-path" title={data.cwd}>{data.cwd}</dd>
          </div>}
          {data.tags.length > 0 && <div>
            <dt>{uiText("标签", "Tags")}</dt>
            <dd className="rail-card-tags">{data.tags.map((tag) => <span key={tag} className="session-tag">{tag}</span>)}</dd>
          </div>}
        </dl>
        {data.tiedInfo && <RailTiedSection info={data.tiedInfo} activeKey={data.key} animate={animate} runAction={runAction} />}
        <div className="rail-card-actions" role="group" aria-label={uiText("会话操作", "Session actions")}>
          <button type="button" disabled={data.disabled} onClick={() => runAction(data.onPin)}>
            {data.pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
            {data.pinned ? uiText("取消置顶", "Unpin") : data.tied ? uiText("置顶 Tied 组", "Pin tied group") : uiText("置顶会话", "Pin session")}
          </button>
          <button type="button" disabled={data.disabled} onClick={() => runAction(data.onEdit)}>
            <Pencil aria-hidden="true" />{uiText("编辑名称和标签", "Edit name and tags")}
          </button>
          {data.onRotate && <button type="button" disabled={data.disabled} onClick={() => runAction(data.onRotate!)}>
            <Repeat2 aria-hidden="true" />{uiText("轮转 Agent", "Switch agent")}
          </button>}
          <button type="button" disabled={data.disabled} onClick={() => runAction(data.onMove)}>
            <ArrowRightLeft aria-hidden="true" />{data.tied ? uiText("移动 Tied 组", "Move tied group") : uiText("移到空间", "Move to space")}
          </button>
          {data.cwd && <SessionDirectoryCopy key={data.cwd} cwd={data.cwd} />}
          <SessionIdCopy key={data.agentSessionId ?? "none"} id={data.agentSessionId} agent={data.agent} />
          <button type="button" disabled={data.disabled} onClick={() => runAction(data.onUnread)}>
            <Mail aria-hidden="true" />{uiText("标为未读", "Mark as unread")}
          </button>
          <button type="button" disabled={data.disabled} onClick={() => runAction(data.onMute)}>
            {data.muted ? <Bell /> : <BellOff />}{data.muted ? uiText("取消静音", "Unmute session") : uiText("静音会话", "Mute session")}
          </button>
          <button type="button" disabled={data.disabled} onClick={() => runAction(data.onArchive)}>
            <Archive aria-hidden="true" />{data.tied ? uiText("归档 Tied 组", "Archive Tied group") : uiText("归档会话", "Archive session")}
          </button>
          <button type="button" className="rail-card-danger" disabled={data.disabled} onClick={() => runAction(data.onEnd)}>
            <Trash2 aria-hidden="true" />{uiText("结束并移除", "End and remove")}
          </button>
        </div>
      </> : data.kind === "tied-group" ? <>
        <header className="rail-card-header">
          <div className="rail-card-title-row">
            <Link2 aria-hidden="true" />
            <strong>{data.title}</strong>
          </div>
          {card.pinned && <button type="button" className="icon-button rail-card-close"
            aria-label={uiText("关闭卡片", "Close card")} onClick={onClose}><X /></button>}
        </header>
        <div className="rail-card-status">
          <RailStatusIcon status={data.status} animate={animate} />
          <span>{data.statusLabel}</span>
          {data.needsReview && <span className="rail-card-review">
            <ClipboardCheck aria-hidden="true" />{uiText("待检查", "Ready for review")}
          </span>}
        </div>
        <dl className="rail-card-meta">
          <div>
            <dt>{uiText("机器", "Machine")}</dt>
            <dd>{data.tiedInfo.machineLabel}</dd>
          </div>
          {data.tiedInfo.tags.length > 0 && <div>
            <dt>{uiText("标签", "Tags")}</dt>
            <dd className="rail-card-tags">{data.tiedInfo.tags.map((tag) => <span key={tag} className="session-tag">{tag}</span>)}</dd>
          </div>}
        </dl>
        <RailTiedSection info={data.tiedInfo} animate={animate} runAction={runAction} />
        <div className="rail-card-actions">
          <button type="button" onClick={() => runAction(data.onExpand)}>
            <PanelLeftOpen aria-hidden="true" />{uiText("展开 Tied 组", "Expand Tied group")}
          </button>
        </div>
      </> : <>
        <header className="rail-card-header">
          <div className="rail-card-title-row">
            {data.agent ? <AgentLogo agent={data.agent} /> : <TerminalIcon aria-hidden="true" />}
            <strong>{data.title}</strong>
            {data.agent && <Ghost aria-hidden="true" />}
          </div>
          {card.pinned && <button type="button" className="icon-button rail-card-close"
            aria-label={uiText("关闭卡片", "Close card")} onClick={onClose}><X /></button>}
        </header>
        <dl className="rail-card-meta">
          <div>
            <dt>{uiText("机器", "Machine")}</dt>
            <dd>{data.machineLabel}</dd>
          </div>
          {data.cwd && <div>
            <dt>{uiText("目录", "Folder")}</dt>
            <dd className="rail-card-path" title={data.cwd}>{data.cwd}</dd>
          </div>}
        </dl>
        <div className="rail-card-actions">
          <button type="button" className="rail-card-danger" disabled={data.disabled} onClick={() => runAction(data.onClose)}>
            <X aria-hidden="true" />{data.agent ? uiText("结束匿名会话", "End anonymous session") : uiText("退出临时终端", "Close temporary terminal")}
          </button>
        </div>
      </>}
    </div>
  );
}

export type RailActivityActiveItem = {
  key: string;
  title: string;
  context: string;
  instruction?: string; waitingReason?: WaitingReason;
  state: "running" | "background" | "waiting";
};

export type RailActivityFinishedItem = {
  key: string;
  title: string;
  context: string;
  status: string;
  notice: AgentNotice;
  available: boolean;
};

export function RailActivityPopover({
  active,
  finished,
  viewedKey,
  busy,
  animate,
  onSelect,
  markRead,
  placement = "side",
}: {
  active: RailActivityActiveItem[];
  finished: RailActivityFinishedItem[];
  viewedKey?: string | null;
  busy: boolean;
  animate: boolean;
  onSelect: (key: string) => void;
  markRead: () => void;
  placement?: "side" | "below";
}) {
  const id = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const waiting = active.filter((item) => item.state === "waiting");
  const unread = finished.filter(({ notice }) => isUnreadActivityNotice(notice));
  const running = active.filter((item) => item.state === "running");
  const background = active.filter((item) => item.state === "background");
  const items = [...unread, ...waiting, ...running, ...background];

  if (!items.length) return null;

  function place(event: MouseEvent<HTMLButtonElement>) {
    const panel = panelRef.current;
    if (!panel) return;
    const anchor = layoutRect(event.currentTarget);
    if (placement === "below") {
      panel.style.left = Math.round(anchor.left) + "px";
      panel.style.top = Math.round(anchor.bottom + 8) + "px";
      return;
    }
    const scale = interfaceScale();
    const estimated = Math.min(320, items.length * 46 + 48);
    panel.style.left = Math.round(anchor.right + 8) + "px";
    panel.style.top = Math.round(Math.max(8, Math.min(anchor.bottom - estimated, window.innerHeight / scale - estimated - 8))) + "px";
  }

  function choose(key: string) {
    panelRef.current?.hidePopover();
    onSelect(key);
  }

  const label = uiText(
    `会话活动：${waiting.length} 个待确认，${running.length} 个运行中，${background.length} 个后台，${unread.length} 条未读`,
    `Session activity: ${waiting.length} need input, ${running.length} running, ${background.length} in the background, ${unread.length} unread`,
  );

  return (
    <>
      <button type="button" className="rail-activity-pill"
        aria-label={label}
        title={label}
        popoverTarget={id}
        onClick={place}>
        {waiting.length > 0 && <span className="running-sessions-waiting"><CircleAlert aria-hidden="true" />{waiting.length}</span>}
        {running.length > 0 && <span className="running-sessions-live"><LoaderCircle className={animate ? "rail-activity-spin" : undefined} aria-hidden="true" />{running.length}</span>}
        {background.length > 0 && <span className="running-sessions-live"><Circle aria-hidden="true" />{background.length}</span>}
        {unread.length > 0 && <span className="running-sessions-finish"><Check aria-hidden="true" />{unread.length}</span>}
      </button>
      <div id={id} ref={panelRef} popover="auto" className="rail-activity-popover" role="region" aria-label={uiText("会话活动", "Session activity")}>
        <header className="rail-activity-header">
          <strong>{uiText("会话活动", "Session activity")}</strong>
          {unread.length > 0 && (
            <button type="button" className="text-button" onClick={markRead}>
              <CheckCheck aria-hidden="true" />{uiText("全部已读", "Mark all as read")}
            </button>
          )}
        </header>
        <ul className="rail-activity-list">
          {items.map((item) => {
            const complete = "status" in item;
            const needsInput = !complete && item.state === "waiting";
            const WaitGlyph = waitingIcon(complete ? undefined : item.waitingReason);
            const inBackground = !complete && item.state === "background";
            const exited = complete && item.notice.kind === "exited";
            const statusText = complete ? item.status : needsInput ? waitingLabel(item.waitingReason)
              : inBackground ? uiText("后台任务运行中", "Background tasks running") : uiText("运行中", "Running");
            const detail = statusText;
            return (
              <li key={item.key + (complete ? ":" + item.notice.kind + ":" + item.notice.at : ":running")}>
                <button type="button" className="running-session-row"
                  data-finished={complete || undefined}
                  data-waiting={needsInput || undefined}
                  data-background={inBackground || undefined}
                  data-exited={exited || undefined}
                  disabled={busy || (complete && !item.available)}
                  aria-current={item.key === viewedKey || undefined}
                  aria-label={[item.title, statusText, !complete && item.instruction].filter(Boolean).join(" · ")}
                  title={[item.title, item.context, detail].filter(Boolean).join(" · ")}
                  onClick={() => choose(item.key)}>
                  <span className="running-session-status" aria-hidden="true">
                    {exited ? <CircleStop className="running-sessions-exited" />
                      : complete ? <Check className="running-sessions-finish" />
                      : needsInput ? <WaitGlyph className="running-sessions-waiting" />
                      : inBackground ? <Circle className="running-sessions-live" />
                      : <LoaderCircle className={"running-sessions-spinner" + (animate ? " rail-activity-spin" : "")} />}
                  </span>
                  <span className="running-session-name">{item.title}</span>
                  <span className="running-session-instruction">{detail}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}

export function RailMoreMenu({
  busy,
  hasMachines,
  hasTemporary,
  hasUpdate,
  onRefresh,
  onFleet,
  onTemporary,
  onSettings,
  onExpand,
}: {
  busy: boolean;
  hasMachines: boolean;
  hasTemporary: boolean;
  hasUpdate: boolean;
  onRefresh: () => void;
  onFleet: () => void;
  onTemporary: () => void;
  onSettings: () => void;
  onExpand: () => void;
}) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);

  function place(event: MouseEvent<HTMLButtonElement>) {
    const panel = menu.current;
    if (!panel) return;
    const anchor = layoutRect(event.currentTarget);
    const scale = interfaceScale();
    const count = panel.querySelectorAll("button").length;
    const height = count * 34 + 12;
    panel.style.left = Math.round(anchor.right + 8) + "px";
    panel.style.top = Math.round(Math.max(8, Math.min(anchor.bottom - height, window.innerHeight / scale - height - 8))) + "px";
  }

  function choose(action: () => void) {
    menu.current?.hidePopover();
    action();
  }

  return (
    <>
      <button type="button" className="icon-button rail-more-button"
        aria-label={hasUpdate ? uiText("更多操作，有可用更新", "More actions, update available") : uiText("更多操作", "More actions")}
        title={uiText("更多操作", "More actions")}
        data-update={hasUpdate || undefined}
        popoverTarget={id}
        onClick={place}><Ellipsis /></button>
      <div id={id} ref={menu} popover="auto" className="session-action-menu rail-more-menu" role="group" aria-label={uiText("更多操作", "More actions")}>
        <button type="button" disabled={busy} onClick={() => choose(onRefresh)}>
          <RefreshCw aria-hidden="true" />{uiText("刷新会话", "Refresh sessions")}
        </button>
        <button type="button" disabled={busy || !hasMachines} onClick={() => choose(onFleet)}>
          <LayoutGrid aria-hidden="true" />{uiText("机器概览", "Machine overview")}
        </button>
        <button type="button" disabled={busy || !hasTemporary} onClick={() => choose(onTemporary)}>
          <TerminalIcon aria-hidden="true" />{uiText("临时终端", "Temporary terminal")}
        </button>
        <button type="button" onClick={() => choose(onSettings)}>
          <Settings aria-hidden="true" />{hasUpdate ? uiText("设置（有更新）", "Settings (update)") : uiText("设置", "Settings")}
        </button>
        <button type="button" onClick={() => choose(onExpand)}>
          <PanelLeftOpen aria-hidden="true" />{uiText("展开侧栏", "Expand sidebar")}
        </button>
      </div>
    </>
  );
}
