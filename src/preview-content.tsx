import { lazy, Suspense } from "react";
import { codeFileLanguage } from "./code-file-language";
import { isHtmlFile } from "./html-page";
import { ImagePreview, MarkdownPreview, imageMime, type PreviewSource } from "./markdown-preview";
import { uiText } from "./ui-language";

const PdfPreview = lazy(() => import("./pdf-preview"));
const CodeFilePreview = lazy(() => import("./code-file-preview"));

export function fileFormat(name: string) {
  const extension = name.includes(".") ? name.split(".").at(-1)!.toLowerCase() : "";
  const imageType = imageMime(name);
  if (imageType) return { kind: "image", imageType } as const;
  if (["md", "markdown", "mdx"].includes(extension)) return { kind: "markdown" } as const;
  if (isHtmlFile(name)) return { kind: "html" } as const;
  if (extension === "pdf") return { kind: "pdf" } as const;
  const language = codeFileLanguage(name);
  if (language || ["txt", "csv", "tsv", "log"].includes(extension)
    || ["readme", "license", "makefile"].includes(name.toLowerCase())) return { kind: "text", language } as const;
  return { kind: "unsupported" } as const;
}

/** Omitting source restricts rendering to these bytes. No navigation, sibling reads or external assets. */
export function PreviewContent({ format, name, path, bytes, source, onError }: {
  format: Exclude<ReturnType<typeof fileFormat>, { kind: "unsupported" }>; name: string; path: string;
  bytes: Uint8Array<ArrayBuffer>; source?: PreviewSource; onError?: () => void;
}) {
  switch (format.kind) {
    case "image": return <ImagePreview bytes={bytes} mime={format.imageType} name={name} onError={onError} />;
    case "html": return <pre className="preview-text">{new TextDecoder().decode(bytes)}</pre>;
    case "pdf": return <Suspense fallback={<p className="detail-empty">{uiText("正在加载 PDF…", "Loading PDF…")}</p>}><PdfPreview bytes={bytes} /></Suspense>;
    case "markdown": return <MarkdownPreview text={new TextDecoder().decode(bytes)} path={path} source={source} />;
    case "text": {
      const text = new TextDecoder().decode(bytes);
      const plain = <pre className="preview-text">{text}</pre>;
      return format.language && bytes.byteLength <= 128 * 1024
        ? <Suspense fallback={plain}><CodeFilePreview text={text} language={format.language} /></Suspense>
        : plain;
    }
  }
}

