import { lazy, Suspense, useEffect, useState } from "react";
import { overleaf } from "./overleaf-controller";
import { uiText as t } from "./ui-language";

const PdfReader = lazy(() => import("./overleaf-pdf-reader"));

export function previewFormat(path: string) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return undefined;
  const extension = name.slice(dot + 1).toLowerCase();
  return extension === "pdf" || extension === "png" ? extension : undefined;
}

export function OverleafFilePreview({ session, path, format }: { session: string; path: string; format: "pdf" | "png" }) {
  const [preview, setPreview] = useState<{ bytes: Uint8Array } | { url: string } | { error: string }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let url: string | undefined;
    setPreview(undefined);
    void overleaf<string>({ kind: "previewFile", session, path }).then((encoded) => {
      if (!active) return;
      const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
      if (format === "png") {
        url = URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
        setPreview({ url });
      } else {
        setPreview({ bytes });
      }
    }).catch((error) => { if (active) setPreview({ error: String(error) }); });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [session, path, format, attempt]);

  const loading = <p className="overleaf-pdf-empty" role="status">{t("正在加载预览…", "Loading preview…")}</p>;
  const imageError = t("无法显示此 PNG 图片。", "Could not display this PNG image.");
  return <div className={`overleaf-file-preview ${format}`} aria-label={path}>
    {!preview ? loading : "error" in preview ? <div className="overleaf-binary" role="alert">
      <span>{preview.error}</span>
      <button type="button" className="compact" onClick={() => setAttempt((count) => count + 1)}>{t("重试", "Retry")}</button>
    </div> : "url" in preview ? <img src={preview.url} alt={path.split("/").at(-1)}
      onError={() => setPreview({ error: imageError })} /> : <Suspense fallback={loading}>
      <PdfReader bytes={preview.bytes} />
    </Suspense>}
  </div>;
}
