import { createContext, useContext, useEffect, useRef, useState } from "react";
import { TextLayer, type PDFDocumentProxy } from "pdfjs-dist";
import { noteState, pageBox, pinRows, type Box, type NoteBook, type PdfNote } from "./overleaf-pdf-notes";
import { uiText as t } from "./ui-language";

type Tool = PdfNote["mode"];
export const Marks = createContext<{
  mode: Tool; revision: string; book: NoteBook; replies?: string[];
  edit: (note: PdfNote) => void;
  highlight?: string; hover: (id?: string) => void; locked: boolean;
  hint: (value: string) => void;
} | null>(null);

function style(rect: Box) {
  return { left: rect.x * 100 + "%", top: rect.y * 100 + "%", width: rect.width * 100 + "%", height: rect.height * 100 + "%" };
}

function point(bounds: DOMRect, clientX: number, clientY: number) {
  return { x: (clientX - bounds.left) / bounds.width, y: (clientY - bounds.top) / bounds.height };
}

// Use the already rendered PDF bitmap, never other UI or the rest of the screen.
function cropArea(canvas: HTMLCanvasElement, box: Box) {
  const w = box.width * canvas.width;
  const h = box.height * canvas.height;
  if (Math.min(w, h) < 12) return;
  const scale = Math.min(1, 960 / Math.max(w, h));
  const crop = document.createElement("canvas");
  crop.width = Math.round(w * scale);
  crop.height = Math.round(h * scale);
  const context = crop.getContext("2d");
  if (!context) return;
  context.drawImage(canvas, box.x * canvas.width, box.y * canvas.height, w, h, 0, 0, crop.width, crop.height);
  return crop.toDataURL("image/jpeg", .88).split(",")[1];
}

function TextSelection({ pdf, page, width, select, hint }: {
  pdf: PDFDocumentProxy; page: number; width: number;
  select: (boxes: Box[], quote: string) => void; hint: (value: string) => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const [pageWidth, setPageWidth] = useState(width);
  const [empty, setEmpty] = useState(false);
  useEffect(() => {
    const container = layer.current!;
    let active = true;
    let text: TextLayer | undefined;
    setEmpty(false);
    void pdf.getPage(page).then(async source => {
      if (!active) return;
      const viewport = source.getViewport({ scale: 1 });
      setPageWidth(viewport.width);
      container.style.setProperty("--total-scale-factor", String(viewport.userUnit));
      text = new TextLayer({ container, viewport, textContentSource: source.streamTextContent() });
      container.style.width = viewport.width + "px";
      container.style.height = viewport.height + "px";
      await text.render();
      if (active) setEmpty(!container.textContent?.trim());
    }).catch(() => { if (active) setEmpty(true); });
    return () => { active = false; text?.cancel(); container.replaceChildren(); };
  }, [pdf, page]);

  function capture() {
    const selection = window.getSelection();
    const container = layer.current;
    if (!container || !selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (!container.contains(range.startContainer) || !container.contains(range.endContainer)) {
      hint(t("请在同一页内选取文字。", "Select text on a single page."));
      selection.removeAllRanges();
      return;
    }
    const quote = selection.toString().replace(/\s+/g, " ").trim();
    const bounds = container.getBoundingClientRect();
    const rects = range.getClientRects();
    if (quote.length > 2400 || rects.length > 300) {
      hint(t("选区过长，请分段批注。", "Select a shorter passage."));
      selection.removeAllRanges();
      return;
    }
    // Ranges can include both a span and its identical text rect.
    const boxes: Box[] = [];
    for (const r of rects) {
      const box = pageBox(point(bounds, r.left, r.top), point(bounds, r.right, r.bottom));
      const prev = boxes.at(-1);
      if (box.width && box.height && (!prev || prev.x !== box.x || prev.y !== box.y || prev.width !== box.width)) boxes.push(box);
    }
    selection.removeAllRanges();
    if (quote && boxes.length) select(boxes, quote);
  }

  return <>
    <div ref={layer} className="pdf-design-text" style={{ transform: "scale(" + width / pageWidth + ")" }}
      onMouseUp={event => { if (!event.button) capture(); }} />
    {empty && <span className="pdf-no-text">{t("此页没有可选文字，可用「排版」框选", "No selectable text. Use Layout to mark an area.")}</span>}
  </>;
}

function AreaSelection({ select }: { select: (boxes: Box[], quote: string) => void }) {
  const start = useRef<{ x: number; y: number } | undefined>(undefined);
  const [area, setArea] = useState<Box>();
  function reset() { start.current = undefined; setArea(undefined); }
  return <div className="pdf-design-area" onPointerDown={event => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = point(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY);
  }} onPointerMove={event => {
    if (start.current && event.isPrimary) setArea(pageBox(start.current, point(event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY)));
  }} onLostPointerCapture={reset} onPointerUp={event => {
    if (!start.current || !event.isPrimary) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const end = point(bounds, event.clientX, event.clientY);
    const box = pageBox(start.current, end);
    reset();
    if (box.width * bounds.width < 4 && box.height * bounds.height < 4) {
      select([pageBox({ x: end.x - .01, y: end.y - .01 }, { x: end.x + .01, y: end.y + .01 })], "");
    } else if (box.width && box.height) select([box], "");
  }}>
    {area && <span className="pdf-note-box" data-mode="area" style={style(area)} />}
  </div>;
}

export function PageMarks({ pdf, page, width, height }: { pdf: PDFDocumentProxy; page: number; width: number; height: number }) {
  const state = useContext(Marks);
  const root = useRef<HTMLDivElement>(null);
  if (!state) return null;
  const { mode, book, revision, edit, hint, highlight, hover, locked } = state;
  const { notes, draft } = book;
  function select(boxes: Box[], quote: string) {
    const canvas = root.current?.parentElement?.querySelector("canvas");
    if (canvas?.dataset.revision !== revision || (book.draft && !book.pick) || book.busy) return;
    let crop: string | undefined;
    if (mode === "area" && root.current) {
      // Include nearby captions for figures and tables, even if only whitespace was marked.
      const r = root.current.getBoundingClientRect();
      const b = boxes[0]!;
      crop = cropArea(canvas, b);
      for (const span of root.current.querySelectorAll(".pdf-design-text span:not(.markedContent)")) {
        const rect = span.getBoundingClientRect();
        const a = point(r, rect.left, rect.top);
        const z = point(r, rect.right, rect.bottom);
        if (z.x < b.x || a.x > b.x + b.width || z.y < b.y - .035 || a.y > b.y + b.height + .045) continue;
        quote += " " + span.textContent;
        if (quote.length >= 600) break;
      }
      quote = quote.trim().slice(0, 600);
    }
    edit({ id: crypto.randomUUID(), page, revision, mode, boxes, quote, crop, message: "" });
  }
  const visible = notes.filter(item => !item.resolved && item.id !== draft?.id && item.revision === revision && item.page === page);
  if (draft?.revision === revision && draft.page === page) visible.push(draft);
  const right = (note: PdfNote) => note.boxes[0]!.x >= .5;
  const pins = new Map<string, number>();
  for (const side of [false, true]) {
    const items = visible.filter(item => right(item) === side);
    const rows = pinRows(items.map(item => item.boxes[0]!.y + item.boxes[0]!.height / 2), height);
    items.forEach((item, i) => pins.set(item.id, rows[i]!));
  }
  return <div ref={root} className="pdf-page-marks" data-locked={Boolean((draft && !book.pick) || book.busy)}>
    <TextSelection {...{ pdf, page, width, select, hint }} />
    {mode === "area" && <AreaSelection select={select} />}
    {draft?.evidence?.filter(item => item.revision === revision && item.page === page).map(item =>
      <div key={item.id}>{item.boxes.map((box, j) => <span key={j} className="pdf-note-box" data-mode="evidence" style={style(box)} />)}</div>)}
    {book.comparison?.revision === revision && book.comparison.page === page &&
      book.comparison.boxes.map((box, j) => <span key={j} className="pdf-note-box" data-mode={book.comparison!.mode} style={style(box)} />)}
    {visible.map(item => {
      const label = t("批注 ", "Note ") + item.serial + " · " + (item.message || item.quote || t("框选区域", "Selected area"));
      return <div key={item.id} data-state={noteState(item, state.replies)} data-highlighted={item.id === highlight || item === draft}>
        {item.boxes.map((box, j) => <span key={j} className="pdf-note-box" data-mode={item.mode} style={style(box)} />)}
        {item.serial && !book.pick && <button type="button" className="pdf-note-pin" title={label} aria-label={label}
          style={{ [right(item) ? "right" : "left"]: 3, top: pins.get(item.id) }}
          onMouseEnter={() => hover(item.id)} onMouseLeave={() => hover()} onFocus={() => hover(item.id)} onBlur={() => hover()}
          aria-current={item === draft} disabled={locked || item === draft} onClick={() => edit(item)}>{item.serial}</button>}
      </div>;
    })}
  </div>;
}
