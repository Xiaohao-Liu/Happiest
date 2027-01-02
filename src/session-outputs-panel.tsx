import { FileDownload } from "./file-download";
import { File, FileArchive, FileCode, FileImage, FileSpreadsheet, FileText, FileVideo, Folder, Globe, Music2, RefreshCw, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { pollWhileVisible } from "./activity-state";
import { outputKey, pruneMissingOutputs, removeSessionOutput, useSessionOutputs, type SessionOutput } from "./session-outputs";
import { uiText } from "./ui-language";

export type OutputContext = {
  session: string;
  members?: ReadonlyMap<string, string>;
  openWeb: (output: SessionOutput) => void;
};

function formatOutput(output: SessionOutput) {
  const { kind, target } = output;
  if (kind === "web") {
    const url = new URL(target);
    const title = typeof output.title === "string" ? output.title.trim() : "";
    const address = url.pathname + url.search + url.hash;
    return { Icon: Globe, title: title || url.host, subtitle: title ? url.host + address : address };
  }
  const title = target.split("/").filter(Boolean).at(-1) ?? "/";
  const extension = title.split(".").at(-1)?.toLowerCase() ?? "";
  const fileIcons = [
    [FileImage, /^(png|jpe?g|gif|svg|webp|avif|heic|bmp|ico|tiff?)$/],
    [FileCode, /^(html?|css|[cm]?[jt]sx?|json|ya?ml|py|rs|sh|sql|xml|toml|ipynb)$/],
    [FileSpreadsheet, /^(csv|tsv|xlsx?|ods|parquet)$/],
    [FileText, /^(md|mdx|pdf|txt|docx?|rtf|tex|log)$/],
    [FileArchive, /^(zip|7z|gz|tgz|tar|rar|bz2|xz)$/],
    [FileVideo, /^(mp4|mov|mkv|webm)$/],
    [Music2, /^(mp3|wav|ogg|m4a|flac)$/],
  ] as const;
  const Icon = kind === "directory" ? Folder : fileIcons.find(([, pattern]) => pattern.test(extension))?.[0] ?? File;
  return { Icon, title, subtitle: target };
}

export function SessionOutputsPanel({ context, machineId, macSessionId, connected, openFile, hidden }: {
  context: OutputContext;
  machineId: string;
  macSessionId?: string;
  connected: boolean;
  openFile: (output: SessionOutput) => void;
  hidden: boolean;
}) {
  const [group, setGroup] = useState(false);
  const [revision, setRevision] = useState(0);
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState(false);
  const groupView = group && !!context.members;
  const entries = useSessionOutputs().filter(({ session }) => groupView ? context.members!.has(session) : session === context.session);
  const fileSignature = JSON.stringify(entries.filter(({ kind }) => kind !== "web").map(outputKey).sort());
  const latest = useRef(entries);
  latest.current = entries;

  useEffect(() => {
    setChecking(false);
    setFailed(false);
    if (!connected || fileSignature === "[]") return;
    const controller = new AbortController();
    let pending = false;
    const stop = pollWhileVisible(() => {
      if (pending || controller.signal.aborted) return;
      pending = true;
      setChecking(true);
      void pruneMissingOutputs(machineId, latest.current, macSessionId, controller.signal)
        .then(() => { if (!controller.signal.aborted) setFailed(false); })
        .catch(() => { if (!controller.signal.aborted) setFailed(true); })
        .finally(() => {
          pending = false;
          if (!controller.signal.aborted) setChecking(false);
        });
    }, 30_000);
    return () => { controller.abort(); stop(); };
  }, [machineId, macSessionId, connected, fileSignature, revision]);

  return <section className="session-outputs" hidden={hidden} aria-label={uiText("会话产出", "Session outputs")}>
    <header className="session-outputs-toolbar">
      {context.members && <div className="detail-tabs" role="group" aria-label={uiText("产出范围", "Output scope")}>
        <button type="button" aria-pressed={!groupView} onClick={() => setGroup(false)}>{uiText("当前会话", "This session")}</button>
        <button type="button" aria-pressed={groupView} onClick={() => setGroup(true)}>{uiText("Tied 组", "Tied group")}</button>
      </div>}
      <button type="button" className="icon-button" disabled={!connected || checking || fileSignature === "[]"}
        aria-label={uiText("检查文件是否存在", "Check whether files still exist")} title={uiText("检查文件是否存在", "Check whether files still exist")}
        onClick={() => setRevision((value) => value + 1)}><RefreshCw aria-hidden="true" /></button>
    </header>
    {failed && <p className="file-origin" role="status">{uiText("暂时无法检查部分文件，已保留记录。", "Some files could not be checked. Their history was kept.")}</p>}
    {!entries.length && <p className="detail-empty">{uiText("从会话打开的网页、文件和文件夹会显示在这里。", "Web pages, files, and folders opened from the session appear here.")}</p>}
    <div className="file-entries">
      {entries.map((output) => {
        const { Icon, title, subtitle } = formatOutput(output);
        const web = output.kind === "web";
        const remove = uiText("移除此记录", "Remove history entry");
        return <div className="file-entry-line session-output-line" key={outputKey(output)}>
          <button type="button" className="file-row session-output-row" title={output.target} disabled={!connected && !web}
            onClick={() => web ? context.openWeb(output) : openFile(output)}>
            <Icon aria-hidden="true" />
            <span><strong>{title}</strong><small>{subtitle}</small></span>
            {groupView && <small title={context.members?.get(output.session)}>{context.members?.get(output.session)}</small>}
          </button>
          {output.kind === "file" && <FileDownload machineId={machineId} macSessionId={macSessionId} path={output.target} disabled={!connected} />}
          <button type="button" className="icon-button" aria-label={remove + " · " + title} title={remove}
            onClick={() => removeSessionOutput(output)}><X aria-hidden="true" /></button>
        </div>;
      })}
    </div>
  </section>;
}
