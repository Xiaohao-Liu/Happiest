import { Check, Clipboard, FileCode2, List, PencilLine, RotateCcw, Scan, Send, Trash2, Type, X } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { overleaf, type OverleafBinding } from "./overleaf-controller";
import { Marks } from "./overleaf-pdf-marks";
import { adoptAnchor, batchFor, canSave, hasReply, noteChanged, pendingNotes, replaceNote, type NoteBook, type PdfAnchor, type PdfNote } from "./overleaf-pdf-notes";
import type { NoteDelivery } from "./overleaf-pdf-delivery";
import type { PdfPoint } from "./overleaf-pdf-reader";
import { Evidence, PaperComparison, PaperReply, taskName, WritingTools } from "./overleaf-pdf-writing";
import { useSpaceVisibility } from "./retained-space";
import { UncertainDraftError } from "./tied-delivery";
import { uiText as t } from "./ui-language";
import "./overleaf-pdf-design.css";

export type DesignOptions = {
  session: string; binding: OverleafBinding; book: NoteBook; stale: boolean; replies?: string[];
  stage: NoteDelivery;
};

async function sourcePoint(pdf: PDFDocumentProxy, note: PdfAnchor): Promise<PdfPoint> {
  const { page, revision } = note;
  const rect = note.boxes[0]!;
  const viewport = (await pdf.getPage(page)).getViewport({ scale: 1 });
  const [h, y] = viewport.convertToPdfPoint((rect.x + rect.width / 2) * viewport.width, (rect.y + rect.height / 2) * viewport.height);
  return { page, revision, h: h!, v: viewport.viewBox[3]! - y! };
}

async function sourceHint(pdf: PDFDocumentProxy, session: string, note: PdfAnchor) {
  const point = await sourcePoint(pdf, note);
  const targets = await overleaf<{ path: string; line: number }[]>({ kind: "syncPdf", session, ...point });
  const first = targets.find(hit => hit.path && hit.line > 0);
  return first && first.path + ":" + first.line;
}

type RangeY = { top: number; bottom: number };

export function PdfDesign({ options, pdf, revision, current, children, reveal, onSource }: {
  options?: DesignOptions; pdf?: PDFDocumentProxy; revision?: string; current?: string; children: ReactNode;
  reveal: (page: number, x: number, y: number) => void;
  onSource?: (point: PdfPoint) => void;
}) {
  const active = useSpaceVisibility();
  const [, refresh] = useReducer(value => value + 1, 0);
  const [list, setList] = useState(false);
  const [filter, setFilter] = useState<"all" | "pending" | "answered" | "resolved">("all");
  const [anchor, setAnchor] = useState<RangeY>();
  const [notice, hint] = useState("");
  const [error, setError] = useState("");
  const editor = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const currentBook = options?.book;
  const draft = currentBook?.draft;
  const mode = currentBook?.mode;
  const pick = currentBook?.pick;
  const comparison = currentBook?.comparison;
  useLayoutEffect(() => {
    const card = editor.current;
    if (!draft || !active || !card) return;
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
    (card.querySelector("textarea") ?? card).focus({ preventScroll: true });
    return () => observer.disconnect();
  }, [draft?.id, active, anchor, Boolean(pdf), pick, comparison?.id]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => hint(""), 3400);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!mode || !active || !currentBook || (draft && !pick)) return;
    const panel = toolbar.current?.parentElement;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || currentBook.busy) return;
      event.preventDefault();
      event.stopPropagation();
      if (pick) currentBook.pick = undefined;
      else if (list) setList(false);
      else currentBook.mode = undefined;
      hint("");
      refresh();
    };
    panel?.addEventListener("keydown", dismiss);
    return () => panel?.removeEventListener("keydown", dismiss);
  }, [mode, active, currentBook, draft, pick, list, Boolean(pdf)]);

  // Keep the scroller mounted while the first document loads. Its gesture
  // listeners and resize observer are attached once by the reader.
  if (!options || !revision || !pdf) return <Marks.Provider value={null}>{children}{null}</Marks.Provider>;
  const { session, binding, stale, stage, book, replies } = options;
  const { notes, busy } = book;
  const valid = !stale && current === revision ? revision : undefined;
  const writable = binding.live && binding.writable;
  const existing = notes.find(item => item.id === draft?.id);
  const dirty = draft && noteChanged(draft, existing);
  const changed = dirty && canSave(draft);
  const pending = pendingNotes(notes, replies);
  const draftPending = Boolean(changed || (existing && pending.includes(existing)));
  const count = pending.length + (changed && (!existing || !pending.includes(existing)) ? 1 : 0);
  const answer = (item: PdfNote) => hasReply(item, replies);
  const unverified = notes.filter(item => !item.resolved && answer(item)).length;
  const replyHint = unverified ? t(" · " + unverified + " 条评语待核对",
    unverified === 1 ? " · 1 reply to check" : " · " + unverified + " replies to check") : "";
  // Do not replace a held request with unrelated, previously staged items.
  const copyable = pending.length || notes.some(item => item.uncertain) ? pending :
    notes.filter(item => !item.resolved && !answer(item));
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
  const pageLabel = (item: PdfNote) => t("第 " + item.page + " 页", "Page " + item.page);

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
    book.pick = undefined;
    book.comparison = undefined;
    refresh();
  }
  function jump(item: PdfAnchor) {
    if (item.revision !== revision) return;
    const box = item.boxes[0]!;
    reveal(item.page, box.x + box.width / 2, box.y + box.height / 2);
  }
  function update(patch: Partial<PdfNote>) {
    if (draft) Object.assign(draft, patch);
    refresh();
  }
  function position(range?: RangeY) {
    const panel = toolbar.current!.parentElement!.getBoundingClientRect();
    setAnchor(range && { top: range.top - panel.top, bottom: range.bottom - panel.top });
  }
  function locate(item: PdfAnchor) {
    if (!valid) return;
    void sourceHint(pdf!, session, item).then(source => {
      if (!source) return;
      // Check both identity and build: the author can re-anchor during SyncTeX.
      for (const note of [book.draft, ...book.notes, book.comparison]) {
        if (note?.boxes === item.boxes && note.revision === item.revision) note.source = source;
      }
      item.source = source;
      refresh();
    }).catch(() => {});
  }
  function edit(item: PdfNote, range?: RangeY) {
    if (book.busy) return;
    if (book.draft) {
      if (!book.pick || !range) return;
      if (book.pick === "evidence") {
        const prior = book.draft.evidence ?? [];
        if (prior.some(part => part.quote === item.quote && part.page === item.page && part.revision === item.revision &&
            JSON.stringify(part.boxes) === JSON.stringify(item.boxes))) {
          hint(t("已添加这段文字", "Passage already linked"));
          return;
        }
        book.draft.evidence = [...prior, item];
      } else book.comparison = item;
      book.pick = undefined;
    } else {
      book.draft = item;
      setList(false);
      setError("");
    }
    position(range);
    hint("");
    if (range && !notes.some(saved => saved.id === item.id)) locate(item);
    else if (!range) jump(item);
    refresh();
  }
  function startPick(kind: NoteBook["pick"]) {
    if (kind === "compare" && draft) {
      // Start near the old page, but never reuse its geometry as a new selection.
      jump({ ...draft, page: Math.min(pdf!.numPages, draft.page), revision: revision! });
    }
    book.pick = kind;
    refresh();
    if (kind) toolbar.current?.focus({ preventScroll: true });
  }
  async function deliver(clipboard: boolean, only?: string) {
    if (book.busy || pick || comparison || (draft && (!draftPending || !canSave(draft) || draft.uncertain))) return;
    if (draft) finish(true);
    const batch = batchFor(book.notes, only, replies);
    const selected = clipboard ? copyable : batch;
    if (!selected.length) return;
    book.busy = true;
    setError("");
    hint("");
    refresh();
    try {
      await stage(selected, valid, clipboard);
      if (clipboard) hint(t("已复制 Agent 指令", "Agent instructions copied"));
      else {
        batch.forEach(item => { item.staged = true; });
        setList(false);
        hint(t("已填入当前终端，按回车提交", "Ready in the terminal. Press Enter to submit."));
      }
    } catch (failure) {
      if (!clipboard && failure instanceof UncertainDraftError) batch.forEach(item => { item.uncertain = true; });
      setError(failure instanceof Error ? failure.message : String(failure));
      setFilter("all");
      setList(true);
    } finally {
      book.busy = false;
      refresh();
    }
  }

  const locked = Boolean(draft || busy);
  const sendButton = <button type="button" className="primary pdf-send" title={send} aria-label={send}
    disabled={!writable || busy || !count || Boolean(draft && (!draftPending || !canSave(draft) || draft.uncertain)) || Boolean(comparison || pick)}
    onClick={() => void deliver(false)}>
    <Send /><span>{count > 1 ? t("全部发送", "Send all") : t("发送", "Send")}</span>{count > 0 && count}
  </button>;
  const copyButton = <button type="button" className="icon-button pdf-copy" title={copy} aria-label={copy}
    disabled={locked || !copyable.length} onClick={() => void deliver(true)}><Clipboard /></button>;
  const selection = pick === "evidence" ? "text" : pick === "compare" ? draft?.mode : mode;
  const visible = notes.filter(item => filter === "all" || (filter === "pending" ? pending.includes(item) :
    filter === "answered" ? answer(item) : item.resolved));

  return <Marks.Provider value={selection && active ? { mode: selection, revision, book, edit, hint } : null}>
    {children}
    <div className="pdf-design-bar overleaf-pdf-float" data-open={Boolean(mode)} data-replies={Boolean(unverified)} ref={toolbar} tabIndex={-1}>
      {!mode ? <button type="button" className="pdf-design-start" title={title + replyHint} aria-label={title + replyHint} onClick={() => choose("text")}>
        <PencilLine /><span>{title}</span>{pending.length || null}
      </button> : pick ? <div className="pdf-design-picking">
        <span>{pick === "evidence" ? t("拖选一段对照文字", "Select a supporting passage") : selection === "text"
          ? t("选取新版对应文字", "Select the revised text") : t("框选新版对应区域", "Mark the new area")}</span>
        <button type="button" onClick={() => startPick(undefined)}>{t("取消", "Cancel")}</button>
      </div> : <>
        {(["text", "area"] as const).map(value => <button key={value} type="button" data-tool={value}
          disabled={locked} aria-pressed={value === mode} aria-label={value === "text" ? t("内容", "Text") : t("排版", "Layout")}
          title={guide(value)} onClick={() => choose(value)}>
          {value === "text" ? <Type /> : <Scan />}<span>{value === "text" ? t("内容", "Text") : t("排版", "Layout")}</span>
        </button>)}
        <span className="overleaf-pdf-separator" />
        <button type="button" title={overview + replyHint} aria-label={overview + replyHint} aria-pressed={list} className="pdf-notes-toggle" disabled={locked}
          onClick={() => { hint(""); setList(!list); setFilter("all"); }}><List />{notes.length}</button>
        {copyButton}
        {sendButton}
        <button type="button" className="icon-button pdf-design-exit" disabled={locked} title={close} aria-label={close} onClick={() => choose()}><X /></button>
      </>}
    </div>
    {mode && notice && (!draft || pick) && <div role="status" className="pdf-design-hint overleaf-pdf-float">{notice}</div>}
    {mode && list && <div className="pdf-design-list overleaf-pdf-float">
      <header><strong>{overview}</strong><small>{writable ? t(count + " 条待发送", count + " unsent") : send}</small>
        <button type="button" className="icon-button" aria-label={close} onClick={() => setList(false)}><X /></button></header>
      {error && <div role="alert">{error}</div>}
      {notes.length > 0 && <div className="paper-filters" role="group" aria-label={t("筛选批注", "Filter notes")}>
        {(["all", "pending", "answered", "resolved"] as const).map((key, i) => <button type="button" key={key}
          aria-pressed={key === filter} onClick={() => setFilter(key)}>{[t("全部", "All"), t("待发", "Unsent"),
            t("已回复", "Replies"), t("已核对", "Checked")][i]}</button>)}
      </div>}
      {!visible.length && <small>{notes.length ? t("没有匹配的批注", "No matching notes") : guide(mode)}</small>}
      {visible.map(item => <button key={item.id} type="button" disabled={busy} onClick={() => edit({ ...item })}>
        <small>{notes.indexOf(item) + 1} · {pageLabel(item)} · {taskName(item)}{item.revision !== valid && " · " + old}
          {item.resolved ? t(" · 已核对", " · Checked") : answer(item) ? t(" · 已回复", " · Replied") :
            item.uncertain ? t(" · 请检查终端", " · Check CLI") : item.staged && t(" · 已填入", " · Staged")}</small>
        <span>{item.message || item.quote || taskName(item)}</span>
      </button>)}
    </div>}
    {mode && draft && !pick && <div className="pdf-design-editor overleaf-pdf-float" ref={editor} tabIndex={-1}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Escape") {
          event.preventDefault(); event.stopPropagation();
          if (comparison) { book.comparison = undefined; refresh(); }
          else finish();
        }
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          event.preventDefault();
          event.stopPropagation();
          if (canSave(draft) && !comparison && !draft.uncertain) finish(true);
        }
      }}>
      <header><strong>{pageLabel(draft)} · {taskName(draft)}</strong>
        {draft.revision !== valid ? <small>{old}</small> : draft.source && onSource && <button type="button"
          className="text-button paper-source" aria-label={t("定位源码", "Reveal source") + " · " + draft.source}
          title={t("定位源码", "Reveal source") + " · " + draft.source}
          onClick={() => void sourcePoint(pdf, draft).then(point => {
            if (book.draft === draft) onSource(point);
          }).catch(() => {})}><FileCode2 /><span>{draft.source}</span></button>}
        <button type="button" aria-label={close} title={t("取消 (Esc)", "Cancel (Esc)")} className="icon-button" onClick={() => finish()}><X /></button>
      </header>
      {comparison ? <PaperComparison before={draft} after={comparison} current={valid === comparison.revision}
        cancel={() => { book.comparison = undefined; refresh(); }}
        adopt={() => {
          if (comparison.revision !== valid) return;
          if (existing) Object.assign(existing, adoptAnchor(existing, comparison));
          book.draft = adoptAnchor(draft, comparison);
          book.comparison = undefined;
          refresh();
        }} /> : <>
        {draft.quote && <blockquote title={draft.quote}>{draft.quote}</blockquote>}
        {draft.uncertain && existing ? <section className="paper-receipt">
          <p>{t("未收到回执。请先查看终端，再标记这条批注。", "No receipt. Check the terminal before marking this note.")}</p>
          <button type="button" onClick={() => { existing.staged = true; existing.uncertain = false; finish(); }}>{t("确认已填入", "Already filled")}</button>
          <button type="button" onClick={() => { existing.uncertain = false; finish(); }}>{t("未填入，移回待发", "Return to unsent")}</button>
        </section> : <>
          {valid && draft.revision !== valid && <button type="button" className="paper-compare" onClick={() => startPick("compare")}>
            {t("重新选择，对照新 PDF", "Select and compare with new PDF")}</button>}
          {draft.crop && <label className="pdf-design-crop">
            <input type="checkbox" checked={Boolean(draft.attach)} onChange={event => update({ attach: event.target.checked })} />
            {t("附上框内截图", "Include selected area image")}
            <img src={"data:image/jpeg;base64," + draft.crop} alt="" />
          </label>}
          {answer(draft) && draft.ticket && binding.grantId && !draft.priorReview &&
            <PaperReply key={draft.ticket} ticket={draft.ticket} session={session} grantId={binding.grantId}
              followUp={!dirty ? reply => update({ review: false, task: undefined, attach: false,
                priorReview: { question: [taskName(draft), draft.message].join(" ").trim(), reply },
                message: t("核对原文和证据，针对评语中有依据的问题提出最小修改。", "Check the source and evidence. Propose minimal edits for substantiated issues in the feedback.") }) : undefined} />}
          {draft.priorReview && <details className="paper-reply"><summary>{t("随附评语", "Included feedback")}</summary>
            <p><strong>{draft.priorReview.question}</strong></p>
            <p>{draft.priorReview.reply}</p>
            <button type="button" onClick={() => update({ priorReview: undefined })}>{t("移除评语", "Remove feedback")}</button></details>}
          <WritingTools draft={draft} update={update} />
          <textarea maxLength={4000} aria-label={t("批注", "Note")} placeholder={draft.task
            ? t("补充要求（可选）", "Additional instructions (optional)") : draft.review ? t("希望 Agent 核对什么？", "What should the Agent check?")
            : draft.mode === "text" ? t("这段文字需要怎么改？", "How should this read?") : t("描述间距、位置或尺寸的调整…", "Describe the spacing, position or size…")}
            value={draft.message} onChange={event => update({ message: event.target.value })} />
          <Evidence draft={draft} valid={valid} pick={() => startPick("evidence")} update={update} jump={jump} />
          <footer>
            {existing && <button className="icon-button pdf-delete" title={remove} aria-label={remove} type="button"
              onClick={() => { book.notes = notes.filter(item => item !== existing); finish(); }}><Trash2 /></button>}
            {existing && (existing.staged || answer(existing) || existing.resolved) && !dirty && <button className="paper-check"
              type="button" onClick={() => { existing.resolved = !existing.resolved; finish(); }}>
                {existing.resolved ? <RotateCcw /> : <Check />}{existing.resolved ? t("重新打开", "Reopen") : t("标为已核对", "Mark checked")}</button>}
            <button type="button" className="pdf-save" disabled={!canSave(draft)} title={t("保存批注 (⌘↵)", "Save note (⌘↵)")}
              onClick={() => finish(true)}>{t("保存", "Save")}</button>
            {count > 1 && draftPending && writable &&
              <button type="button" className="paper-send-one" disabled={!canSave(draft)} onClick={() => void deliver(false, draft.id)}>
                {t("只发这条", "Send this")}</button>}
            {(!existing || draftPending) && sendButton}
          </footer>
        </>}
      </>}
    </div>}
  </Marks.Provider>;
}
