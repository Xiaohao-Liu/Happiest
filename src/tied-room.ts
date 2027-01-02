// Tied Room data as the group's machine helper (room.py) reports it, and the pure parts of the Mac scheduler.
import type { Agent } from "./agents";
export type RoomStatus = "todo" | "in_progress" | "in_review" | "blocked" | "done" | "cancelled";
export type RoomCardKind = "confirm" | "choose" | "questions" | "checklist" | "verdicts" | "compare";
export type RoomCardState = "pending" | "accepted" | "rejected" | "answered" | "expired" | "withdrawn";
export type RoomTask = {
  id: string; title: string; accept: string; parent: string | null; assignee: string | null; createdBy: string; status: RoomStatus;
  blockedBy: string[]; reviewBy: string | null; checkout: { member: string; at: number } | null; artifacts: string[]; note: string;
  gate: boolean; createdAt: number; updatedAt: number; body?: string;
};
export type RoomReference = { path: string; label?: string; item?: number } | { label: string; text: string };
export type RoomCard = {
  id: string; task: string | null; kind: RoomCardKind; title: string; body: string; why: string; recommend: number | null;
  options: string[]; questions: string[]; items: string[]; file: { path: string; sha256: string } | null;
  compare: { left: string; right: string } | null; then: "wake" | "wake-on-accept" | "none"; createdBy: string;
  source: "agent" | "monitor" | "watchdog" | "room"; gate: string | null; pair: string | null; state: RoomCardState;
  response: Record<string, unknown> | null; createdAt: number; resolvedAt: number | null;
  references?: RoomReference[];
  canRequestReferences?: boolean;
  referenceRequest?: { id: string; text: string };
  referenceVersion?: number;
  recentReferences?: number;
  /** Text was shortened to fit a large room's summary; the full card comes from room_view. */
  short?: boolean;
};
export type RoomActivity = { attachments?: string[]; t: number; by: string; kind: string; text: string; task?: string; ask?: string; to?: string; member?: string };
export type RoomMember = { queued: number; waking: boolean; staged: boolean; awaiting: boolean; flag: "stalled" | "uncertain" | "filled" | "attached" | "quota" | "readonly" | "busy" | null; task: string | null; lastWakeAt: number | null };
export type RoomNeed = { kind: "stalled" | "uncertain" | "member"; member: string } | { kind: "budget" } | { kind: "quiet"; at: number };
export type RoomBudget = { wakes: number | null; hours: number | null; warn: number; quotaFloor: number };
export type RoomDelivery = string | { title: string; status: "pending" | "in_progress" | "done" | "cancelled"; order: number; due?: string };
export type RoomHistory = {
  id: string; state: "closed"; goal: string; lead: string | null; openedAt: number; closedAt: number;
  taskCount?: number; doneCount?: number; blockedCount?: number; blocker?: string;
};
export type RoomSummary = {
  version: 1; id: string; state: "open" | "paused" | "closed"; goal: string; deliverables: RoomDelivery[]; charter: string[]; budget: RoomBudget;
  lead: string | null; pingPong: number; template: string | null; pauseReason: string | null; openedAt: number; closedAt: number | null;
  usage: { wakes: number; openSeconds: number; ratio: number }; warn: boolean; tasks: RoomTask[]; asks: RoomCard[];
  activity: RoomActivity[]; notes: { attachments?: string[]; t: number; by: string; text: string; artifact: string | null }[];
  members: Record<string, RoomMember>; pairs: { key: string; count: number; paused: boolean; ask: string | null }[];
  watchdog: { status?: string; at?: number; actions?: { task?: string; verdict: string; comment?: string }[]; error?: string }; needs: RoomNeed[];
  /** Pending cards held back to keep the summary small; they appear as earlier ones are settled. */
  hiddenAsks?: number;
  taskCount?: number; doneCount?: number; blockedCount?: number; blocker?: string; history?: RoomHistory[];
  notesBefore?: number;
};
/** A Tied group as the Room panel sees it: members with their sessions, and routes keyed by session key. */
export type RoomGroup = {
  id: string; name: string; line?: string; routes?: { from: string; to: string }[];
  members: { role: string; session: { id: string; key: string; title: string; agent: Agent; activity?: string; exited?: boolean } }[];
};
export type RoomOperation = "room_open" | "room_state" | "room_settings" | "room_user" | "room_answer" | "room_view" | "room_import"
  | "room_queue" | "room_wake_begin" | "room_wake_finish" | "room_wake_release" | "coord_retry" | "coord_archive_view";
export type RoomCall = <T = { room?: RoomSummary | null }>(group: string, operation: RoomOperation, payload: object) => Promise<T>;
export type WakeOutcome = "submitted" | "filled" | "attached" | "readonly" | "busy";

export const roomColumns: RoomStatus[] = ["todo", "in_progress", "in_review", "blocked", "done"];
export const roomStatusName: Record<RoomStatus, [string, string]> = {
  todo: ["待办", "To do"], in_progress: ["进行中", "In progress"], in_review: ["待审", "In review"],
  blocked: ["阻塞", "Blocked"], done: ["完成", "Done"], cancelled: ["已取消", "Cancelled"],
};
export const defaultCharter = ["改变目标、范围或交付物", "在几个明显不同的方向里选择", "push、发布、投稿、删除数据或对外发消息",
  "大量占用 GPU 或额度", "超出房间预算", "新增或移除成员（沿用新成员请求）"];

export function validRoom(value: unknown): RoomSummary | undefined {
  const room = value as RoomSummary | null | undefined;
  return room && room.version === 1 && Array.isArray(room.tasks) && Array.isArray(room.asks) && room.members ? room : undefined;
}

export const pendingCards = (room?: RoomSummary) => room?.asks.filter((card) => card.state === "pending") ?? [];

/** Who a scheduler tick should try to wake, in a stable order. Members already staged by another window wait. */
export function wakeCandidates(queue: Record<string, { waking: boolean; staged: boolean }>, sessions: Map<string, { agent?: string; activity?: string; exited?: boolean }>,
  backoff: Map<string, number>, now: number) {
  return Object.entries(queue).filter(([member, item]) => {
    if (!item.waking || item.staged || (backoff.get(member) ?? 0) > now) return false;
    const session = sessions.get(member);
    // AGY can report running at rest. Its native composer guard decides whether a write is safe;
    // other known running sessions are skipped without probing. Exited sessions never receive input.
    return !session || (!session.exited && (session.agent === "agy" || (session.activity !== "running" && session.activity !== "waiting")));
  }).map(([member]) => member).sort();
}

/** After a refused wake, wait before trying the same member again. Explicit refusals retry sooner than unknown failures. */
export function wakeBackoff(outcome: WakeOutcome | "error" | "quota", attempts: number) {
  const base = outcome === "busy" ? 5_000 : outcome === "attached" ? 15_000 : outcome === "readonly" ? 60_000 : outcome === "quota" ? 300_000 : 30_000;
  return Math.min(base * 2 ** Math.min(attempts, 4), 600_000);
}

/** A member's 5-hour quota below the room's floor pauses its wakes. */
export function belowQuotaFloor(usedPercent: number | undefined, floor: number) {
  return usedPercent !== undefined && Number.isFinite(usedPercent) && floor > 0 && 100 - usedPercent < floor;
}

/** Workflow steps become room tasks: assignee, order as blockers, acceptance from the step. Payload for room_open. */
export function workflowTasks(steps: { member: string; text: string; gate?: boolean }[], sequence: boolean) {
  return steps.map((step, index) => ({ title: step.text.split("\n")[0]!.slice(0, 80) || "步骤 " + (index + 1), to: step.member,
    accept: step.gate ? "需要用户验收：" + step.text.slice(0, 700) : step.text.slice(0, 800), body: step.text.slice(0, 2400),
    after: sequence && index ? [index - 1] : [], gate: !!step.gate }));
}

/** The task tree from the goal down, depth-first, for the board's tree view. */
export function taskTree<T extends Pick<RoomTask, "id" | "parent">>(tasks: T[]) {
  const children = new Map<string | null, T[]>();
  for (const task of tasks) children.set(task.parent, [...children.get(task.parent) ?? [], task]);
  const rows: { task: T; depth: number }[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const task of children.get(parent) ?? []) {
      if (seen.has(task.id)) continue;
      seen.add(task.id);
      rows.push({ task, depth });
      walk(task.id, depth + 1);
    }
  };
  walk(null, 0);
  for (const task of tasks) if (!seen.has(task.id)) rows.push({ task, depth: 0 });
  return rows;
}

/** Route lines that carried traffic recently light up in the small route graph. */
export function activeRoutes(activity: RoomActivity[], now: number, window = 120) {
  const active = new Set<string>();
  for (const row of activity) {
    if (now - row.t > window) continue;
    const target = row.to ?? row.member;
    if ((row.kind === "message" || row.kind === "task") && target && target !== row.by) active.add(row.by + ">" + target);
  }
  return active;
}

/** Phone notification feed: pending cards with the project name. */
export function phoneAsks(rooms: { group: string; project: string; room?: RoomSummary }[]) {
  return rooms.flatMap(({ group, project, room }) => room?.state === "closed" ? [] : pendingCards(room)
    .map((card) => ({ group, id: card.id, title: card.title.slice(0, 200), project: project.slice(0, 80), kind: card.kind }))).slice(0, 40);
}
