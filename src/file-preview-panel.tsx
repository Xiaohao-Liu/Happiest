import { ArrowLeft, Download, ExternalLink, FilePlus, FolderOpen, Pencil, RefreshCw, X } from "lucide-react";
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { androidClient, invoke } from "./native";
import { uiText } from "./ui-language";
import { fileFormat } from "./preview-content";
import { shortcutAria, shortcutText, usePreviewBinding } from "./workbench-shortcuts";
import { TerminalReturn, useAndroidBackLayer } from "./back-navigation";

export type RemoteEntry = {
  name: string;
  path: string;
  kind: "directory" | "file" | "symlink" | "other";
  size: number | null;
  modifiedAt: number | null;
};

function message(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return uiText("操作失败。", "The operation failed.");
}

function formatDate(seconds: number) {
  return new Date(seconds * 1000).toLocaleString(uiText("zh-CN", "en"), { dateStyle: "medium", timeStyle: "short" });
}

export type TextEditTarget = { machineId: string; root: string | null };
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

export function FilePreviewPanel({ entry, download, downloading, openExternal, openingExternal, onReference, onDismiss, editTarget, actions, dismissLabel, children }: {
  entry: RemoteEntry; download?: () => void; onReference?: () => void; downloading: boolean; openExternal?: () => void; openingExternal: boolean;
  onDismiss?: () => void; editTarget?: TextEditTarget; actions?: ReactNode; dismissLabel?: string;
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
          data-file-preview-close="" aria-label={dismissLabel ?? (returnToTerminal ? uiText("返回终端", "Back to terminal") : uiText("返回文件列表", "Back to file list"))}
          disabled={busy} onClick={returnToTerminal ?? onDismiss}><ArrowLeft aria-hidden="true" /></button>}
        <div className="file-preview-name"><strong id={heading} title={entry.name}>{entry.name}</strong>
          {entry.modifiedAt !== null && <small>{formatDate(entry.modifiedAt)}</small>}
        </div>
        <div className="file-preview-actions">
          {actions}
          {returnToTerminal && onDismiss && <button type="button" className="icon-button" disabled={busy} onClick={onDismiss}
            aria-label={uiText("返回列表", "Back to list")} title={uiText("返回列表", "Back to list")}><FolderOpen /></button>}
          {canEdit && <button type="button" className="icon-button" aria-label={uiText("编辑文件", "Edit file")}
            title={uiText("编辑文件", "Edit file")} onClick={() => { setSaved(false); setEditing(true); }}><Pencil /></button>}
          <button type="button" className="icon-button" aria-label={uiText("刷新预览", "Refresh preview")} data-preview-refresh=""
            aria-keyshortcuts={shortcutAria(previewRefreshShortcut)}
            title={uiText("刷新预览", "Refresh preview") + (previewRefreshShortcut ? " · " + shortcutText(previewRefreshShortcut) : "")} disabled={busy || fileFormat(entry.name).kind === "unsupported"}
            onClick={() => setRefresh((value) => value + 1)}><RefreshCw /></button>
          {openExternal && <button type="button" aria-label={uiText("外部打开", "Open externally")} title={uiText("外部打开", "Open externally")} disabled={busy} onClick={openExternal}>
            <ExternalLink aria-hidden="true" />{openingExternal ? uiText("正在打开", "Opening") : uiText("外部打开", "Open externally")}
          </button>}
          {onReference && <button type="button" className="icon-button" onClick={onReference}
            aria-label={uiText("添加到会话", "Add to session")} title={uiText("添加到会话", "Add to session")}><FilePlus /></button>}
          {download && <button type="button" title={uiText("下载", "Download")} disabled={busy} onClick={download}>
            <Download aria-hidden="true" />{downloading ? uiText("下载中", "Downloading") : uiText("下载", "Download")}
          </button>}
          {!androidClient && onDismiss && <button type="button" className="icon-button" data-file-preview-close="" aria-label={uiText("关闭文件预览", "Close file preview")}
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

