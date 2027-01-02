import { Check, Copy, ExternalLink, FileImage, FileText, Globe, RefreshCw } from "lucide-react";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Dialog } from "./dialog";
import { FilePreviewPanel } from "./file-preview-panel";
import { machineName, type Profile } from "./machines";
import { androidClient, invoke } from "./native";
import { loopbackLink, PortLinkPrompt } from "./port-links";
import { hosted, viewOnlyWorkspace } from "./workspace-client";
import { fileFormat, PreviewContent } from "./preview-content";
import { useSpaceVisibility } from "./retained-space";
import { uiText as t } from "./ui-language";
import "./room-artifacts.css";

export type RoomSource = { machineId: string; anchor: string; label: string; relay: boolean };
export const ArtifactSource = createContext<RoomSource | undefined>(undefined);
/** Use the exchange's anchor even if that session isn't in the current space or running. */
export function roomArtifactSource(endpoint?: { machineId: string; anchor?: string; machine?: Profile; throughMac: boolean }): RoomSource | undefined {
  if (!endpoint?.anchor) return;
  return { anchor: endpoint.anchor, machineId: endpoint.machine?.syncMac ? "local" : endpoint.machineId,
    relay: endpoint.throughMac || !!endpoint.machine?.syncMac,
    label: endpoint.machine ? machineName(endpoint.machine) : endpoint.machineId };
}
type Registration = { group: string; roomId: string; task?: string; ask?: string };
type Entry = { path: string; name: string; kind: "file" | "invalid" | "link"; url?: string };

// Do not pass legacy, relative or malformed locations to the browser, file manager or terminal.
export function roomLocation(path: string): Entry {
  const invalid: Entry = { path, kind: "invalid", name: path };
  if (!path || path !== path.trim() || /\p{Cc}/u.test(path) || Array.from(path).length > 1024) return invalid;
  if (path.startsWith("/") && !path.startsWith("//") && !path.split("/").includes("..")) {
    return { path, kind: "file", name: path.split("/").at(-1) || path };
  }
  if (!/^https?:\/\/[^\s\\/?#][^\s\\]*$/i.test(path) || /%(?:0[\da-f]|1[\da-f]|7f)/i.test(path)) return invalid;
  try {
    const url = new URL(path);
    if (url.username || url.password || url.port === "0" || !url.hostname || path.split("/")[2].includes("@")) return invalid;
    return { path, kind: "link", name: url.host, url: url.href };
  } catch { return invalid; }
}

function CopyAddress({ path }: { path: string }) {
  const [status, setStatus] = useState<"copied" | "failed">();
  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(undefined), 2000);
    return () => window.clearTimeout(timer);
  }, [status]);
  const label = status === "copied" ? t("已复制", "Copied") : status === "failed" ? t("复制失败", "Copy failed") : t("复制地址", "Copy address");
  return <button type="button" className="icon-button room-copy-address" title={label} aria-label={label} onClick={() => {
    void invoke("terminal_clipboard_write", { text: path }).catch(() => navigator.clipboard.writeText(path))
      .then(() => setStatus("copied"), () => setStatus("failed"));
  }}>{status === "copied" ? <Check /> : status === "failed" ? "!" : <Copy />}</button>;
}

function useArtifactSource(attached: boolean) {
  const source = useContext(ArtifactSource);
  return attached && androidClient && source ? { ...source, relay: true } : source;
}

function Thumbnail({ path, group, roomId, task }: Registration & { path: string }) {
  const { machineId, relay, anchor } = useArtifactSource(true) ?? {};
  const ref = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!machineId || !anchor || !ref.current) return;
    let live = true;
    let src = "";
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(item => item.isIntersecting)) return;
      observer.disconnect();
      invoke<ArrayBuffer | number[]>("room_artifact_preview", {
        request: { group, roomId, task: task ?? null, path, anchor, machineId }, relay,
      }).then(bytes => {
        if (!live) return;
        src = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
        setUrl(src);
      }).catch(() => {}); // The full preview exposes the error and retry action.
    });
    observer.observe(ref.current);
    return () => { live = false; observer.disconnect(); if (src) URL.revokeObjectURL(src); };
  }, [group, roomId, task, path, machineId, anchor, relay]);
  return <span ref={ref} className="room-thumb">{url ? <img alt="" src={url} onError={() => setUrl("")} /> : <FileImage />}</span>;
}

export function RoomArtifacts({ paths, attached, ...registration }: Registration & { paths: string[]; attached?: boolean }) {
  const source = useArtifactSource(!!attached);
  const visible = useSpaceVisibility();
  const [selected, select] = useState<{ entry: Entry; scope: string }>();
  const scope = JSON.stringify([registration.group, registration.roomId, registration.task, source?.machineId, source?.anchor]);
  const current = selected && selected.scope === scope && visible && paths.includes(selected.entry.path) ? selected.entry : undefined;
  useEffect(() => { if (selected && !current) select(undefined); }, [selected, current]);
  return <div className="room-files room-artifacts">
    <small>{attached ? t("附件", "Attachments") : t("交付物", "Deliverables")} · {paths.length}</small>
    {paths.map(path => {
      const entry = roomLocation(path);
      const Icon = entry.kind === "link" ? Globe : fileFormat(entry.name).kind === "image" ? FileImage : FileText;
      return <div key={path} className="room-artifact-row">
        <button type="button" className="room-artifact-open" title={path} aria-haspopup="dialog" onClick={() => select({ entry, scope })}>
          {attached && visible && entry.kind === "file" && /\.(png|jpe?g|gif|webp)$/i.test(entry.name)
            ? <Thumbnail {...registration} path={path} /> : <Icon aria-hidden="true" />}
          <span><strong>{attached ? entry.name.replace(/^[1-4]-/, "") : entry.name}</strong>{!attached && <code>{path}</code>}</span>
        </button>
        <CopyAddress path={path} />
      </div>;
    })}
    {current && createPortal(<ArtifactDialog key={scope + ":" + current.path} entry={current} source={source} registration={registration}
      close={() => select(undefined)} />, document.body)}
  </div>;
}

export function ArtifactDialog({ entry, source, registration, close, navigation }: {
  entry: Entry; source?: RoomSource; registration: Registration; close: () => void; navigation?: ReactNode;
}) {
  const { path, name, kind, url } = entry;
  const { group, roomId, task, ask } = registration;
  const { machineId, relay, anchor } = source ?? {};
  const remoteLoopback = url && (hosted() || relay || machineId !== "local") && loopbackLink(url);
  const forward = hosted() && !viewOnlyWorkspace() && !relay && source && remoteLoopback;
  const [error, setError] = useState("");
  const [opening, setOpening] = useState(false);
  const [operation, setOperation] = useState<"download" | "openExternal">();
  const [notice, setNotice] = useState<{ text: string; failed?: boolean }>();
  const active = useRef(true);
  const pending = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const fileAction = async (action: "download" | "openExternal") => {
    if (ask || !source || kind !== "file" || pending.current) return;
    pending.current = true;
    setOperation(action);
    setNotice(undefined);
    try {
      const completed = await invoke<boolean>("room_artifact_action", {
        request: { group, roomId, task: task ?? null, path, anchor, machineId }, relay, action,
      });
      if (active.current && completed) setNotice({ text: action === "download"
        ? t("已下载 ", "Downloaded ") + name : t("已在外部应用中打开 ", "Opened externally ") + name });
    } catch (reason) {
      if (active.current) setNotice({ text: String(reason), failed: true });
    } finally {
      pending.current = false;
      if (active.current) setOperation(undefined);
    }
  };
  const open = async () => {
    if (!url || remoteLoopback || opening) return;
    setOpening(true);
    setError("");
    try { await invoke("open_web_link", { url }); }
    catch (reason) { setError(String(reason)); }
    finally { setOpening(false); }
  };
  const message = kind === "invalid" ? t("地址无效，仅可查看原文。", "Invalid address. Original text only.")
    : remoteLoopback && !forward ? t("此地址指向组所在机器的本地服务，请在该机器上打开。", "This address is local to the group’s machine. Open it there.") : undefined;
  const address = <details open={!!message || !!error || kind === "link"}>
    <summary>{[source?.label, source?.relay && t("经 Mac", "via Mac"), task ?? (!ask && t("白板", "Whiteboard")), ask,
      t("完整地址", "Full address")].filter(Boolean).join(" · ")}</summary>
    <code dir="auto">{path}</code>
  </details>;
  const busy = opening || !!operation;
  return <Dialog title={kind === "invalid" ? (ask ? t("参考资料", "Reference") : t("交付物", "Deliverable")) : name} busy={busy} close={close}
    headerless={kind === "file"} headerAction={<CopyAddress path={path} />}>
    <div className="room-artifact-preview" data-document={kind === "file" || undefined} data-file-panel={kind === "file" || undefined}>
      {kind === "file" ? <FilePreviewPanel entry={{ name, path, kind: "file", size: null, modifiedAt: null }}
        downloading={operation === "download"} openingExternal={operation === "openExternal"}
        download={source && !ask ? () => void fileAction("download") : undefined}
        openExternal={source && !ask ? () => void fileAction("openExternal") : undefined}
        onDismiss={close} dismissLabel={ask ? t("返回决策卡", "Back to decision") : t("返回交付物", "Back to deliverables")}
        actions={<CopyAddress path={path} />}>
        {refresh => <>
          {navigation}
          {address}
          {notice && <p className={notice.failed ? "detail-inline-error" : "file-origin"} role={notice.failed ? "alert" : "status"} data-file-action-notice="">{notice.text}</p>}
          <ArtifactContent key={refresh} entry={entry} source={source} registration={registration} />
        </>}
      </FilePreviewPanel> : <>
        {navigation}
        {address}
        {forward && source && <PortLinkPrompt machineId={source.machineId} machineName={source.label}
          link={forward} onBusy={setOpening} close={close} />}
        {url && !remoteLoopback && <button className="secondary-button" type="button" disabled={opening} onClick={open}>
          <ExternalLink />{t("在浏览器中打开", "Open in browser")}</button>}
        {error && <div className="room-read-error" role="alert">{error}</div>}
        {message && <p className="detail-empty">{message}</p>}
      </>}
    </div>
  </Dialog>;
}

export function ArtifactContent({ entry, source, registration }: { entry: Entry; source?: RoomSource; registration: Registration }) {
  const format = fileFormat(entry.name);
  const [bytes, setBytes] = useState<Uint8Array<ArrayBuffer>>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const supported = format.kind !== "unsupported";
  const { group, roomId, task, ask } = registration;
  const { machineId, relay, anchor } = source ?? {};
  useEffect(() => {
    if (!supported || !machineId || !anchor || (ask && viewOnlyWorkspace())) return;
    let live = true;
    setBytes(undefined);
    setError("");
    invoke<ArrayBuffer | number[]>("room_artifact_preview", {
      request: { group, roomId, task: ask ? { id: task ?? null, ask } : task ?? null, path: entry.path, anchor, machineId }, relay,
    }).then(data => {
      if (!live) return;
      const content = Array.isArray(data) ? Uint8Array.from(data) : new Uint8Array(data);
      if (format.kind !== "pdf" && format.kind !== "image" && content.byteLength > 2 * 1024 ** 2) {
        setError(ask ? t("文本超过 2 MiB，请让成员提供摘录。", "Text exceeds 2 MiB. Ask the member for an excerpt.")
          : t("文本文件超过 2 MiB，可下载查看。", "Text exceeds 2 MiB. Download it to view it."));
      } else setBytes(content);
    }).catch(reason => { if (live) setError(String(reason?.message ?? reason)); });
    return () => { live = false; };
  }, [group, roomId, task, ask, entry.path, machineId, anchor, relay, supported, format.kind, attempt]);
  if (ask && viewOnlyWorkspace()) return <p className="detail-empty">{t("当前设备没有读取工作区文件的权限。", "This device cannot read workspace files.")}</p>;
  if (!source) return <p className="detail-empty">{t("机器不可用，请重新连接后重试。", "Machine unavailable. Reconnect and try again.")}</p>;
  if (!supported) return <p className="detail-empty">{ask ? t("暂不支持预览这种格式，可复制地址。", "No preview for this format. You can copy the address.")
    : t("此格式可下载后查看。", "Download this file to view it.")}</p>;
  if (error) return <div className="room-read-error" role="alert">{error}
    <button className="secondary-button" type="button" onClick={() => retry(attempt + 1)}><RefreshCw />{t("重试", "Retry")}</button></div>;
  if (!bytes) return <p role="status" className="detail-empty">{t("正在读取预览…", "Loading preview…")}</p>;
  if (!bytes.length) return <p className="detail-empty">{t("文件为空。", "Empty file.")}</p>;
  return <PreviewContent format={format} name={entry.name} path={entry.path} bytes={bytes}
    onError={() => setError(t("无法显示图片。", "Could not render image."))} />;
}
