import { isTauri } from "@tauri-apps/api/core";
import { FileText, Paperclip, X } from "lucide-react";
import { useRef, useState, type ClipboardEvent, type DragEvent } from "react";
import { invoke } from "./native";
import { useSessionFileDrop } from "./session-file-drop";
import type { RoomCall } from "./tied-room";
import { uiText as t } from "./ui-language";

type Attachment = { name: string; data: string };
const limit = 4 * 1024 * 1024;
const size = (f: Attachment) => f.data.length * 3 / 4 - (f.data.endsWith("==") ? 2 : f.data.endsWith("=") ? 1 : 0);
const total = (files: Attachment[]) => files.reduce((sum, f) => sum + size(f), 0);

function encode(file: File): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, data: String(reader.result).split(",")[1]! });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function useRoomAttachments(call: RoomCall, group: string, enabled: boolean, busy: boolean, error: (message: string) => void) {
  const area = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [loading, setLoading] = useState(false);
  const [hover, setHover] = useState(false);
  const pending = useRef(false);
  const last = useRef<{ key: string; id: string } | undefined>(undefined);
  const disabled = !enabled || busy || loading;
  const add = async (input: File[] | string) => {
    if (disabled || pending.current) return;
    pending.current = true;
    setLoading(true);
    error("");
    try {
      const check = (count: number, bytes: number) => {
        if (count + files.length > 4 || bytes + total(files) > limit)
          throw Error(t("每条最多 4 个附件，合计不超过 4 MiB。", "Up to 4 files, 4 MiB total per message."));
      };
      if (typeof input !== "string") check(input.length, input.reduce((sum, f) => sum + f.size, 0));
      const batch = typeof input === "string" ? await invoke<Attachment[]>("room_drop_files", { dropId: input }) : await Promise.all(input.map(encode));
      check(batch.length, total(batch));
      last.current = undefined;
      setFiles([...files, ...batch]);
    } catch (reason) { error(reason instanceof Error ? reason.message : String(reason)); }
    finally { pending.current = false; setLoading(false); }
  };
  const over = useSessionFileDrop(area, !disabled, id => void add(id));
  const send = async (payload: object) => {
    if (pending.current) throw Error(t("请稍候。", "Please wait."));
    pending.current = true;
    try {
      if (!files.length) return await call(group, "room_user", payload);
      const key = JSON.stringify([group, payload]);
      if (last.current?.key !== key) last.current = { key, id: crypto.randomUUID() };
      const messageId = last.current.id;
      const reply = await call<{ messageId?: string }>(group, "room_user", { ...payload, messageId, attachments: files });
      if (reply?.messageId !== messageId) throw Error(t("未确认附件送达，请检查 Room。", "Attachment delivery unconfirmed. Check the Room."));
      last.current = undefined;
      setFiles([]);
    } catch (reason) {
      if (reason && typeof reason === "object" && "message" in reason) throw String(reason.message);
      throw reason;
    } finally { pending.current = false; }
  };
  const label = t("添加附件", "Attach files");
  return {
    loading, send, fallback: files.length ? t("附件", "Attachments") + " · " + files.map(f => f.name).join(", ") : "",
    props: {
      ref: area, "data-file-over": over || hover || undefined,
      onPaste(e: ClipboardEvent) {
        if (e.clipboardData.files.length) { e.preventDefault(); void add(Array.from(e.clipboardData.files)); }
      },
      onDragOver(e: DragEvent) {
        if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); e.stopPropagation(); setHover(true); }
      },
      onDragLeave() { setHover(false); },
      onDrop(e: DragEvent) {
        setHover(false);
        if (!e.dataTransfer.files.length) return;
        e.preventDefault(); e.stopPropagation();
        if (!isTauri()) void add(Array.from(e.dataTransfer.files));
      },
    },
    button: <>
      <input ref={picker} type="file" hidden multiple disabled={disabled} onChange={e => {
        if (e.target.files?.length) void add(Array.from(e.target.files));
        e.target.value = "";
      }} />
      <button type="button" className="icon-button room-attach" disabled={disabled} aria-label={label}
        title={label + t(" · 最多 4 个，合计 4 MiB", " · 4 files, 4 MiB total")} onClick={() => picker.current?.click()}><Paperclip /></button>
    </>,
    tray: (loading || !!files.length) && <div className="room-file-tray">
      {files.map((item, index) => {
        const image = item.name.match(/\.(png|jpe?g|gif|webp)$/i)?.[1];
        return <button type="button" key={index} disabled={disabled} title={item.name}
          aria-label={t("移除 ", "Remove ") + item.name} onClick={() => {
            last.current = undefined; setFiles(files.filter((_, i) => i !== index)); error("");
          }}>
          {image ? <img alt="" src={`data:image/${image};base64,${item.data}`} /> : <FileText />}
          <span>{item.name}</span><X />
        </button>;
      })}
      {loading && <small role="status">{t("正在读取…", "Reading…")}</small>}
    </div>,
  };
}
