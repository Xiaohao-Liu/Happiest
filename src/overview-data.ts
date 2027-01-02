import { memberView, type TiedBoardSession } from "./tied-board";
import type { Agent } from "./agents";
import type { TiedInbox } from "./tied-exchange";
import type { TiedGroup } from "./tied-sessions";
import type { TiedQueueItem } from "./tied-queue";
import type { Space } from "./spaces";
import { uiText as t } from "./ui-language";
import { waitingLabel, type WaitingReason } from "./waiting-label";

export type OverviewSession = TiedBoardSession & {
  key: string; cwd?: string; overleaf?: string; agentSessionId?: string; directory?: string; machineId?: string; paired?: boolean; createdAt?: number | null; completionToken?: string; space: string; machine: string; agent: Agent; approval?: string; waitingReason?: WaitingReason;
};
export type OverviewSource = {
  saveCouncil?: (group: TiedGroup) => void;
  roomReads?: ReadonlyMap<string, import("./rooms-data").ReadState>; assignments?: Record<string, { space: string }>;
  spaces: Space[]; sessions: () => OverviewSession[]; ties: TiedGroup[];
  inboxes: Record<string, TiedInbox>; queue: TiedQueueItem[];
};

// "first" is stable across monitor updates and changes for a later recurrence.
export function taskKey(group: string, card: { id: string; member: string; first: number }) {
  return JSON.stringify([group, card.member, card.id, card.first]);
}

export function collectOverview(source: OverviewSource, now: number, ignored: ReadonlySet<string> = new Set()) {
  const sessions = source.sessions();
  const byKey = new Map(sessions.map(s => [s.key, s]));
  const spaceNames = new Map(source.spaces.map(space => [space.id, space.name]));
  const groupOf = new Map(source.ties.flatMap(group => group.members.map(({ key }) => [key, group] as const)));
  const members = sessions.map(session => {
    const group = groupOf.get(session.key);
    const inbox = group && source.inboxes[group.id];
    const board = inbox?.monitor?.enabled ? inbox.board : undefined;
    const view = memberView({ session, board, monitor: !!board, now });
    const blocker = board?.alerts.find(a => a.member === session.id && a.kind === "blocker" && a.confirmed);
    const question = board?.members.find(m => m.id === session.id)?.question;
    const issue = session.approval ? t("Overleaf 审批", "Overleaf review") : session.offline || session.exited ? ""
      : view.state === "approval" ? t("待批准", "Approval") : view.state === "decision" ? t("待决定", "Decision")
      : view.state === "waiting" ? waitingLabel(session.waitingReason)
      : blocker ? t("阻塞", "Blocked") : "";
    const detail = session.approval || (view.state === "decision" || view.state === "waiting" ? question : "")
      || (issue && blocker?.text) || view.action || session.instruction || "";
    const running = view.state === "running" || view.state === "background";
    return { ...view, done: view.done.filter(card => card.last <= now), session, group, detail, issue, running, spaceName: spaceNames.get(session.space) };
  });
  const entries = new Map(members.map(m => [m.session.key, m]));
  const approvals = new Map<string, number>();
  for (const { group, staged } of source.queue) {
    if (!staged) approvals.set(group.id, (approvals.get(group.id) ?? 0) + 1);
  }
  const groups = source.ties.map(group => {
    const inbox = source.inboxes[group.id];
    const board = inbox?.monitor?.enabled ? inbox.board : undefined;
    const list = group.members.flatMap(({ key }) => entries.get(key) ?? []);
    const space = list[0]?.session.space;
    const name = group.external?.name || group.tags[0] || byKey.get(group.members[0]!.key)?.title || group.members.map(m => m.role).filter(Boolean).join(" · ") || "Tied";
    const line = board?.mainline.line || board?.mainline.summary || inbox?.monitor?.goal || group.external?.description
      || list.find(m => m.running && m.detail)?.detail || list.find(m => m.issue && m.detail)?.detail;
    const pending = approvals.get(group.id) ?? 0;
    const issues = list.filter(m => m.issue);
    const running = list.filter(m => m.running);
    const todo: typeof list[number]["todo"] = [], hidden: typeof todo = [];
    for (const member of list) {
      for (const card of member.todo) {
        if (ignored.size && ignored.has(taskKey(group.id, card))) hidden.push(card);
        else todo.push(card);
      }
    }
    const done = list.flatMap(m => m.done);
    return { id: group.id, group, board, name, space, spaceName: spaceNames.get(space ?? ""), line, pending,
      issues, running, todo, hidden, done, members: list, monitor: inbox?.monitor, connected: !!inbox };
  }).sort((a, b) => Number(!!(b.pending || b.issues.length)) - Number(!!(a.pending || a.issues.length))
    || Number(b.group.pinned) - Number(a.group.pinned) || b.running.length - a.running.length
    || (b.board?.updatedAt ?? 0) - (a.board?.updatedAt ?? 0));
  return { groups, members };
}

export type OverviewGroup = ReturnType<typeof collectOverview>["groups"][number];
export type OverviewMember = ReturnType<typeof collectOverview>["members"][number];

export function instructionLine(text: string) {
  return Array.from(text.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]+/g, " ")).slice(0, 280).join("");
}

export function planInstruction(title: string, text: string) {
  const prompt = t("请在今天的计划中安排", "Add to today's schedule");
  return instructionLine([prompt, title, text].filter(Boolean).join(" · ")).trim();
}

// Rolling one-hour buckets, oldest first. Use elapsed time even across DST changes.
export function completionHours(now: number, dates: number[]) {
  const counts = Array<number>(24).fill(0);
  for (const date of dates) {
    const age = now - date;
    if (age >= 0 && age <= 86400) counts[Math.min(23, Math.floor((86400 - age) / 3600))]++;
  }
  return counts;
}

export function projectTime(projects: OverviewGroup[]) {
  const ranked = projects.map(p => ({ id: p.id, name: p.name,
    seconds: p.members.reduce((sum, m) => sum + Math.max(0, m.today), 0) }))
    .filter(p => p.seconds > 0).sort((a, b) => b.seconds - a.seconds);
  const parts = ranked.length > 4 ? [...ranked.slice(0, 3), { id: "", name: t("其他项目", "Other"),
    seconds: ranked.slice(3).reduce((sum, p) => sum + p.seconds, 0) }] : ranked;
  return { parts, total: parts.reduce((sum, p) => sum + p.seconds, 0) };
}

export function briefRows(projects: OverviewGroup[]) {
  const short = (value: string | undefined, limit: number) => Array.from(instructionLine(value || "")).slice(0, limit).join("");
  // Ignore reorderings caused by polling timestamps when comparing summaries.
  return projects.filter(p => p.board && !p.board.monitor.lastError).slice(0, 24)
    .sort((a, b) => a.id.localeCompare(b.id)).map(p => ({
    name: short(p.name, 80), progress: short(p.board?.mainline.line || p.board?.mainline.summary, 200),
    decision: short(p.board?.members.find(m => m.question && p.issues.some(i => i.session.id === m.id))?.question, 140),
    requests: p.issues.length + p.pending, running: p.running.length, open: p.todo.length, completed: p.done.length,
  }));
}
