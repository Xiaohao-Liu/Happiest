import type { TiedMemberRequest, TiedMessage } from "./tied-exchange";
import type { TiedGroup } from "./tied-sessions";

/** One item awaiting approval in any Tied group: a routed message or a member (spawn/retire) request. */
export type TiedQueueItem = { group: TiedGroup; id: string; createdAt: number; staged: boolean };

/**
 * Every pending Tied approval across groups, unstaged first, then oldest first.
 * Messages already staged into a terminal (they carry a receipt) sort last; member requests are never staged.
 */
export function tiedApprovalQueue(groups: TiedGroup[], messages: (group: TiedGroup) => TiedMessage[],
  memberRequests: (group: TiedGroup) => TiedMemberRequest[]): TiedQueueItem[] {
  return groups.flatMap((group) => [
    ...messages(group).map((message) => ({ group, id: message.id, createdAt: message.createdAt, staged: Boolean(message.receipt) })),
    ...memberRequests(group).map((request) => ({ group, id: request.id, createdAt: request.createdAt, staged: false })),
  ]).sort((left, right) => Number(left.staged) - Number(right.staged) || left.createdAt - right.createdAt || left.id.localeCompare(right.id));
}

/** Groups other than the open one with unstaged approvals, in queue order, with their counts. */
export function otherTiedQueues(queue: TiedQueueItem[], openId: string | null) {
  const counts = new Map<TiedGroup, number>();
  for (const { group, staged } of queue) {
    if (!staged && group.id !== openId) counts.set(group, (counts.get(group) ?? 0) + 1);
  }
  return [...counts].map(([group, count]) => ({ group, count }));
}
