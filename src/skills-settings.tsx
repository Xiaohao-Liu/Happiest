import { useEffect, useRef, useState } from "react";
import { FolderOpen, RefreshCw, Search } from "lucide-react";
import { invoke } from "./native";
import { uiText } from "./ui-language";
import { agentNames, type Agent } from "./agents";
import "./skills-settings.css";

export type SkillsDevice = { id: string; label: string; online: boolean };
type Skill = { name: string; description: string; version?: string | null; files?: string[]; skipped?: number; error?: string };
type Target = { name: string; machine: string; agent: Agent };
type RemoteSkill = Skill & { agent: Agent; state: string; hash?: string };
type Board = {
  library: Skill[]; machines: SkillsDevice[];
  remotes: Record<string, { rows?: RemoteSkill[]; supported?: Record<string, boolean>; error?: unknown }>;
  targets: Target[]; trusted?: string[]; errors?: { target: Target; error: unknown }[]; versionConflicts?: string[];
};
type Operation =
  | { kind: "read" | "open"; name?: string }
  | { kind: "sync"; machines?: string[] }
  | ({ kind: "target"; enabled: boolean; approve: boolean } & Target)
  | ({ kind: "import"; destination: string; overwrite: boolean } & Target)
  | ({ kind: "resolve"; useLibrary: boolean; expected?: string } & Target);

const agents: Agent[] = ["claude", "codex", "antigravity"];
const empty: Board = { library: [], machines: [], remotes: {}, targets: [] };

function errorText(error: unknown) {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return uiText("Skills 操作失败。", "Skills operation failed.");
}

export function useSkills(desktop: boolean, visible: boolean, devices: SkillsDevice[]) {
  const [board, setBoard] = useState<Board>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const previous = useRef(new Set<string>());
  const pending = useRef(Promise.resolve());
  const queued = useRef(0);
  const current = useRef(devices);
  current.current = devices;
  const revision = JSON.stringify(devices);

  function run(operation: Operation) {
    queued.current += 1;
    const job = pending.current.then(async () => {
      setBusy(true);
      setError("");
      try {
        const result = desktop
          ? await invoke<Board>("skills_action", { devices: current.current, operation })
          : await invoke<Board | null>("lan_phone_call", { request: { op: "read_skills" } });
        setBoard(result ?? empty);
        if (result?.errors?.length) setError(result.errors.map(({ target, error }) => target.name + " · " + errorText(error)).join("\n"));
        return true;
      } catch (cause) {
        setError(errorText(cause));
        return false;
      } finally { queued.current -= 1; setBusy(false); }
    });
    pending.current = job.then(() => {});
    return job;
  }

  useEffect(() => {
    if (!desktop) return;
    const online = new Set(devices.filter(device => device.online).map(device => device.id));
    const arrived = [...online].filter(id => !previous.current.has(id));
    previous.current = online;
    void run(arrived.length ? { kind: "sync", machines: arrived } : { kind: "read" });
  }, [desktop, revision]);
  useEffect(() => {
    if (!visible) return;
    const refresh = () => {
      if (!document.hidden && queued.current === 0) void run({ kind: desktop ? "sync" : "read" });
    };
    refresh();
    const poll = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener("focus", refresh);
    };
  }, [visible, desktop]);

  return { board: board ?? empty, busy, error, run, desktop };
}

function statusLabel(state: string) {
  switch (state) {
    case "synced": return uiText("已同步", "Synced");
    case "pending": return uiText("待更新", "Update pending");
    case "modified": return uiText("远端有修改", "Changed on target");
    case "conflict": return uiText("冲突", "Conflict");
    case "unsupported": return uiText("不支持", "Unsupported");
    case "offline": return uiText("机器离线", "Offline");
    case "error": return uiText("读取失败", "Could not read");
    default: return uiText("未安装", "Not installed");
  }
}

function installed(board: Board, target: Target) {
  const machine = board.machines.find(device => device.id === target.machine);
  const remote = board.remotes[target.machine];
  if (!machine?.online) return "offline";
  if (!remote || remote.error) return "error";
  if (!remote.supported?.[target.agent]) return "unsupported";
  return remote.rows?.find(row => row.agent === target.agent && row.name === target.name)?.state || "missing";
}

type Review = { text: string; operation: Operation };
export function SkillsSettings({ controller }: { controller: ReturnType<typeof useSkills> }) {
  const { board, busy, error, run, desktop } = controller;
  const [name, setName] = useState("");
  const [scan, setScan] = useState(false);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<Target>();
  const [destination, setDestination] = useState("");
  const [review, setReview] = useState<Review>();
  const selected = board.library.find(item => item.name === name) ?? board.library[0];
  const ambiguous = !!selected && board.versionConflicts?.includes(selected.name);
  const imports = board.machines.flatMap(machine => (board.remotes[machine.id]?.rows ?? []).map(item => ({ machine, item })))
    .filter(({ machine, item }) => [machine.label, item.name, item.description].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const pending = board.targets.filter(target => ["pending", "missing"].includes(installed(board, target))).length;
  const clash = board.library.some(item => item.name === destination);
  const targetEnabled = ({ name, machine, agent }: Target) =>
    board.targets.some(target => target.name === name && target.machine === machine && target.agent === agent);

  function toggle(target: Target, enabled: boolean) {
    const operation: Operation = { kind: "target", ...target, enabled, approve: false };
    if (enabled && !board.trusted?.includes(target.machine)) {
      const label = board.machines.find(machine => machine.id === target.machine)?.label ?? target.machine;
      setReview({ text: uiText(
        `允许给 ${label} 同步 Skills 吗？Agent 可能按 Skill 的说明运行其中的脚本。`,
        `Allow Skills sync to ${label}? Agents may run scripts included in Skills.`,
      ), operation: { ...operation, approve: true } });
    } else void run(operation);
  }

  return <div className="settings-content skills-settings">
    <section className="settings-card">
      <div className="settings-heading">
        <h3>{uiText("Skills 库", "Skills library")} · {pending} {uiText("个待更新", "pending")}</h3>
        <div className="settings-heading-actions">
          {desktop && <button type="button" className="compact" disabled={busy} onClick={() => { setScan(!scan); if (!scan) void run({ kind: "read" }); }}>
            <Search />{uiText("扫描并导入", "Scan and import")}
          </button>}
          <button type="button" className="compact" disabled={busy} onClick={() => void run({ kind: desktop ? "sync" : "read" })}>
            <RefreshCw />{desktop ? uiText("全部同步", "Sync all") : uiText("刷新状态", "Refresh status")}
          </button>
        </div>
      </div>
      {busy && <p className="settings-note" role="status">{uiText("正在读取或同步 Skills…", "Reading or syncing Skills…")}</p>}
      {error && <p className="detail-inline-error" role="alert">{error}</p>}
      {review && <div className="skills-review" role="group" aria-label={uiText("确认 Skills 操作", "Confirm Skills operation")}>
        <p>{review.text}</p>
        <div className="settings-heading-actions">
          <button type="button" className="compact" onClick={() => setReview(undefined)}>{uiText("取消", "Cancel")}</button>
          <button type="button" className="compact primary" disabled={busy} onClick={() => { setReview(undefined); void run(review.operation); }}>{uiText("确认", "Confirm")}</button>
        </div>
      </div>}
      {scan && desktop && <div className="skills-import">
        <label>{uiText("搜索已发现的 Skill", "Search discovered Skills")}<input value={query} onChange={event => setQuery(event.target.value)} /></label>
        <div className="skills-import-results">{imports.map(({ machine, item }) => <button type="button" className="compact" disabled={busy}
          key={JSON.stringify([machine.id, item.agent, item.name])} onClick={() => {
            setSource({ machine: machine.id, agent: item.agent, name: item.name }); setDestination(item.name);
          }}>{item.name}<small>{[machine.label, agentNames[item.agent], item.version].filter(Boolean).join(" · ")}</small></button>)}</div>
        {source && <form onSubmit={event => {
          event.preventDefault();
          void run({ kind: "import", ...source, destination, overwrite: clash }).then(ok => {
            if (ok) { setName(destination); setSource(undefined); setScan(false); }
          });
        }}>
          <label>{uiText("库中的名称", "Name in library")}<input value={destination} maxLength={64} required pattern="[a-z0-9]+(-[a-z0-9]+)*"
            onChange={event => setDestination(event.target.value)} /></label>
          <button className="compact primary" disabled={busy}>{clash ? uiText("覆盖库中的同名 Skill", "Replace library copy") : uiText("导入到库", "Import into library")}</button>
        </form>}
      </div>}
      {selected ? <div className="skills-grid">
        <div className="skills-list" aria-label={uiText("Skills 列表", "Skills list")}>
          {board.library.map(item => {
            const states = board.targets.filter(target => target.name === item.name).map(target => installed(board, target));
            const marker = ["conflict", "modified", "error", "offline", "pending", "missing", "synced"].find(state => states.includes(state));
            return <button type="button" key={item.name} aria-current={selected.name === item.name} onClick={() => { setName(item.name); setReview(undefined); }}>
              <strong>{item.name}</strong><small title={item.description}>{item.description}</small>{marker && <small>{statusLabel(marker)}</small>}
            </button>;
          })}
        </div>
        <div className="skills-detail">
          <div className="settings-heading"><h3>{selected.name}</h3>{desktop && <button type="button" className="compact"
            disabled={busy} onClick={() => void run({ kind: "open", name: selected.name })}><FolderOpen />Finder</button>}</div>
          <p className="settings-note">{uiText("库版本", "Library version")} · {selected.version || uiText("未标注", "Unspecified")}</p>
          {ambiguous && <p className="settings-note" role="status">{uiText("最高版本相同，但内容不同。请手动选择保留哪一份。", "The newest copies share a version but differ. Choose which copy to keep.")}</p>}
          {selected.description && <p className="skills-description" title={selected.description}>{selected.description}</p>}
          {selected.error && <p className="detail-inline-error">{selected.error}</p>}
          {!!selected.skipped && <p className="settings-note">{uiText("同步时跳过疑似凭据。", "Suspected credentials are excluded.")}</p>}
          {desktop && <details><summary>{uiText("查看文件", "Files")} · {selected.files?.length ?? 0}</summary>
            <ul className="skills-file-list">{selected.files?.map(file => <li key={file}>{file}</li>)}</ul></details>}
          <div className="skills-table-wrap"><table className="skills-table">
            <thead><tr><th scope="col">{uiText("机器", "Machine")}</th>{agents.map(agent => <th key={agent} scope="col">{agentNames[agent]}</th>)}</tr></thead>
            <tbody>{board.machines.map(machine => <tr key={machine.id}><th scope="row">{machine.label}</th>
              {agents.map(agent => {
                const target = { name: selected.name, machine: machine.id, agent };
                const state = installed(board, target);
                const enabled = targetEnabled(target);
                const remote = board.remotes[target.machine]?.rows?.find(row => row.name === target.name && row.agent === target.agent);
                return <td key={agent} data-skill-state={state}>
                  {desktop && <input type="checkbox" checked={enabled}
                    disabled={busy || Boolean(selected.error) || (!enabled && ["unsupported", "conflict"].includes(state))}
                    aria-label={machine.label + " · " + agentNames[agent]} onChange={event => toggle(target, event.target.checked)} />}
                  <small>{statusLabel(state)}{remote && " · " + (remote.version || uiText("未标注", "Unspecified"))}</small>
                  {(state === "modified" || (ambiguous && state === "pending")) && enabled && desktop && [false, true].map(useLibrary => <button type="button" className="text-button"
                    key={Number(useLibrary)} disabled={busy} onClick={() => setReview({
                      text: useLibrary ? uiText("用库中的版本覆盖目标上的修改？", "Replace the changes on the target with the library copy?")
                        : uiText("用目标上的版本替换库中的 Skill？", "Replace the library copy with the changed version?"),
                      operation: { kind: "resolve", ...target, useLibrary,
                        expected: remote?.hash },
                    })}>{useLibrary ? uiText("用库覆盖", "Replace target") : uiText("拉回库", "Import changes")}</button>)}
                </td>;
              })}</tr>)}</tbody>
          </table></div>
        </div>
      </div> : !busy && <p className="settings-note">{desktop ? uiText("扫描已连接机器以导入 Skills。", "Scan connected machines to import Skills.")
        : uiText("等待 Mac 同步 Skills。", "Waiting for Skills from the Mac.")}</p>}
    </section>
  </div>;
}
