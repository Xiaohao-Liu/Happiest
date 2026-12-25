import type { Session, SessionListing } from "./machines";
import { uiText as t } from "./ui-language";

export function guardedAgyPaste(target: Session, paired: boolean, listing: SessionListing) {
  return target.agent === "antigravity" && (!paired || listing.guardedTiedPaste === true);
}

export function readyRecipient(target: Session, paired: boolean, listing: SessionListing) {
  const live = listing.sessions.find(({ id }) => id === target.id);
  const idle = live?.activitySource === "cli" && (live.activity === "idle" || live.activity === "background");
  if (!live || live.exited || live.activity === "waiting" || (!idle && !guardedAgyPaste(target, paired, listing))) {
    throw new Error(t("目标 CLI 还不能接收新指令，任务仍在队列中。", "The target CLI cannot accept a new prompt yet. The task remains in the queue."));
  }
  if (target.createdAt != null && live.createdAt !== target.createdAt) {
    throw new Error(t("目标会话已变化，请重新检查。", "The target session changed. Please check it again."));
  }
  return live;
}

type Approval = {
  automatic: boolean;
  expected: Session;
  paired: boolean;
  refresh: () => Promise<SessionListing>;
  current: () => boolean;
  paste: () => Promise<boolean>;
};

// The caller holds a single inbox receipt throughout. Only an explicit false
// guarantees the terminal did not receive anything. Never replay a lost reply.
export async function stageApproval({ automatic, expected, paired, refresh, current, paste }: Approval) {
  const deadline = performance.now() + 3500;
  for (const delay of automatic ? [0] : [0, 180, 360, 720, 1000]) {
    if (delay) {
      if (performance.now() + delay > deadline) break;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
    const session = readyRecipient(expected, paired, await refresh());
    if (!current() || (automatic && session.activity !== "idle")) {
      throw new Error(t("目标终端已变化，请重新检查。", "The target terminal changed. Please check it again."));
    }
    if (delay && performance.now() > deadline) break;
    try {
      const result = await paste();
      if (result === true) return { status: "filled", session } as const;
      if (result === false) continue;
    } catch { /* The terminal may already have the draft. */ }
    return { status: "uncertain" } as const;
  }
  return { status: "blocked" } as const;
}
