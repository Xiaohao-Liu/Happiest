import { Bookmark, Copy, Crosshair, GripVertical, List, RefreshCw, Send, Trash2, X } from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DesignTargetPicker } from "./design-target-picker";
import type { DesignTarget } from "./design-targets";
import { invoke } from "./native";

export type AnnotationAnchor = { key: string; found: boolean; x: number | null; y: number | null; width: number };
export type DesignControls = {
  deliveryKey: string; count: number; picking: boolean; canPick: boolean; busy: boolean; capturing: boolean; pending: boolean; missing: number;
  targets: DesignTarget[]; target: string; retain: boolean; status: string; manualInstruction: string;
  copied: boolean; delivered: boolean;
};
export type NoteInput = {
  key: string; number: number; selector: string; note: string; dark: boolean; language: string; controls?: DesignControls;
};

export function AnnotationNumber({ children }: { children: number }) {
  return <span className="annotation-number" aria-hidden="true">{children}</span>;
}

export function AnnotationEditor() {
  const [searching, setSearching] = useState(false);
  const [input, setInput] = useState<NoteInput | null>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const measured = useRef("");
  const pending = useRef(Promise.resolve<unknown>(null));
  const drag = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    let cancelled = false, received = false;
    const changes = listen<NoteInput>("preview-note-state", ({ payload }) => {
      if (cancelled) return;
      received = true;
      setInput(old => old?.key === payload.key ? { ...payload, note: old.note } : payload);
    }, { target: getCurrentWebview().label });
    void changes.then(() => invoke<NoteInput | null>("web_preview_design", { id: "", action: "note_state" }))
      .then(value => { if (!cancelled && !received && value) setInput(value); }).catch(() => {});
    return () => { cancelled = true; void changes.then(stop => stop()).catch(() => {}); };
  }, []);
  function act(action: string, noteText?: string) {
    const noteKey = input?.key;
    pending.current = pending.current.catch(() => {}).then(() => invoke("web_preview_design", { id: "", action, noteKey, noteText }));
    void pending.current.catch(() => {});
  }
  useLayoutEffect(() => {
    if (input) document.documentElement.dataset.theme = input.dark ? "dark" : "light";
  }, [input?.dark]);
  function measure() {
    if (!content.current || !input) return;
    const height = Math.ceil(content.current.getBoundingClientRect().height);
    const signature = input.key + ":" + height;
    if (measured.current === signature) return;
    measured.current = signature;
    act("note_size", String(height));
  }
  // WebKit can defer ResizeObserver while the preview is inactive.
  useLayoutEffect(measure, [input?.key, input?.controls, searching]);
  useLayoutEffect(() => {
    if (!content.current) return;
    setSearching(false);
    editor.current?.focus();
    const observer = new ResizeObserver(measure);
    observer.observe(content.current);
    return () => observer.disconnect();
  }, [input?.key, !!input?.controls]);
  if (!input) return null;

  const t = (zh: string, en: string) => input.language === "en" ? en : zh;
  const tools = input.controls;
  const blocked = searching || !tools || tools.busy || tools.capturing || tools.pending || !tools.count || !tools.target || (!!input.number && !input.note.trim());
  const sendLabel = t("发送全部", "Send all") + (tools?.count ? " · " + tools.count : "");
  const reason = tools?.pending ? t("请先填写所有批注", "Finish all notes first") : tools?.capturing ? t("正在截图…", "Capturing…")
    : !tools?.target ? t("请选择目标会话", "Choose a target session") : sendLabel;
  const pickLabel = tools?.picking ? t("停止选择", "Stop picking") : t("继续选择元素", "Pick another element");
  const retainLabel = t("发送后保留以对比", "Keep after sending");
  return <div className="preview-float" onKeyDown={event => {
    if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
    if (input.number) act("note_close");
    else if (tools?.picking) act("note_pick");
  }}>
    <div className="preview-float-content" ref={content} data-tools={!!tools || undefined}>
      {!!input.number && <section className="preview-annotation-editor" aria-label={t("编辑批注", "Edit annotation")}>
        <header>
          <AnnotationNumber>{input.number}</AnnotationNumber>
          <code title={input.selector}>{input.selector}</code>
          <button type="button" className="icon-button" aria-label={t("删除批注", "Delete annotation")} onClick={() => act("note_delete")}><Trash2 /></button>
          <button type="button" className="icon-button" aria-label={t("收起便签", "Collapse note")} onClick={() => act("note_close")}><X /></button>
        </header>
        <textarea onKeyDown={event => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
            event.preventDefault();
            if ((event.metaKey || event.ctrlKey) && tools) {
              if (!blocked) act("note_send", tools.deliveryKey);
            } else act("note_close");
          }
        }} ref={editor} value={input.note} maxLength={600} placeholder={t("这里要怎么改？", "What should change here?")}
          aria-label={t("批注", "Annotation")} onChange={event => {
            const note = event.target.value;
            setInput({ ...input, note });
            act("note_edit", note);
          }} />
      </section>}
      {tools && <div className="design-quick" key={input.key}>
        <div className="design-quick-row" role="toolbar" aria-label={t("批注操作", "Annotation actions")}>
          <span className="design-grip" title={t("拖动悬浮窗", "Drag toolbar")}
            onPointerDown={event => {
              if (event.button !== 0) return;
              event.preventDefault();
              drag.current = { x: event.screenX, y: event.screenY };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={event => {
              if (!drag.current) return;
              const dx = event.screenX - drag.current.x, dy = event.screenY - drag.current.y;
              drag.current = { x: event.screenX, y: event.screenY };
              if (dx || dy) act("note_move", dx + "," + dy);
            }} onLostPointerCapture={() => { drag.current = null; }}><GripVertical /></span>
          <button type="button" className="icon-button quick-pick" aria-pressed={tools.picking} disabled={tools.busy || !tools.canPick}
            aria-label={pickLabel} title={pickLabel} onClick={() => act("note_pick")}><Crosshair /></button>
          <button type="button" className="icon-button quick-overview" aria-label={t("批注总览", "Overview")}
            title={t("批注总览", "Overview")} onClick={() => act("note_overview")}><List /></button>
          <DesignTargetPicker targets={tools.targets} value={tools.target} disabled={tools.busy} onOpenChange={setSearching}
            onChange={key => act("note_target", key)} />
          {!tools.targets.length && <button className="icon-button" title={t("刷新会话", "Refresh sessions")} onClick={() => act("note_reload")}><RefreshCw /></button>}
          <button type="button" className="icon-button quick-retain" aria-pressed={tools.retain} disabled={tools.busy}
            aria-label={retainLabel} title={retainLabel} onClick={() => act("note_retain")}><Bookmark /></button>
          <button type="button" className="icon-button quick-copy" aria-label={t("复制指令", "Copy instruction")}
            title={t("复制指令", "Copy instruction")} disabled={blocked} onClick={() => act("note_copy", tools.deliveryKey)}><Copy /></button>
          <button type="button" className="primary quick-send" title={reason} aria-keyshortcuts="Meta+Enter Control+Enter"
            disabled={blocked} onClick={() => act("note_send", tools.deliveryKey)}><Send />{sendLabel}</button>
        </div>
        {tools.missing > 0 && tools.missing !== input.number && <button className="quick-missing" onClick={() => act("note_missing")}>
          {t("补写批注", "Finish note")} #{tools.missing} →
        </button>}
        {tools.status && <p className="quick-status" role="status">{tools.status}</p>}
        {tools.manualInstruction && <input className="quick-manual" readOnly aria-label={t("批注指令", "Annotation instruction")}
          value={tools.manualInstruction} onFocus={event => event.currentTarget.select()} />}
        {tools.copied && <div className="quick-choice">
          <button onClick={() => act("note_keep")}>{t("保留批注", "Keep notes")}</button>
          <button className="quick-clear" onClick={() => act("note_clear")}>{tools.delivered ? t("清空已发送", "Clear sent") : t("清空已复制", "Clear copied")}</button>
        </div>}
      </div>}
    </div>
  </div>;
}
