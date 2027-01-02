import { uiText } from "./ui-language";
import { Copy, FilePlus, FolderOpen, LoaderCircle, Upload, X } from "lucide-react";
import { useRef, useState, type RefObject } from "react";
import { hosted } from "./workspace-client";
import { androidClient } from "./native";

export type ContextFiles = { paths: string[]; uploading: boolean; error: string };

export function AddContextFile({ disabled, uploading, onOpen }: {
  disabled: boolean; uploading: boolean; onOpen: () => void;
}) {
  return <button type="button" className="icon-button" aria-label={uiText("添加文件", "Add files")}
    title={uiText("添加会话文件", "Add session files")} disabled={disabled || uploading} aria-haspopup="dialog" onClick={onOpen}>
    {uploading ? <LoaderCircle className="spinner" aria-hidden="true" /> : <FilePlus aria-hidden="true" />}
  </button>;
}

export function ContextFilePicker({ area, nativeOver, disabled, uploading, error, onPickLocal, onBrowse, onFiles }: {
  area: RefObject<HTMLDivElement | null>; nativeOver: boolean; disabled: boolean; uploading: boolean; error: string;
  onPickLocal: () => void; onBrowse: () => void; onFiles: (files: File[], clipboard?: boolean, dropped?: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const webPicker = androidClient && !hosted();
  const [over, setOver] = useState(false);
  return <div className="context-file-picker" onPaste={(event) => {
    event.preventDefault();
    const images = Array.from(event.clipboardData.files).filter((file) => file.type.startsWith("image/"));
    if (!images.length) {
      for (const item of event.clipboardData.items) {
        if (item.kind !== "file" || !item.type.startsWith("image/")) continue;
        const file = item.getAsFile();
        if (file) images.push(file);
      }
    }
    if (!disabled && images.length) onFiles(images, true);
  }}>
    <div ref={area} className="context-file-drop-zone" data-over={!disabled && (nativeOver || over)}
      onDragEnter={(event) => {
        event.preventDefault();
        const acceptsFiles = !disabled && event.dataTransfer.types.includes("Files");
        event.dataTransfer.dropEffect = acceptsFiles ? "copy" : "none";
        setOver(acceptsFiles);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        const acceptsFiles = !disabled && event.dataTransfer.types.includes("Files");
        event.dataTransfer.dropEffect = acceptsFiles ? "copy" : "none";
        setOver(acceptsFiles);
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        if (!disabled && event.dataTransfer.files.length) onFiles(Array.from(event.dataTransfer.files), false, true);
      }}>
      <Upload aria-hidden="true" />
      <strong>{uiText("将文件拖到这里", "Drop files here")}</strong>
      <div ref={(element) => { element?.setAttribute("autofocus", ""); }} className="context-image-paste"
        aria-label={uiText("粘贴剪贴板里的图片", "Paste an image from the clipboard")}
        role="textbox" aria-disabled={disabled} tabIndex={disabled ? -1 : 0} contentEditable={!disabled}
        inputMode="none" suppressContentEditableWarning onBeforeInput={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (!event.metaKey && !event.ctrlKey && (event.key.length === 1 || event.key === "Enter" || event.key === "Backspace" || event.key === "Delete")) {
            event.preventDefault();
          }
        }}>
        {uiText(androidClient ? "或长按此处粘贴图片" : "或按 ⌘V 粘贴图片", androidClient ? "Or touch and hold to paste an image" : "Or press ⌘V to paste an image")}
      </div>
    </div>
    <div className="context-file-options">
      <button type="button" disabled={disabled} onClick={() => webPicker ? input.current?.click() : onPickLocal()}>
        <Upload aria-hidden="true" />{uiText("从本地选择", "Choose local files")}
      </button>
      <button type="button" disabled={disabled} onClick={onBrowse}>
        <FolderOpen aria-hidden="true" />{uiText("从会话目录选择", "Choose from session directory")}
      </button>
    </div>
    {webPicker && <input ref={input} type="file" multiple hidden onChange={(event) => {
      const files = Array.from(event.currentTarget.files ?? []);
      event.currentTarget.value = "";
      if (!disabled && files.length) onFiles(files);
    }} />}
    {uploading && <p role="status"><LoaderCircle className="spinner" aria-hidden="true" />{uiText("正在添加文件…", "Adding files…")}</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

export function fileData(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const data = String(reader.result);
      resolve(data.slice(data.indexOf(",") + 1));
    };
    reader.readAsDataURL(file);
  });
}

export function clipboardImageName(file: File) {
  const subtype = file.type.slice("image/".length).toLowerCase();
  const extension = subtype === "jpeg" ? "jpg" : subtype === "svg+xml" ? "svg"
    : /^[a-z0-9]{1,12}$/.test(subtype) ? subtype : "img";
  return "pasted-image-" + crypto.randomUUID().slice(0, 8) + "." + extension;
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
