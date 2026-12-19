import { useEffect, useState, type FormEvent } from "react";
import { AgentLogo } from "./agent-logo";
import { agentAvailable, agentNames, agents, type Agent, type AgentAvailability } from "./agents";
import { Dialog } from "./dialog";
import { endpointId, machineName, type Profile, type Session, type SessionListing } from "./machines";
import { invoke, macTerminal } from "./native";
import { uiText as t } from "./ui-language";

type Conversation = Session & { machine: Profile; machineId: string };
type Turn = { speaker: "user" | "assistant"; text: string };

export async function createAgentSession(machine: Profile, agent: Agent, cwd: string,
  list: (id: string) => Promise<SessionListing>, tied?: { joinExisting: boolean; role: string }): Promise<Session> {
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

function handoff(source: Conversation, turns: Turn[]) {
  const agent = agentNames[source.agent];
  const lines = turns.map(turn => (turn.speaker === "user" ? t("用户", "User") : agent) + " · " + turn.text);
  if (!lines.length && source.instruction) lines.push(source.instruction);
  if (!lines.length) return "";
  const intro = t("请接着下面的对话继续工作，先检查当前目录中的进度。", "Continue this conversation. Check the current working directory for progress first.");
  return [intro, ...lines].join("\n\n").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, " ").slice(0, 2400);
}

async function fillDraft(target: Conversation, text: string, attached: (session: Conversation) => boolean) {
  const { machineId, id: sessionId } = target;
  const deadline = performance.now() + 6500;
  do {
    if (!attached(target)) throw new Error(t("请重新连接新会话后重试。", "Reconnect to the new session and retry."));
    const staged = target.machine.syncMac
      ? await macTerminal<boolean>("stageRotation", { sessionId, text })
      : await invoke<boolean>("terminal_auto_tied", { machineId, sessionId, text });
    if (staged) return;
    await new Promise(resolve => window.setTimeout(resolve, 400));
  } while (performance.now() < deadline);
  throw new Error(t("新会话已创建，输入框暂未就绪。可重试填入，或复制交接内容后打开终端。", "Session created. The prompt is not ready. Retry or copy the handoff and open the terminal."));
}

export function SessionRotation({ source, title, availability, list, run, register, open, attached, focus, close, describe }: {
  source: Conversation; title: string; availability?: AgentAvailability;
  list: (machineId: string) => Promise<SessionListing>;
  run: (operation: () => Promise<void>, propagate: boolean) => Promise<void>;
  register: (target: Conversation) => void;
  open: (target: Conversation) => Promise<void>;
  attached: (target: Conversation) => boolean;
  focus: () => void;
  close: () => void;
  describe: (reason: unknown) => string;
}) {
  const [target, setTarget] = useState<Conversation>();
  const choices = agents.filter(agent => agent !== source.agent && (target?.agent === agent || agentAvailable(agent, availability)));
  const [selected, choose] = useState<Agent>();
  const agent = selected && choices.includes(selected) ? selected : choices[0];
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [excerpt, setExcerpt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    const request = source.machine.syncMac
      ? macTerminal<Turn[]>("rotationContext", { sessionId: source.id })
      : invoke<Turn[]>("rotation_context", { machineId: source.machineId, sessionId: source.id });
    void request.catch(() => []).then(turns => {
      if (!live) return;
      setText(handoff(source, turns));
      setExcerpt(turns.length > 0);
      setLoading(false);
    });
    return () => { live = false; };
  }, [source]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || loading || !text.trim() || !choices.includes(agent)) return;
    setError("");
    setBusy(true);
    try {
      await run(async () => {
        let destination = target;
        if (!destination) {
          const created = await createAgentSession(source.machine, agent, source.cwd, list);
          destination = { ...created, machineId: source.machineId, machine: source.machine };
          setTarget(destination);
          register(destination);
        }
        if (!attached(destination)) await open(destination);
        await fillDraft(destination, text.trim(), attached);
        const session = destination;
        requestAnimationFrame(() => { if (attached(session)) focus(); });
      }, true);
      close();
    } catch (reason) {
      setError(describe(reason));
    } finally {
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
        <label>{loading ? t("正在读取对话…", "Reading conversation…") : excerpt
          ? t("交接内容 · 对话节选，可编辑", "Handoff · editable conversation excerpts")
          : t("未读到对话记录，请补充交接内容", "No transcript found. Add handoff notes.")}
          <textarea rows={8} maxLength={2400} value={text} disabled={loading || busy}
            placeholder={t("当前目标、已完成的工作和下一步…", "Goal, progress and next steps…")}
            onChange={event => setText(event.target.value)} />
        </label>
        <p className="form-hint">{t("保留原会话。新 Agent 在同一目录启动，交接内容填入后按回车发送。", "The new agent starts in the same folder. Press Enter to send the draft. You can return to the original session anytime.")}</p>
      </> : <p className="form-hint">{t("请先在这台机器上安装另一种 Agent。", "Install another agent on this machine first.")}</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <footer className="dialog-actions">
        {target && !busy && <button type="button" onClick={() => void invoke("terminal_clipboard_write", { text })
          .then(close).catch(reason => setError(describe(reason)))}>{t("复制并关闭", "Copy and close")}</button>}
        <button type="button" disabled={busy} onClick={close}>{t("关闭", "Close")}</button>
        {!!choices.length && <button className="primary" disabled={busy || loading || !text.trim() || !choices.includes(agent)}>
          {busy ? t("正在轮转…", "Switching…") : target ? t("重试填入", "Retry handoff") : t("新建并填入", "Create and fill draft")}
        </button>}
      </footer>
    </form>
  </Dialog>;
}
