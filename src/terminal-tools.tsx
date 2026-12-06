import { uiText } from "./ui-language";
import { Copy, FilePlus, FolderOpen, LoaderCircle, Upload, X } from "lucide-react";
import { useId, useRef, useState, type MouseEvent } from "react";
import { interfaceScale, layoutRect } from "./workbench-scale";

export type ContextFiles = { paths: string[]; uploading: boolean; error: string };

export function AddContextFile({ disabled, uploading, onUpload, onBrowse }: {
  disabled: boolean; uploading: boolean; onUpload: () => void; onBrowse: () => void;
}) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  function place(event: MouseEvent<HTMLButtonElement>) {
    const panel = menu.current;
    if (!panel) return;
    const button = layoutRect(event.currentTarget);
    const scale = interfaceScale();
    panel.style.left = Math.max(8, button.right - Math.min(210, window.innerWidth / scale - 16)) + "px";
    panel.style.top = Math.max(8, Math.min(button.bottom + 4, window.innerHeight / scale - 85)) + "px";
  }

  function choose(action: () => void) {
    menu.current?.hidePopover();
    action();
  }

  return <>
    <button type="button" className="icon-button" aria-label={uiText("添加文件", "Add file")}
      title={uiText("添加会话文件", "Add a session file")} disabled={disabled || uploading} popoverTarget={id} onClick={place}>
      {uploading ? <LoaderCircle className="spinner" aria-hidden="true" /> : <FilePlus aria-hidden="true" />}
    </button>
    <div ref={menu} id={id} popover="auto" className="session-action-menu context-file-menu" role="group"
      aria-label={uiText("添加文件方式", "Ways to add a file")}>
      <button type="button" onClick={() => choose(onUpload)}><Upload aria-hidden="true" />{uiText("从这台设备上传", "Upload from this device")}</button>
      <button type="button" onClick={() => choose(onBrowse)}><FolderOpen aria-hidden="true" />{uiText("从会话目录选择", "Choose from the session directory")}</button>
    </div>
  </>;
}

export function fileReference(path: string) {
  if (/[\u0000-\u001f\u007f-\u009f]/u.test(path)) return null;
  return " " + JSON.stringify(path) + " ";
}

function FileReference({ path, canInsert, onInsert, onDismiss }: {
  path: string; canInsert: boolean; onInsert: (text: string) => void; onDismiss: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  const reference = fileReference(path);

  async function copy() {
    try {
      await navigator.clipboard.writeText(path);
      setCopied(true);
    } catch {
      input.current?.focus();
      input.current?.select();
      setCopied(document.execCommand("copy"));
    }
  }

  return (
    <div className="context-file-row">
      <input ref={input} readOnly value={path} aria-label={uiText("文件路径", "File path")} title={path} onFocus={(event) => event.currentTarget.select()} />
      <button type="button" className="icon-button" onClick={() => void copy()} aria-label={uiText("复制路径", "Copy path")} title={copied ? uiText("已复制", "Copied") : uiText("复制路径", "Copy path")}>
        <Copy aria-hidden="true" />
      </button>
      {reference !== null && (
        <button type="button" className="compact" disabled={!canInsert} onClick={() => onInsert(reference)}>{uiText("插入路径", "Insert path")}</button>
      )}
      <button type="button" className="icon-button" aria-label={uiText("收起路径", "Hide paths")} title={uiText("收起路径", "Hide paths")} onClick={onDismiss}><X aria-hidden="true" /></button>
      {copied && <span className="context-copy-status" role="status">{uiText("路径已复制", "Path copied")}</span>}
    </div>
  );
}

export function ContextFileList({ files, canInsert, onInsert, onRemove, onClearError }: {
  files: ContextFiles;
  canInsert: boolean;
  onInsert: (text: string) => void;
  onRemove: (path: string) => void;
  onClearError: () => void;
}) {
  if (!files.uploading && !files.error && !files.paths.length) return null;
  return (
    <section className="context-files" aria-label={uiText("会话文件", "Session files")}>
      {files.uploading && <p role="status">{uiText("正在添加文件…", "Adding file…")}</p>}
      {files.error && <p role="alert">{files.error}
        <button type="button" className="text-button" onClick={onClearError}>{uiText("关闭提示", "Dismiss notice")}</button>
      </p>}
      {files.paths.map((path) => <FileReference key={path} path={path} canInsert={canInsert}
        onInsert={onInsert} onDismiss={() => onRemove(path)} />)}
    </section>
  );
}
