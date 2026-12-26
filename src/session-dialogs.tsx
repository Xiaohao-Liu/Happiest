import type { FormEvent } from "react";
import { NativeForm } from "./native-form";
import type { Agent } from "./agents";
import { Dialog } from "./dialog";
import { uiText } from "./ui-language";
import { useWorktreeRemoval, type WorktreeRemovalChoice } from "./worktree-ui";
import { useSessionGit } from "./worktrees";

export type ExitTarget = { id: string; machineId: string; agent: Agent; machine: { local?: boolean; syncMac?: unknown } };

/** "End and remove": ends the process and deletes Happiest's records; worktree sessions also choose keep or delete. */
export function SessionExitDialog({ session, sessionKey, title, machineLabel, running, busy, error, cancel, end }: {
  session: ExitTarget; sessionKey: string; title: string; machineLabel: string; running: boolean; busy: boolean; error: string;
  cancel: () => void; end: (choice: WorktreeRemovalChoice) => void;
}) {
  const worktree = useSessionGit(sessionKey)?.worktree;
  const removal = useWorktreeRemoval(session.machine.syncMac ? undefined : session.machineId, worktree);
  const local = session.machine.local || session.machine.syncMac;
  function submit(event: FormEvent) {
    event.preventDefault();
    const choice = removal.confirm();
    if (choice) end(choice);
  }
  return <Dialog title={uiText("结束并移除会话", "End and remove session")} busy={busy} close={cancel}>
    <form onSubmit={submit}>
      <p>{uiText("会话将从空间、最近使用、置顶和 Tied 中移除。", "The session will be removed from spaces, recent sessions, pins, and Tied groups.")}</p>
      <p className="form-hint">{machineLabel} · {title}</p>
      {running && <p className="form-error" role="alert">{uiText("将结束正在运行的任务。", "This will stop the running task.")}</p>}
      {removal.section}
      <p className="form-hint">{local
        ? uiText("CLI 原生历史仍会保留，可在运行会话的 Mac 上通过「历史会话」恢复。", "The CLI history is kept. Resume it from History on the Mac that ran the session.")
        : session.agent === "antigravity"
          ? uiText("CLI 原生历史仍会保留，可在这台机器上用 Antigravity CLI 继续。", "The CLI history is kept. Continue with the Antigravity CLI on this machine.")
          : uiText("CLI 原生历史仍会保留，可在这台机器上用 ", "The CLI history is kept. On this machine, resume with ")}
        {!local && session.agent !== "antigravity" &&
          <><code>{session.agent === "claude" ? "claude --resume" : "codex resume"}</code>{uiText(" 恢复。", ".")}</>}
      </p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="dialog-actions">
        <button type="button" disabled={busy} onClick={cancel}>{uiText("取消", "Cancel")}</button>
        <button className="danger-button" disabled={busy || !removal.ready}>
          {busy ? uiText("正在结束", "Ending session") : removal.label ?? uiText("结束并移除", "End and remove")}
        </button>
      </footer>
    </form>
  </Dialog>;
}

/** New session form: what an anonymous temporary session isolates for each agent. */
export function EphemeralSessionHint({ agent }: { agent: Agent }) {
  return <p className="form-hint">
    {agent === "claude"
      ? uiText("匿名临时会话：默认在空 /tmp 目录以受限隔离启动（不加载技能、MCP、个人配置与本地命令）。若弹出信任确认请选择「Yes」；退出后自动清理该临时目录及其会话记录（自定义目录保留原有记录）。", "Anonymous temporary session: starts in an empty /tmp directory with strict isolation (no skills, MCP, personal settings, or shell tools). Choose \"Yes\" if prompted to trust the temp folder; the temp folder and its session state are purged on exit (custom directories keep their own state).")
      : agent === "codex"
        ? uiText("匿名临时会话：默认在空 /tmp 目录与独立临时配置中启动（仅共享登录态、只读沙箱；支持 --no-daemon 时关闭插件与宿主机技能，不影响其他 Codex 会话），关闭即清理。", "Anonymous temporary session: starts in an empty /tmp directory with an isolated temporary config (auth shared safely, read-only sandbox; disables plugins and host skills when --no-daemon is supported without affecting other Codex sessions) and cleans up on exit.")
        : uiText("匿名临时会话：默认在空 /tmp 目录与沙箱中启动，不保留侧栏记录，关闭即结束（注：agy 交互模式暂不支持屏蔽用户级技能）。", "Anonymous temporary session: starts in an empty /tmp directory with sandbox enabled and is not saved (note: interactive agy does not yet disable user-level skills).")}
  </p>;
}

export function MachineRenameDialog({ host, draft, setDraft, save, close }: {
  host: string; draft: string; setDraft: (value: string) => void; save: (value: string) => void; close: () => void;
}) {
  const title = uiText("修改机器名称", "Edit machine name");
  const hint = uiText("留空时显示机器地址。SSH 地址和凭据保持不变。", "Leave blank to display the host address.");
  return <NativeForm title={title} hint={hint} cancel={close} save={([value]) => save(value)}
    fields={[{ label: uiText("机器名称", "Machine name"), value: draft, placeholder: host, limit: 64 }]}>
    <Dialog title={title} busy={false} close={close}>
      <form onSubmit={e => { e.preventDefault(); save(draft); }}>
        <label>{uiText("机器名称", "Machine name")}
          <input autoFocus maxLength={64} value={draft} placeholder={host} onChange={(event) => setDraft(event.target.value)} />
        </label>
        <p className="form-hint">{hint}</p>
        <footer className="dialog-actions">
          <button type="button" onClick={close}>{uiText("取消", "Cancel")}</button>
          <button className="primary">{uiText("保存", "Save")}</button>
        </footer>
      </form>
    </Dialog>
  </NativeForm>;
}

/** Confirms removing a machine: what goes away here and on synced devices, and what stays on the machine. */
export function MachineRemovalDialog({ name, address, sessions, busy, error, remove, close }: {
  name: string; address: string; sessions: number; busy: boolean; error: string; remove: () => void; close: () => void;
}) {
  return <Dialog title={uiText("移除机器", "Remove machine")} busy={busy} close={close}>
    <form onSubmit={(event) => { event.preventDefault(); remove(); }}>
      <p>{uiText("将从 Happiest 中移除这台机器，以及它在空间、最近使用、置顶和 Tied 组中的会话记录。已保存的 SSH 凭据和端口转发也会一并移除，并同步到其他设备。",
        "This removes the machine from Happiest, along with its sessions in spaces, recent sessions, pins and Tied groups. Its saved SSH login and port forwards are removed too, and the change syncs to your other devices.")}</p>
      <p className="form-hint">{name} · {address}{sessions ? uiText(` · ${sessions} 个会话`, ` · ${sessions} sessions`) : ""}</p>
      <p className="form-hint">{uiText("机器上的会话和文件不受影响，tmux 会话会继续运行。以后重新添加这台机器，仍在运行的会话会重新出现。",
        "Sessions and files on the machine are untouched and tmux sessions keep running. If you add the machine again, running sessions show up again.")}</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="dialog-actions">
        <button type="button" disabled={busy} onClick={close}>{uiText("取消", "Cancel")}</button>
        <button className="danger-button" disabled={busy}>{busy ? uiText("正在移除", "Removing") : uiText("移除机器", "Remove machine")}</button>
      </footer>
    </form>
  </Dialog>;
}

export function SessionEditDialog({ name, setName, tags, setTags, placeholder, tied, save, close }: {
  name: string; setName: (value: string) => void; tags: string; setTags: (value: string) => void; placeholder: string; tied: boolean;
  save: (name: string, tags: string) => void; close: () => void;
}) {
  const title = uiText("编辑会话", "Edit session");
  const aliasHint = uiText("名称只用于 Happiest 显示，清空后恢复原名。", "The alias is displayed in Happiest. Clear it to show the original name.");
  const tagHint = tied ? uiText("编辑后将更新整组的共享标签。", "Changes apply to the entire tied group.") : uiText("用逗号分隔多个标签。", "Separate tags with commas.");
  return <NativeForm title={title} hint={aliasHint + " " + tagHint} cancel={close} save={([alias, labels]) => save(alias, labels)}
    fields={[
      { label: uiText("会话名称", "Session alias"), value: name, placeholder, limit: 100 },
      { label: uiText("标签", "Tags"), value: tags, placeholder: uiText("开发，排查问题", "development, debugging"), limit: 500 },
    ]}>
    <Dialog title={title} busy={false} close={close}>
      <form onSubmit={e => { e.preventDefault(); save(name, tags); }}>
        <label>{uiText("会话名称", "Session alias")}<input autoFocus maxLength={100} value={name}
          placeholder={placeholder} onChange={(event) => setName(event.target.value)} /></label>
        <p className="form-hint">{aliasHint}</p>
        <label>{uiText("标签", "Tags")}<input maxLength={500} placeholder={uiText("例如：开发，排查问题", "For example: development, debugging")}
          value={tags} onChange={(event) => setTags(event.target.value)} /></label>
        <p className="form-hint">{tagHint}</p>
        <footer className="dialog-actions">
          <button type="button" onClick={close}>{uiText("取消", "Cancel")}</button>
          <button className="primary">{uiText("保存", "Save")}</button>
        </footer>
      </form>
    </Dialog>
  </NativeForm>;
}
