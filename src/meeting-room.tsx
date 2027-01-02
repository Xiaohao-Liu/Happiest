import { createContext, useContext, useState, type ReactNode } from "react";
import { Check, ChevronsDownUp, ChevronsUpDown, Copy, DoorOpen, ExternalLink, EyeOff, RotateCcw, ShieldAlert, ShieldCheck, Split, UserPlus, Unlink, X, type LucideIcon } from "lucide-react";
import type { Agent } from "./agents";
import { machineName, type Endpoint } from "./machines";
import { useCoordinatorStates, type CoordinatorState } from "./coordinator";
import { activityLabel, groupActivity, liveLeadState } from "./meeting-state";
import { targetCouncilTask } from "./council-task-target";
import type { MeetingSource } from "./council-meetings";
import type { TiedGroup } from "./tied-sessions";
import type { RoomCall, RoomCard, RoomGroup, RoomSummary, RoomTask } from "./tied-room";
import { Avatar } from "./tied-room-controls";
import type { NodeStatus } from "./tied-room-chart";
import { uiText as t } from "./ui-language";
import { RequestReferences, useDecisionReferences } from "./room-decision-references";
import "./meeting-room.css";

/* The lead meeting is the coordinator group's own Room: the user on top, the coordinator hosting, each Tied group's lead
 * as a member node. Its downward actions arrive as confirm cards whose body carries the action; results come back as task
 * notes. Nothing here writes across groups: accepting a card goes through the normal room answer, and the Mac executes. */

export const isMeeting = (group: TiedGroup) => !!group.council?.scope;
export const coordPrefix = "Happiest · coord\n";

export type CoordOp = "assign" | "open-room" | "propose-end" | "propose-group";
export type CoordAction = { id: string; op: CoordOp; group: string; grant: string; lead: string; roomId: string;
  params: { title?: string; accept?: string; body?: string; goal?: string; name?: string; members?: string[] } };

export function coordAction(card: Pick<RoomCard, "kind" | "body">): CoordAction | undefined {
  if (card.kind !== "confirm" || !card.body.startsWith(coordPrefix)) return;
  try {
    const value = JSON.parse(card.body.slice(coordPrefix.length));
    if (value && typeof value.id === "string" && ["assign", "open-room", "propose-end", "propose-group"].includes(value.op) &&
      typeof value.group === "string" && value.params && typeof value.params === "object") return value;
  } catch { /* A malformed body is shown as an ordinary confirm card. */ }
}

export type Receipt = { status: "delivered" | "queued" | "failed" | "rejected"; id: string; group: string; roomId?: string; task?: string; error?: string };
const receiptLabels = { "已送达": "delivered", "排队中": "queued", "失败": "failed", "已拒绝": "rejected" } as const;

/** The helper writes "<label> · {json}" into the meeting task's note once the Mac reports a result. */
export function taskReceipt(note: string | undefined): Receipt | undefined {
  const match = note?.match(/^(已送达|排队中|失败|已拒绝) · (\{.*\})$/s);
  if (!match) return;
  try {
    const value = JSON.parse(match[2]!);
    if (typeof value.id === "string" && typeof value.group === "string") return { ...value, status: receiptLabels[match[1] as keyof typeof receiptLabels] };
  } catch { /* Not a receipt. */ }
}

type LeadState = CoordinatorState["state"];
const stateName: Record<LeadState, [string, string]> = {
  running: ["运行中 · 不打断", "Running · not interrupted"], idle: ["在线 · 空闲", "Online · idle"], recovering: ["恢复中", "Recovering"],
  restored: ["已恢复", "Restored"], offline: ["离线", "Offline"], unrecoverable: ["无法恢复", "Can't restore"],
};
const shortState: Record<LeadState, [string, string]> = {
  running: ["运行中", "Running"], idle: ["在线", "Online"], recovering: ["恢复中", "Recovering"],
  restored: ["已恢复", "Restored"], offline: ["离线", "Offline"], unrecoverable: ["无法恢复", "Can't restore"],
};
const avatarStatus: Record<LeadState, NodeStatus> = { running: "running", idle: "idle", recovering: "waking", restored: "idle", offline: "offline", unrecoverable: "attention" };
const clock = (seconds: number) => new Date(seconds * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

type Session = { id: string; agent: Agent; activity?: string; exited?: boolean };
export type MeetingLookup<S extends Session = Session> = { sessions: S[]; keyOf: (session: S) => string; titleOf: (session: S) => string;
  place?: (group: TiedGroup) => { machine?: string; spaceName?: string } };
export type Lead = { group: TiedGroup; name: string; state: CoordinatorState; waiting: boolean; key?: string; title?: string; agent?: Agent };

/** Each group in the coordinator's reach, as the Mac last saw its lead. Groups appear once the coordinator has synced them. */
export function useLeads(groups: TiedGroup[], host: TiedGroup, lookup: MeetingLookup): Lead[] {
  const states = useCoordinatorStates();
  return groups.flatMap(group => {
    const state = states[group.id];
    if (!state || group.id === host.id) return [];
    // The session list is newer than the coordinator's snapshot: a lead that is working shows as running, not online.
    const session = lookup.sessions.find(item => item.id === state.lead);
    const live = { ...state, state: liveLeadState(state.state, session) };
    return [{ group, state: live, name: state.name || group.external?.name || group.tags[0] || "Tied",
      waiting: live.state === "running" && (session && !session.exited ? session.activity === "waiting" : !!state.waiting),
      key: session && lookup.keyOf(session), title: session && lookup.titleOf(session), agent: session?.agent }];
  });
}

/** Where a group created from a card will start: the machine, space and folder of the coordinator's first session, as
 * the Mac picks them. Set by the coordinator's Room panel; cards shown elsewhere fall back to a general line. */
export type Place = { at: string; folder?: string };
export const CoordPlace = createContext<Place | undefined>(undefined);
/** The leads as the meeting chart shows them, so a card's target reads the same state as its node. */
export const MeetingLeads = createContext<Lead[]>([]);
export function coordPlace<S extends Session>(host: TiedGroup, lookup: MeetingLookup<S>): Place | undefined {
  const session = lookup.sessions.find(item => lookup.keyOf(item) === host.members[0]?.key) as (S & { machine?: Endpoint; cwd?: string }) | undefined;
  const info = lookup.place?.(host);
  const machine = info?.machine || (session?.machine && typeof session.machine === "object" ? machineName(session.machine) : session && t("本机", "This Mac"));
  const at = [machine, info?.spaceName].filter(Boolean).join(" · ");
  return at ? { at, folder: session?.cwd || undefined } : undefined;
}

const placeOf = (lead: Lead) => [lead.state.space, lead.state.machine, lead.title].filter(Boolean).join(" · ");

export function leadLine(lead: Lead) {
  if (lead.waiting) return t("停在 CLI 确认", "Waiting at a CLI prompt");
  if (lead.state.state === "offline") return lead.state.syncedAt ? t(`缓存 ${clock(lead.state.syncedAt)}`, `Cached ${clock(lead.state.syncedAt)}`) : lead.state.reason || t("机器离线", "Machine offline");
  if (lead.state.state === "unrecoverable") return lead.state.reason || t("会话已退出", "Session exited");
  if (lead.state.state === "recovering") return t("静默续接，不发指令", "Resuming quietly, no input sent");
  if (lead.state.state === "running") return t("不打断", "Not interrupted");
  return lead.state.state === "restored" ? t("已续接，未发指令", "Resumed, no input sent") : t("空闲就绪", "Idle and ready");
}

/** The one-click fix for a lead that needs the user; nothing for leads that are fine. Opening the session lets the
 * workbench resume, reconnect or show the prompt in the terminal, as a click on any session does. */
function LeadFix({ lead, open }: { lead: Lead; open: (key: string) => void }) {
  const label = lead.waiting ? t("去处理", "Handle") : lead.state.state === "offline" ? t("重连", "Reconnect")
    : lead.state.state === "unrecoverable" ? t("打开会话", "Open session") : "";
  if (!label || !lead.key) return null;
  return <button type="button" className="room-ghost meeting-fix" onClick={event => { event.stopPropagation(); open(lead.key!); }}>{label}</button>;
}

const leadTone = (lead: Lead) => lead.waiting ? "waiting" : lead.state.state;

/** Org chart of the meeting: you, the coordinator hosting, then a card per lead with its live state. States change in
 * place; nothing pops up and nothing animates at rest. A phone shows a strip of avatars. */
export function MeetingChart({ g, room, leads, current, open, user, pending, compact, setCompact }: {
  g: RoomGroup; room?: RoomSummary; leads: Lead[]; current?: string | null; open: (key: string) => void; user: () => void;
  pending: number; compact: boolean; setCompact: (compact: boolean) => void;
}) {
  const host = g.members.find(member => member.session.id === room?.lead) ?? g.members[0];
  const hostName = host ? (host.role || host.session.title) : t("协调组", "Coordinator");
  // The host's own session, as the session list sees it: running while it works, online only when idle.
  const hostLive = groupActivity([host?.session]);
  const hostTone = { running: "running", input: "waiting", online: "idle", offline: "offline" }[hostLive];
  const hostStatus = ({ running: "running", input: "input", online: "idle", offline: "offline" } as const)[hostLive];
  const toggle = <button type="button" className="icon-button" aria-label={compact ? t("展开组织图", "Expand the org chart") : t("收起为头像条", "Collapse to avatars")}
    title={compact ? t("展开组织图", "Expand the org chart") : t("收起为头像条", "Collapse to avatars")} onClick={() => setCompact(!compact)}>
    {compact ? <ChevronsUpDown /> : <ChevronsDownUp />}</button>;
  if (compact) return <div className="room-canvas meeting-canvas" data-compact="" role="group" aria-label={t("会议成员", "Meeting members")}>
    <div className="room-strip">
      <button type="button" className="room-strip-user" data-pending={pending > 0 || undefined} onClick={user}>{t("你", "You")}{pending > 0 && <em>{pending}</em>}</button>
      {host && <button type="button" className="room-strip-node" data-host="" aria-current={current === host.session.key || undefined} onClick={() => open(host.session.key)}
        data-tone={hostTone} title={hostName + " · " + t("协调主持", "Host") + " · " + t(...activityLabel[hostLive])}><Avatar member={host} status={hostStatus} size="sm" /><span>{hostName}</span></button>}
      {leads.map(lead => <button key={lead.group.id} type="button" className="room-strip-node meeting-strip-lead" data-tone={leadTone(lead)}
        aria-current={!!lead.key && current === lead.key || undefined} disabled={!lead.key} onClick={() => lead.key && open(lead.key)}
        title={[lead.name, placeOf(lead), t(...(lead.waiting ? ["待确认", "Needs input"] as [string, string] : stateName[lead.state.state])), leadLine(lead)].filter(Boolean).join(" · ")}>
        <Avatar member={lead.agent && { role: "", session: { id: lead.state.lead, key: lead.key ?? "", title: "", agent: lead.agent } }}
          status={lead.waiting ? "input" : avatarStatus[lead.state.state]} size="sm" /><span>{lead.name}</span>
      </button>)}
    </div>
    <div className="room-strip-tools">{toggle}</div>
  </div>;
  return <div className="room-canvas meeting-canvas meeting-chart" role="group" aria-label={t("会议组织图", "Meeting org chart")}>
    <button type="button" className="room-user meeting-you" data-pending={pending > 0 || undefined} onClick={user}>
      <span className="room-user-mark">{t("你", "You")}</span>
      <small>{pending ? t(`${pending} 项待决定`, `${pending} to decide`) : t("董事会", "Board")}</small>
    </button>
    {host && <button type="button" className="meeting-host" aria-current={current === host.session.key || undefined} onClick={() => open(host.session.key)}>
      <Avatar member={host} status={hostStatus} />
      <span className="room-node-text"><strong>{hostName}<em>{t("协调主持", "Host")}</em>
        <span className="meeting-state meeting-host-state" data-tone={hostTone}>{t(...activityLabel[hostLive])}</span></strong>
        <small>{t("只读：最近终端输出 · Room · Monitor · Todos（疑似密钥自动遮蔽）", "Read-only: recent terminal output · Room · Monitor · Todos (likely secrets masked)")}</small></span>
    </button>}
    <div className="meeting-leads" role="list" aria-label={t("各组负责人", "Group leads")}>
      {leads.map(lead => <div key={lead.group.id} role="listitem" className="meeting-lead" data-tone={leadTone(lead)}
        aria-current={!!lead.key && current === lead.key || undefined}>
        <button type="button" className="meeting-lead-open" disabled={!lead.key} onClick={() => lead.key && open(lead.key)}
          title={lead.key ? t("打开负责人会话", "Open the lead's session") : undefined}>
          <strong>{lead.name}</strong>
          <span className="meeting-state" data-tone={leadTone(lead)}>{t(...(lead.waiting ? ["待确认", "Needs input"] as [string, string] : shortState[lead.state.state]))}</span>
          <small>{placeOf(lead) || t("负责人", "Lead")}</small>
        </button>
        <span className="meeting-lead-foot"><small title={leadLine(lead)}>{leadLine(lead)}</small><LeadFix lead={lead} open={open} /></span>
      </div>)}
      {!leads.length && <p className="room-quiet meeting-empty">{room?.state === "open" ? t("正在读取各组负责人的状态…", "Reading each group's lead…")
        : t("开会后刷新各组负责人的状态，并静默恢复可恢复的会话。", "Starting the meeting refreshes each lead and quietly resumes what can be resumed.")}</p>}
    </div>
    <div className="room-canvas-tools">{toggle}</div>
  </div>;
}

const opKind: Record<CoordOp, { icon: LucideIcon; name: [string, string]; confirm: [string, string]; tone: string }> = {
  assign: { icon: Split, name: ["派任务", "Assign task"], confirm: ["确认派发", "Confirm and send"], tone: "accent" },
  "open-room": { icon: DoorOpen, name: ["开启 Room", "Open room"], confirm: ["确认开启 Room", "Confirm and open"], tone: "accent" },
  "propose-end": { icon: Unlink, name: ["高风险 · 解散 Tied 组", "High risk · Dissolve group"], confirm: ["确认解散", "Dissolve"], tone: "danger" },
  "propose-group": { icon: UserPlus, name: ["结构变更 · 新增 Tied 组", "Structure · New group"], confirm: ["确认创建", "Create group"], tone: "structure" },
};

/** A downward action as a decision card. Each card is confirmed on its own; dissolving or creating a group also needs a
 * tick that names the group, so it is never confirmed in passing. The card body itself is what the Mac executes. */
export function CoordCard({ action, card, group, roomId, call, readOnly, recipient, refreshing }: {
  action: CoordAction; card: RoomCard; group: string; roomId: string; call: RoomCall; readOnly?: boolean; recipient: string; refreshing?: boolean;
}) {
  const { references, compareImages, viewer } = useDecisionReferences(group, roomId, card);
  const states = useCoordinatorStates();
  const place = useContext(CoordPlace);
  const shown = useContext(MeetingLeads);
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState(false);
  const [sending, setBusy] = useState(false);
  const busy = sending || !!refreshing;
  const [error, setError] = useState("");
  const kind = opKind[action.op];
  const Icon = kind.icon;
  const target = card.title.includes(" · ") ? card.title.slice(card.title.indexOf(" · ") + 3) : action.params.name ?? "";
  const lead = shown.find(item => item.group.id === action.group)?.state ?? states[action.group];
  const risky = action.op === "propose-end" || action.op === "propose-group";
  const pending = card.state === "pending" && !readOnly;
  const answer = async (verdict: "accept" | "reject") => {
    if (!pending || busy) return;
    setBusy(true);
    setError("");
    try { await call(group, "room_answer", { roomId, ask: card.id, action: verdict, note }); }
    catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  };
  // The helper lists the affected sessions by id; say how many instead of showing raw ids.
  const [why, ...risk] = card.why.split("\n").map(line => {
    const ids = line.split(/,\s*/);
    return ids.every(id => /^(?:claude|codex|agy|antigravity)-[0-9a-f-]{8,}$/i.test(id)) ? t(`影响 ${ids.length} 个会话`, `${ids.length} session${ids.length === 1 ? "" : "s"} affected`) : line;
  });
  const title = action.op === "assign" ? action.params.title : action.op === "open-room" ? action.params.goal
    : action.op === "propose-end" ? t(`关闭 Room 并解散 ${target}`, `Close the room and dissolve ${target}`) : t(`新建 ${target}`, `Create ${target}`);
  const where = action.op === "assign" ? t(`确认后写入 ${target} 的 Room 任务`, `On confirm, becomes a task in ${target}'s room`)
    : action.op === "open-room" ? t("负责人离线时排队，恢复上线后执行", "Queued while the lead is offline; runs once it is back")
    : action.op === "propose-end" ? t("保留会话、文件和只读归档", "Sessions, files and a read-only archive are kept")
    : place ? t(`将在 ${place.at} 创建`, `Will be created on ${place.at}`) : t("在协调组所在的机器和目录创建会话", "Sessions start on the coordinator's machine and folder");
  return <article className="room-card meeting-card" data-state={card.state} data-kind="confirm" data-op={action.op} data-tone={kind.tone}>
    <header className="room-card-head">
      <span className="room-kind meeting-kind" data-tone={kind.tone}><Icon aria-hidden="true" />{t(...kind.name)}</span>
      {target && <span className="room-chip meeting-target">{target}{lead ? " · " + t(...shortState[lead.state]) : ""}</span>}
      <small>{t("协调组", "Coordinator")}{card.task && " · " + card.task}</small>
      {pending && card.canRequestReferences && <RequestReferences key={card.referenceVersion ?? 0} card={card} group={group} roomId={roomId}
        call={call} recipient={recipient} disabled={busy} />}
    </header>
    <strong className="room-card-title">{title}</strong>
    {action.op === "assign" && action.params.accept && <p className="meeting-accept"><b>{t("验收", "Acceptance")}</b> {action.params.accept}</p>}
    {action.op === "assign" && action.params.body && <p>{action.params.body}</p>}
    {action.op === "propose-group" && !!action.params.members?.length && <p className="meeting-accept"><b>{t("建议成员", "Members")}</b> {action.params.members.map(item => item.replace(":", " · ")).join(t("，", ", "))}</p>}
    {action.op === "propose-group" && place && <p className="meeting-accept meeting-place"><b>{t("创建位置", "Starts in")}</b> {[place.at, place.folder].filter(Boolean).join(" · ")}</p>}
    {why && !risky && <blockquote className="room-why"><small>{t("理由", "Why")}</small>{why}{risk.length ? "\n" + risk.join("\n") : ""}</blockquote>}
    {risky && <div className="meeting-risk" data-tone={kind.tone}><ShieldAlert aria-hidden="true" /><div>
      {why && <p>{why}</p>}{risk.filter(Boolean).map((line, index) => <p key={index}>{line}</p>)}</div></div>}
    {references()}{compareImages}{viewer}
    {pending ? <>
      {risky && <label className="room-option room-check meeting-tick"><input type="checkbox" checked={checked} disabled={busy} onChange={event => setChecked(event.target.checked)} />
        <span>{action.op === "propose-end" ? t(`我已核对状态，确认解散 ${target}`, `I checked its state; dissolve ${target}`)
          : t(`我已核对成员和额度，确认创建 ${target}`, `I checked the members and quota; create ${target}`)}</span></label>}
      <textarea className="room-note-input" rows={1} disabled={busy} value={note} aria-label={t("回复说明", "Reply")}
        placeholder={t("拒绝时写明原因", "Give a reason when rejecting")} onChange={event => setNote(event.target.value)} />
      <div className="co-row room-actions">
        <small className="meeting-where">{where}</small>
        <button type="button" className="room-secondary" disabled={busy || !note.trim()} onClick={() => void answer("reject")}><X />{t("拒绝", "Reject")}</button>
        <button type="button" className={risky && action.op === "propose-end" ? "room-primary meeting-danger" : "room-primary"} disabled={busy || (risky && !checked)}
          onClick={() => void answer("accept")}><Check />{t(...kind.confirm)}</button>
      </div>
    </> : <small className="room-resolved" data-state={card.state}>{t({ accepted: "已确认", rejected: "已拒绝", answered: "已回答", expired: "已过期", withdrawn: "已撤回", pending: "" }[card.state],
      { accepted: "Confirmed", rejected: "Rejected", answered: "Answered", expired: "Expired", withdrawn: "Withdrawn", pending: "" }[card.state])}
      {card.response && typeof card.response.note === "string" && card.response.note ? " · " + card.response.note : ""}</small>}
    {error && <p role="alert">{error}</p>}
  </article>;
}

const receiptName: Record<Receipt["status"], [string, string]> = {
  delivered: ["已送达", "Delivered"], queued: ["排队中", "Queued"], failed: ["失败", "Failed"], rejected: ["已拒绝", "Rejected"],
};

function instruction(action?: CoordAction) {
  if (!action) return "";
  const { title, accept, body, goal, name, members } = action.params;
  return [title ?? goal ?? name, accept && t("验收：", "Acceptance: ") + accept, body, members?.join(", ")].filter(Boolean).join("\n");
}

/** Under a meeting task: where its action went. Delivered work links to the task in the target group's room; a queued
 * action says it waits for the lead; a failed one can be retried once or copied for the user to send by hand. */
export function MeetingReceipt({ task, room, host, groups, call, openRoom }: {
  task: Pick<RoomTask, "id" | "title"> & { note?: string }; room: RoomSummary; host: string; groups: TiedGroup[]; call: RoomCall; openRoom?: (id: string, roomId?: string) => void;
}) {
  const receipt = taskReceipt(task.note);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  if (!receipt) return null;
  const action = room.asks.map(card => card.task === task.id ? coordAction(card) : undefined).find(Boolean);
  const target = groups.find(group => group.id === receipt.group);
  const name = target?.external?.name || target?.tags[0] || task.title.split(" · ").slice(1).join(" · ");
  const follow = () => {
    if (!receipt.roomId || !openRoom) return;
    if (receipt.task) targetCouncilTask({ group: receipt.group, roomId: receipt.roomId, task: receipt.task } as MeetingSource);
    openRoom(receipt.group, receipt.roomId);
  };
  const retry = async () => {
    setBusy(true);
    setError("");
    try { await call(host, "coord_retry", { id: receipt.id }); }
    catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(instruction(action) || task.title); setCopied(true); }
    catch { setError(t("无法写入剪贴板。", "Clipboard unavailable.")); }
  };
  const label = receipt.status === "delivered" && receipt.task ? t(`已送达（Room ${receipt.task}）`, `Delivered (room ${receipt.task})`)
    : receipt.status === "queued" ? t("排队中 · 负责人恢复后送达", "Queued · sent once the lead is back")
    : receipt.status === "failed" ? t("失败", "Failed") + (receipt.error ? " · " + receipt.error : "") : t(...receiptName[receipt.status]);
  return <div className="meeting-receipt" data-status={receipt.status}>
    <span className="meeting-receipt-label">{label}</span>
    {receipt.status === "delivered" && receipt.roomId && openRoom && <button type="button" className="room-ghost" onClick={follow}>
      <ExternalLink />{receipt.task ? t(`打开 ${name} 房间 ${receipt.task}`, `Open ${name} ${receipt.task}`) : t(`打开 ${name} 房间`, `Open ${name}'s room`)}</button>}
    {receipt.status === "failed" && <button type="button" className="room-ghost" disabled={busy} onClick={() => void retry()}><RotateCcw />{t("重试", "Retry")}</button>}
    {(receipt.status === "failed" || receipt.status === "queued") && <button type="button" className="room-ghost" onClick={() => void copy()}>
      <Copy />{copied ? t("已复制", "Copied") : t("复制指令", "Copy instruction")}</button>}
    {error && <small role="alert">{error}</small>}
  </div>;
}

const reference = /\[(?:来源|source)\s*[:：]\s*([^\]\n]{1,120})\]|\[redacted\]/gi;
export const readNotes = (room?: RoomSummary) => room?.notes.filter(note => /^coord (?:groups|show|tail)\b/.test(note.text)).length ?? 0;

/** A coordinator's message: source references become chips, masked secrets become marks, and a read bar on top says
 * what was read, what came from cache, how much was masked and that each read is logged. A source chip opens the
 * group's lead session or room. */
export function MeetingText({ text, by, leads, room, open, openRoom, notes }: {
  text: string; by: string; leads: Lead[]; room?: RoomSummary; open: (key: string) => void; openRoom?: (id: string, roomId?: string) => void; notes?: () => void;
}) {
  const [shown, setShown] = useState<string>();
  const parts: ReactNode[] = [];
  let masked = 0, cited = 0, last = 0;
  for (const match of text.matchAll(reference)) {
    parts.push(text.slice(last, match.index));
    if (match[1]) {
      const label = match[1].trim();
      const key = match.index + ":" + label;
      cited += 1;
      parts.push(<button key={key} type="button" className="meeting-source" aria-expanded={shown === key} onClick={() => setShown(shown === key ? undefined : key)}>
        {label}<ExternalLink aria-hidden="true" /></button>);
    } else {
      masked += 1;
      parts.push(<mark key={match.index} className="meeting-masked"><EyeOff aria-hidden="true" />{t("已遮蔽", "masked")}</mark>);
    }
    last = match.index + match[0].length;
  }
  parts.push(text.slice(last));
  if (!cited && !masked || by === "user") return <>{text}</>;
  const offline = leads.filter(lead => lead.state.state === "offline");
  const label = shown?.slice(shown.indexOf(":") + 1) ?? "";
  const lead = shown ? leads.find(item => label.toLowerCase().startsWith(item.name.toLowerCase())) : undefined;
  const reads = readNotes(room);
  return <>
    <span className="meeting-readbar"><ShieldCheck aria-hidden="true" />
      {[t("只读", "Read-only"), leads.length && t(`已读 ${leads.length - offline.length}/${leads.length} 组`, `${leads.length - offline.length}/${leads.length} groups read`),
        offline.length && t(`${offline.map(item => item.name).join("、")} 用缓存`, `${offline.map(item => item.name).join(", ")} from cache`),
        masked && t(`自动遮蔽 ${masked} 处疑似密钥`, `${masked} likely secret${masked === 1 ? "" : "s"} masked`)].filter(Boolean).join(" · ")}
      {" · "}{notes ? <button type="button" className="room-link" onClick={notes}>{t(`已留 ${reads} 条读取记录`, `${reads} reads logged`)}</button> : t("已留读取记录", "reads logged")}
    </span>
    <span className="meeting-text">{parts}</span>
    {shown && <span className="meeting-source-detail">
      <small>{label}{lead ? " · " + t(...shortState[lead.state.state]) + " · " + leadLine(lead) : ""}</small>
      {lead?.key && <button type="button" className="room-ghost" onClick={() => open(lead.key!)}><ExternalLink />{t("打开原会话", "Open session")}</button>}
      {lead && openRoom && <button type="button" className="room-ghost" onClick={() => openRoom(lead.group.id)}><DoorOpen />{t("打开该组 Room", "Open its room")}</button>}
      {!lead && <small>{t("该来源不在当前协调范围内。", "This source is outside the current scope.")}</small>}
    </span>}
  </>;
}
