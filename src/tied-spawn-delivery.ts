import type { Agent } from "./agents";
import { sessionKey, type Profile, type Session, type SessionListing } from "./machines";
import { invoke, macTerminal } from "./native";
import { guardedAgyPaste, readyRecipient, UncertainDraftError } from "./tied-delivery";
import { tiedExchange, type TiedMemberRequest } from "./tied-exchange";
import type { TiedGroup } from "./tied-sessions";
import { uiText as t } from "./ui-language";
import { gitTools, rememberSessionGit, sessionGit, slugName, type WorktreeRecord } from "./worktrees";

export type Member = Session & { machine: Profile; machineId: string };
export type SpawnEdits = { role: string; agent: Agent; worktree: "new" | "current"; name: string; text: string };
type Spawn = TiedMemberRequest & { kind: "spawn" };
type Controls = {
  adopt: (group: TiedGroup, created: Member, role: string, routeFrom?: string) => void;
  refresh: (sender: Member) => Promise<SessionListing>;
  stage: (key: string, text: string, verify: () => Promise<void>) => Promise<void>;
  allowed: (group: string, sender: string, recipient: string) => boolean;
};

export function spawnDelivery(role: string, sender: string, text: string) {
  const author = [role.split(/\s+/).filter(Boolean).join(" "), sender].filter(Boolean).join(" ");
  return `[Tied from ${author} · 任务，无需回复]\n${text}`;
}

function checkedDelivery(group: TiedGroup, sender: Member, text: string) {
  const role = group.members.find(item => item.key === sessionKey(sender))?.role;
  const body = spawnDelivery(role ?? "", sender.id, text);
  if (!text.trim() || Array.from(body).length > 2400 || /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/.test(body)) {
    throw Error(t("初始任务和来源行合计最多 2400 个字符，不能包含控制字符。", "Task and sender line must fit in 2400 characters without control characters."));
  }
  return body;
}

export async function deliverSpawn(group: TiedGroup, sender: Member, request: Spawn, edits: SpawnEdits,
  current: () => Controls, progress: (text: string) => void) {
  const { machine, machineId } = sender;
  const exchange = <T,>(operation: "request_claim" | "request_worktree" | "request_release" | "request_stage" | "request_finish", payload: object) =>
    tiedExchange<T>(machine, machineId, group.id, operation, { id: request.id, ...payload });
  const text = request.createdMember ? request.text : edits.text;
  const expected = checkedDelivery(group, sender, text);
  const route = group.routes ? sessionKey(sender) : undefined;
  const role = edits.role.trim();
  let id = request.memberMissing ? undefined : request.createdMember;
  if (request.receipt) throw new Error(t("请先检查目标终端。", "Check the target terminal first."));
  if (!id) {
    const spawn = { id: request.id, receipt: crypto.randomUUID() };
    const name = edits.worktree === "new" ? slugName(edits.name) || slugName(role) || "member" : null;
    const reservation = await exchange<{claimed: boolean; prepared?: WorktreeRecord}>("request_claim", {
      member: request.createdMember,
      receipt: spawn.receipt, sender: sender.id, agent: edits.agent === "antigravity" ? "agy" : edits.agent,
      worktree: edits.worktree, name, role, text,
    });
    if (reservation?.claimed !== true) throw Error(t("未能锁定成员请求，请刷新收件箱。", "Could not reserve this request. Refresh the inbox."));
    let cwd = sessionGit(sessionKey(sender))?.worktree?.path ?? sender.cwd;
    let worktree = reservation.prepared ?? request.prepared;
    if (name && !worktree) {
      progress(t("正在创建 worktree…", "Creating worktree…"));
      const created = await gitTools<WorktreeRecord>(machineId, "create", { cwd: cwd || "~", name, start: "HEAD" });
      worktree = { repo: created.repo, path: created.path, branch: created.branch, startRef: created.startRef, startCommit: created.startCommit };
      const saved = await exchange<{saved: boolean}>("request_worktree", {...spawn, prepared: worktree});
      if (saved?.saved !== true) throw Error(t("请检查已创建的 worktree。", "Check the created worktree."));
    }
    if (worktree) cwd = worktree.path;
    progress(t("正在启动会话…", "Starting session…"));
    const args = { agent: edits.agent, cwd, tied: { group: group.id, peerId: sender.id, role, joinExisting: true,
      routeFrom: route ? sender.id : undefined, spawn } };
    try {
      id = machine.syncMac ? await macTerminal<string>("createTied", args) :
        await invoke<string>("create_session", { machineId, ...args });
    } catch (error) {
      // Cancel only a still-unbound reservation. join consumes this token under the same
      // lock before starting any CLI. If it won, the next read returns the bound member.
      await exchange("request_release", spawn).catch(() => {});
      throw error;
    }
    if (!id) throw Error(t("未收到创建回执，请检查收件箱。", "Missing creation receipt. Check the inbox."));
    const created: Member = { id, title: null, createdAt: null, agent: edits.agent, cwd, attached: false, exited: false, machine, machineId };
    if (worktree) rememberSessionGit(sessionKey(created), { worktree, startHead: worktree.startCommit, repo: worktree.repo });
    current().adopt(group, created, role, route);
  }

  const key = sessionKey({machineId, id});
  const paired = Boolean(machine.syncMac);
  progress(t("正在检查新成员的 CLI…", "Checking the new member’s CLI…"));
  const deadline = performance.now() + 10000;
  let live: Session;
  for (;;) {
    const listing = await current().refresh(sender);
    const found = listing.sessions.find(item => item.id === id);
    if (found?.exited || (found && found.agent !== edits.agent)) throw Error(t("请先恢复原成员的会话。", "Resume the original member’s session first."));
    if (found && (found.activity === "waiting" || found.activity === "idle" || found.activity === "background" || guardedAgyPaste(found, paired, listing))) {
      // Antigravity often reports running at rest. The native guarded paste checks its actual composer.
      live = readyRecipient(found, paired, listing);
      break;
    }
    if (performance.now() >= deadline) throw Error(t("目标 CLI 暂未就绪，初始任务已保留。", "CLI not ready. The initial task is saved."));
    await new Promise(resolve => window.setTimeout(resolve, 500));
  }
  // A window that lost the create reply may not have registered this already-bound member.
  if (request.createdMember === id) {
    const worktree = request.prepared;
    if (worktree) rememberSessionGit(key, { worktree, startHead: worktree.startCommit, repo: worktree.repo });
    current().adopt(group, { ...live, machine, machineId }, role, route);
  }
  const allowed = () => current().allowed(group.id, sessionKey(sender), key);
  if (!allowed()) throw Error(t("目标成员或路线已变化，请刷新收件箱。", "The member or route changed. Refresh the inbox."));
  const token = {member: id, receipt: crypto.randomUUID()};
  const approved = await exchange<{delivery: string; receipt: string}>("request_stage", { ...token, text });
  try {
    if (approved?.receipt !== token.receipt || approved.delivery !== expected) throw Error(t("初始任务已变化，请重新核对。", "Review the changed initial task."));
    await current().stage(key, expected, async () => {
      readyRecipient(live, paired, await current().refresh(sender));
      if (!allowed()) throw Error(t("目标已变更，未填入。", "The target changed. Draft not filled."));
    });
  } catch (error) {
    if (!(error instanceof UncertainDraftError)) await exchange("request_release", token);
    throw error;
  }
  try {
    await exchange("request_finish", token);
  } catch {
    throw Error(t("已填入，收件箱未确认清理。请检查终端，勿重复填入。", "Filled, but inbox cleanup was not confirmed. Check the terminal before continuing."));
  }
}
