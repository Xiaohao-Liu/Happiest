import { invoke } from "@tauri-apps/api/core";
import { GitBranch, UserMinus, UserPlus } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { AgentLogo } from "./agent-logo";
import { agentNames, agents as agentChoices, type Agent } from "./agents";
import type { SessionListing } from "./machines";
import { tiedExchange, type TiedInbox, type TiedMemberRequest } from "./tied-exchange";
import type { TiedGroup } from "./tied-sessions";
import { uiText } from "./ui-language";
import "./tied-spawn.css";
import { slugName } from "./worktrees";
import { deliverSpawn, type Member, type SpawnEdits } from "./tied-spawn-delivery";

/** Members a group may have when an agent asks for more; the Tied board shows up to eight. */
export const spawnMemberLimit = 8;
const agentOf = (value: "claude" | "codex" | "agy"): Agent => value === "agy" ? "antigravity" : value;
const describe = (error: unknown) => error instanceof Error ? error.message : String(error);
const key = (machineId: string, id: string) => JSON.stringify([machineId, id]);

/** Why an approval cannot go ahead; undefined when it can. */
export function spawnBlocker(group: TiedGroup, edits: SpawnEdits, available: Partial<Record<Agent, boolean>> | undefined) {
  if (group.members.length >= spawnMemberLimit) return uiText(`组内已有 ${spawnMemberLimit} 个成员。`, `The group already has ${spawnMemberLimit} members.`);
  if (!edits.role.trim()) return uiText("请填写角色。", "Enter a role.");
  if (!edits.text.trim()) return uiText("请填写初始任务。", "Enter the initial task.");
  if (available && available[edits.agent] === false) return uiText("这台机器没有安装所选 Agent。", "The selected agent is not installed on this machine.");
  if (edits.worktree === "new" && edits.name && !slugName(edits.name)) return uiText("worktree 名称无效。", "Invalid worktree name.");
}

export function useTiedMemberRequests({ member, inbox, adopt, stage, allowed, endMember, refresh, reload, reveal, agents, onPolicySaved }: {
  /** Sessions of the group by session ID. */
  member: (group: TiedGroup, id: string) => Member | undefined;
  inbox: (group: TiedGroup) => TiedInbox | undefined;
  onPolicySaved: (groupId: string, spawners: string[]) => void;
  adopt: (group: TiedGroup, created: Member, role: string, routeFrom?: string) => void;
  stage: (key: string, text: string, verify: () => Promise<void>) => Promise<void>;
  allowed: (group: string, sender: string, recipient: string) => boolean;
  reload: () => Promise<number>;
  reveal: (group: string) => void;
  endMember: (session: Member) => void;
  refresh: (session: Member) => Promise<SessionListing>;
  agents: (machineId: string) => Partial<Record<Agent, boolean>> | undefined;
}) {
  // Approvals outlive the render that started them; later steps use the latest callbacks, which know the new session.
  const latest = useRef({ stage, refresh, adopt, allowed, reload, reveal, onPolicySaved });
  latest.current = { stage, refresh, adopt, allowed, reload, reveal, onPolicySaved };
  const locking = useRef(false);
  const [handled, setHandled] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [stageText, setStageText] = useState<Record<string, string>>({});
  const [pendingPolicy, setPendingPolicy] = useState<Record<string, { enabled: boolean }>>({});
  const [policyErrors, setPolicyErrors] = useState<Record<string, string>>({});
  const policyWrites = useRef(new Map<string, Promise<void>>());

  const requests = (group: TiedGroup) => (inbox(group)?.memberRequests ?? []).filter((item) => !handled.has(item.id));
  const anchor = (group: TiedGroup, request: TiedMemberRequest) => member(group, request.sender);

  async function run(group: TiedGroup, request: TiedMemberRequest, work: (sender: Member) => Promise<void>) {
    const sender = anchor(group, request);
    if (!sender || locking.current) return;
    locking.current = true;
    setBusy(request.id);
    setErrors((current) => ({ ...current, [request.id]: "" }));
    try {
      await work(sender);
      setHandled((current) => new Set(current).add(request.id));
    } catch (error) {
      setErrors((current) => ({ ...current, [request.id]: describe(error) }));
    } finally {
      if (request.kind === "spawn") await latest.current.reload().catch(() => {});
      locking.current = false;
      setBusy(undefined);
      setStageText((current) => ({ ...current, [request.id]: "" }));
    }
  }

  async function approveSpawn(group: TiedGroup, request: TiedMemberRequest & { kind: "spawn" }, edits: SpawnEdits) {
    await run(group, request, async (sender) => {
      if (!request.createdMember || request.memberMissing) {
        const blocked = spawnBlocker(group, edits, agents(sender.machineId));
        if (blocked) throw new Error(blocked);
      }
      const progress = (text: string) => setStageText((current) => ({ ...current, [request.id]: text }));
      await deliverSpawn(group, sender, request, edits, () => latest.current, progress);
      latest.current.reveal(group.id);
    });
  }

  async function approveRetire(group: TiedGroup, request: TiedMemberRequest & { kind: "retire" }) {
    await run(group, request, async (sender) => {
      const target = member(group, request.member);
      if (!target) throw new Error(uiText("该成员已不在组内。", "The member is no longer in the group."));
      await tiedExchange(sender.machine, sender.machineId, group.id, "request_finish", { id: request.id });
      endMember(target);
    });
  }

  async function reject(group: TiedGroup, request: TiedMemberRequest) {
    await run(group, request, (sender) => tiedExchange(sender.machine, sender.machineId, group.id, "request_reject", {
      id: request.id, ...(request.kind === "spawn" && { member: request.createdMember, receipt: request.receipt }),
    }).then(() => undefined));
  }

  async function setPolicy(group: TiedGroup, session: Member, enabled: boolean) {
    const field = group.id + ":" + session.id;
    const intent = { enabled };
    setPendingPolicy((current) => ({ ...current, [field]: intent }));
    setPolicyErrors((current) => ({ ...current, [group.id]: "" }));
    const previous = policyWrites.current.get(group.id) ?? Promise.resolve();
    const write = previous.catch(() => {}).then(async () => {
      const response = await tiedExchange<{ spawnPolicy: string[] }>(
        session.machine, session.machineId, group.id, "spawn_policy", { member: session.id, enabled });
      if (!Array.isArray(response?.spawnPolicy)) throw new Error(uiText("未收到保存确认。", "The machine did not confirm the change."));
      latest.current.onPolicySaved(group.id, response.spawnPolicy);
    });
    policyWrites.current.set(group.id, write);
    try { await write; }
    catch (error) {
      setPolicyErrors((current) => ({ ...current, [group.id]: uiText("权限保存失败。", "Could not save permission.") + " " + describe(error) }));
    } finally {
      if (policyWrites.current.get(group.id) === write) policyWrites.current.delete(group.id);
      setPendingPolicy((current) => {
        if (current[field] !== intent) return current;
        const { [field]: _, ...rest } = current;
        return rest;
      });
    }
  }

  function sections(group: TiedGroup) {
    const list = requests(group);
    const title = (id: string) => {
      const session = member(group, id);
      const role = group.members.find((item) => session && item.key === key(session.machineId, session.id))?.role.trim();
      return role || session?.title || id.slice(0, 14);
    };
    const inboxSection: ReactNode = list.length > 0 && <section aria-label={uiText("成员请求", "Member requests")}>
      <h3>{uiText("成员请求", "Member requests")}</h3>
      {list.map((request) => request.kind === "spawn"
        ? <SpawnCard key={request.id + (request.createdMember ?? "")} request={request} from={title(request.sender)} busy={busy === request.id} disabled={Boolean(busy)}
          error={errors[request.id]} progress={stageText[request.id]} full={group.members.length >= spawnMemberLimit} directed={group.routes !== undefined}
          approve={(edits) => void approveSpawn(group, request, edits)} reject={() => void reject(group, request)} />
        : <article tabIndex={-1} data-menu-request={request.id} className="tied-inbox-row tied-member-request" key={request.id}>
          <p className="tied-route-label"><UserMinus aria-hidden="true" />{uiText("结束成员请求", "Request to end a member")} · {title(request.sender)} → {title(request.member)}</p>
          <p className="tied-message-preview">{request.text}</p>
          {errors[request.id] && <p className="form-error" role="alert">{errors[request.id]}</p>}
          <div className="tied-message-actions">
            <button type="button" className="compact" disabled={Boolean(busy)} onClick={() => void reject(group, request)}>{uiText("拒绝", "Reject")}</button>
            <button type="button" className="primary compact" disabled={Boolean(busy)} onClick={() => void approveRetire(group, request)}>
              {uiText("批准并结束…", "Approve and end…")}</button>
          </div>
        </article>)}
    </section>;
    const policy = inbox(group)?.spawnPolicy ?? [];
    const policySection: ReactNode = inbox(group) && <section className="tied-spawn-policy" aria-label={uiText("允许成员请求新成员", "Members who may request new members")}>
      <h3>{uiText("允许成员请求新成员", "Members who may request new members")}</h3>
      {group.members.map(({ key: memberKey, role }) => {
        const id = JSON.parse(memberKey)[1] as string;
        const session = member(group, id);
        const pending = pendingPolicy[group.id + ":" + id];
        return <label className="settings-row" key={memberKey}>
          <span>{role.trim() || session?.title || id.slice(0, 14)}</span>
          <input type="checkbox" role="switch" checked={pending?.enabled ?? policy.includes(id)} disabled={!session}
            aria-busy={Boolean(pending)} onChange={(event) => { if (session) void setPolicy(group, session, event.target.checked); }} />
        </label>;
      })}
      {policyErrors[group.id] && <p className="form-error" role="alert">{policyErrors[group.id]}</p>}
      <p className="settings-note">{uiText(`请求进入收件箱，批准后才开新会话。每组最多 ${spawnMemberLimit} 个成员。`,
        `Approve in the inbox to start a session. Max ${spawnMemberLimit} per group.`)}</p>
    </section>;
    return { inbox: inboxSection, collaboration: policySection, count: list.length };
  }
  return { sections, list: requests, count: (group: TiedGroup) => requests(group).length };
}

function SpawnCard({ request, from, busy, disabled, error, progress, full, directed, approve, reject }: {
  request: TiedMemberRequest & { kind: "spawn" }; from: string; busy: boolean; disabled: boolean; error?: string; progress?: string; full: boolean; directed: boolean;
  approve: (edits: SpawnEdits) => void; reject: () => void;
}) {
  const [edits, setEdits] = useState<SpawnEdits>({ role: request.role, agent: agentOf(request.agent), worktree: request.worktree,
    name: request.name ?? "", text: request.text });
  const update = (change: Partial<SpawnEdits>) => setEdits((current) => ({ ...current, ...change }));
  const [copyResult, setCopyResult] = useState("");
  const pending = (request.claimUntil ?? 0) > Date.now() / 1000;
  const checkWorktree = request.worktree === "new" && !!request.claimUntil && !request.prepared;
  const bound = Boolean(request.createdMember);
  const uncertain = Boolean(request.receipt);
  const locked = disabled || pending;
  return <article tabIndex={-1} data-menu-request={request.id} className="tied-inbox-row tied-member-request">
    <p className="tied-route-label"><UserPlus aria-hidden="true" />{uiText("新成员请求", "New member request")} · {from}</p>
    {bound ? <>
      <strong>{request.role} · {agentNames[agentOf(request.agent)]}</strong>
      {!busy && !error && <p className="form-hint">{uncertain
        ? uiText("填入结果待核对。请先检查目标终端，避免重复提交。", "Delivery unconfirmed. Check the target terminal before pasting.")
        : request.memberMissing ? uiText("原成员已不在组内。请核对会话后再重新创建。", "The member left the group. Check the original session before recreating.")
        : uiText("成员已创建，重试只会填入原会话。", "Member created. Retry fills the same session.")}</p>}
      <textarea aria-label={uiText("初始任务", "Initial task")} className="tied-message-draft" rows={4} readOnly value={request.delivery ?? request.text} />
    </> : <>
    <fieldset className="tied-spawn-fields" disabled={locked || checkWorktree}>
      <label>{uiText("角色", "Role")}<input value={edits.role} maxLength={80} onChange={(event) => update({ role: event.target.value })} /></label>
      <div className="agent-choices tied-spawn-agents" role="group" aria-label={uiText("Agent", "Agent")}>
        {agentChoices.map((agent) => <button key={agent} type="button" className={"agent-choice " + agent}
          aria-pressed={edits.agent === agent} onClick={() => update({ agent })}>
          <AgentLogo agent={agent} tooltip={false} /><span>{agentNames[agent]}</span>
        </button>)}
      </div>
      {!request.prepared && <div className="session-mode-switch" role="radiogroup" aria-label={uiText("工作目录", "Working directory")}>
        <button type="button" role="radio" aria-checked={edits.worktree === "current"} onClick={() => update({ worktree: "current" })}>
          {uiText("发起人的目录", "Requester's directory")}</button>
        <button type="button" role="radio" aria-checked={edits.worktree === "new"} onClick={() => update({ worktree: "new" })}>
          <GitBranch aria-hidden="true" />{uiText("新 worktree", "New worktree")}</button>
      </div>}
      {!request.prepared && edits.worktree === "new" && <label>{uiText("Worktree 名称", "Worktree name")}
        <input value={edits.name} maxLength={64} spellCheck={false} placeholder={slugName(edits.role) || "member"} onChange={(event) => update({ name: event.target.value })} /></label>}
      <label>{uiText("初始任务", "Initial task")}
        <textarea className="tied-message-draft" rows={4} maxLength={2400} value={edits.text} onChange={(event) => update({ text: event.target.value })} /></label>
    </fieldset>
    <p className="settings-note tied-spawn-mode">
      {directed ? uiText("定向协作", "Directed collaboration") + " · " + from + " → " + (edits.role.trim() || uiText("新成员", "New member"))
        : uiText("自由协作 · 新成员与全组互通", "Open collaboration · The new member can communicate with the entire group")}
    </p>
    {full && <p className="settings-note">{uiText(`组内已有 ${spawnMemberLimit} 个成员，无法再添加。`, `The group already has ${spawnMemberLimit} members.`)}</p>}
    {(pending || checkWorktree) && !busy && <p className="form-hint">{checkWorktree
      ? uiText("worktree 创建结果待核对，已暂停重新创建。请检查原目录。", "Check the worktree in the original repository. Creation is paused.")
      : uiText("创建结果待确认，请检查会话和工作目录。", "Creation pending. Check the sessions and working directory.")}</p>}
    </>}
    {request.prepared && <p className="settings-note">{request.prepared.path}</p>}
    {progress && busy && <p className="form-hint" role="status">{progress}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {copyResult && !busy && <p className="form-hint" role="status">{copyResult}</p>}
    <div className="tied-message-actions">
      <button type="button" className="compact" disabled={locked} onClick={reject}>
        {bound ? uiText("移除请求", "Dismiss request") : uiText("拒绝", "Reject")}</button>
      {(bound || checkWorktree) && <button type="button" className="compact" disabled={disabled} onClick={() => {
        const text = request.delivery ?? request.text;
        void invoke("terminal_clipboard_write", {text}).catch(() => navigator.clipboard.writeText(text))
          .then(() => setCopyResult(uiText("已复制", "Copied")), error => setCopyResult(describe(error)));
      }}>{uiText("复制任务", "Copy task")}</button>}
      {!uncertain && !checkWorktree && <button type="button" className="primary compact" disabled={locked || ((!bound || request.memberMissing) && full)} onClick={() => approve(edits)}>
        {busy ? uiText("处理中…", "Working…") : request.memberMissing ? uiText("核对后重新创建", "Recreate after checking")
          : bound ? uiText("重试填入", "Retry handoff") : uiText("批准并开会话", "Approve and start")}</button>}
    </div>
  </article>;
}
