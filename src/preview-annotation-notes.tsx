import { Trash2, X } from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useRef, useState } from "react";
import { invoke } from "./native";

export type AnnotationAnchor = { key: string; found: boolean; x: number | null; y: number | null; width: number };
export type NoteInput = { key: string; number: number; selector: string; note: string; dark: boolean; language: string };

export function AnnotationNumber({ children }: { children: number }) {
  return <span className="annotation-number" aria-hidden="true">{children}</span>;
}

export function AnnotationEditor() {
  const [input, setInput] = useState<NoteInput | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const pending = useRef(Promise.resolve<unknown>(null));
  useEffect(() => {
    let cancelled = false;
    const changes = listen<NoteInput>("preview-note-state", ({ payload }) => { if (!cancelled) setInput(payload); }, { target: getCurrentWebview().label });
    void changes.then(() => invoke<NoteInput | null>("web_preview_design", { id: "", action: "note_state" }))
      .then((value) => { if (!cancelled && value) setInput(value); }).catch(() => {});
    return () => { cancelled = true; void changes.then((stop) => stop()).catch(() => {}); };
  }, []);
  useEffect(() => {
    if (input) document.documentElement.dataset.theme = input.dark ? "dark" : "light";
  }, [input?.dark]);
  useEffect(() => { editor.current?.focus(); }, [input?.key]);
  if (!input) return null;

  const t = (zh: string, en: string) => input.language === "en" ? en : zh;
  function act(action: string, noteText?: string) {
    const noteKey = input?.key;
    pending.current = pending.current.catch(() => {}).then(() => invoke("web_preview_design", { id: "", action, noteKey, noteText }));
    void pending.current.catch(() => {});
  }
  return <section className="preview-annotation-editor" aria-label={t("编辑批注", "Edit annotation")}
    onKeyDown={(event) => { if (event.key === "Escape" && !event.nativeEvent.isComposing) act("note_close"); }}>
    <header>
      <AnnotationNumber>{input.number}</AnnotationNumber>
      <code title={input.selector}>{input.selector}</code>
      <button type="button" className="icon-button" aria-label={t("删除批注", "Delete annotation")} onClick={() => act("note_delete")}><Trash2 /></button>
      <button type="button" className="icon-button" aria-label={t("收起便签", "Collapse note")} onClick={() => act("note_close")}><X /></button>
    </header>
    <textarea ref={editor} value={input.note} maxLength={600} placeholder={t("这里要怎么改？", "What should change here?")}
      aria-label={t("批注", "Annotation")} onChange={(event) => {
        const note = event.target.value;
        setInput({ ...input, note });
        act("note_edit", note);
      }} />
  </section>;
}
