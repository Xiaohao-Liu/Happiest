import { Check, ChevronLeft, Clipboard, FileCode2, List, Maximize2, MessageCircle, Minimize2, Pause, PencilLine, Play, RotateCcw, Scan, Send, Trash2, Type, X } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { overleaf, type OverleafBinding } from "./overleaf-controller";
import { Marks } from "./overleaf-pdf-marks";
import { adoptAnchor, batchFor, canSave, copyNotes, hasReply, noteChanged, noteState, pendingNotes, saveDraft,
  type NoteBook, type PdfAnchor, type PdfNote } from "./overleaf-pdf-notes";
import type { NoteDelivery } from "./overleaf-pdf-delivery";
import type { PdfPoint } from "./overleaf-pdf-reader";
import { NoteNavigation, noteResults, pageLabel, PaperQueue, stateLabel, type NoteFilter } from "./overleaf-pdf-queue";
import { PaperComparison, PaperComposer, PaperHistory, PaperQuote, PaperReply, taskName } from "./overleaf-pdf-writing";
import { useSpaceVisibility } from "./retained-space";
import { UncertainDraftError } from "./tied-delivery";
import { uiText as t } from "./ui-language";
import "./overleaf-pdf-design.css";

export type DesignOptions = {
  session: string; binding: OverleafBinding; book: NoteBook; stale: boolean; replies?: string[];
  stage: NoteDelivery; expand: (value: boolean) => void;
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

// Keep this tree identical while loading, reading and annotating. PDF.js
// gesture listeners and the reader's ResizeObserver attach to the scroller once.
function PaperFrame({ children, tools, panel, marks, onKeyDown }: {
  children: ReactNode; tools?: ReactNode; panel?: ReactNode;
  marks?: React.ContextType<typeof Marks>; onKeyDown?: (event: KeyboardEvent) => void;
}) {
  return <Marks.Provider value={marks ?? null}>
    <div className="paper-frame" data-open={Boolean(marks)} onKeyDown={onKeyDown}>
      {tools}
      <div className="paper-stage" data-panel={Boolean(panel)}>
        <div className="paper-viewport">{children}</div>
        {panel}
      </div>
    </div>
  </Marks.Provider>;
}

export function PdfDesign({ options, pdf, revision, current, children, reveal, onSource }: {
  options?: DesignOptions; pdf?: PDFDocumentProxy; revision?: string; current?: string; children: ReactNode;
  reveal: (page: number, x: number, y: number) => void;
  onSource?: (point: PdfPoint) => void;
}) {
  const active = useSpaceVisibility();
  const [, refresh] = useReducer(value => value + 1, 0);
  const [list, setList] = useState(false);
  const [filter, setFilter] = useState<NoteFilter>("all");
  const [query, search] = useState("");
  const [highlight, hover] = useState<string>();
  const [notice, hint] = useState("");
  const [error, setError] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const listScroll = useRef(0);
  const browsing = useRef(false);
  const { draft, mode, pick, comparison, expanded } = options?.book ?? {};
  const [openReply, setOpenReply] = useState(() => draft && hasReply(draft, options?.replies) ? draft.ticket : undefined);

  useLayoutEffect(() => {
    if (!active || !pdf || !mode) return;
    const card = panel.current;
    const textarea = card?.querySelector("textarea");
    if (pick || !card) toolbar.current?.focus({ preventScroll: true });
    else {
      const focus = !browsing.current && textarea ? textarea : card;
      focus.focus({ preventScroll: true });
      if (focus === textarea) textarea?.scrollIntoView({ block: "nearest" });
    }
    browsing.current = false;
  }, [draft?.id, draft?.thread, mode, list, pick, comparison?.id, active, Boolean(pdf)]);

  useLayoutEffect(() => {
    if (!active || !draft || !pdf || !revision) return;
    if (pick === "compare") {
      // Start near the old page but require a new explicit selection.
      jump({ ...draft, page: Math.min(pdf.numPages, draft.page), revision });
    } else if (!pick) jump(draft);
  }, [draft?.id, expanded, active, pick === "compare", Boolean(pdf)]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => hint(""), 3400);
    return () => window.clearTimeout(timer);
  }, [notice]);

  if (!options || !revision || !pdf) return <PaperFrame>{children}</PaperFrame>;
  const { session, binding, stale, stage, book, replies, expand } = options;
  const { notes, busy } = book;
  const valid = !stale && current === revision ? revision : undefined;
  const writable = binding.live && binding.writable;
  const existing = notes.find(item => item.id === draft?.id);
  const dirty = draft && noteChanged(draft, existing);
  const changed = dirty && canSave(draft);
  const pending = pendingNotes(notes, replies);
  const draftPending = Boolean(changed || (existing && pending.includes(existing)));
  const count = pending.length + (changed && (!existing || !pending.includes(existing)) ? 1 : 0);
  const results = noteResults(notes, replies, filter, query);
  const unverified = results.counts.answered;
  const replyHint = unverified ? t(" · " + unverified + " 条评语待核对",
    unverified === 1 ? " · 1 reply to check" : " · " + unverified + " replies to check") : "";
  const old = t("旧版 PDF", "Previous PDF");
  const title = t("设计模式", "Design mode");
  const overview = t("批注总览", "All notes");
  const close = t("关闭", "Close");
  const remove = t("删除批注", "Delete note");
  const copy = !draft && !pending.length && results.counts.staged ? t("复制已填入的批注", "Copy previously filled notes") :
    t("复制给 Agent 的指令", "Copy Agent instructions");
  const send = writable ? count > 1 ? t("填入全部 " + count + " 条批注，按回车提交", "Fill all " + count + " notes, then press Enter") :
    t("发送给 Agent，按回车提交", "Send to Agent, then press Enter")
    : t("项目只读，可复制批注", "Read only. Copy the notes instead.");
  const guide = (value: PdfNote["mode"]) => value === "text" ? t("拖选 PDF 文字添加批注", "Drag over text to add a note")
    : t("框选图表或空白，单击可标记一点", "Drag around an area or click to mark a point");
  const locked = Boolean(busy || dirty || pick || comparison);
  // An answer may arrive while the author is composing (including IME input).
  // Keep that field mounted until the author chooses to read the reply.
  const ready = Boolean(draft && hasReply(draft, replies));
  const answered = Boolean(ready && !dirty && openReply === draft?.ticket);
  const composing = Boolean(draft && !draft.held && !draft.resolved && !draft.uncertain && !answered);
  const sequence = list ? results.visible : notes;
  const index = sequence.findIndex(item => item.id === draft?.id);
  const prev = !locked && index > 0 ? sequence[index - 1] : undefined;
  const next = !locked && (!draft || index >= 0) ? sequence[index + 1] : undefined;

  function resetList() {
    setFilter("all");
    search("");
    listScroll.current = 0;
  }
  function choose(value?: PdfNote["mode"]) {
    if (locked) return;
    book.mode = value;
    book.draft = undefined;
    if (!value) {
      if (expanded) expand(false);
      resetList();
      setList(false);
    }
    setError("");
    hover(undefined);
    hint(value ? guide(value) : "");
    refresh();
  }
  function finish(save = false) {
    if (save && draft && changed) saveDraft(book, draft);
    book.draft = undefined;
    book.pick = undefined;
    book.comparison = undefined;
    hover(undefined);
    refresh();
  }
  function showList() {
    if (locked) return;
    hint("");
    if (draft) finish();
    setList(Boolean(draft) || !list);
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
  function edit(item: PdfNote, navigate = false) {
    if (book.busy) return;
    if (book.pick && book.draft) {
      if (item.serial) return;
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
      if (locked || (book.draft && !item.serial)) return;
      browsing.current = navigate;
      setOpenReply(hasReply(item, replies) ? item.ticket : undefined);
      book.draft = { ...item };
      setError("");
    }
    hover(undefined);
    hint("");
    if (!item.serial) locate(item);
    refresh();
  }
  function startPick(kind: NoteBook["pick"]) {
    book.pick = kind;
    hint("");
    refresh();
  }
  function keyDown(event: KeyboardEvent) {
    if (!active || !mode || busy || event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229) return;
    const target = event.target as HTMLElement;
    if (event.key === "Escape") {
      event.preventDefault(); event.stopPropagation();
      if (pick) startPick(undefined);
      else if (comparison) { book.comparison = undefined; refresh(); }
      else if (draft) finish();
      else if (query && list) search("");
      else if (list) setList(false);
      else choose();
      hint("");
    } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && draft && composing && !comparison && !pick) {
      event.preventDefault(); event.stopPropagation();
      if (canSave(draft)) finish(true);
    } else if ((list || draft) && !locked && !event.metaKey && !event.altKey && !event.ctrlKey && !event.shiftKey &&
        !target.closest("input, textarea, select, [contenteditable=true]")) {
      const note = event.key === "j" ? next : event.key === "k" ? prev : undefined;
      if (note) { event.preventDefault(); event.stopPropagation(); edit(note, true); }
    }
  }
  async function deliver(clipboard: boolean, only?: string) {
    if (book.busy || pick || comparison || (draft && (!composing || !draftPending || !canSave(draft)))) return;
    if (draft) finish(true);
    const batch = clipboard && !only ? copyNotes(book.notes, replies) : batchFor(book.notes, only, replies);
    if (!batch.length) return;
    book.busy = true;
    setError("");
    hint("");
    refresh();
    try {
      await stage(batch, valid, clipboard);
      if (clipboard) hint(t("已复制 Agent 指令", "Agent instructions copied"));
      else {
        batch.forEach(item => { item.staged = true; });
        setList(false);
        resetList();
        hint(t("已填入当前终端，按回车提交", "Ready in the terminal. Press Enter to submit."));
      }
    } catch (failure) {
      if (!clipboard && failure instanceof UncertainDraftError) batch.forEach(item => { item.uncertain = true; });
      setError(failure instanceof Error ? failure.message : String(failure));
      resetList();
      setList(true);
    } finally {
      book.busy = false;
      refresh();
    }
  }

  const multiple = Boolean(draft && count > 1 && draftPending);
  const sendButton = <button type="button" className={(multiple ? "" : "primary ") + "pdf-send"} title={send} aria-label={send}
    disabled={!writable || busy || !count || Boolean(draft && (!draftPending || !canSave(draft)))}
    onClick={() => void deliver(false)}>
    <Send /><span>{count > 1 ? t("全部发送", "Send all") : t("发送", "Send")}</span>{count > 0 && count}
  </button>;
  const copyButton = <button type="button" className="icon-button pdf-copy" title={copy} aria-label={copy}
    disabled={busy || (draft ? !draftPending || !canSave(draft) : !copyNotes(notes, replies).length)}
    onClick={() => void deliver(true, draft?.id)}><Clipboard /></button>;
  const selection = pick === "evidence" ? "text" : pick === "compare" ? draft?.mode : mode;
  const resize = expanded ? t("恢复面板宽度", "Restore panel width") : t("展开审阅", "Expand review");
  const tools = <>
    <div className={"pdf-design-bar" + (mode ? "" : " overleaf-pdf-float")} data-open={Boolean(mode)}
      data-replies={Boolean(unverified)} ref={toolbar} tabIndex={-1}>
      {!mode ? <>
        <button type="button" className="pdf-design-start" title={title + replyHint} aria-label={title + replyHint} onClick={() => choose("text")}>
          <PencilLine /><span>{title}</span>{pending.length || null}
        </button>
        {unverified > 0 && <button type="button" className="paper-reply-launch" title={overview + replyHint} aria-label={overview + replyHint}
          onClick={() => { choose("text"); hint(""); resetList(); setFilter("answered"); setList(true); }}>
          <MessageCircle />{unverified}
        </button>}
      </> : pick ? <div className="pdf-design-picking">
        <span>{pick === "evidence" ? t("拖选一段对照文字", "Select a supporting passage") : selection === "text"
          ? t("选取新版对应文字", "Select the revised text") : t("框选新版对应区域", "Mark the new area")}</span>
        <button type="button" onClick={() => startPick(undefined)}>{t("取消", "Cancel")}</button>
      </div> : <>
        {(["text", "area"] as const).map(value => <button key={value} type="button" data-tool={value}
          disabled={Boolean(draft || busy)} aria-pressed={value === (draft?.mode ?? mode)} aria-label={value === "text" ? t("内容", "Text") : t("排版", "Layout")}
          title={guide(value)} onClick={() => choose(value)}>
          {value === "text" ? <Type /> : <Scan />}<span>{value === "text" ? t("内容", "Text") : t("排版", "Layout")}</span>
        </button>)}
        <span className="overleaf-pdf-separator" />
        <button type="button" title={overview + replyHint} aria-label={overview + replyHint} aria-pressed={list && !draft}
          className="pdf-notes-toggle" disabled={locked} onClick={showList}><List /><span>{t("批注", "Notes")}</span>{notes.length}</button>
        <button type="button" className="icon-button paper-expand" title={resize} aria-label={resize} aria-pressed={Boolean(expanded)}
          onClick={() => expand(!expanded)}>{expanded ? <Minimize2 /> : <Maximize2 />}</button>
        {!draft && <>{copyButton}{sendButton}</>}
        <button type="button" className="icon-button pdf-design-exit" disabled={locked} title={t("退出设计模式", "Exit design mode")}
          aria-label={t("退出设计模式", "Exit design mode")} onClick={() => choose()}><X /></button>
      </>}
    </div>
    {mode && notice && (!draft || pick) && <div role="status" className="pdf-design-hint overleaf-pdf-float">{notice}</div>}
  </>;

  const held = draft?.held;
  const hold = held ? t("恢复批注", "Resume") : t("暂缓", "Hold");
  const show = mode && !pick && (list || draft);
  const reviewPanel = show ? <div className="paper-panel" ref={panel} tabIndex={-1}>
    {!draft ? <PaperQueue {...{ results, filter, setFilter, query, search, busy, replies, error, highlight, hover }}
      current={valid} guide={guide(mode)} open={edit} close={showList} scroll={listScroll} /> :
    <section className="pdf-design-editor" key={draft.id} aria-label={taskName(draft)}>
      <header>
        <button type="button" className="paper-back" title={overview} aria-label={overview} disabled={locked} onClick={showList}><ChevronLeft /></button>
        <button type="button" className="paper-anchor" title={t("定位选区", "Reveal selection")}
          disabled={draft.revision !== revision} onClick={() => jump(draft)}>
          {draft.serial && <span className="paper-number">{draft.serial}</span>}
          <strong>{pageLabel(draft)} · {taskName(draft)}</strong>
        </button>
        {existing && <NoteNavigation prev={prev} next={next} move={item => edit(item, true)} />}
        <button type="button" aria-label={close} title={t("取消 (Esc)", "Cancel (Esc)")} className="icon-button"
          onClick={() => { finish(); setList(false); }}><X /></button>
      </header>
      <div className="paper-detail-body">
        {comparison ? <PaperComparison before={draft} after={comparison} current={valid === comparison.revision}
          cancel={() => { book.comparison = undefined; refresh(); }}
          adopt={() => {
            if (comparison.revision !== valid) return;
            if (existing) Object.assign(existing, adoptAnchor(existing, comparison));
            book.draft = adoptAnchor(draft, comparison);
            book.comparison = undefined;
            refresh();
          }} /> : <>
          <div className="paper-meta">
            <small>{!existing || dirty ? t("草稿", "Draft") : stateLabel(noteState(draft, replies))}</small>
            {draft.revision !== valid ? <small>{old}</small> : draft.source && onSource && <button type="button"
              className="text-button paper-source" aria-label={t("定位源码", "Reveal source") + " · " + draft.source}
              title={t("定位源码", "Reveal source") + " · " + draft.source}
              onClick={() => void sourcePoint(pdf, draft).then(point => {
                if (book.draft === draft) onSource(point);
              }).catch(() => {})}><FileCode2 /><span>{draft.source}</span></button>}
          </div>
          {draft.quote && <PaperQuote key={draft.revision} text={draft.quote} />}
          {draft.uncertain && existing ? <section className="paper-receipt">
            <p>{t("未收到回执。请先查看终端，再标记这条批注。", "No receipt. Check the terminal before marking this note.")}</p>
            <button type="button" onClick={() => { existing.staged = true; existing.uncertain = false; finish(); }}>{t("确认已填入", "Already filled")}</button>
            <button type="button" onClick={() => { existing.uncertain = false; finish(); }}>{t("未填入，移回待发", "Return to unsent")}</button>
          </section> : <>
            {ready && !answered && <button type="button" className="paper-reply-ready" disabled={dirty}
              onClick={() => { setOpenReply(draft.ticket); panel.current?.focus({ preventScroll: true }); }}>
              <MessageCircle />{dirty ? t("已收到评语，取消改写可查看", "Cancel edits to read new feedback") : t("查看新评语", "Read new feedback")}
            </button>}
            {valid && draft.revision !== valid && <button type="button" className="paper-compare" onClick={() => startPick("compare")}>
              {t("重新选择，对照新 PDF", "Select and compare with new PDF")}</button>}
            <PaperHistory draft={draft} detach={composing ? () => update({ priorReview: undefined }) : undefined} />
            {composing ? <PaperComposer draft={draft} valid={valid} pick={() => startPick("evidence")} update={update} jump={jump} /> : <>
              {draft.message && <p className="paper-question">{draft.message}</p>}
              {draft.evidence?.map(part => <button key={part.id} type="button" className="paper-excerpt" title={part.quote}
                disabled={part.revision !== valid} onClick={() => jump(part)}>
                <small>{t("对照 · 第 " + part.page + " 页", "Evidence · p. " + part.page)}</small><span>{part.quote}</span>
              </button>)}
              {answered && draft.ticket && binding.grantId && <PaperReply key={binding.grantId + draft.ticket}
                ticket={draft.ticket} session={session} grantId={binding.grantId} draft={draft}
                followUp={held || draft.resolved ? undefined : note => { book.draft = note; refresh(); }} />}
            </>}
          </>}
        </>}
      </div>
      {!comparison && !draft.uncertain && <footer>
        {existing && <button className="icon-button pdf-delete" title={remove} aria-label={remove} type="button"
          onClick={() => { book.notes = notes.filter(item => item !== existing); finish(); }}><Trash2 /></button>}
        {existing && !dirty && !existing.resolved && <button type="button" className="paper-hold" title={hold}
          onClick={() => { existing.held = !held; finish(); }}>
          {held ? <Play /> : <Pause />}{hold}
        </button>}
        {existing && (existing.staged || answered || existing.resolved) && !dirty && !held && <button className="paper-check"
          type="button" onClick={() => { existing.resolved = !existing.resolved; finish(); }}>
            {existing.resolved ? <RotateCcw /> : <Check />}{existing.resolved ? t("重新打开", "Reopen") : t("标为已核对", "Mark checked")}</button>}
        {composing && (!existing || dirty || draftPending) && <>
          <button type="button" className="pdf-save" disabled={!canSave(draft)} title={t("保存批注 (⌘↵)", "Save note (⌘↵)")}
            onClick={() => finish(true)}>{t("保存", "Save")}</button>
          {writable ? <>{sendButton}
            {multiple && <button type="button" className="paper-send-one primary" disabled={!canSave(draft)}
              onClick={() => void deliver(false, draft.id)}>{t("只发这条", "Send this")}</button>}
          </> : copyButton}
        </>}
      </footer>}
    </section>}
  </div> : null;

  return <PaperFrame marks={selection && active ? { mode: selection, revision, book, replies, edit, hint, highlight, hover, locked } : null}
    tools={tools} panel={reviewPanel} onKeyDown={keyDown}>{children}</PaperFrame>;
}
