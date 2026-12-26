import { Check, Copy, ExternalLink, FileImage, FileText, Globe, RefreshCw } from "lucide-react";
import { createContext, useContext, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Dialog } from "./dialog";
import { invoke } from "./native";
import { loopbackLink } from "./port-links";
import { fileFormat, PreviewContent } from "./preview-content";
import { useSpaceVisibility } from "./retained-space";
import { uiText as t } from "./ui-language";
import "./room-artifacts.css";

export type RoomSource = { machineId: string; anchor: string; label: string; relay: boolean };
export const ArtifactSource = createContext<RoomSource | undefined>(undefined);
type Registration = { group: string; roomId: string; task?: string };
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

export function RoomArtifacts({ paths, ...registration }: Registration & { paths: string[] }) {
  const source = useContext(ArtifactSource);
  const visible = useSpaceVisibility();
  const [selected, select] = useState<{ entry: Entry; scope: string }>();
  const scope = JSON.stringify([registration.group, registration.roomId, registration.task, source?.machineId, source?.anchor]);
  const current = selected && selected.scope === scope && visible && paths.includes(selected.entry.path) ? selected.entry : undefined;
  useEffect(() => { if (selected && !current) select(undefined); }, [selected, current]);
  return <div className="room-files room-artifacts">
    <small>{t("交付物", "Deliverables")} · {paths.length}</small>
    {paths.map(path => {
      const entry = roomLocation(path);
      const Icon = entry.kind === "link" ? Globe : fileFormat(entry.name).kind === "image" ? FileImage : FileText;
      return <div key={path} className="room-artifact-row">
        <button type="button" className="room-artifact-open" title={path} aria-haspopup="dialog" onClick={() => select({ entry, scope })}>
          <Icon aria-hidden="true" /><span><strong>{entry.name}</strong><code>{path}</code></span>
        </button>
        <CopyAddress path={path} />
      </div>;
    })}
    {current && createPortal(<ArtifactDialog entry={current} source={source} registration={registration}
      close={() => select(undefined)} />, document.body)}
  </div>;
}

function ArtifactDialog({ entry, source, registration, close }: {
  entry: Entry; source?: RoomSource; registration: Registration; close: () => void;
}) {
  const { path, name, kind, url } = entry;
  const { group, roomId, task } = registration;
  const { machineId, relay, anchor } = source ?? {};
  const remoteLoopback = url && (relay || machineId !== "local") && loopbackLink(url);
  const format = fileFormat(name);
  const [bytes, setBytes] = useState<Uint8Array<ArrayBuffer>>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const [opening, setOpening] = useState(false);
  const supported = kind === "file" && format.kind !== "unsupported";
  useEffect(() => {
    if (!supported || !machineId || !anchor) return;
    let live = true;
    setBytes(undefined);
    setError("");
    invoke<ArrayBuffer | number[]>("room_artifact_preview", {
      request: { group, roomId, task: task ?? null, path, anchor, machineId }, relay,
    }).then(data => {
      if (!live) return;
      const content = Array.isArray(data) ? Uint8Array.from(data) : new Uint8Array(data);
      if (format.kind !== "pdf" && format.kind !== "image" && content.byteLength > 2 * 1024 ** 2) {
        setError(t("文本文件超过 2 MiB。", "Text exceeds 2 MiB."));
      } else setBytes(content);
    }).catch(reason => { if (live) setError(String(reason?.message ?? reason)); });
    return () => { live = false; };
  }, [group, roomId, task, path, machineId, anchor, relay, supported, format.kind, attempt]);
  const open = async () => {
    if (!url || remoteLoopback || opening) return;
    setOpening(true);
    setError("");
    try { await invoke("open_web_link", { url }); }
    catch (reason) { setError(String(reason)); }
    finally { setOpening(false); }
  };
  const message = kind === "invalid" ? t("地址无效，仅可查看原文。", "Invalid address. Original text only.")
    : remoteLoopback ? t("此地址指向组所在机器的本地服务，请在该机器上打开。", "This address is local to the group’s machine. Open it there.")
    : kind === "file" && !source ? t("机器不可用，请重新连接后重试。", "Machine unavailable. Reconnect and try again.")
    : kind === "file" && !supported ? t("暂不支持预览此类型。", "No preview for this file type.") : undefined;
  return <Dialog title={kind === "invalid" ? t("交付物", "Deliverable") : name} busy={false} close={close}
    headerAction={<CopyAddress path={path} />}>
    <div className="room-artifact-preview" data-document={supported && !!source || undefined}>
      <details open={!!message || !!error || kind === "link"}>
        <summary>{[source?.label, source?.relay && t("经 Mac", "via Mac"), task ?? t("白板", "Whiteboard"),
          t("完整地址", "Full address")].filter(Boolean).join(" · ")}</summary>
        <code dir="auto">{path}</code>
      </details>
      {url && !remoteLoopback && <button className="secondary-button" type="button" disabled={opening} onClick={open}>
        <ExternalLink />{t("在浏览器中打开", "Open in browser")}</button>}
      {error && <div className="room-read-error" role="alert">{error}
        {supported && <button className="secondary-button" type="button" onClick={() => retry(attempt + 1)}>
          <RefreshCw />{t("重试", "Retry")}</button>}</div>}
      {message ? <p className="detail-empty">{message}</p> : supported && !error && <div className="file-preview-body">
        {!bytes ? <p role="status" className="detail-empty">{t("正在读取预览…", "Loading preview…")}</p>
          : !bytes.length ? <p className="detail-empty">{t("文件为空。", "Empty file.")}</p>
          : <PreviewContent format={format} name={name} path={path} bytes={bytes} onError={() => setError(t("无法显示图片。", "Could not render image."))} />}
      </div>}
    </div>
  </Dialog>;
}
