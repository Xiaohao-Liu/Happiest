import { useSpaceVisibility } from "./retained-space";
import { AgentQuotaSummary, AgentUsage } from "./agent-usage";
import { uiText } from "./ui-language";
import { androidClient, invoke, macTerminal } from "./native";
import { isTauri } from "@tauri-apps/api/core";
import DOMPurify from "dompurify";
import { ArrowLeft, ArrowRight, ArrowUp, ChevronRight, Download, ExternalLink, File, FilePlus, Folder, FolderOpen, FolderPlus, Pencil, RefreshCw, Trash2, Upload, X } from "lucide-react";
import { lazy, Suspense, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ImagePreview, MarkdownPreview, imageMime, readPreviewBytes } from "./markdown-preview";
import { PortForwards } from "./port-forwards";
import type { Forward } from "./port-links";
import { shortcutAria, shortcutText, usePreviewBinding } from "./workbench-shortcuts";
import { useDelayedFeedback } from "./async-feedback";
import { TerminalReturn, useAndroidBackLayer } from "./back-navigation";
import { machineStateLabels } from "./machine-state";
import { agentAvailable, agentNames, agents, type AgentAvailability } from "./agents";
import { SessionOutputsPanel, type OutputContext } from "./session-outputs-panel";
import { rememberOutput, type SessionOutput } from "./session-outputs";
import { codeFileLanguage } from "./code-file-language";
import { isHtmlFile } from "./html-page";

const PdfPreview = lazy(() => import("./pdf-preview"));
const CodeFilePreview = lazy(() => import("./code-file-preview"));

type RemoteEntry = {
  name: string;
  path: string;
  kind: "directory" | "file" | "symlink" | "other";
  size: number | null;
  modifiedAt: number | null;
};

type FileChange =
  | { operation: "upload"; directory: string }
  | { operation: "mkdir"; directory: string; name: string }
  | { operation: "rename"; path: string; name: string }
  | { operation: "delete"; path: string };
type NameEditor = { item?: RemoteEntry; name: string };

type Directory = { path: string; entries: RemoteEntry[]; partial: boolean };
type BrowsePath = { kind: "directory"; value: Directory } | { kind: "file"; value: RemoteEntry };
type MacFileQuery = { kind: "list"; path: string } | { kind: "browse"; path: string; base: string };

function pairedFiles<T>(sessionId: string, action: MacFileQuery) {
  return invoke<T>("lan_phone_call", { request: { op: "mac_files", args: { sessionId, action } } });
}

type SessionInfo = { id: string; cwd: string; createdAt: number | null };
type GpuProcess = {
  pid: number;
  memory: number | null;
  name: string;
  sessionId: string | null;
};
type Gpu = {
  name: string; index: number | null; utilization: number | null; cores: number | null;
  memoryUsed: number | null; memoryTotal: number | null; temperature: number | null;
  mine?: GpuProcess[]; mineMemory?: number; othersCount?: number; othersMemory?: number;
};
export type MachineStatus = {
  os: string; arch: string; cores: number | null; uptime: number | null; load: number | null;
  memoryTotal: number | null; memoryUsed: number | null; gpus: Gpu[]; gpuNote: string | null;
};

type DetailsProps = {
  machineId: string;
  host: string;
  connected: boolean;
  session?: SessionInfo;
  onConnect?: () => void;
  onConnectionOptions?: () => void;
  machineInfo?: FleetMachine;
  onInstallAgents?: () => void;
  onRenameMachine?: () => void;
  onRemoveMachine?: () => void;
  readOnlyFiles?: boolean;
  linkedFile?: { path: string; request: number };
  showFiles?: number;
  chooseFile?: number;
  onReferenceFile?: (path: string) => boolean;
  initialTab?: "files" | "forwarding";
  allowForwarding?: boolean;
  onOpenHtml?: (path: string, session?: string) => void;
  onOpenWebLink?: (url: string, forward: Forward) => Promise<void>;
  onForwardRenamed?: (forward: Forward) => void;
  pairedMac?: boolean;
  sessionStats?: SessionStats;
  browsing?: SessionFileBrowsing;
  sessionTitles?: Record<string, string>;
  onSelectSession?: (sessionId: string) => void;
  outputs?: OutputContext;
};

type DetailsTab = "status" | "files" | "recent" | "forwarding" | "link";
type FileBrowsing = { path: string; entry: RemoteEntry | null; scrollTop: number };
export type SessionFileBrowsing = { tab?: DetailsTab; files?: FileBrowsing };
type OpenedFile = (path: string, kind: "file" | "directory") => void;

export type SessionStats = { running: number; background: number; waiting: number; idle: number; exited: number; unknown: number; current: boolean };

function MachineSessions({ stats }: { stats: SessionStats }) {
  const counts = [
    { key: "running", label: uiText("运行中", "Running"), value: stats.running },
    { key: "background", label: uiText("后台", "Background"), value: stats.background },
    { key: "waiting", label: uiText("待确认", "Needs input"), value: stats.waiting },
    { key: "idle", label: uiText("空闲", "Idle"), value: stats.idle },
    { key: "exited", label: uiText("已退出", "Exited"), value: stats.exited },
    { key: "unknown", label: uiText("状态未知", "Unknown status"), value: stats.unknown },
  ];
  const total = counts.reduce((sum, item) => sum + item.value, 0);
  return <section className="machine-session-stats" aria-label={uiText("会话统计", "Session statistics")}>
    <header><h3>{uiText("会话统计", "Session statistics")}</h3><strong>{total} 个</strong>{!stats.current && <span>{uiText("已知记录", "Known sessions")}</span>}</header>
    <div className="session-stat-bar" aria-hidden="true">
      {counts.filter(({ value }) => value > 0).map(({ key, value }) =>
        <span key={key} data-status={key} style={{ flexGrow: value }} />)}
    </div>
    <dl>{counts.filter(({ key, value }) => (key !== "unknown" && key !== "background") || value > 0).map(({ key, label, value }) =>
      <div key={key}><dt><span data-status={key} />{label}</dt><dd>{value}</dd></div>)}</dl>
  </section>;
}

function message(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return uiText("操作失败。", "The operation failed.");
}

function formatSize(size: number) {
  if (size < 1024) return size + " B";
  if (size < 1024 ** 2) return (size / 1024).toFixed(1) + " KiB";
  if (size < 1024 ** 3) return (size / 1024 ** 2).toFixed(1) + " MiB";
  return (size / 1024 ** 3).toFixed(1) + " GiB";
}

function formatDate(seconds: number) {
  return new Date(seconds * 1000).toLocaleString(uiText("zh-CN", "en"), { dateStyle: "medium", timeStyle: "short" });
}

function formatUptime(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const days = Math.floor(hours / 24);
  const minutes = Math.floor(seconds / 60) % 60;
  if (days) return uiText(days + " 天 " + (hours % 24) + " 小时", days + "d " + (hours % 24) + "h");
  return uiText((hours ? hours + " 小时 " : "") + minutes + " 分钟", (hours ? hours + "h " : "") + minutes + "m");
}

function formatCapacity(used: number | null, total: number | null) {
  if (total === null) return "—";
  if (used === null) return formatSize(total);
  const gib = 1024 ** 3;
  return total >= gib
    ? (used / gib).toFixed(1) + " / " + (total / gib).toFixed(1) + " GiB"
    : formatSize(used) + " / " + formatSize(total);
}

export type FleetMachine = {
  id: string;
  pairedMac?: boolean;
  name: string;
  address: string;
  state: keyof typeof machineStateLabels;
  agents?: AgentAvailability;
  installing: boolean;
  issues: string[];
  active: number;
  waiting: number;
  sessions: number;
};

function AgentSetup({ machine, onInstall }: { machine: FleetMachine; onInstall?: () => void }) {
  const availability = machine.agents;
  if (!availability && !machine.installing && !machine.issues.length) return null;
  return (
    <div className="machine-agent-setup">
      {availability && <div className="machine-agent-list">
        {agents.map((agent) => <span key={agent} data-installed={agentAvailable(agent, availability)}>
          {agentNames[agent]} {agentAvailable(agent, availability) ? uiText("已安装", "Installed") : uiText("未安装", "Missing")}
        </span>)}
      </div>}
      {machine.installing ? <p role="status">{uiText("正在检测并安装缺失的 CLI…", "Checking and installing missing CLIs…")}</p>
        : onInstall && machine.state === "online" && (agents.some((agent) => !agentAvailable(agent, availability)) || machine.issues.length > 0) && (
          <button type="button" className="compact" onClick={onInstall}>{machine.issues.length ? uiText("重试安装", "Retry installation") : uiText("安装缺失的 CLI", "Install missing CLIs")}</button>
        )}
      {machine.issues.map((issue, index) => <p key={index} className="detail-inline-error" role="alert">{issue}</p>)}
      {availability?.python === false && <p className="detail-inline-error" role="alert">
        {uiText("这台机器缺少 python3，无法显示 Agent 的运行状态、指令摘要和额度。安装后点刷新即可：",
          "python3 is missing, so agent status, instruction previews and limits are unavailable. Install it, then refresh:")}
        {" "}<code>sudo apt install python3</code>{uiText("（macOS：", " (macOS: ")}<code>xcode-select --install</code>{uiText("）", ")")}
      </p>}
    </div>
  );
}

function machineStatus(machineId: string, pairedMac?: boolean) {
  return pairedMac ? macTerminal<MachineStatus>("machineStatus") : invoke<MachineStatus>("machine_status", { machineId });
}

function FleetVitals({ machineId, pairedMac }: { machineId: string; pairedMac?: boolean }) {
  const [status, setStatus] = useState<MachineStatus | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void machineStatus(machineId, pairedMac)
      .then((result) => { if (active) setStatus(result); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [machineId, pairedMac]);

  if (!status) return <p className="fleet-vitals">{failed ? uiText("硬件指标暂不可读", "Hardware metrics unavailable") : uiText("正在读取硬件指标…", "Loading hardware metrics…")}</p>;
  const hasNvidia = status.gpus.some((gpu) => gpu.index !== null);
  const mineGpus = status.gpus.filter((gpu) => (gpu.mine?.length ?? 0) > 0).length;
  return (
    <div className="fleet-vitals">
      {status.os && <span>{status.os}</span>}
      {status.cores != null && <span>CPU {status.cores}{uiText(" 核", status.cores === 1 ? " core" : " cores")}</span>}
      {status.memoryTotal != null && <span>{uiText("内存", "Memory")} {formatCapacity(status.memoryUsed, status.memoryTotal)}</span>}
      {status.gpus.length > 0 && !hasNvidia && <span>{status.gpus.length}{uiText(" 块 GPU", status.gpus.length === 1 ? " GPU" : " GPUs")}</span>}
      {hasNvidia && (
        <span className={mineGpus > 0 ? "fleet-gpu-mine" : undefined}>
          {uiText(`我占用 ${mineGpus}/${status.gpus.length}{uiText(" 块 GPU", status.gpus.length === 1 ? " GPU" : " GPUs")}`, `Using ${mineGpus}/${status.gpus.length} GPUs`)}
        </span>
      )}
    </div>
  );
}

export function MachineFleet({ machines, onDetails, onInstall }: {
  machines: FleetMachine[];
  onDetails: (id: string, button: HTMLButtonElement) => void;
  onInstall?: (id: string) => void;
}) {
  return (
    <div className="fleet-grid">
      {machines.map((machine) => (
        <article key={machine.id} className="fleet-card">
          <button type="button" className="fleet-machine" onClick={(event) => onDetails(machine.id, event.currentTarget)}>
            <span><strong>{machine.name}</strong><small>{machine.address}</small></span>
            <ChevronRight aria-hidden="true" />
          </button>
          <div className="fleet-summary">
            <span className="fleet-state" data-state={machine.state}>
              {machineStateLabels[machine.state]}
            </span>
            {machine.state === "online" && <span>{uiText(`${machine.sessions} 个会话 · ${machine.active} 个运行中 · ${machine.waiting} 个待确认`,
            `${machine.sessions} sessions · ${machine.active} running · ${machine.waiting} waiting`)}</span>}
          </div>
          {machine.state === "online" && <FleetVitals machineId={machine.id} pairedMac={machine.pairedMac} />}
          {machine.state === "online" && <AgentQuotaSummary key={machine.id} machineId={machine.id} pairedMac={machine.pairedMac} availability={machine.agents} />}
          <AgentSetup machine={machine} onInstall={onInstall && !machine.pairedMac ? () => onInstall(machine.id) : undefined} />
        </article>
      ))}
    </div>
  );
}

function MachineOverview({ machineId, pairedMac, sessionTitles, onSelectSession }: {
  machineId: string;
  pairedMac?: boolean;
  sessionTitles?: Record<string, string>;
  onSelectSession?: (sessionId: string) => void;
}) {
  const visible = useSpaceVisibility();
  const [status, setStatus] = useState<MachineStatus | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    let timer: number | undefined;
    async function load(manual: boolean) {
      if (manual) setLoading(true);
      try {
        const result = await machineStatus(machineId, pairedMac);
        if (active) { setStatus(result); setError(""); }
      } catch (error) {
        if (active) setError(message(error));
      } finally {
        if (active) {
          setLoading(false);
          timer = window.setTimeout(() => void load(false), 10_000);
        }
      }
    }
    void load(status === null);
    return () => { active = false; window.clearTimeout(timer); };
  }, [machineId, pairedMac, refresh, visible]);

  return (
    <section className="machine-overview">
      <div className="detail-section-heading">
        <h3>{uiText("系统状态", "System status")}</h3>
        <button type="button" className="icon-button" aria-label={uiText("刷新机器状态", "Refresh machine status")} title={uiText("刷新机器状态", "Refresh machine status")}
          disabled={loading} onClick={() => setRefresh((value) => value + 1)}><RefreshCw /></button>
      </div>
      {error && <p className="detail-inline-error" role="alert">{error}</p>}
      {loading && !status && <p className="detail-empty">{uiText("正在读取机器状态…", "Loading machine status…")}</p>}
      {status && (() => {
        const hasNvidia = status.gpus.some((gpu) => gpu.index !== null);
        const mineGpus = status.gpus.filter((gpu) => (gpu.mine?.length ?? 0) > 0).length;
        return (
        <>
          <dl className="machine-metrics">
            <div><dt>{uiText("系统", "System")}</dt><dd>{[status.os, status.arch].filter(Boolean).join(" · ") || "—"}</dd></div>
            <div><dt>CPU</dt><dd>{status.cores == null ? "—" : status.cores + uiText(" 核", status.cores === 1 ? " core" : " cores")}</dd></div>
            <div><dt>{uiText("1 分钟负载", "1-minute load")}</dt><dd>{status.load ?? "—"}</dd></div>
            <div><dt>{uiText("内存", "Memory")}</dt><dd>{formatCapacity(status.memoryUsed, status.memoryTotal)}</dd></div>
            <div><dt>{uiText("在线", "Online")}</dt><dd>{status.uptime == null ? "—" : formatUptime(status.uptime)}</dd></div>
            {hasNvidia && (
              <div>
                <dt>{uiText("GPU 占用", "GPU usage")}</dt>
                <dd className={mineGpus > 0 ? "gpu-mine-summary" : undefined}>
                  {uiText(`我占用 ${mineGpus}/${status.gpus.length}{uiText(" 块 GPU", status.gpus.length === 1 ? " GPU" : " GPUs")}`, `Using ${mineGpus}/${status.gpus.length} GPUs`)}
                </dd>
              </div>
            )}
          </dl>
          {status.gpus.length > 0 && (
            <div className="gpu-grid" aria-label="GPU">
              {status.gpus.map((gpu, index) => {
                const mine = gpu.mine ?? [];
                const othersCount = gpu.othersCount ?? 0;
                const othersMemory = gpu.othersMemory ?? 0;
                return (
                <article className="gpu-card" data-mine={mine.length > 0 ? "true" : undefined} key={gpu.index ?? index}>
                  <div className="gpu-card-head">
                    <h4 title={gpu.name}>{gpu.index === null ? "" : "#" + gpu.index + " · "}{gpu.name}</h4>
                    {mine.length > 0 && <span className="gpu-mine-badge">{uiText("我的占用", "Mine")}</span>}
                  </div>
                  <div className="gpu-util-label">
                    <span>{uiText("利用率", "Utilization")}</span><strong>{gpu.utilization === null ? "—" : gpu.utilization + "%"}</strong>
                  </div>
                  {gpu.utilization !== null
                    ? <progress max={100} value={gpu.utilization} aria-label={gpu.name + uiText(" 利用率", " utilization")} />
                    : <div className="gpu-track" aria-hidden="true" />}
                  <dl className="gpu-metrics">
                    {gpu.memoryTotal !== null && <div><dt>{uiText("显存", "VRAM")}</dt><dd>{formatCapacity(
                      gpu.memoryUsed === null ? null : gpu.memoryUsed * 1024 ** 2, gpu.memoryTotal * 1024 ** 2,
                    )}</dd></div>}
                    {gpu.temperature !== null && <div><dt>{uiText("温度", "Temperature")}</dt><dd>{gpu.temperature + " °C"}</dd></div>}
                    {gpu.cores !== null && <div><dt>{uiText("核心", "Cores")}</dt><dd>{gpu.cores}</dd></div>}
                  </dl>
                  {mine.length > 0 && (
                    <ul className="gpu-proc-list" aria-label={uiText("我的 GPU 进程", "My GPU processes")}>
                      {mine.map((proc) => {
                        const sessionLabel = proc.sessionId ? (sessionTitles?.[proc.sessionId] || proc.sessionId) : null;
                        return (
                          <li key={proc.pid} className="gpu-proc-item">
                            <span className="gpu-proc-name" title={proc.name}>{proc.name}</span>
                            <span className="gpu-proc-meta">
                              <span>PID {proc.pid}</span>
                              <span>{proc.memory === null ? "—" : formatSize(proc.memory * 1024 ** 2)}</span>
                            </span>
                            {proc.sessionId && (onSelectSession ? (
                              <button type="button" className="gpu-proc-session" title={uiText("跳转到会话：", "Jump to session: ") + sessionLabel}
                                onClick={() => onSelectSession(proc.sessionId!)}>
                                <span>{sessionLabel}</span><ArrowRight aria-hidden="true" />
                              </button>
                            ) : (
                              <span className="gpu-proc-session-label">{sessionLabel}</span>
                            ))}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {othersCount > 0 && (
                    <p className="gpu-others-summary">
                      {uiText(
                        `其他 ${othersCount} 个进程 · ${formatSize(othersMemory * 1024 ** 2)}`,
                        `${othersCount} other ${othersCount === 1 ? "process" : "processes"} · ${formatSize(othersMemory * 1024 ** 2)}`,
                      )}
                    </p>
                  )}
                </article>
                );
              })}
            </div>
          )}
          {(status.gpuNote || !status.gpus.length) &&
            <p className="file-origin">{status.gpuNote ?? uiText("驱动未报告可用 GPU。", "The driver reported no available GPUs.")}</p>}
        </>
        );
      })()}
    </section>
  );
}

function fileFormat(name: string) {
  const extension = name.includes(".") ? name.split(".").at(-1)!.toLowerCase() : "";
  const imageType = imageMime(name);
  if (imageType) return { kind: "image", imageType } as const;
  if (["md", "markdown", "mdx"].includes(extension)) return { kind: "markdown" } as const;
  if (isHtmlFile(name)) return { kind: "html" } as const;
  if (extension === "pdf") return { kind: "pdf" } as const;
  const language = codeFileLanguage(name);
  if (language || ["txt", "csv", "tsv", "log"].includes(extension)
    || ["readme", "license", "makefile"].includes(name.toLowerCase())) return { kind: "text", language } as const;
  return { kind: "unsupported" } as const;
}

function StaticHtmlPreview({ bytes }: { bytes: Uint8Array }) {
  const document = useMemo(() => {
    const sanitized = DOMPurify.sanitize(new TextDecoder().decode(bytes), {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ["script", "form", "iframe", "meta", "link", "base", "object", "embed", "svg", "audio", "video", "source"],
      FORBID_ATTR: ["href", "action", "formaction", "srcset", "poster", "ping", "target"],
    });
    return '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:; base-uri \'none\'; form-action \'none\'">' + sanitized;
  }, [bytes]);
  return <iframe className="preview-html" title={uiText("HTML 文件预览", "HTML preview")} sandbox="" srcDoc={document} />;
}

function FilePreview({ entry, machineId, root, macSessionId, checkSize = true }: {
  entry: RemoteEntry; machineId: string; root: string | null; macSessionId?: string; checkSize?: boolean;
}) {
  const [bytes, setBytes] = useState<Uint8Array<ArrayBuffer> | null>(null);
  const [error, setError] = useState("");
  const format = fileFormat(entry.name);
  const supported = format.kind !== "unsupported";
  const textPreview = ["markdown", "html", "text"].includes(format.kind);
  const tooLarge = checkSize && textPreview && entry.size !== null && entry.size > 2 * 1024 ** 2;

  useEffect(() => {
    if (!supported || tooLarge) return;
    let active = true;
    void readPreviewBytes({ machineId, root, macSessionId }, entry.path)
      .then((data) => {
        if (!active) return;
        if (textPreview && data.byteLength > 2 * 1024 ** 2) setError(uiText("文本文件超过 2 MiB，可下载查看。", "This text file is larger than 2 MiB. Download it to view it."));
        else setBytes(data);
      }).catch((error) => { if (active) setError(message(error)); });
    return () => { active = false; };
  }, [machineId, root, macSessionId, entry.path, supported, tooLarge, textPreview]);

  if (error) return <p className="detail-inline-error" role="alert">{error}</p>;
  if (!supported) return <p className="detail-empty">{uiText("此格式可下载后查看。", "Download this file to view it.")}</p>;
  if (tooLarge) return <p className="detail-empty">{uiText("文本文件超过 2 MiB，可下载查看。", "This text file is larger than 2 MiB. Download it to view it.")}</p>;
  if (!bytes) return <p className="detail-empty">{uiText("正在读取预览…", "Loading preview…")}</p>;
  switch (format.kind) {
    case "image": return <ImagePreview bytes={bytes} mime={format.imageType} name={entry.name} />;
    case "html": return <StaticHtmlPreview bytes={bytes} />;
    case "pdf": return <Suspense fallback={<p className="detail-empty">{uiText("正在加载 PDF…", "Loading PDF…")}</p>}><PdfPreview bytes={bytes} /></Suspense>;
    case "markdown": return <MarkdownPreview text={new TextDecoder().decode(bytes)} path={entry.path} source={{ machineId, root, macSessionId }} />;
    case "text": {
      const text = new TextDecoder().decode(bytes);
      const plain = <pre className="preview-text">{text}</pre>;
      return format.language && bytes.byteLength <= 128 * 1024
        ? <Suspense fallback={plain}><CodeFilePreview text={text} language={format.language} /></Suspense>
        : plain;
    }
  }
}

type TextEditTarget = { machineId: string; root: string | null };
type TextDocument = { text: string; revision: string };

function FileTextEditor({ entry, target, onClose, onSaved }: {
  entry: RemoteEntry; target: TextEditTarget; onClose: () => void; onSaved: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const titleId = useId();
  const [original, setOriginal] = useState<TextDocument | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [discard, setDiscard] = useState(false);
  const { machineId, root } = target;
  const path = entry.path;
  const dirty = original !== null && text !== original.text;

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    let active = true;
    void invoke<TextDocument>("remote_read_text", { machineId, path, root }).then((document) => {
      if (!active) return;
      setOriginal(document);
      setText(document.text);
    }).catch((cause) => { if (active) setError(message(cause)); });
    return () => { active = false; };
  }, [machineId, path, root]);

  useEffect(() => { if (original) editor.current?.focus(); }, [original]);

  function requestClose() {
    if (saving) return;
    if (dirty) setDiscard(true);
    else onClose();
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!original || !dirty || saving || discard) return;
    setSaving(true);
    setError("");
    try {
      await invoke("remote_save_text", { machineId, path, root, revision: original.revision, text });
      onSaved();
    } catch (cause) {
      setError(message(cause));
      setSaving(false);
    }
  }

  return <dialog ref={dialog} className="dialog file-text-dialog" aria-labelledby={titleId} onCancel={(event) => {
    event.preventDefault();
    requestClose();
  }}>
    <header className="dialog-header">
      <h2 id={titleId} title={path}>{uiText("编辑文件", "Edit file")} · {entry.name}</h2>
      <button type="button" className="icon-button" aria-label={uiText("关闭编辑器", "Close editor")} disabled={saving} onClick={requestClose}><X /></button>
    </header>
    <form onSubmit={(event) => void save(event)} onKeyDown={(event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        event.currentTarget.requestSubmit();
      }
    }}>
      {original ? <textarea ref={editor} aria-label={uiText("文件内容", "File content")} value={text} readOnly={saving}
        spellCheck={false} autoCapitalize="none" autoComplete="off" onChange={(event) => setText(event.target.value)} />
        : !error && <p className="detail-empty" role="status">{uiText("正在读取文本…", "Loading text…")}</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {discard && <p className="form-hint" role="status">{uiText("要放弃未保存的修改吗？", "Discard unsaved changes?")}</p>}
      <footer className="dialog-actions">
        {discard ? <>
          <button type="button" onClick={() => { setDiscard(false); editor.current?.focus(); }}>{uiText("继续编辑", "Keep editing")}</button>
          <button type="button" className="danger-button" onClick={onClose}>{uiText("放弃修改", "Discard changes")}</button>
        </> : <>
          <button type="button" disabled={saving} onClick={requestClose}>{uiText("取消", "Cancel")}</button>
          <button className="primary" disabled={!dirty || saving}>{saving ? uiText("保存中…", "Saving…") : uiText("保存", "Save")}</button>
        </>}
      </footer>
    </form>
  </dialog>;
}

function FilePreviewPanel({ entry, download, downloading, openExternal, openingExternal, onReference, onDismiss, editTarget, children }: {
  entry: RemoteEntry; download?: () => void; onReference?: () => void; downloading: boolean; openExternal?: () => void; openingExternal: boolean;
  onDismiss?: () => void; editTarget?: TextEditTarget;
  children: (refresh: number) => ReactNode;
}) {
  const previewRefreshShortcut = usePreviewBinding();
  const returnToTerminal = useContext(TerminalReturn);
  const preview = useRef<HTMLElement>(null);
  const busy = downloading || openingExternal;
  useAndroidBackLayer(preview, () => {
    if (!returnToTerminal) return false;
    if (!busy) returnToTerminal();
    return true;
  });
  const [refresh, setRefresh] = useState(0);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState(false);
  const heading = useId();
  const format = fileFormat(entry.name).kind;
  const canEdit = editTarget && entry.kind === "file" && (format === "markdown" || format === "text") &&
    (entry.size === null || entry.size <= 2 * 1024 ** 2 || refresh > 0);
  return <section ref={preview} className="file-preview" aria-labelledby={heading}>
    <div className="file-preview-window">
      <div className="file-preview-header">
        {androidClient && onDismiss && <button type="button" className="icon-button"
          aria-label={returnToTerminal ? uiText("返回终端", "Back to terminal") : uiText("返回文件列表", "Back to file list")}
          disabled={busy} onClick={returnToTerminal ?? onDismiss}><ArrowLeft aria-hidden="true" /></button>}
        <div className="file-preview-name"><strong id={heading} title={entry.name}>{entry.name}</strong>
          {entry.modifiedAt !== null && <small>{formatDate(entry.modifiedAt)}</small>}
        </div>
        <div className="file-preview-actions">
          {returnToTerminal && onDismiss && <button type="button" className="icon-button" disabled={busy} onClick={onDismiss}
            aria-label={uiText("返回列表", "Back to list")} title={uiText("返回列表", "Back to list")}><FolderOpen /></button>}
          {canEdit && <button type="button" className="icon-button" aria-label={uiText("编辑文件", "Edit file")}
            title={uiText("编辑文件", "Edit file")} onClick={() => { setSaved(false); setEditing(true); }}><Pencil /></button>}
          <button type="button" className="icon-button" aria-label={uiText("刷新预览", "Refresh preview")} data-preview-refresh=""
            aria-keyshortcuts={shortcutAria(previewRefreshShortcut)}
            title={uiText("刷新预览", "Refresh preview") + (previewRefreshShortcut ? " · " + shortcutText(previewRefreshShortcut) : "")} disabled={fileFormat(entry.name).kind === "unsupported"}
            onClick={() => setRefresh((value) => value + 1)}><RefreshCw /></button>
          {openExternal && <button type="button" title={uiText("外部打开", "Open externally")} disabled={openingExternal} onClick={openExternal}>
            <ExternalLink aria-hidden="true" />{openingExternal ? uiText("正在打开", "Opening") : uiText("外部打开", "Open externally")}
          </button>}
          {onReference && <button type="button" className="icon-button" onClick={onReference}
            aria-label={uiText("添加到会话", "Add to session")} title={uiText("添加到会话", "Add to session")}><FilePlus /></button>}
          {download && <button type="button" title={uiText("下载", "Download")} disabled={downloading} onClick={download}>
            <Download aria-hidden="true" />{downloading ? uiText("下载中", "Downloading") : uiText("下载", "Download")}
          </button>}
          {!androidClient && onDismiss && <button type="button" className="icon-button" aria-label={uiText("关闭文件预览", "Close file preview")}
            disabled={downloading || openingExternal} onClick={onDismiss}><X aria-hidden="true" /></button>}
        </div>
      </div>
      <div className="file-preview-body">
        {saved && <p className="file-origin" role="status">{uiText("文件已保存。", "File saved.")}</p>}
        {children(refresh)}
      </div>
    </div>
    {editing && editTarget && <FileTextEditor entry={entry} target={editTarget} onClose={() => setEditing(false)} onSaved={() => {
      setEditing(false);
      setSaved(true);
      setRefresh((value) => value + 1);
    }} />}
  </section>;
}

function useFileDownload(machineId: string, root: string | null) {
  const [downloading, setDownloading] = useState(false);
  const [openingExternal, setOpeningExternal] = useState(false);
  const [notice, setNotice] = useState("");
  async function download(file: RemoteEntry) {
    setDownloading(true);
    setNotice("");
    try {
      const saved = await invoke<boolean>("remote_download", { machineId, path: file.path, root });
      if (saved) setNotice(uiText("已下载 ", "Downloaded ") + file.name);
    } catch (error) {
      setNotice(message(error));
    } finally {
      setDownloading(false);
    }
  }
  async function openExternal(file: RemoteEntry) {
    setOpeningExternal(true);
    setNotice("");
    try {
      await invoke("remote_open_external", { machineId, path: file.path, root });
      setNotice(uiText("已在外部应用中打开 ", "Opened externally ") + file.name);
    } catch (error) {
      setNotice(message(error));
    } finally {
      setOpeningExternal(false);
    }
  }
  async function openDirectory(path: string) {
    setOpeningExternal(true);
    setNotice("");
    try {
      await invoke("open_local_directory", { path, root });
      return true;
    } catch (error) {
      setNotice(message(error));
      return false;
    } finally {
      setOpeningExternal(false);
    }
  }
  return { downloading, openingExternal, notice, setNotice, download, openExternal, openDirectory };
}

function LinkedFilePreview({ machineId, path, readOnly, macSessionId, onDismiss, onOpened, onOpenHtml }: {
  machineId: string; path: string; readOnly?: boolean; macSessionId?: string; onDismiss: () => void; onOpened?: OpenedFile; onOpenHtml?: (path: string) => void;
}) {
  const [target, setTarget] = useState<BrowsePath>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const { downloading, openingExternal, notice, download, openExternal } = useFileDownload(machineId, null);
  const layer = useRef<HTMLDivElement>(null);
  const opened = useRef(onOpened);
  const openHtml = useRef(onOpenHtml);
  opened.current = onOpened;
  openHtml.current = onOpenHtml;
  useAndroidBackLayer(layer, () => {
    if (!downloading && !openingExternal) onDismiss();
    return true;
  });
  useEffect(() => {
    let active = true;
    const request = macSessionId
      ? pairedFiles<BrowsePath>(macSessionId, { kind: "browse", path, base: "" })
      : invoke<BrowsePath>("remote_browse_path", { machineId, path, base: "" });
    void request.then((result) => {
      if (!active) return;
      if (result.kind === "file" && isHtmlFile(result.value.name) && openHtml.current) {
        openHtml.current(result.value.path);
        return;
      }
      setTarget(result);
      opened.current?.(result.value.path, result.kind);
    })
      .catch((reason) => { if (active) setError(message(reason)); });
    return () => { active = false; };
  }, [machineId, path, macSessionId, attempt]);

  const entry = target?.kind === "file" ? target.value : undefined;
  return <div ref={layer} className={"linked-file-preview" + (target?.kind === "directory" ? " linked-directory-preview" : "")}>
    {target?.kind === "directory" ? (
      <>
        <button type="button" className="compact output-preview-back" onClick={onDismiss}>
          <ArrowLeft aria-hidden="true" />{uiText("返回", "Back")}
        </button>
        <FileExplorer machineId={machineId} macSessionId={macSessionId} readOnly={readOnly}
          linkedDirectory={target.value} onOpened={onOpened} onOpenHtml={onOpenHtml} />
      </>
    ) : entry ? (
      <FilePreviewPanel entry={entry} downloading={downloading} openingExternal={openingExternal} onDismiss={onDismiss}
        editTarget={!readOnly && !macSessionId ? { machineId, root: null } : undefined}
        openExternal={macSessionId ? undefined : () => void openExternal(entry)} download={readOnly ? undefined : () => void download(entry)}>
        {(refresh) => <>
          <p className="file-origin"><code>{path}</code></p>
          {notice && <p className="file-origin" role="status">{notice}</p>}
          <FilePreview key={refresh} entry={entry} machineId={machineId} root={null} macSessionId={macSessionId} checkSize={refresh === 0} />
        </>}
      </FilePreviewPanel>
    ) : error ? (
      <div className="detail-empty"><p role="alert">{error}</p>
        <button type="button" onClick={() => { setError(""); setAttempt((value) => value + 1); }}>{uiText("重试", "Retry")}</button>
      </div>
    ) : <p className="detail-empty" role="status">{uiText("正在读取路径…", "Loading path…")}</p>}
  </div>;
}

function FileExplorer({ machineId, session, macSessionId, readOnly, browsing, choosing, onReferenceFile, linkedDirectory, onOpened, onOpenHtml }: {
  machineId: string; session?: SessionInfo; readOnly?: boolean; browsing?: FileBrowsing;
  macSessionId?: string; choosing?: boolean; onReferenceFile?: (path: string) => boolean; linkedDirectory?: Directory; onOpened?: OpenedFile; onOpenHtml?: (path: string) => void;
}) {
  const sessionDirectory = session?.cwd ?? "";
  const root = null;
  const [path, setPath] = useState(linkedDirectory?.path ?? browsing?.path ?? "");
  const [directory, setDirectory] = useState<Directory | null>(linkedDirectory ?? null);
  const [entry, setEntry] = useState<RemoteEntry | null>(browsing?.entry ?? null);
  const explorer = useRef<HTMLElement>(null);
  const directoryTrail = useRef<string[]>([]);
  const list = useRef<HTMLDivElement>(null);
  const restoredScroll = useRef(false);
  const [error, setError] = useState("");
  const { downloading, openingExternal, notice, setNotice, download, openExternal, openDirectory } = useFileDownload(machineId, root);
  const finderAvailable = machineId === "local" && isTauri() && navigator.platform.startsWith("Mac");
  const [changing, setChanging] = useState(false);
  const [editor, setEditor] = useState<NameEditor | null>(null);
  const [changeError, setChangeError] = useState("");
  const [changeStatus, setChangeStatus] = useState("");
  const changeInProgress = useRef(false);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(!linkedDirectory);
  const [pathInput, setPathInput] = useState(path || sessionDirectory || "~");
  const [jumping, setJumping] = useState(false);
  const slowListing = useDelayedFeedback(loading);
  const slowChange = useDelayedFeedback(changing);
  const [jumpError, setJumpError] = useState("");
  const jumpDirectory = useRef<Directory | null>(linkedDirectory ?? null);
  const requestedDirectory = useRef<string>(undefined);
  const opened = useRef(onOpened);
  opened.current = onOpened;
  const directoryPath = directory?.path;
  async function revealInFinder(path: string) {
    if (await openDirectory(path)) onOpened?.(path, "directory");
  }
  useEffect(() => { if (directoryPath) setPathInput(directoryPath); }, [directoryPath]);
  useLayoutEffect(() => {
    if (browsing) {
      browsing.path = path;
      browsing.entry = entry;
    }
  }, [browsing, path, entry]);
  useLayoutEffect(() => {
    if (loading || restoredScroll.current || !list.current) return;
    restoredScroll.current = true;
    if (browsing) list.current.scrollTop = browsing.scrollTop;
  }, [loading, browsing]);

  useEffect(() => {
    if (jumpDirectory.current?.path === path) {
      jumpDirectory.current = null;
      setError("");
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError("");
    const request = macSessionId
      ? pairedFiles<Directory>(macSessionId, { kind: "list", path })
      : invoke<Directory>("remote_directory", { machineId, path: path || sessionDirectory });
    void request.then((result) => {
      if (!active) return;
      setDirectory(result);
      if (path === requestedDirectory.current) {
        requestedDirectory.current = undefined;
        opened.current?.(result.path, "directory");
      }
    })
      .catch((error) => { if (active) setError(message(error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [machineId, sessionDirectory, macSessionId, path, revision]);

  function enter(next: string, loaded?: Directory) {
    if (list.current) list.current.scrollTop = 0;
    if (browsing) browsing.scrollTop = 0;
    if (loaded && path !== next) jumpDirectory.current = loaded;
    setPath(next);
    setDirectory(loaded ?? null);
    setPathInput(next);
    setEntry(null);
    setNotice("");
    setEditor(null);
    setChangeError("");
    setChangeStatus("");
    setJumpError("");
    if (loaded) setError("");
  }

  function visit(next: string, loaded?: Directory) {
    const previous = directory?.path ?? path;
    requestedDirectory.current = loaded || next === previous ? undefined : next;
    if (loaded || next === previous) onOpened?.(next, "directory");
    if (androidClient && previous && previous !== next) {
      const trail = directoryTrail.current;
      const visited = trail.lastIndexOf(next);
      if (visited >= 0) trail.length = visited;
      else trail.push(previous);
    }
    enter(next, loaded);
  }

  function dismissPreview() {
    setEntry(null);
    setNotice("");
    setPathInput(directory?.path ?? (path || sessionDirectory || "~"));
  }

  function openPreview(item: RemoteEntry) {
    if (item.kind === "file" && onOpenHtml && isHtmlFile(item.name)) { onOpenHtml(item.path); return; }
    if (androidClient) setEditor(null);
    setNotice("");
    setEntry(item);
    onOpened?.(item.path, "file");
  }

  useAndroidBackLayer(explorer, () => {
    if (changeInProgress.current || jumping || downloading || openingExternal) return true;
    if (editor) {
      setEditor(null);
      setChangeError("");
      return true;
    }
    if (entry) {
      dismissPreview();
      return true;
    }
    const parent = directoryTrail.current.pop();
    if (!parent) return false;
    enter(parent);
    return true;
  });

  async function jump(event: FormEvent) {
    event.preventDefault();
    const requested = pathInput.trim();
    if (!requested || jumping || changing || loading) return;
    setJumpError("");
    setJumping(true);
    try {
      const base = directory?.path ?? path;
      const result = macSessionId
        ? await pairedFiles<BrowsePath>(macSessionId, { kind: "browse", path: requested, base })
        : await invoke<BrowsePath>("remote_browse_path", { machineId, path: requested, base: base || sessionDirectory });
      if (result.kind === "directory") visit(result.value.path, result.value);
      else {
        openPreview(result.value);
        setPathInput(result.value.path);
      }
    } catch (error) {
      setJumpError(message(error));
    } finally {
      setJumping(false);
    }
  }

  function goUp() {
    if (!directory) return;
    const parent = directory.path.slice(0, directory.path.lastIndexOf("/")) || "/";
    visit(parent);
  }

  async function changeFiles(change: FileChange, status: string) {
    if (changeInProgress.current) return;
    changeInProgress.current = true;
    setChanging(true);
    setChangeError("");
    setChangeStatus("");
    try {
      if (await invoke<boolean>("remote_file_change", { machineId, root, change })) {
        setEditor(null);
        setEntry((current) => current && (
          change.operation === "upload" || change.operation === "rename" ||
          (change.operation === "delete" && change.path === current.path)
        ) ? null : current);
        setChangeStatus(status);
        setRevision((value) => value + 1);
      }
    } catch (error) {
      setChangeError(message(error));
    } finally {
      changeInProgress.current = false;
      setChanging(false);
    }
  }

  function startEditing(item?: RemoteEntry) {
    setChangeError("");
    setChangeStatus("");
    setEditor({ item, name: item?.name ?? "" });
  }

  function submitName(event: FormEvent) {
    event.preventDefault();
    if (!editor || !directory) return;
    if (editor.item) {
      void changeFiles({ operation: "rename", path: editor.item.path, name: editor.name }, uiText("已重命名", "Renamed"));
    } else {
      void changeFiles({ operation: "mkdir", directory: directory.path, name: editor.name }, uiText("已新建文件夹", "Folder created"));
    }
  }

  function addReference(item: RemoteEntry) {
    if (!onReferenceFile || item.kind !== "file") return;
    setNotice(onReferenceFile(item.path)
      ? uiText("已添加到会话 · ", "Added to session · ") + item.name
      : uiText("此文件路径无法插入终端。", "This file path cannot be inserted into the terminal."));
  }

  const canGoUp = directory && directory.path !== "/";
  return (
    <section ref={explorer} className="file-explorer" aria-busy={loading || changing || jumping}>
      {choosing && <p className="file-origin">{uiText("点击文件，将路径添加到会话。", "Select a file to add its path to the session.")}</p>}
      <form className="file-location" onSubmit={(event) => void jump(event)}>
        <button type="button" className="icon-button" aria-label={uiText("上一级目录", "Parent directory")} title={uiText("上一级目录", "Parent directory")}
          disabled={!canGoUp || loading || changing || jumping} onClick={goUp}><ArrowUp /></button>
        <input aria-label={uiText("文件或文件夹路径", "File or folder path")} placeholder={uiText("输入路径", "Enter path")}
          value={pathInput} title={pathInput} spellCheck={false} autoCapitalize="none" autoComplete="off" maxLength={4096}
          onChange={(event) => { setPathInput(event.target.value); setJumpError(""); }} disabled={jumping} />
        <button className="icon-button" aria-label={uiText("转到路径", "Go to path")} title={uiText("转到路径", "Go to path")}
          disabled={!pathInput.trim() || loading || changing || jumping}><ArrowRight /></button>
        {finderAvailable && <button type="button" className={linkedDirectory ? "compact" : "icon-button"} aria-label={uiText("在 Finder 中打开当前目录", "Open current folder in Finder")}
          title={uiText("在 Finder 中打开当前目录", "Open current folder in Finder")} disabled={!directory || loading || openingExternal}
          onClick={() => directory && void revealInFinder(directory.path)}><FolderOpen />{linkedDirectory && uiText("在 Finder 中打开", "Open in Finder")}</button>}
        <button type="button" className="icon-button" aria-label={uiText("刷新文件", "Refresh files")} title={uiText("刷新文件", "Refresh files")}
          disabled={loading || changing || jumping} onClick={() => setRevision((value) => value + 1)}><RefreshCw /></button>
      </form>
      {!readOnly && (
        <div className="file-toolbar">
          <button type="button" disabled={!directory || loading || changing || !!editor}
            onClick={() => directory && void changeFiles({ operation: "upload", directory: directory.path }, uiText("已上传文件", "File uploaded"))}>
            <Upload aria-hidden="true" />{uiText("上传", "Upload")}
          </button>
          <button type="button" disabled={!directory || loading || changing || !!editor} onClick={() => startEditing()}>
            <FolderPlus aria-hidden="true" />{uiText("新建文件夹", "New folder")}
          </button>
        </div>
      )}
      {editor && (
        <form className="file-change-form" onSubmit={submitName}>
          <label>
            <span>{editor.item ? "重命名 " + editor.item.name : uiText("新文件夹名称", "New folder name")}</span>
            <input autoFocus value={editor.name} required disabled={changing}
              onFocus={(event) => { if (editor.item) event.currentTarget.select(); }}
              onChange={(event) => setEditor({ ...editor, name: event.target.value })} />
          </label>
          <div>
            <button type="button" disabled={changing} onClick={() => { setEditor(null); setChangeError(""); }}>{uiText("取消", "Cancel")}</button>
            <button className="primary" disabled={changing || !editor.name.trim() || editor.name === editor.item?.name}>{uiText("保存", "Save")}</button>
          </div>
        </form>
      )}
      {changeError && <p className="detail-inline-error" role="alert">{changeError}</p>}
      {(slowChange || changeStatus) && <p className="file-origin" role="status">{slowChange ? uiText("正在处理文件操作…", "Working on the file operation…") : changeStatus}</p>}
      {error && <p className="detail-inline-error" role="alert">{error}</p>}
      {jumpError && <p className="detail-inline-error" role="alert">{jumpError}</p>}
      {!entry && notice && <p className="file-origin" role="status">{notice}</p>}
      {directory?.partial && <p className="file-origin">{uiText("仅显示部分结果，可从「文件」进入具体目录查看。", "Showing partial results. Open Files to browse a specific directory.")}</p>}
      <div className={"file-content" + (entry ? " with-preview" : "")}>
        <div ref={list} className="file-entries" onScroll={(event) => {
          if (browsing && restoredScroll.current && event.currentTarget.clientHeight) browsing.scrollTop = event.currentTarget.scrollTop;
        }}>
          {slowListing && <p className="detail-empty" role="status">{uiText("正在读取目录…", "Loading directory…")}</p>}
          {!loading && directory?.entries.length === 0 && <p className="detail-empty">{uiText("此目录为空。", "This directory is empty.")}</p>}
          {!loading && directory?.entries.map((item) => (
            <div className="file-entry-line" key={item.path}>
              <button type="button" className="file-row"
                disabled={changing || jumping || item.kind === "symlink" || item.kind === "other"}
                aria-current={entry?.path === item.path}
                title={item.kind === "symlink" ? uiText("符号链接", "Symbolic link") : item.path}
                onClick={() => {
                  if (item.kind === "directory") visit(item.path);
                  else if (choosing && onReferenceFile) addReference(item);
                  else openPreview(item);
                }}>
                {item.kind === "directory" ? <Folder aria-hidden="true" /> : <File aria-hidden="true" />}
                <span>
                  <strong>{item.name}</strong>
                </span>
                {item.kind === "directory" ? <ChevronRight aria-hidden="true" /> : item.size !== null && <small>{formatSize(item.size)}</small>}
              </button>
              {((finderAvailable && item.kind === "directory") || (!readOnly && item.kind !== "other") ||
                (onReferenceFile && !choosing && item.kind === "file")) && (
                <div className="file-actions">
                  {onReferenceFile && !choosing && item.kind === "file" && <button type="button" className="icon-button"
                    disabled={changing || jumping} aria-label={uiText("添加到会话 ", "Add to session ") + item.name}
                    title={uiText("添加到会话", "Add to session")} onClick={() => addReference(item)}><FilePlus /></button>}
                  {finderAvailable && item.kind === "directory" && <button type="button" className="icon-button" disabled={openingExternal}
                    aria-label={uiText("在 Finder 中打开 ", "Open in Finder ") + item.name} title={uiText("在 Finder 中打开", "Open in Finder")}
                    onClick={() => void revealInFinder(item.path)}><FolderOpen /></button>}
                  {!readOnly && <>
                    <button type="button" className="icon-button" disabled={changing || !!editor}
                      aria-label={"重命名 " + item.name} title={uiText("重命名", "Rename")} onClick={() => startEditing(item)}><Pencil /></button>
                    <button type="button" className="icon-button file-delete" disabled={changing || !!editor}
                      aria-label={"删除 " + item.name} title={uiText("删除", "Delete")}
                      onClick={() => void changeFiles({ operation: "delete", path: item.path }, uiText("已删除 ", "Deleted ") + item.name)}><Trash2 /></button>
                  </>}
                </div>
              )}
            </div>
          ))}
        </div>
        {entry && (
          <FilePreviewPanel key={entry.path} entry={entry} downloading={downloading} openingExternal={openingExternal} onDismiss={dismissPreview}
            editTarget={!readOnly && !macSessionId ? { machineId, root } : undefined}
            onReference={onReferenceFile && entry.kind === "file" ? () => addReference(entry) : undefined}
            openExternal={macSessionId ? undefined : () => void openExternal(entry)} download={readOnly ? undefined : () => void download(entry)}>
            {(refresh) => <>
              {notice && <p className="file-origin" role="status">{notice}</p>}
              <FilePreview key={entry.path + ":" + revision + ":" + refresh} entry={entry} machineId={machineId} root={root} macSessionId={macSessionId} checkSize={refresh === 0} />
            </>}
          </FilePreviewPanel>
        )}
      </div>
    </section>
  );
}

export default function RemoteDetails({ initialTab, machineId, host, connected, session, onConnect, onConnectionOptions, onRenameMachine, onRemoveMachine, machineInfo, onInstallAgents, readOnlyFiles, linkedFile, showFiles, chooseFile, onReferenceFile, allowForwarding, onOpenHtml, onOpenWebLink, onForwardRenamed, sessionStats, pairedMac, browsing, sessionTitles, onSelectSession, outputs }: DetailsProps) {
  const macSessionId = pairedMac ? session?.id : undefined;
  const [outputPreview, setOutputPreview] = useState<SessionOutput | null>(null);
  const [tab, setTab] = useState<DetailsTab>(() => {
    if (chooseFile !== undefined) return "files";
    if (initialTab) return initialTab;
    if (browsing?.tab && (browsing.tab !== "link" || linkedFile)) return browsing.tab;
    return linkedFile ? "link" : browsing?.tab === "link" ? "files" : session ? "recent" : "status";
  });
  const linkRequest = useRef(linkedFile?.request);
  useLayoutEffect(() => {
    const request = linkedFile?.request;
    if (request !== linkRequest.current && request !== undefined) setTab("link");
    linkRequest.current = request;
  }, [linkedFile?.request]);
  useLayoutEffect(() => { if (chooseFile !== undefined) setTab("files"); }, [chooseFile]);
  useLayoutEffect(() => { if (showFiles !== undefined) setTab("files"); }, [showFiles]);
  const choosing = chooseFile !== undefined && tab === "files";
  useLayoutEffect(() => { if (browsing && !choosing) browsing.tab = tab; }, [browsing, tab, choosing]);
  const fileView = browsing && !choosing && tab === "files"
    ? (browsing.files ??= { path: "", entry: null, scrollTop: 0 }) : undefined;
  const rememberFile: OpenedFile | undefined = outputs && !choosing
    ? (target, kind) => rememberOutput((tab === "recent" ? outputPreview?.session : undefined) ?? outputs.session, { kind, target }) : undefined;
  return (
    <div className={"remote-details" + (androidClient ? " android-file-pages" : "")}>
      <div className="details-top">
        <span>{host}{session && session.cwd ? " · " + session.cwd : ""}</span>
        {!session && <div className="machine-detail-actions">
          {onRenameMachine && <button type="button" className="text-button" onClick={onRenameMachine}><Pencil aria-hidden="true" />{uiText("修改名称", "Edit name")}</button>}
          {onConnectionOptions && <button type="button" className="text-button" onClick={onConnectionOptions}>{uiText("连接选项", "Connection options")}</button>}
          {onRemoveMachine && <button type="button" className="text-button danger-text" onClick={onRemoveMachine}><Trash2 aria-hidden="true" />{uiText("移除机器", "Remove machine")}</button>}
        </div>}
      </div>
      {!session && tab === "status" && sessionStats && <MachineSessions stats={sessionStats} />}
      {(connected || allowForwarding || outputs) && (
        <div className="detail-tabs" role="group" aria-label={uiText("详情视图", "Detail views")}>
          {session
            ? <button type="button" aria-pressed={tab === "recent"} onClick={() => { setOutputPreview(null); setTab("recent"); }}>{uiText("会话产出", "Session outputs")}</button>
            : <button type="button" aria-pressed={tab === "status"} onClick={() => setTab("status")}>{uiText("机器状态", "Machine status")}</button>}
          {(!pairedMac || macSessionId) && <button type="button" aria-pressed={tab === "files"} onClick={() => setTab("files")}>{uiText("文件", "Files")}</button>}
          {linkedFile && <button type="button" aria-pressed={tab === "link"} onClick={() => setTab("link")}>{uiText("链接预览", "Linked file")}</button>}
          {allowForwarding && <button type="button" aria-pressed={tab === "forwarding"} onClick={() => setTab("forwarding")}>{uiText("端口转发", "Port forwarding")}</button>}
        </div>
      )}
      {tab === "forwarding" ? <PortForwards key={machineId} machineId={machineId} onOpenWebLink={onOpenWebLink} onForwardRenamed={onForwardRenamed} /> : tab === "recent" && outputs ? (
        <>
          <SessionOutputsPanel context={outputs} machineId={machineId} macSessionId={macSessionId} connected={connected}
            openFile={setOutputPreview} hidden={!!outputPreview && connected} />
          {outputPreview && connected && <LinkedFilePreview key={outputPreview.target} machineId={machineId} path={outputPreview.target}
            readOnly={readOnlyFiles || pairedMac} macSessionId={macSessionId} onOpened={rememberFile} onOpenHtml={onOpenHtml && ((path) => onOpenHtml(path, outputPreview.session))} onDismiss={() => setOutputPreview(null)} />}
        </>
      ) : !connected ? (
        <div className="details-disconnected"><p>{onConnect ? uiText("连接这台机器后即可查看详情。", "Connect to this machine to view details.") : uiText("请在 Mac 上恢复这台机器的连接。", "Reconnect this machine on your Mac.")}</p>
          {onConnect && <button type="button" className="primary" onClick={onConnect}>{uiText("连接机器", "Connect to machine")}</button>}
        </div>
      ) : tab === "status" ? <>
        {machineInfo && <AgentSetup machine={machineInfo} onInstall={onInstallAgents} />}
        <MachineOverview machineId={machineId} pairedMac={pairedMac} sessionTitles={sessionTitles} onSelectSession={onSelectSession} />
        <AgentUsage key={machineId} machineId={machineId} pairedMac={pairedMac} />
      </> : tab === "link" && linkedFile ? (
        <LinkedFilePreview key={linkedFile.request} machineId={machineId} path={linkedFile.path}
          readOnly={readOnlyFiles || pairedMac} macSessionId={macSessionId} onOpened={rememberFile} onOpenHtml={onOpenHtml && ((path) => {
            if (browsing) browsing.tab = "files";
            onOpenHtml(path);
          })} onDismiss={() => setTab("files")} />
      ) : (
        <FileExplorer key={choosing ? "choose:" + chooseFile : tab} machineId={machineId} session={session} readOnly={readOnlyFiles || pairedMac} macSessionId={macSessionId}
          browsing={fileView} choosing={choosing} onReferenceFile={onReferenceFile} onOpened={rememberFile} onOpenHtml={choosing ? undefined : onOpenHtml} />
      )}
    </div>
  );
}
