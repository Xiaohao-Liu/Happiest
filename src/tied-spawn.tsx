import { invoke } from "@tauri-apps/api/core";
import { GitBranch, UserMinus, UserPlus } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { AgentLogo } from "./agent-logo";
import { agentNames, agents as agentChoices, type Agent } from "./agents";
import type { Profile, Session } from "./machines";
import { tiedExchange, type TiedInbox, type TiedMemberRequest } from "./tied-exchange";
import type { TiedGroup } from "./tied-sessions";
import { uiText } from "./ui-language";
import "./tied-spawn.css";
import { gitTools, rememberSessionGit, sessionGit, slugName, type WorktreeRecord } from "./worktrees";

/** Members a group may have when an agent asks for more; the Tied board shows up to eight. */
export const spawnMemberLimit = 8;
type Member = Session & { machine: Profile; machineId: string };
type SpawnEdits = { role: string; agent: Agent; worktree: "new" | "current"; name: string; text: string };
const agentOf = (value: "claude" | "codex" | "agy"): Agent => value === "agy" ? "antigravity" : value;
const describe = (error: unknown) => error instanceof Error ? error.message : String(error);
const key = (machineId: string, id: string) => JSON.stringify([machineId, id]);

/** Same header as other approved Tied tasks, so the new member treats it as a task without replying. */
export function spawnDelivery(role: string, sender: string, text: string) {
  const author = [role.split(/\s+/).filter(Boolean).join(" "), sender].filter(Boolean).join(" ");
  return `[Tied from ${author} · 任务，无需回复]\n${text}`;
}

/** Why an approval cannot go ahead; undefined when it can. */
export function spawnBlocker(group: TiedGroup, edits: SpawnEdits, available: Partial<Record<Agent, boolean>> | undefined) {
  if (group.members.length >= spawnMemberLimit) return uiText(`组内已有 ${spawnMemberLimit} 个成员。`, `The group already has ${spawnMemberLimit} members.`);
  if (!edits.role.trim()) return uiText("请填写角色。", "Enter a role.");
  if (!edits.text.trim()) return uiText("请填写初始任务。", "Enter the initial task.");
  if (available && available[edits.agent] === false) return uiText("这台机器没有安装所选 Agent。", "The selected agent is not installed on this machine.");
  if (edits.worktree === "new" && edits.name && !slugName(edits.name)) return uiText("worktree 名称无效。", "Invalid worktree name.");
}

export function useTiedMemberRequests({ member, inbox, adopt, stage, endMember, refresh, agents, onPolicySaved }: {
  /** Sessions of the group by session ID. */
  member: (group: TiedGroup, id: string) => Member | undefined;
  inbox: (group: TiedGroup) => TiedInbox | undefined;
  onPolicySaved: (groupId: string, spawners: string[]) => void;
  adopt: (group: TiedGroup, created: Member, role: string, routeFrom?: string) => void;
  stage: (key: string, text: string) => Promise<void>;
  endMember: (session: Member) => void;
  refresh: (session: Member) => Promise<{ sessions: Session[] }>;
  agents: (machineId: string) => Partial<Record<Agent, boolean>> | undefined;
}) {
  // Approvals outlive the render that started them; later steps use the latest callbacks, which know the new session.
  const latest = useRef({ stage, refresh, onPolicySaved });
  latest.current = { stage, refresh, onPolicySaved };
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
    if (!sender || busy) return;
    setBusy(request.id);
    setErrors((current) => ({ ...current, [request.id]: "" }));
    try {
      await work(sender);
      setHandled((current) => new Set(current).add(request.id));
    } catch (error) {
      setErrors((current) => ({ ...current, [request.id]: describe(error) }));
    } finally { setBusy(undefined); setStageText((current) => ({ ...current, [request.id]: "" })); }
  }

  const finish = (sender: Member, group: TiedGroup, id: string, created?: string) =>
    tiedExchange(sender.machine, sender.machineId, group.id, "request_finish", created ? { id, member: created } : { id });

  async function approveSpawn(group: TiedGroup, request: TiedMemberRequest & { kind: "spawn" }, edits: SpawnEdits) {
    await run(group, request, async (sender) => {
      const blocked = spawnBlocker(group, edits, agents(sender.machineId));
      if (blocked) throw new Error(blocked);
      const progress = (text: string) => setStageText((current) => ({ ...current, [request.id]: text }));
      const senderGit = sessionGit(key(sender.machineId, sender.id));
      let cwd = senderGit?.worktree?.path ?? sender.cwd;
      let worktree: WorktreeRecord | undefined;
      if (edits.worktree === "new") {
        progress(uiText("正在创建 worktree…", "Creating worktree…"));
        const name = slugName(edits.name) || slugName(edits.role) || "member";
        const created = await gitTools<WorktreeRecord>(sender.machineId, "create", { cwd: cwd || "~", name, start: "HEAD" });
        worktree = { repo: created.repo, path: created.path, branch: created.branch, startRef: created.startRef, startCommit: created.startCommit };
        cwd = created.path;
      }
      progress(uiText("正在启动会话…", "Starting session…"));
      const directed = group.routes !== undefined;
      const id = await invoke<string>("create_session", { machineId: sender.machineId, agent: edits.agent, cwd, tied: {
        group: group.id, peerId: sender.id, role: edits.role.trim(), joinExisting: true, routeFrom: directed ? sender.id : undefined } });
      const created: Member = { id, title: null, createdAt: null, agent: edits.agent, cwd, attached: false, exited: false,
        machine: sender.machine, machineId: sender.machineId };
      rememberSessionGit(key(sender.machineId, id), worktree ? { worktree, startHead: worktree.startCommit, repo: worktree.repo } : undefined);
      adopt(group, created, edits.role.trim(), directed ? key(sender.machineId, sender.id) : undefined);
      await finish(sender, group, request.id, id);
      progress(uiText("等待 CLI 就绪…", "Waiting for the CLI…"));
      const deadline = performance.now() + 60_000;
      while (performance.now() < deadline) {
        const live = (await latest.current.refresh(sender).catch(() => null))?.sessions.find((item) => item.id === id);
        if (live?.exited) throw new Error(uiText("新成员的 CLI 已退出。", "The new member's CLI exited."));
        if (live?.activity === "idle" || live?.activity === "waiting") break;
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
      }
      await new Promise((resolve) => window.setTimeout(resolve, 300));
      await latest.current.stage(key(sender.machineId, id), spawnDelivery(group.members.find((item) => item.key === key(sender.machineId, sender.id))?.role ?? "", sender.id, edits.text));
    });
  }

  async function approveRetire(group: TiedGroup, request: TiedMemberRequest & { kind: "retire" }) {
    await run(group, request, async (sender) => {
      const target = member(group, request.member);
      if (!target) throw new Error(uiText("该成员已不在组内。", "The member is no longer in the group."));
      await finish(sender, group, request.id);
      endMember(target);
    });
  }

  async function reject(group: TiedGroup, request: TiedMemberRequest) {
    await run(group, request, (sender) => tiedExchange(sender.machine, sender.machineId, group.id, "request_reject", { id: request.id }).then(() => undefined));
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
        ? <SpawnCard key={request.id} request={request} from={title(request.sender)} busy={busy === request.id} disabled={Boolean(busy)}
          error={errors[request.id]} progress={stageText[request.id]} full={group.members.length >= spawnMemberLimit} directed={group.routes !== undefined}
          approve={(edits) => void approveSpawn(group, request, edits)} reject={() => void reject(group, request)} />
        : <article className="tied-inbox-row tied-member-request" key={request.id}>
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
        `Requests wait in the inbox; a session starts only after you approve. Up to ${spawnMemberLimit} members per group.`)}</p>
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
  return <article className="tied-inbox-row tied-member-request">
    <p className="tied-route-label"><UserPlus aria-hidden="true" />{uiText("新成员请求", "New member request")} · {from}</p>
    <div className="tied-spawn-fields">
      <label>{uiText("角色", "Role")}<input value={edits.role} maxLength={80} onChange={(event) => update({ role: event.target.value })} /></label>
      <div className="agent-choices tied-spawn-agents" role="group" aria-label={uiText("Agent", "Agent")}>
        {agentChoices.map((agent) => <button key={agent} type="button" className={"agent-choice " + agent}
          aria-pressed={edits.agent === agent} onClick={() => update({ agent })}>
          <AgentLogo agent={agent} tooltip={false} /><span>{agentNames[agent]}</span>
        </button>)}
      </div>
      <div className="session-mode-switch" role="radiogroup" aria-label={uiText("工作目录", "Working directory")}>
        <button type="button" role="radio" aria-checked={edits.worktree === "current"} onClick={() => update({ worktree: "current" })}>
          {uiText("发起人的目录", "Requester's directory")}</button>
        <button type="button" role="radio" aria-checked={edits.worktree === "new"} onClick={() => update({ worktree: "new" })}>
          <GitBranch aria-hidden="true" />{uiText("新 worktree", "New worktree")}</button>
      </div>
      {edits.worktree === "new" && <label>{uiText("Worktree 名称", "Worktree name")}
        <input value={edits.name} maxLength={64} spellCheck={false} placeholder={slugName(edits.role) || "member"} onChange={(event) => update({ name: event.target.value })} /></label>}
      <label>{uiText("初始任务", "Initial task")}
        <textarea className="tied-message-draft" rows={4} maxLength={2200} value={edits.text} onChange={(event) => update({ text: event.target.value })} /></label>
    </div>
    <p className="settings-note tied-spawn-mode">
      {directed ? uiText("定向协作", "Directed collaboration") + " · " + from + " → " + (edits.role.trim() || uiText("新成员", "New member"))
        : uiText("自由协作 · 新成员与全组互通", "Open collaboration · The new member can communicate with the entire group")}
    </p>
    {full && <p className="settings-note">{uiText(`组内已有 ${spawnMemberLimit} 个成员，无法再添加。`, `The group already has ${spawnMemberLimit} members.`)}</p>}
    {progress && busy && <p className="form-hint" role="status">{progress}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="tied-message-actions">
      <button type="button" className="compact" disabled={disabled} onClick={reject}>{uiText("拒绝", "Reject")}</button>
      <button type="button" className="primary compact" disabled={disabled || full} onClick={() => approve(edits)}>
        {busy ? uiText("正在创建", "Creating") : uiText("批准并开会话", "Approve and start")}</button>
    </div>
  </article>;
}
