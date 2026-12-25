import type { TerminalPane } from "./terminal-deck";
import { sessionKey } from "./machines";
import { invoke } from "./native";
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

// One manual action, one receipt. Only false guarantees nothing was written.
// Never replay a lost reply or retry on a replacement terminal.
async function guardedPaste<T>(automatic: boolean, validate: () => Promise<T>, paste: () => Promise<boolean>,
  deadline = performance.now() + 3500) {
  for (const delay of automatic ? [0] : [0, 180, 360, 720, 1000]) {
    if (delay) {
      if (performance.now() + delay > deadline) break;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
    const session = await validate();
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

export function stageApproval({ automatic, expected, paired, refresh, current, paste }: Approval) {
  return guardedPaste(automatic, async () => {
    const session = readyRecipient(expected, paired, await refresh());
    if (!current() || (automatic && session.activity !== "idle")) {
      throw new Error(t("目标终端已变化，请重新检查。", "The target terminal changed. Please check it again."));
    }
    return session;
  }, paste);
}

export class UncertainDelivery extends Error {}

type Attachment = { id: string; ready: boolean; readOnly: boolean };

export async function stageAttachedDraft(find: () => Attachment | null | undefined, sessionId: string, text: string, composer?: {submit: boolean; createdAt: number | null}) {
  const deadline = performance.now() + 3500;
  const initial = find()?.id;
  while (!find()?.ready && performance.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
  const attachmentId = initial ?? find()?.id;
  if (!attachmentId) throw new Error(t("目标终端尚未连接。", "The target terminal is not connected yet."));
  const result = await guardedPaste(false, async () => {
    const current = find();
    if (current?.id !== attachmentId || !current.ready) {
      throw new Error(t("目标终端已变化或未连接，请重新检查。", "The target terminal changed or disconnected. Check it before retrying."));
    }
    if (current.readOnly) throw new Error(t("目标终端为只读。", "The target terminal is read-only."));
    return current;
  }, () => invoke<boolean>("terminal_stage_tied", { attachmentId, sessionId, text, ...(composer == null ? {} : { composer }) }), deadline);
  if (result.status === "uncertain") {
    throw new UncertainDelivery(t("未收到明确的填入回执，请先检查目标 CLI，避免重复提交。",
      "Delivery is uncertain. Check the target CLI before retrying to avoid duplicates."));
  }
  if (result.status === "blocked") {
    throw new Error(t("请退出历史滚动或确认菜单，保留好草稿，等 CLI 回到空输入框后重试。",
      "Exit scrollback or confirmation menus, save any draft and retry at an empty CLI prompt."));
  }
  return attachmentId;
}

export async function stageComposer<S extends Session & { machineId: string }, M>(
  pane: TerminalPane<S, M>, session: S, text: string, submit: boolean,
  current: () => boolean, focus: () => void,
) {
  const id = pane.active.current?.id;
  const find = () => {
    const active = pane.active.current;
    const selected = pane.state.current.selected;
    return current() && !pane.browsing.current && active?.id === id && active?.sessionKey === sessionKey(session)
      && selected && sessionKey(selected) === sessionKey(session) && selected.createdAt === session.createdAt ? active : null;
  };
  if (!find()?.ready) throw Error(t("终端尚未就绪。", "Terminal not ready."));
  await pane.inputWait.current;
  if (!find()) throw Error(t("目标终端已变化。", "Target terminal changed."));
  await stageAttachedDraft(find, session.id, text, { submit, createdAt: session.createdAt });
  if (!submit && find()) focus();
}
