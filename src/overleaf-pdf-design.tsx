import { Clipboard, List, PencilLine, Scan, Send, Trash2, Type, X } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { gitTools } from "./worktrees";
import { invoke } from "./native";
import { overleaf, type OverleafBinding } from "./overleaf-controller";
import { Fragment } from "react";
import { NoteAcceptance } from "./note-acceptance";
import { reviewBatch } from "./work-log";
import { sessionKey } from "./machines";
import { Marks } from "./overleaf-pdf-marks";
import { pdfInstructions, replaceNote, type NoteBook, type PdfNote } from "./overleaf-pdf-notes";
import { useSpaceVisibility } from "./retained-space";
import { getUiLanguage, uiText as t } from "./ui-language";
import "./overleaf-pdf-design.css";

export type DesignOptions = {
  session: string; binding: OverleafBinding; book: NoteBook; stale: boolean;
  stage: (text: string) => Promise<void>;
};

async function sourceHint(pdf: PDFDocumentProxy, session: string, note: PdfNote) {
  const { page, revision } = note;
  const rect = note.boxes[0]!;
  const viewport = (await pdf.getPage(page)).getViewport({ scale: 1 });
  const [h, y] = viewport.convertToPdfPoint((rect.x + rect.width / 2) * viewport.width, (rect.y + rect.height / 2) * viewport.height);
  const targets = await overleaf<{ path: string; line: number }[]>({
    kind: "syncPdf", session, page, revision, h, v: viewport.viewBox[3]! - y!,
  });
  const first = targets.find(hit => hit.path && hit.line > 0);
  return first && first.path + ":" + first.line;
}

async function agentRequest(text: string, notes: PdfNote[]) {
  const files: Record<string, { text: string } | { base64: string }> = { "request.md": { text } };
  notes.forEach(({ crop, attach }, index) => {
    if (attach && crop) files["area-" + (index + 1) + ".jpg"] = { base64: crop };
  });
  // The guarded terminal paste accepts at most 2,400 characters.
  if (Object.keys(files).length === 1 && text.length <= 2400 && !/[\u007f-\u009f]/.test(text)) return text;
  const result = await gitTools<{ files: Record<string, string> }>("local", "stage", {
    kind: "design", id: crypto.randomUUID(), files,
  });
  const path = result.files["request.md"];
  return t("请阅读 " + path + " 和同目录中批注引用的图片，核对 Overleaf 项目后用 propose 提交修改建议，等我审批。",
    "Read " + path + " and any referenced images alongside it. Verify the Overleaf project, submit changes via propose and wait for approval.");
}

export function PdfDesign({ options, pdf, revision, current, children, reveal }: {
  options?: DesignOptions; pdf?: PDFDocumentProxy; revision?: string; current?: string; children: ReactNode;
  reveal: (page: number, x: number, y: number) => void;
}) {
  const active = useSpaceVisibility();
  const [, refresh] = useReducer(value => value + 1, 0);
  const [list, setList] = useState(false);
  const [anchor, setAnchor] = useState<{ top: number; bottom: number }>();
  const [notice, hint] = useState("");
  const [error, setError] = useState("");
  const editor = useRef<HTMLTextAreaElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const currentBook = options?.book;
  const draft = currentBook?.draft;
  const mode = currentBook?.mode;
  useLayoutEffect(() => {
    if (!draft || !active || !editor.current) return;
    const card = editor.current.parentElement!;
    const panel = card.parentElement!;
    const place = () => {
      const height = panel.clientHeight;
      const below = anchor ? anchor.bottom + (draft.mode === "area" ? 28 : 14) : height - 50 - card.offsetHeight;
      const above = anchor ? anchor.top - card.offsetHeight - 16 : below;
      const limit = height - 50 - card.offsetHeight;
      const y = below > limit && above >= 48 ? above : below;
      card.style.top = Math.max(48, Math.min(y, limit)) + "px";
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(card);
    observer.observe(panel);
    editor.current.focus({ preventScroll: true });
    return () => observer.disconnect();
  }, [draft?.id, active, anchor, Boolean(pdf)]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => hint(""), 3400);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!mode || !active || !currentBook || draft) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing ||
          !toolbar.current?.parentElement?.contains(event.target as Node)) return;
      event.preventDefault();
      if (list) setList(false);
      else {
        currentBook.mode = undefined;
        hint("");
        refresh();
      }
    };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [mode, active, currentBook, draft, list]);

  // Keep the scroller mounted while the first document loads. Its gesture
  // listeners and resize observer are attached once by the reader.
  if (!options || !revision || !pdf) return <Marks.Provider value={null}>{children}{null}</Marks.Provider>;
  const { session, binding, stale, stage, book } = options;
  const { notes, busy } = book;
  const valid = !stale && current === revision ? revision : undefined;
  const writable = binding.live && binding.writable;
  const existing = notes.find(item => item.id === draft?.id);
  const changed = draft?.message.trim() && (draft.message.trim() !== existing?.message || draft.attach !== existing?.attach);
  const pending = notes.filter(item => !item.staged);
  const count = pending.length + (changed && (!existing || existing.staged) ? 1 : 0);
  const tool = (value: PdfNote["mode"]) => value === "text" ? t("内容", "Text") : t("排版", "Layout");
  const pageLabel = (item: PdfNote) => t("第 " + item.page + " 页", "Page " + item.page);
  const old = t("旧版 PDF", "Previous PDF");
  const title = t("设计模式", "Design mode");
  const overview = t("批注总览", "All notes");
  const close = t("关闭", "Close");
  const remove = t("删除批注", "Delete note");
  const copy = t("复制给 Agent 的指令", "Copy Agent instructions");
  const send = writable ? t("发送给 Agent，按回车提交", "Send to Agent, then press Enter")
    : t("项目只读，可复制批注", "Read only. Copy the notes instead.");
  const guide = (value: PdfNote["mode"]) => value === "text" ? t("拖选 PDF 文字添加批注", "Drag over text to add a note")
    : t("框选图表或空白，单击可标记一点", "Drag around an area or click to mark a point");

  function choose(next?: PdfNote["mode"]) {
    book.mode = next;
    setList(false);
    setError("");
    hint(next ? guide(next) : "");
    refresh();
  }
  function finish(save = false) {
    if (save && draft && changed) book.notes = replaceNote(notes, draft);
    book.draft = undefined;
    refresh();
  }
  function edit(item: PdfNote, range?: { top: number; bottom: number }) {
    if (book.draft || book.busy) return;
    hint("");
    setError("");
    setList(false);
    const panel = toolbar.current!.parentElement!.getBoundingClientRect();
    setAnchor(range && { top: range.top - panel.top, bottom: range.bottom - panel.top });
    book.draft = item;
    refresh();
    if (notes.some(saved => saved.id === item.id)) {
      if (!range && item.revision === revision) {
        const box = item.boxes[0]!;
        reveal(item.page, box.x + box.width / 2, box.y + box.height / 2);
      }
    } else if (valid) {
      // SyncTeX is optional. Never block typing or apply a late result to a different selection.
      void sourceHint(pdf!, session, item).then(source => {
        const target = book.draft?.id === item.id ? book.draft : book.notes.find(saved => saved.id === item.id);
        if (target && source) { target.source = source; refresh(); }
      }).catch(() => {});
    }
  }
  async function deliver(clipboard: boolean) {
    if (book.busy || (draft && !draft.message.trim())) return;
    if (draft) finish(true);
    const batch = book.notes.filter(item => !item.staged);
    if (!batch.length && !clipboard) return;
    const selected = batch.length ? batch : book.notes;
    const request = pdfInstructions(binding.project, binding.name, valid, selected, getUiLanguage() === "zh");
    book.busy = true;
    setError("");
    hint("");
    refresh();
    try {
      const text = await agentRequest(request, selected);
      if (clipboard) {
        await invoke("terminal_clipboard_write", { text }).catch(() => navigator.clipboard.writeText(text));
        hint(t("已复制 Agent 指令", "Agent instructions copied"));
      } else {
        await stage(text);
        const receipt = reviewBatch(sessionKey({ machineId: "local", id: session }), "Overleaf", binding.name + " · " + binding.project, text,
          batch.map(n => ({ label: "p." + n.page + " · " + (n.source || n.quote.slice(0, 160)), note: n.message })));
        batch.forEach((item,index) => { item.staged = true; item.review = receipt ? { batch: receipt, index } : undefined; });
        setList(false);
        hint(t("已填入当前终端，按回车提交", "Ready in the terminal. Press Enter to submit."));
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setList(true);
    } finally {
      book.busy = false;
      refresh();
    }
  }

  const sendButton = <button type="button" className="primary pdf-send" title={send} aria-label={send}
    disabled={!writable || busy || !count || Boolean(draft && !draft.message.trim())} onClick={() => void deliver(false)}>
    <Send /><span>{t("发送", "Send")}</span>{count > 0 && count}
  </button>;
  const copyButton = <button type="button" className="icon-button pdf-copy" title={copy} aria-label={copy}
    disabled={busy || Boolean(draft) || !notes.length} onClick={() => void deliver(true)}><Clipboard /></button>;

  return <Marks.Provider value={mode && active ? { mode, revision, book, edit, hint } : null}>
    {children}
    <div className="pdf-design-bar overleaf-pdf-float" data-open={Boolean(mode)} ref={toolbar}>
      {!mode ? <button type="button" className="pdf-design-start" title={title} aria-label={title} onClick={() => choose("text")}>
        <PencilLine /><span>{title}</span>{pending.length || null}
      </button> : <>
        {(["text", "area"] as const).map(value => <button key={value} type="button" data-tool={value}
          disabled={Boolean(draft)} aria-pressed={value === mode} aria-label={tool(value)} title={guide(value)} onClick={() => choose(value)}>
          {value === "text" ? <Type /> : <Scan />}<span>{tool(value)}</span>
        </button>)}
        <span className="overleaf-pdf-separator" />
        <button type="button" title={overview} aria-label={overview} aria-pressed={list} className="pdf-notes-toggle" disabled={Boolean(draft)}
          onClick={() => { hint(""); setList(!list); }}><List />{notes.length}</button>
        {copyButton}
        {sendButton}
        <button type="button" className="icon-button pdf-design-exit" disabled={Boolean(draft)} title={close} aria-label={close} onClick={() => choose()}><X /></button>
      </>}
    </div>
    {mode && notice && !draft && <div role="status" className="pdf-design-hint overleaf-pdf-float">{notice}</div>}
    {mode && list && <div className="pdf-design-list overleaf-pdf-float">
      <header><strong>{overview}</strong><small>{writable ? t(count + " 条待发送", count + " unsent") : send}</small>
        <button type="button" className="icon-button" aria-label={close} onClick={() => setList(false)}><X /></button></header>
      {error && <div role="alert">{error}</div>}
      {!notes.length && <small>{guide(mode)}</small>}
      {notes.map((item, i) => <Fragment key={item.id}><button type="button" disabled={busy} onClick={() => edit({ ...item })}>
        <small>{i + 1} · {pageLabel(item)} · {tool(item.mode)}{item.revision !== valid && " · " + old}
          {item.staged && t(" · 已填入", " · Staged")}</small>
        <span>{item.message}</span>
      </button>{item.staged && item.review && <NoteAcceptance reference={item.review} note={item.message} />}</Fragment>)}
    </div>}
    {mode && draft && <div className="pdf-design-editor overleaf-pdf-float"
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); finish(); }
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          event.stopPropagation();
          if (draft.message.trim()) finish(true);
        }
      }}>
      <header><strong>{pageLabel(draft)} · {tool(draft.mode)}</strong>
        <small>{draft.revision !== valid ? old : draft.source}</small>
        <button type="button" aria-label={close} title={t("取消 (Esc)", "Cancel (Esc)")} className="icon-button" onClick={() => finish()}><X /></button>
      </header>
      {draft.quote && <blockquote title={draft.quote}>{draft.quote}</blockquote>}
      {draft.crop && <label className="pdf-design-crop">
        <input type="checkbox" checked={Boolean(draft.attach)} onChange={event => { draft.attach = event.target.checked; refresh(); }} />
        {t("附上框内截图", "Include selected area image")}
        <img src={"data:image/jpeg;base64," + draft.crop} alt="" />
      </label>}
      <textarea ref={editor} maxLength={4000} aria-label={t("批注", "Note")} placeholder={draft.mode === "text"
        ? t("这段文字需要怎么改？", "How should this read?") : t("描述间距、位置或尺寸的调整…", "Describe the spacing, position or size…")}
        value={draft.message} onChange={event => { draft.message = event.target.value; refresh(); }} />
      <footer>
        {existing && <button className="icon-button pdf-delete" title={remove} aria-label={remove} type="button"
          onClick={() => { book.notes = notes.filter(item => item !== existing); finish(); }}><Trash2 /></button>}
        <button type="button" className="pdf-save" disabled={!draft.message.trim()} title={t("保存批注 (⌘↵)", "Save note (⌘↵)")}
          onClick={() => finish(true)}>{t("保存", "Save")}</button>
        {sendButton}
      </footer>
    </div>}
  </Marks.Provider>;
}
