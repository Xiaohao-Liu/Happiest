import { useEffect, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { AgentLogo } from "./agent-logo";
import { agentAvailable, agentNames, agents, type Agent, type AgentAvailability } from "./agents";
import type { TiedGroup } from "./tied-sessions";
import type { MonitorConfig } from "./tied-monitor";
import { Dialog } from "./dialog";
import { track } from "./work-log";
import { sessionKey, endpointId, machineName, type Profile, type Session, type SessionListing } from "./machines";
import { invoke, macTerminal } from "./native";
import { uiText as t } from "./ui-language";

type Conversation = Session & { machine: Profile; machineId: string };
export type SessionTie = { group: string; peerId: string; role: string; joinExisting: boolean; routeFrom?: string; monitor?: MonitorConfig };

export async function createAgentSession(machine: Profile, agent: Agent, cwd: string,
  list: (id: string) => Promise<SessionListing>, tied?: SessionTie): Promise<Session> {
  const machineId = endpointId(machine);
  const id = machine.syncMac
    ? await macTerminal<string>(tied && (tied.joinExisting || tied.role) ? "createTied" : "create", { agent, cwd, tied })
    : await invoke<string>("create_session", { machineId, agent, cwd, tied });
  const directory = cwd.trim();
  const created = directory.startsWith("~")
    ? (await list(machineId).catch(() => null))?.sessions.find(item => item.id === id)
    : undefined;
  return created ?? { id, title: null, createdAt: null, agent, cwd: directory, attached: false, exited: false };
}

function sourceReference(source: Conversation, nativeId?: string) {
  const agent = agentNames[source.agent];
  const reference = nativeId ? `${agent} · session ID: ${nativeId}` : `${agent} · tmux: ${source.id}`;
  const history = nativeId && {
    codex: "$CODEX_HOME/sessions (" + t("默认 ~/.codex/sessions", "usually ~/.codex/sessions") + ")",
    claude: "$CLAUDE_CONFIG_DIR/projects (" + t("默认 ~/.claude/projects", "usually ~/.claude/projects") + ")",
    antigravity: "~/.gemini/antigravity-cli",
  }[source.agent];
  const pane = "'=" + source.id.replaceAll("'", "'\\''") + ":'";
  const capture = `tmux -L happiest-prototype capture-pane -p -J -S -150 -t ${pane}`;
  const handoff = [reference, history && t(`按该 ID 在 ${history} 读取原会话记录。`, `Look up the original conversation by this ID in ${history}.`),
    t(`可用以下命令只读查看原进程最近输出，然后继续工作：
${capture}`,
      `Read the source process’s recent output with the following command, then continue its work:
${capture}`)].filter(Boolean).join("\n");
  return { reference, handoff };
}

function nextRotationName(title: string, names: string[]) {
  const suffix = t(" · 接力", " · Next");
  const root = title.replace(/ · (?:接力|Next)(?: \d+)?$/, "").replace(/[\x00-\x1f\x7f-\x9f]/g, " ").trim();
  for (let i = 1; ; i++) {
    const end = suffix + (i === 1 ? "" : " " + i);
    const candidate = Array.from(root).slice(0, 80 - end.length).join("") + end;
    if (!names.includes(candidate)) return candidate;
  }
}

async function fillDraft(target: Conversation, text: string, attached: (session: Conversation) => boolean) {
  const { machineId, id: sessionId } = target;
  const deadline = performance.now() + 6500;
  do {
    if (!attached(target)) throw new Error(t("请重新连接新会话后重试。", "Reconnect to the new session and retry."));
    const staged = target.machine.syncMac
      ? await macTerminal<boolean>("stageRotation", { sessionId, text })
      : await invoke<boolean>("terminal_auto_tied", { machineId, sessionId, createdAt: target.createdAt, agentSessionId: target.agentSessionId, text });
    if (staged) return;
    await new Promise(resolve => window.setTimeout(resolve, 400));
  } while (performance.now() < deadline);
  throw new Error(t("新会话已创建，输入框暂未就绪。可重试填入，或复制交接内容后打开终端。", "Session created. The prompt is not ready. Retry or copy the handoff and open the terminal."));
}

export function SessionRotation({ source, title, availability, group, list, run, register, open, attached, captureFocus, close, describe }: {
  source: Conversation; title: string; availability?: AgentAvailability;
  list: (machineId: string) => Promise<SessionListing>;
  run: (operation: () => Promise<void>, propagate: boolean) => Promise<void>;
  group?: TiedGroup;
  register: (target: Conversation, tied: SessionTie) => void;
  open: (target: Conversation) => Promise<void>;
  attached: (target: Conversation) => boolean;
  captureFocus: () => () => void;
  close: () => void;
  describe: (reason: unknown) => string;
}) {
  const [target, setTarget] = useState<Conversation>();
  const choices = agents.filter(agent => agent !== source.agent && (target?.agent === agent || agentAvailable(agent, availability)));
  const [selected, choose] = useState<Agent>();
  const agent = selected && choices.includes(selected) ? selected : choices[0];
  const [note, setNote] = useState("");
  const [name, setName] = useState(() => nextRotationName(title, [title, ...(group?.members.map(member => member.role) ?? [])]));
  const [nativeId, setNativeId] = useState(source.agentSessionId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { reference, handoff } = sourceReference(source, nativeId);
  const text = [handoff, note.trim()].filter(Boolean).join("\n\n");
  useEffect(() => {
    if (source.agentSessionId) return;
    let live = true;
    void list(source.machineId).then(listing => {
      if (live) setNativeId(listing.sessions.find(item => item.id === source.id)?.agentSessionId);
    }).catch(() => {});
    return () => { live = false; };
  }, [source]);
  const full = !target && (group?.members.length ?? 0) >= 24;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || full || !name.trim() || text.length > 2400 || !choices.includes(agent)) return;
    const dialog = event.currentTarget.closest("dialog");
    const intent = new AbortController();
    const yieldFocus = () => intent.abort();
    // A new interaction cancels only the focus handoff, never a pending delivery.
    for (const type of ["pointerdown", "keydown", "beforeinput", "focusin"]) {
      document.addEventListener(type, yieldFocus, { capture: true, signal: intent.signal });
    }
    window.addEventListener("blur", yieldFocus, { signal: intent.signal });
    let restoreFocus: (() => void) | undefined;
    setError("");
    setBusy(true);
    try {
      await run(async () => {
        let destination = target;
        if (!destination) {
          const tied: SessionTie = { group: group?.id ?? crypto.randomUUID(), peerId: source.id,
            role: name.trim(), joinExisting: !!group, routeFrom: group?.routes ? source.id : undefined };
          const created = await createAgentSession(source.machine, agent, source.cwd, list, tied);
          destination = { ...created, machineId: source.machineId, machine: source.machine };
          setTarget(destination);
          register(destination, tied);
        }
        if (!attached(destination)) await open(destination);
        const session = destination;
        const focus = captureFocus();
        await track(sessionKey(session), text.trim(), "Rotation", () => fillDraft(session, text.trim(), attached));
        restoreFocus = () => { if (attached(session)) focus(); };
      }, true);
      if (!dialog?.isConnected) return;
      // A frame can run before React removes the modal, leaving the terminal inert.
      flushSync(close);
      if (!intent.signal.aborted && !dialog.isConnected && document.hasFocus() &&
          document.activeElement === document.body && !document.querySelector("dialog:modal, :popover-open")) {
        restoreFocus?.();
      }
    } catch (reason) {
      setError(describe(reason));
    } finally {
      intent.abort();
      setBusy(false);
    }
  }

  return <Dialog title={t("轮转 Agent", "Switch agent")} busy={busy} close={close}>
    <form onSubmit={submit} className="session-rotation">
      <div className="rotation-source">
        <strong>{agentNames[source.agent]} · {title}</strong>
        <small>{machineName(source.machine)} · {source.cwd}</small>
      </div>
      {choices.length ? <>
        <div className="agent-choices" role="group" aria-label={t("新会话使用", "New session agent")}>
          {choices.map(choice => <button type="button" className="agent-choice" key={choice}
            aria-pressed={agent === choice} disabled={busy || !!target} onClick={() => choose(choice)}>
            <AgentLogo agent={choice} />{agentNames[choice]}
          </button>)}
        </div>
        <label>{t("新成员名称", "New member name")}
          <input value={name} maxLength={80} disabled={busy || !!target} onChange={event => setName(event.target.value)} />
        </label>
        <div className="rotation-reference"><code>{reference}</code>
          <button type="button" onClick={() => void invoke("terminal_clipboard_write", { text: reference })
            .catch(reason => setError(describe(reason)))}>{t("复制来源", "Copy source")}</button></div>
        <label>{t("补充交接说明（可选）", "Additional instructions (optional)")}
          <textarea rows={3} maxLength={Math.max(0, 2398 - handoff.length)} value={note} disabled={busy}
            onChange={event => setNote(event.target.value)} />
        </label>
        <p className="form-hint">{group ? t("加入原会话的 Tied 组。", "Join the source session’s Tied group.")
          : t("与原会话创建 Tied 组。", "Create a Tied group with the source session.")} {t("新 Agent 将按来源标识读取进度。", "The new agent will use the source reference to read its progress.")}</p>
        {full && <p role="alert" className="form-error">{t("当前 Tied 组已满（24 个成员）。", "This Tied group is full (24 members).")}</p>}
        <p className="form-hint">{t("保留原会话。新 Agent 在同一目录启动，交接内容填入后按回车发送。", "The new agent starts in the same folder. Press Enter to send the draft. You can return to the original session anytime.")}</p>
      </> : <p className="form-hint">{t("请先在这台机器上安装另一种 Agent。", "Install another agent on this machine first.")}</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <footer className="dialog-actions">
        {target && !busy && <button type="button" onClick={() => void invoke("terminal_clipboard_write", { text })
          .then(close).catch(reason => setError(describe(reason)))}>{t("复制并关闭", "Copy and close")}</button>}
        <button type="button" disabled={busy} onClick={close}>{t("关闭", "Close")}</button>
        {!!choices.length && <button className="primary" disabled={busy || full || !name.trim() || text.length > 2400 || !choices.includes(agent)}>
          {busy ? t("正在轮转…", "Switching…") : target ? t("重试填入", "Retry handoff") : t("新建并填入", "Create and fill draft")}
        </button>}
      </footer>
    </form>
  </Dialog>;
}
