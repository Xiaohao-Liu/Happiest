import { isTauri } from "@tauri-apps/api/core";
import { ArrowUp, File, FileText, Folder, LoaderCircle, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Dialog } from "./dialog";
import type { OverleafTree } from "./overleaf-controller";
import { useSessionFileDrop } from "./session-file-drop";
import { fileData } from "./terminal-tools";
import { uiText as t } from "./ui-language";

export type FileAction =
  | { kind: "queueDelete"; path: string; description: string }
  | { kind: "queueUpload"; folder: string; description: string; files: { name: string; data: string }[] }
  | { kind: "queueUpload"; folder: string; description: string; dropId: string };

export function OverleafFileManager({ name, tree, initialFolder, writable, openFile, queue, close }: {
  name: string; tree?: OverleafTree; initialFolder: string; writable: boolean;
  openFile: (path: string) => void; queue: (action: FileAction) => Promise<void>; close: () => void;
}) {
  const [folder, setFolder] = useState(initialFolder);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const working = useRef(false);
  const drop = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const files = tree?.files ?? [];
  let present = folder;
  for (; present && !files.some(({ path }) => path === present || path.startsWith(present + "/"));) {
    present = present.slice(0, Math.max(0, present.lastIndexOf("/")));
  }
  const prefix = present ? present + "/" : "";
  const entries = new Map<string, { name: string; path: string; directory: boolean; text: boolean }>();
  for (const entry of files) {
    if (!entry.path.startsWith(prefix) || entry.path === present) continue;
    const [label, child] = entry.path.slice(prefix.length).split("/");
    if (!label || child && entries.has(label)) continue;
    entries.set(label, { name: label, path: prefix + label, directory: Boolean(child || entry.directory), text: entry.text });
  }
  const ordered = [...entries.values()].sort((left, right) => Number(right.directory) - Number(left.directory)
    || left.name.localeCompare(right.name, undefined, { numeric: true }));

  async function request(action: () => FileAction | Promise<FileAction>) {
    if (working.current || !writable) return;
    working.current = true;
    setBusy(true);
    setError("");
    try { await queue(await action()); }
    catch (failure) { setError(String(failure)); }
    finally { working.current = false; setBusy(false); }
  }

  function upload(files: File[]) {
    if (!files.length) return;
    void request(async () => {
      if (files.length > 20 || files.reduce((size, file) => size + file.size, 0) > 20 * 1024 * 1024) {
        throw new Error(t("每次最多上传 20 个文件，合计不超过 20 MiB。", "Choose up to 20 files totaling at most 20 MiB."));
      }
      return { kind: "queueUpload", folder: present, description: t("上传本地文件", "Upload local files"),
        files: await Promise.all(files.map(async (file) => ({ name: file.name, data: await fileData(file) }))) };
    });
  }

  const nativeOver = useSessionFileDrop(drop, writable && !busy, (dropId) => void request(() => ({
    kind: "queueUpload", folder: present, description: t("上传拖入的文件", "Upload dropped files"), dropId,
  })), true);

  return <Dialog wide title={t("Overleaf 文件管理", "Overleaf file manager")} busy={busy} close={close}>
    <div className="overleaf-manager">
      <div className="overleaf-manager-path">
        {present && <button className="icon-button" type="button" disabled={busy} aria-label={t("上一级文件夹", "Parent folder")}
          onClick={() => setFolder(present.slice(0, Math.max(0, present.lastIndexOf("/"))))}><ArrowUp aria-hidden="true" /></button>}
        <strong title={name}>{name}</strong><code title={prefix}>/{present}</code>
      </div>
      <ul className="overleaf-manager-files" aria-label={t("当前文件夹内容", "Current folder contents")}>
        {ordered.map((entry) => {
          const Icon = entry.directory ? Folder : entry.text ? FileText : File;
          return <li key={entry.path}>
            <button type="button" className="overleaf-manager-entry" title={entry.path} disabled={busy}
              onClick={() => entry.directory ? setFolder(entry.path) : openFile(entry.path)}>
              <Icon aria-hidden="true" /><span>{entry.name}</span>
            </button>
            {writable && <button type="button" className="icon-button" disabled={busy}
              aria-label={t(`删除 ${entry.name}`, `Delete ${entry.name}`)} title={t("删除", "Delete")}
              onClick={() => void request(() => ({ kind: "queueDelete", path: entry.path,
                description: entry.directory ? t("从项目中删除文件夹", "Delete folder from project") : t("从项目中删除文件", "Delete file from project"),
              }))}><Trash2 aria-hidden="true" /></button>}
          </li>;
        })}
      </ul>
      {!ordered.length && <p className="settings-note">{tree ? t("空文件夹", "Empty folder") : t("正在读取文件…", "Loading files…")}</p>}
      {writable && <div ref={drop} className="context-file-drop-zone overleaf-manager-drop" data-over={!busy && (nativeOver || over)}
        onDragOver={(event) => { event.preventDefault(); setOver(!busy && event.dataTransfer.types.includes("Files")); }}
        onDragLeave={(event) => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setOver(false); }}
        onDrop={(event) => { event.preventDefault(); setOver(false); if (!isTauri()) upload(Array.from(event.dataTransfer.files)); }}>
        <Upload aria-hidden="true" /><span>{t("拖入文件上传到当前文件夹", "Drop files to upload into this folder")}</span>
        <button type="button" className="compact" disabled={busy} onClick={() => picker.current?.click()}>{t("选择本地文件", "Choose local files")}</button>
        <input ref={picker} type="file" multiple hidden onChange={(event) => {
          const picked = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          upload(picked);
        }} />
      </div>}
      {busy && <p role="status" className="settings-note"><LoaderCircle className="spinner" /> {t("正在准备审批…", "Preparing review…")}</p>}
      {error && <p role="alert" className="detail-inline-error">{error}</p>}
    </div>
  </Dialog>;
}
