import { ChevronLeft, ChevronRight, Minus, Plus } from "lucide-react";
import { getDocument, type PDFDocumentLoadingTask, type PDFDocumentProxy, type PageViewport, type RenderTask } from "pdfjs-dist";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { watchPdfPinch } from "./overleaf-pdf-gestures";
import { PdfDesign, type DesignOptions } from "./overleaf-pdf-design";
import { PageMarks } from "./overleaf-pdf-marks";
import { pdfDensity } from "./pdf-engine";
import { uiText as t } from "./ui-language";

export type PdfPoint = { revision: string; page: number; h: number; v: number };
export type PdfPosition = { page: number; zoom: number; offset?: number; scroll?: number };
type PageSize = { width: number; height: number };
type PageBox = PageSize & { top: number; fit: number };
type PinchAnchor = { page: number; fractionX: number; fractionY: number; x: number; y: number };
type Pdf = { revision?: string; document: PDFDocumentProxy; task: PDFDocumentLoadingTask; sizes: ReadonlyMap<number, PageSize> };

const gap = 8;
const initialSize = { width: 612, height: 792 };
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

function pageAt(pages: PageBox[], distance: number) {
  let start = 0;
  let end = pages.length;
  while (start < end) {
    const middle = (start + end) >>> 1;
    if (pages[middle]!.top <= distance) start = middle + 1;
    else end = middle;
  }
  return Math.max(0, start - 1);
}

const Paper = memo(function Paper({ document, revision, page, box, renderZoom, density, measure, onSource }: {
  document: PDFDocumentProxy; revision?: string; page: number; box: PageBox; renderZoom: number; density: number;
  measure: (document: PDFDocumentProxy, page: number, size: PageSize) => void;
  onSource: (point: PdfPoint) => void;
}) {
  const paper = useRef<HTMLDivElement>(null);
  const rendered = useRef<{ viewport: PageViewport; revision?: string } | undefined>(undefined);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    let rendering: RenderTask | undefined;
    const bitmap = window.document.createElement("canvas");
    bitmap.setAttribute("role", "img");
    bitmap.setAttribute("aria-label", t(`第 ${page} 页`, `Page ${page}`));
    setError(false);
    void document.getPage(page).then(async (source) => {
      if (!active) return;
      const { width, height } = source.getViewport({ scale: 1 });
      measure(document, page, { width, height });
      const viewport = source.getViewport({ scale: box.fit * renderZoom });
      const resolution = pdfDensity(viewport.width, viewport.height, density, 6_000_000);
      bitmap.width = Math.max(1, Math.floor(viewport.width * resolution));
      bitmap.height = Math.max(1, Math.floor(viewport.height * resolution));
      rendering = source.render({ canvas: bitmap, viewport, transform: [resolution, 0, 0, resolution, 0, 0] });
      await rendering.promise;
      if (active && paper.current) {
        const previous = paper.current.firstElementChild;
        bitmap.dataset.revision = revision;
        paper.current.replaceChildren(bitmap);
        rendered.current = { viewport, revision };
        if (previous instanceof HTMLCanvasElement) { previous.width = 0; previous.height = 0; }
      }
    }).catch(() => { if (active) setError(true); });
    return () => {
      active = false;
      rendering?.cancel();
      if (!bitmap.isConnected) { bitmap.width = 0; bitmap.height = 0; }
    };
  }, [document, revision, page, box.fit, renderZoom, density, measure]);

  return <div className="overleaf-pdf-paper" data-page={page} style={{ top: box.top, width: box.width, height: box.height }}>
    <div className="overleaf-pdf-bitmap" ref={paper} onDoubleClick={(event) => {
      const info = rendered.current;
      const canvas = paper.current?.firstElementChild;
      if (!info?.revision || event.button !== 0 || !(canvas instanceof HTMLCanvasElement) || event.target !== canvas) return;
      const bounds = canvas.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      // Map the CSS rectangle back to PDF points, independent of Retina
      // density and of any zoom still being applied to the previous bitmap.
      const { viewport } = info;
      const [h, y] = viewport.convertToPdfPoint(
        (event.clientX - bounds.left) * viewport.width / bounds.width,
        (event.clientY - bounds.top) * viewport.height / bounds.height,
      );
      const top = viewport.viewBox[3]!;
      onSource({ revision: info.revision, page, h: h!, v: top - y! });
    }} />
    <PageMarks pdf={document} page={page} width={box.width} height={box.height} />
    {error && <p role="status">{t("无法渲染此页。", "This page could not be rendered.")}</p>}
  </div>;
});

export default function OverleafPdfReader({ bytes, revision, design, initialPosition, onPosition, onSource }: {
  design?: DesignOptions; bytes: Uint8Array; revision?: string; onSource?: (point: PdfPoint) => void; initialPosition?: PdfPosition; onPosition?: (value: PdfPosition) => void;
}) {
  const anchor = useRef<PdfPosition>(initialPosition ?? { page: 1, zoom: 1, offset: 0 });
  const [zoom, setZoom] = useState(anchor.current.zoom);
  const [renderZoom, setRenderZoom] = useState(zoom);
  const requestedZoom = useRef(zoom);
  const zoomFrame = useRef(0);
  const renderTimer = useRef<number | undefined>(undefined);
  const pinchAnchor = useRef<PinchAnchor | undefined>(undefined);
  const [activePdf, setPdf] = useState<Pdf>();
  const [error, setError] = useState("");
  const [viewport, setViewport] = useState({ width: 0, height: 0, density: 1 });
  const [scrollTop, setScrollTop] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const display = useRef<PDFDocumentLoadingTask | undefined>(undefined);
  const disposed = useRef<PDFDocumentLoadingTask | undefined>(undefined);
  const frame = useRef(0);
  const report = useRef(onPosition);
  report.current = onPosition;
  const reportSource = useRef(onSource);
  reportSource.current = onSource;
  const locate = useCallback((point: PdfPoint) => reportSource.current?.(point), []);

  useEffect(() => {
    setError("");
    const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
    let running = true;
    void task.promise.then(async (document) => {
      const page = clamp(anchor.current.page, 1, document.numPages);
      const sizes = new Map<number, PageSize>();
      const source = await document.getPage(page);
      const { width, height } = source.getViewport({ scale: 1 });
      if (!running) return;
      sizes.set(page, { width, height });
      const previous = display.current;
      display.current = task;
      disposed.current = previous;
      setPdf({ document, sizes, task, revision });
    }).catch(() => {
      if (running) setError(t("无法读取最新 PDF。", "The latest PDF could not be opened."));
    });
    return () => { running = false; if (display.current !== task) void task.destroy().catch(() => {}); };
  }, [bytes, revision]);

  useEffect(() => {
    const previous = disposed.current;
    if (previous) void previous.destroy().catch(() => {});
    disposed.current = undefined;
  }, [activePdf?.task]);

  useEffect(() => () => {
    if (display.current) void display.current.destroy().catch(() => {});
    if (disposed.current) void disposed.current.destroy().catch(() => {});
    display.current = undefined;
    disposed.current = undefined;
  }, []);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measureViewport = () => {
      if (!element.clientWidth || !element.clientHeight) return;
      const next = { width: element.clientWidth, height: element.clientHeight, density: window.devicePixelRatio || 1 };
      setViewport((current) => current.width === next.width && current.height === next.height && current.density === next.density ? current : next);
    };
    const observer = new ResizeObserver(measureViewport);
    observer.observe(element);
    const displayQuery = window.matchMedia(`(resolution: ${viewport.density}dppx)`);
    displayQuery.addEventListener("change", measureViewport);
    window.addEventListener("resize", measureViewport);
    measureViewport();
    return () => {
      observer.disconnect();
      displayQuery.removeEventListener("change", measureViewport);
      window.removeEventListener("resize", measureViewport);
    };
  }, [viewport.density]);

  const measurePage = useCallback((document: PDFDocumentProxy, page: number, size: PageSize) => {
    setPdf((current) => {
      if (!current || current.document !== document || current.sizes.has(page)) return current;
      const estimate = current.sizes.values().next().value;
      if (estimate?.width === size.width && estimate.height === size.height) return current;
      return { ...current, sizes: new Map(current.sizes).set(page, size) };
    });
  }, []);

  const layout = useMemo(() => {
    if (!activePdf || !viewport.width) return { pages: [], height: 0, width: 0 };
    let top = 0;
    let width = viewport.width;
    const estimate = activePdf.sizes.values().next().value ?? initialSize;
    const pages = Array.from({ length: activePdf.document.numPages }, (_, index): PageBox => {
      const size = activePdf.sizes.get(index + 1) ?? estimate;
      const fit = viewport.width / size.width;
      const box = { fit, top, width: viewport.width * zoom, height: size.height * fit * zoom };
      top += box.height + gap;
      width = Math.max(width, box.width);
      return box;
    });
    return { pages, height: top - gap + Math.max(0, viewport.height - pages.at(-1)!.height), width };
  }, [activePdf, viewport.width, viewport.height, zoom]);
  const { pages } = layout;

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element || !pages.length) return;
    const index = clamp(anchor.current.page - 1, 0, pages.length - 1);
    const box = pages[index]!;
    const offset = anchor.current.offset ?? clamp((anchor.current.scroll ?? 0) / box.height, 0, 1);
    window.cancelAnimationFrame(frame.current);
    frame.current = 0;
    const pinch = pinchAnchor.current;
    pinchAnchor.current = undefined;
    const pinchedPage = pinch && pages[pinch.page];
    if (pinch && pinchedPage) {
      element.scrollTop = Math.ceil(pinchedPage.top + pinch.fractionY * pinchedPage.height - pinch.y);
      element.scrollLeft = (layout.width - pinchedPage.width) / 2 + pinch.fractionX * pinchedPage.width - pinch.x;
      const current = pageAt(pages, element.scrollTop + 1);
      const page = pages[current]!;
      anchor.current = { page: current + 1, zoom, offset: clamp((element.scrollTop - page.top) / page.height, 0, 1) };
    } else {
      element.scrollTop = Math.ceil(box.top + offset * box.height);
      anchor.current = { page: index + 1, zoom, offset };
    }
    setScrollTop(element.scrollTop);
    report.current?.(anchor.current);
  }, [layout, zoom]);

  const geometry = useRef({ layout, zoom });
  useLayoutEffect(() => { geometry.current = { layout, zoom }; }, [layout, zoom]);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const settle = () => {
      window.clearTimeout(renderTimer.current);
      setRenderZoom(requestedZoom.current);
    };
    const stop = watchPdfPinch(element, () => requestedZoom.current, (value, clientX, clientY) => {
      const next = clamp(value, 0.45, 2.5);
      const { pages, width } = geometry.current.layout;
      if (!pages.length || next === requestedZoom.current) return;
      requestedZoom.current = next;
      const bounds = element.getBoundingClientRect();
      const x = Number.isFinite(clientX) ? clamp((clientX - bounds.left) * element.clientWidth / bounds.width, 0, element.clientWidth) : element.clientWidth / 2;
      const y = Number.isFinite(clientY) ? clamp((clientY - bounds.top) * element.clientHeight / bounds.height, 0, element.clientHeight) : element.clientHeight / 2;
      const page = pageAt(pages, element.scrollTop + y);
      const box = pages[page]!;
      pinchAnchor.current = {
        page, x, y,
        fractionX: clamp((element.scrollLeft + x - (width - box.width) / 2) / box.width, 0, 1),
        fractionY: clamp((element.scrollTop + y - box.top) / box.height, 0, 1),
      };
      if (!zoomFrame.current) {
        zoomFrame.current = window.requestAnimationFrame(() => {
          zoomFrame.current = 0;
          if (requestedZoom.current === geometry.current.zoom) pinchAnchor.current = undefined;
          else setZoom(requestedZoom.current);
        });
      }
      window.clearTimeout(renderTimer.current);
      renderTimer.current = window.setTimeout(settle, 120);
    }, settle);
    return () => {
      stop();
      window.clearTimeout(renderTimer.current);
      window.cancelAnimationFrame(zoomFrame.current);
      window.cancelAnimationFrame(frame.current);
    };
  }, []);

  function changeZoom(value: number) {
    const zoom = clamp(value, 0.45, 2.5);
    requestedZoom.current = zoom;
    setZoom(zoom);
    setRenderZoom(zoom);
  }

  const page = pageAt(pages, scrollTop + 1) + 1;
  const first = Math.max(0, page - 2);
  const last = Math.min(pages.length, pageAt(pages, scrollTop + viewport.height) + 2);
  function scroll() {
    if (!scroller.current?.clientHeight) return;
    if (frame.current) return;
    frame.current = window.requestAnimationFrame(() => {
      frame.current = 0;
      if (!scroller.current?.clientHeight) return;
      const top = scroller.current?.scrollTop ?? 0;
      const index = pageAt(pages, top + 1);
      if (!pages.length) return;
      const box = pages[index]!;
      anchor.current = { page: index + 1, zoom, offset: clamp((top - box.top) / box.height, 0, 1) };
      setScrollTop(top);
      report.current?.(anchor.current);
    });
  }

  function goTo(page: number) {
    const box = pages[page - 1];
    if (!scroller.current || !box) return;
    anchor.current = { page, zoom, offset: 0 };
    scroller.current.scrollTop = Math.ceil(box.top);
    setScrollTop(scroller.current.scrollTop);
    report.current?.(anchor.current);
  }

  // Opening the review panel can resize the paper in either axis. Consume a
  // reveal only after the reader and the DOM agree on the new page geometry.
  const target = useRef<{ index: number; x: number; y: number; revision?: string } | undefined>(undefined);
  const applyReveal = useCallback(() => {
    const element = scroller.current;
    const point = target.current;
    if (!element || !point || element.clientWidth !== viewport.width || element.clientHeight !== viewport.height) return;
    target.current = undefined;
    const box = pages[point.index - 1];
    if (!box || activePdf?.revision !== point.revision) return;
    element.scrollTop = box.top + box.height * point.y - element.clientHeight * 0.32;
    element.scrollLeft = (layout.width - box.width) / 2 + box.width * point.x - element.clientWidth / 2;
  }, [pages, viewport, layout.width, activePdf?.revision]);
  useLayoutEffect(applyReveal, [applyReveal]);
  const reveal = useCallback((index: number, x: number, y: number) => {
    target.current = { index, x, y, revision: activePdf?.revision };
    applyReveal();
  }, [applyReveal, activePdf?.revision]);

  return <PdfDesign pdf={activePdf?.document} options={design} revision={activePdf?.revision} current={revision} reveal={reveal} onSource={onSource}>
    <div className="overleaf-pdf-scroll" ref={scroller} aria-label={t("滚动阅读 PDF", "Scroll PDF")} tabIndex={0} onScroll={scroll}>
      {!activePdf && !error && <p className="overleaf-pdf-empty" role="status">{t("正在加载 PDF…", "Loading PDF…")}</p>}
      {activePdf && <div className="overleaf-pdf-stack" style={{ width: layout.width, height: layout.height } as CSSProperties}>
        {pages.slice(first, last).map((box, index) => <Paper key={first + index} box={box} page={first + index + 1}
          document={activePdf.document} revision={activePdf.revision} renderZoom={renderZoom} density={viewport.density} measure={measurePage} onSource={locate} />)}
      </div>}
    </div>
    {error && <p className="overleaf-pdf-error overleaf-pdf-float" role="alert">{error}</p>}
    {pages.length > 0 && <div className="overleaf-pdf-steps overleaf-pdf-float">
      <button type="button" className="icon-button" title={t("上一页", "Previous page")} aria-label={t("上一页", "Previous page")} disabled={page <= 1} onClick={() => goTo(page - 1)}><ChevronLeft /></button>
      <span aria-label={t("当前页", "Current page")} className="overleaf-pdf-count">{page} / {pages.length}</span>
      <button type="button" className="icon-button" title={t("下一页", "Next page")} aria-label={t("下一页", "Next page")} disabled={page >= pages.length} onClick={() => goTo(page + 1)}><ChevronRight /></button>
      <span className="overleaf-pdf-separator" />
      <button type="button" className="icon-button" title={t("缩小", "Zoom out")} aria-label={t("缩小", "Zoom out")} disabled={zoom <= 0.45} onClick={() => changeZoom(zoom - 0.15)}><Minus /></button>
      <button type="button" className="text-button overleaf-pdf-zoom" title={t("适合面板宽度", "Fit to panel")} aria-label={t("适合面板宽度", "Fit to panel")} onClick={() => changeZoom(1)}>{Math.round(zoom * 100)}%</button>
      <button type="button" className="icon-button" title={t("放大", "Zoom in")} aria-label={t("放大", "Zoom in")} disabled={zoom >= 2.5} onClick={() => changeZoom(zoom + 0.15)}><Plus /></button>
    </div>}
  </PdfDesign>;
}
