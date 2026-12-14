import { uiText } from "./ui-language";
import { getDocument, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist";
import { pdfDensity } from "./pdf-engine";
import { useEffect, useRef, useState } from "react";


type Position = { page: number; zoom: number; scroll: number };

export default function PdfPreview({ bytes, initialPosition, onPosition }: {
  bytes: Uint8Array; initialPosition?: Position; onPosition?: (value: Position) => void;
}) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(initialPosition?.page ?? 1);
  const [zoom, setZoom] = useState(initialPosition?.zoom ?? 1);
  const [error, setError] = useState("");
  const [availableWidth, setAvailableWidth] = useState(0);
  const [density, setDensity] = useState(() => window.devicePixelRatio || 1);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const position = useRef(initialPosition?.scroll ?? 0);
  const restored = useRef(false);

  useEffect(() => {
    setDocument(null);
    setError("");
    const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
    let active = true;
    task.promise.then((pdf) => {
      if (!active) return;
      restored.current = false;
      setPageNumber((value) => Math.max(1, Math.min(value, pdf.numPages)));
      setDocument(pdf);
    }).catch(() => {
      if (active) setError(uiText("无法预览此 PDF，可下载后打开。", "Download this PDF to view it."));
    });
    return () => { active = false; void task.destroy().catch(() => {}); };
  }, [bytes]);

  useEffect(() => {
    const element = scroller.current;
    if (!element || !onPosition) return;
    const observer = new ResizeObserver(() => setAvailableWidth(Math.max(0, element.clientWidth - 8)));
    observer.observe(element);
    return () => observer.disconnect();
  }, [Boolean(onPosition), error]);

  useEffect(() => {
    const display = window.matchMedia(`(resolution: ${density}dppx)`);
    const update = () => setDensity(window.devicePixelRatio || 1);
    display.addEventListener("change", update);
    window.addEventListener("resize", update);
    return () => { display.removeEventListener("change", update); window.removeEventListener("resize", update); };
  }, [density]);

  useEffect(() => {
    if (!document) return;
    let active = true;
    let render: RenderTask | undefined;
    void document.getPage(pageNumber).then(async (page) => {
      const target = canvas.current;
      if (!active || !target) return;
      const original = page.getViewport({ scale: 1 });
      const scale = Math.min(1.6, 1050 / original.width, 1600 / original.height);
      const fit = availableWidth ? Math.min(scale, availableWidth / original.width) : scale;
      const viewport = page.getViewport({ scale: fit * zoom });
      // CSS pixels determine the layout. The canvas stores physical pixels.
      const resolution = pdfDensity(viewport.width, viewport.height, density, 12_000_000);
      target.width = Math.ceil(viewport.width * resolution);
      target.height = Math.ceil(viewport.height * resolution);
      target.style.width = `${viewport.width}px`;
      target.style.aspectRatio = `${viewport.width} / ${viewport.height}`;
      render = page.render({ canvas: target, viewport, transform: [resolution, 0, 0, resolution, 0, 0] });
      await render.promise;
      if (active && scroller.current) {
        scroller.current.scrollTop = position.current;
        restored.current = true;
      }
    }).catch(() => {
      if (active) setError(uiText("无法渲染此页。", "This page could not be rendered."));
    });
    return () => { active = false; render?.cancel(); };
  }, [document, pageNumber, zoom, availableWidth, density]);

  function page(value: number) {
    position.current = 0;
    setPageNumber(value);
    onPosition?.({ page: value, zoom, scroll: 0 });
  }

  function changeZoom(delta: number) {
    const value = Math.min(2.5, Math.max(0.35, zoom + delta));
    setZoom(value);
    onPosition?.({ page: pageNumber, zoom: value, scroll: position.current });
  }

  if (error) return <p className="detail-inline-error" role="alert">{error}</p>;
  const image = <canvas hidden={!document} ref={canvas} aria-label={"PDF 第 " + pageNumber + " 页"} />;
  return (
    <div className="pdf-preview">
      {document ? (
        <div className="pdf-pages" aria-label={uiText("PDF 翻页", "PDF pagination")}>
          <button type="button" disabled={pageNumber <= 1} onClick={() => page(pageNumber - 1)}>{uiText("上一页", "Previous page")}</button>
          <span>{pageNumber} / {document.numPages}</span>
          <button type="button" disabled={pageNumber >= document.numPages} onClick={() => page(pageNumber + 1)}>{uiText("下一页", "Next page")}</button>
          {onPosition && <>
            <button type="button" aria-label={uiText("缩小", "Zoom out")} onClick={() => changeZoom(-0.15)}>−</button>
            <span>{Math.round(zoom * 100)}%</span>
            <button type="button" aria-label={uiText("放大", "Zoom in")} onClick={() => changeZoom(0.15)}>+</button>
          </>}
        </div>
      ) : <p className="detail-empty">{uiText("正在加载 PDF…", "Loading PDF…")}</p>}
      {onPosition ? <div className="pdf-scroll" ref={scroller} onScroll={(event) => {
        if (!restored.current || !document) return;
        position.current = event.currentTarget.scrollTop;
        onPosition({ page: pageNumber, zoom, scroll: position.current });
      }}>{image}</div> : image}
    </div>
  );
}
