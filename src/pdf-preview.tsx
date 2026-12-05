import { uiText } from "./ui-language";
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type RenderTask } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useEffect, useRef, useState } from "react";

GlobalWorkerOptions.workerSrc = workerUrl;

export default function PdfPreview({ bytes }: { bytes: Uint8Array }) {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const task = getDocument({ data: bytes.slice(), useSystemFonts: true });
    let active = true;
    task.promise.then((pdf) => { if (active) setDocument(pdf); }).catch(() => {
      if (active) setError(uiText("无法预览此 PDF，可下载后打开。", "Download this PDF to view it."));
    });
    return () => { active = false; void task.destroy().catch(() => {}); };
  }, [bytes]);

  useEffect(() => {
    if (!document) return;
    let active = true;
    let render: RenderTask | undefined;
    void document.getPage(pageNumber).then(async (page) => {
      const target = canvas.current;
      if (!active || !target) return;
      const original = page.getViewport({ scale: 1 });
      const scale = Math.min(1.6, 1050 / original.width, 1600 / original.height);
      const viewport = page.getViewport({ scale });
      target.width = Math.ceil(viewport.width);
      target.height = Math.ceil(viewport.height);
      render = page.render({ canvas: target, viewport });
      await render.promise;
    }).catch(() => {
      if (active) setError(uiText("无法渲染此页。", "This page could not be rendered."));
    });
    return () => { active = false; render?.cancel(); };
  }, [document, pageNumber]);

  if (error) return <p className="detail-inline-error" role="alert">{error}</p>;
  return (
    <div className="pdf-preview">
      {document ? (
        <div className="pdf-pages" aria-label={uiText("PDF 翻页", "PDF pagination")}>
          <button type="button" disabled={pageNumber <= 1} onClick={() => setPageNumber(pageNumber - 1)}>{uiText("上一页", "Previous page")}</button>
          <span>{pageNumber} / {document.numPages}</span>
          <button type="button" disabled={pageNumber >= document.numPages} onClick={() => setPageNumber(pageNumber + 1)}>{uiText("下一页", "Next page")}</button>
        </div>
      ) : <p className="detail-empty">{uiText("正在加载 PDF…", "Loading PDF…")}</p>}
      <canvas hidden={!document} ref={canvas} aria-label={"PDF 第 " + pageNumber + " 页"} />
    </div>
  );
}
