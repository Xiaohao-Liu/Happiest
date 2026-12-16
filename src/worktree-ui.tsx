import { GitBranch, GitCommitHorizontal, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Agent } from "./agents";
import { useNewSessionName } from "./jump-places";
import { SelectField } from "./select-field";
import { uiText } from "./ui-language";
import "./worktrees.css";
import {
  gitTools, needsSecondConfirmation, removalDefault, slugName, useSessionGit, validWorktreeName, worktreeName,
  type RepositoryInfo, type SessionGit, type WorktreeCheck, type WorktreeRecord, type WorktreeStatusInfo,
} from "./worktrees";

const describe = (error: unknown) => error instanceof Error ? error.message : String(error);
const short = (commit?: string | null) => commit ? commit.slice(0, 7) : "";

/** New session form: "work in a new worktree" for git directories, on this machine or over SSH. */
export function useWorktreeDraft({ machineId, cwd, available, role, agent }: {
  machineId: string; cwd: string; available: boolean; role: string; agent: Agent;
}) {
  const [info, setInfo] = useState<RepositoryInfo | null>(null);
  const [on, setOn] = useState(false);
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [branch, setBranch] = useState("");
  const [commit, setCommit] = useState("");
  const [creating, setCreating] = useState(false);
  const fallback = useRef(worktreeName("", agent === "antigravity" ? "agy" : agent));
  const directory = cwd.trim() || "~";
  useEffect(() => {
    setInfo(null);
    if (!available) return;
    let current = true;
    const timer = window.setTimeout(() => {
      void gitTools<RepositoryInfo>(machineId, "inspect", { cwd: directory })
        .then((value) => { if (current) setInfo(value); }, () => { if (current) setInfo(null); });
    }, 350);
    return () => { current = false; window.clearTimeout(timer); };
  }, [machineId, directory, available]);
  const repo = info?.repo ? info : null;
  const sessionName = useNewSessionName();
  const effectiveName = name.trim() || slugName(sessionName) || slugName(role) || fallback.current;
  const nameError = on && !validWorktreeName(effectiveName)
    ? uiText("名称只能包含字母、数字、点、短横线和下划线。", "Use letters, digits, dots, dashes or underscores.") : "";
  const parent = repo ? repo.mainRoot.replace(/\/[^/]*$/, "") + "/" + repo.mainRoot.split("/").at(-1) + ".worktrees/" : "";

  async function prepare(): Promise<{ cwd: string; git?: SessionGit }> {
    if (!repo) return { cwd };
    const startHead = repo.head ?? undefined;
    if (!on) return { cwd, git: startHead ? { startHead, repo: repo.mainRoot } : undefined };
    if (nameError) throw new Error(nameError);
    setCreating(true);
    try {
      const created = await gitTools<WorktreeRecord & { copied: string[]; skipped: { path: string; reason: string }[] }>(machineId, "create", {
        cwd: directory, name: effectiveName, start: commit.trim() || start || "HEAD", ...(branch.trim() ? { branch: branch.trim() } : {}),
      });
      const worktree = { repo: created.repo, path: created.path, branch: created.branch, startRef: created.startRef, startCommit: created.startCommit };
      return { cwd: created.path, git: { worktree, startHead: created.startCommit, repo: created.repo } };
    } catch (error) {
      throw new Error(uiText("未能创建 worktree：", "Could not create the worktree: ") + describe(error));
    } finally {
      setCreating(false);
    }
  }

  const fields: ReactNode = repo && <div className="worktree-fields">
    <label className="settings-row worktree-toggle">
      <span>{uiText("在新 worktree 中工作", "Work in a new worktree")}
        <small title={repo.mainRoot}>{repo.branch ?? short(repo.head)} · {repo.mainRoot.split("/").at(-1)}</small></span>
      <input type="checkbox" role="switch" checked={on} onChange={(event) => setOn(event.target.checked)} />
    </label>
    {on && <>
      <label>{uiText("Worktree 名称", "Worktree name")}
        <input value={name} maxLength={64} spellCheck={false} autoCapitalize="none" placeholder={effectiveName}
          onChange={(event) => setName(event.target.value)} aria-invalid={Boolean(nameError)} />
      </label>
      {nameError && <p className="form-error" role="alert">{nameError}</p>}
      <div className="form-field">{uiText("起点", "Start from")}
        <SelectField icon={GitBranch} label={uiText("起点", "Start from")} value={start}
          search={repo.branches.length + repo.remotes.length > 6 ? uiText("搜索分支", "Search branches") : undefined}
          onChange={(value) => setStart(String(value))}
          options={[{ value: "", label: uiText("当前 HEAD", "Current HEAD"), description: (repo.branch ?? "") + " " + short(repo.head) },
            ...repo.branches.map((item) => ({ value: item, label: item, description: uiText("本地分支", "Local branch") })),
            ...repo.remotes.map((item) => ({ value: item, label: item, description: uiText("远程分支", "Remote branch") }))]} />
      </div>
      <details className="worktree-advanced">
        <summary>{uiText("高级选项", "Advanced")}</summary>
        <label>{uiText("分支名", "Branch name")}
          <input value={branch} maxLength={200} spellCheck={false} autoCapitalize="none" placeholder={"happiest/" + effectiveName}
            onChange={(event) => setBranch(event.target.value)} />
        </label>
        <label>{uiText("起点 commit", "Start commit")}
          <span className="path-field"><GitCommitHorizontal aria-hidden="true" /><input value={commit} maxLength={80} spellCheck={false}
            autoCapitalize="none" placeholder={uiText("可选，覆盖上面的起点", "Optional, overrides the start point")}
            onChange={(event) => setCommit(event.target.value)} /></span>
        </label>
      </details>
      <p className="form-hint worktree-location" title={parent + effectiveName}>
        {uiText("位置：", "Location: ")}<code>{parent}{effectiveName}</code>
        {uiText("。仓库根目录的 .worktreeinclude 列出的被忽略文件会复制过去。", ". Ignored files listed in .worktreeinclude are copied.")}
      </p>
    </>}
  </div>;
  return { fields, prepare, creating, active: Boolean(repo && on) };
}

/** Sidebar row chip with the worktree branch. */
export function WorktreeTag({ sessionKey }: { sessionKey: string }) {
  const record = useSessionGit(sessionKey)?.worktree;
  if (!record) return null;
  const label = record.branch.replace(/^happiest\//, "");
  return <span className="session-tag worktree-tag" title={record.branch + " · " + record.path}>
    <GitBranch aria-hidden="true" />{label}
  </span>;
}

/** Session details: branch position against its start point and uncommitted changes. Happiest never merges. */
export function WorktreeStatus({ machineId, sessionKey }: { machineId: string; sessionKey: string }) {
  const record = useSessionGit(sessionKey)?.worktree;
  const [status, setStatus] = useState<WorktreeStatusInfo | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const refresh = () => {
    if (!record) return;
    setLoading(true);
    setError("");
    void gitTools<WorktreeStatusInfo>(machineId, "status", { path: record.path, startRef: record.startRef, startCommit: record.startCommit })
      .then(setStatus, (reason) => setError(describe(reason))).finally(() => setLoading(false));
  };
  useEffect(refresh, [machineId, record?.path]);
  if (!record) return null;
  return <section className="worktree-status" aria-label="Worktree">
    <header>
      <GitBranch aria-hidden="true" />
      <strong title={record.path}>{record.branch}</strong>
      <button type="button" className="icon-button" aria-label={uiText("刷新 worktree 状态", "Refresh worktree status")}
        title={uiText("刷新", "Refresh")} disabled={loading} onClick={refresh}><RefreshCw aria-hidden="true" className={loading ? "spinner" : undefined} /></button>
    </header>
    <p className="form-hint">{uiText("起点 ", "Started from ")}<code>{record.startRef}</code> @ <code>{short(record.startCommit)}</code></p>
    {error ? <p className="form-error" role="alert">{error}</p> : status?.repo === false
      ? <p className="form-hint">{uiText("worktree 目录已不在。", "The worktree directory no longer exists.")}</p>
      : status && <p className="worktree-counts">
        <span>{uiText("领先 ", "Ahead ")}<b>{status.ahead ?? "–"}</b></span>
        <span>{uiText("落后 ", "Behind ")}<b>{status.behind ?? "–"}</b></span>
        <span data-dirty={Boolean(status.dirty)}>{status.dirty ? uiText(`${status.dirty} 个未提交改动`, `${status.dirty} uncommitted`) : uiText("没有未提交改动", "No uncommitted changes")}</span>
      </p>}
  </section>;
}

export type WorktreeRemovalChoice = { remove: boolean; deleteBranch: boolean; armed: boolean };

/** "End and remove" for worktree sessions: list what would be lost, then keep or delete (second confirmation when needed). */
export function useWorktreeRemoval(machineId: string | undefined, record: WorktreeRecord | undefined) {
  const [check, setCheck] = useState<WorktreeCheck | null>(null);
  const [choice, setChoice] = useState<"keep" | "delete">("keep");
  const [armed, setArmed] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setCheck(null); setArmed(false); setError("");
    if (!machineId || !record) return;
    let current = true;
    void gitTools<WorktreeCheck>(machineId, "check", { path: record.path, startRef: record.startRef, startCommit: record.startCommit })
      .then((value) => { if (!current) return; setCheck(value); setChoice(removalDefault(value)); },
        (reason) => { if (current) setError(describe(reason)); });
    return () => { current = false; };
  }, [machineId, record?.path]);
  const second = needsSecondConfirmation(check, choice);
  const section: ReactNode = record && <section className="worktree-removal">
    <p className="worktree-removal-title"><GitBranch aria-hidden="true" /><code title={record.path}>{record.branch}</code></p>
    {error ? <p className="form-error" role="alert">{error}</p> : !check ? <p className="form-hint" role="status">{uiText("正在检查 worktree…", "Checking the worktree…")}</p>
      : !check.exists ? <p className="form-hint">{uiText("worktree 已不在，只结束会话。", "The worktree is gone. Only the session will end.")}</p> : <>
        {(check.changeCount ?? 0) > 0 && <div className="worktree-loss">
          <p>{uiText(`${check.changeCount} 个未提交改动`, `${check.changeCount} uncommitted changes`)}</p>
          <ul>{check.changes!.slice(0, 8).map((path) => <li key={path}><code>{path}</code></li>)}</ul>
        </div>}
        {(check.unmergedCount ?? 0) > 0 && <div className="worktree-loss">
          <p>{uiText(`${check.unmergedCount} 个提交未合并到 `, `${check.unmergedCount} commits not merged into `)}<code>{check.base}</code></p>
          <ul>{check.unmerged!.slice(0, 8).map((item) => <li key={item.commit}><code>{item.commit}</code> {item.subject}</li>)}</ul>
        </div>}
        <div className="session-mode-switch worktree-choice" role="radiogroup" aria-label={uiText("worktree 处理方式", "Worktree handling")}>
          <button type="button" role="radio" aria-checked={choice === "keep"} onClick={() => { setChoice("keep"); setArmed(false); }}>
            {uiText("保留 worktree 和分支", "Keep worktree and branch")}</button>
          <button type="button" role="radio" aria-checked={choice === "delete"} onClick={() => { setChoice("delete"); setArmed(false); }}>
            {uiText("删除 worktree 和分支", "Delete worktree and branch")}</button>
        </div>
        {choice === "delete" && (check.changeCount ?? 0) > 0 && <p className="form-hint">
          {uiText("git 不会删除含未提交改动的 worktree。请先在终端提交或丢弃改动。", "git refuses to remove a worktree with uncommitted changes. Commit or discard them in the terminal first.")}</p>}
      </>}
  </section>;
  return {
    section, ready: !record || Boolean(check) || Boolean(error),
    /** Returns false while the second confirmation is still needed. */
    confirm(): WorktreeRemovalChoice | false {
      const remove = Boolean(record && check?.exists && choice === "delete");
      if (remove && second && !armed) { setArmed(true); return false; }
      return { remove, deleteBranch: remove, armed };
    },
    label: second && armed ? uiText("确认删除 worktree 和分支", "Confirm deleting worktree and branch") : undefined,
  };
}

export async function removeWorktree(machineId: string, record: WorktreeRecord, deleteBranch: boolean) {
  try {
    return await gitTools<{ removed: boolean; branchDeleted: boolean; detail?: string }>(machineId, "remove",
      { path: record.path, branch: record.branch, deleteBranch });
  } catch (error) {
    throw new Error(uiText("worktree 未删除，会话保留：", "The worktree was not removed and the session is kept: ") + describe(error));
  }
}
