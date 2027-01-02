import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import Markdown, { defaultUrlTransform, type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import "katex/dist/katex.min.css";
import { Channel } from "@tauri-apps/api/core";
import { invoke } from "./native";
import { networkPace } from "./network-pace";
import { hosted } from "./workspace-client";
import { uiText } from "./ui-language";

export type PreviewSource = { machineId: string; root: string | null; macSessionId?: string; project?: boolean };

const MermaidPreview = lazy(() => import("./mermaid-preview"));

const imageTypes: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
  webp: "image/webp", avif: "image/avif", bmp: "image/bmp", svg: "image/svg+xml",
  ico: "image/x-icon",
};

export function imageMime(name: string) {
  const extension = name.match(/\.([^.\/]+)$/)?.[1].toLowerCase() || "";
  return Object.hasOwn(imageTypes, extension) ? imageTypes[extension] : undefined;
}

export type PreviewProgress = { bytes: number; total: number | null };

/** Reads a preview. It reports progress, is cancelled with its signal (switching files or closing the preview drops
 * the old read on the Mac or SSH machine), and background polls step aside while it runs (T-10). */
export async function readPreviewBytes({ machineId, root, macSessionId, project }: PreviewSource, path: string,
  options: { signal?: AbortSignal; onProgress?: (progress: PreviewProgress) => void } = {}) {
  const id = crypto.randomUUID();
  const progress = new Channel<PreviewProgress>();
  progress.onmessage = (value) => { if (!options.signal?.aborted) options.onProgress?.(value); };
  const cancel = () => { void invoke("cancel_preview", { id }).catch(() => {}); };
  options.signal?.addEventListener("abort", cancel, { once: true });
  const done = networkPace.begin();
  try {
    const data = macSessionId
      ? await invoke<ArrayBuffer | number[]>("lan_mac_file_preview", { sessionId: macSessionId, path, project, id, progress })
      // A hosted workspace reads on the server, which sends the file whole and has no per-preview cancel.
      : await invoke<ArrayBuffer | number[]>("remote_preview", hosted() ? { machineId, path, root } : { machineId, path, root, id, progress });
    return Array.isArray(data) ? Uint8Array.from(data) : new Uint8Array(data);
  } finally {
    done();
    options.signal?.removeEventListener("abort", cancel);
  }
}

export function formatBytes(bytes: number) {
  return bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + " KB" : (bytes / 1024 / 1024).toFixed(1) + " MB";
}

export function ImagePreview({ bytes, mime, name, title, onError }: {
  bytes: Uint8Array<ArrayBuffer>; mime: string; name: string; title?: string; onError?: () => void;
}) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const created = URL.createObjectURL(new Blob([bytes], { type: mime }));
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [bytes, mime]);
  return url ? <img className="preview-image" src={url} alt={name} title={title} onError={onError} /> : null;
}

function imageLocation(source: string, documentPath: string) {
  if (!source) return;
  if (/^data:image\/(?:png|jpeg|gif|webp|avif|bmp|svg\+xml);base64,[a-z0-9+/=\s]+$/i.test(source)) {
    return { url: source };
  }
  if (/^(?:https?:)?\/\//i.test(source)) {
    try {
      const url = new URL(source, "https://example.invalid");
      if (!url.username && !url.password && url.hostname) return { url: url.href };
    } catch { /* Invalid image address. */ }
    return;
  }
  try {
    let path: string;
    if (/^file:\/\//i.test(source)) {
      const url = new URL(source);
      if (url.hostname) return;
      path = decodeURIComponent(url.pathname);
    } else {
      if (/^[a-z][a-z\d+.-]*:/i.test(source)) return;
      path = decodeURIComponent(source.split(/[?#]/, 1)[0]);
      if (path && !path.startsWith("/")) path = documentPath.slice(0, documentPath.lastIndexOf("/") + 1) + path;
    }
    if (!path || /[\u0000-\u001f\u007f]/.test(path)) return;
    const mime = imageMime(path);
    if (mime) return { path, mime };
  } catch { /* Invalid percent encoding. */ }
}

function MarkdownImage({ src, alt, title, documentPath, source }: {
  src: string; alt: string; title?: string; documentPath: string; source: PreviewSource;
}) {
  const location = imageLocation(src, documentPath);
  const path = location?.path;
  const mime = location?.mime;
  const [bytes, setBytes] = useState<Uint8Array<ArrayBuffer>>();
  const [failed, setFailed] = useState(false);
  const { machineId, root, macSessionId } = source;
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    void readPreviewBytes({ machineId, root, macSessionId }, path, { signal: controller.signal })
      .then((value) => { if (!controller.signal.aborted) setBytes(value); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [machineId, root, macSessionId, path]);
  if (failed || !location) return <span className="markdown-image-placeholder" title={uiText("无法加载图片", "Could not load image")}>{alt || uiText("无法加载图片", "Could not load image")}</span>;
  if (location.url) return <img src={location.url} alt={alt} title={title} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
  return bytes && mime ? <ImagePreview bytes={bytes} mime={mime} name={alt} title={title} onError={() => setFailed(true)} />
    : <span className="markdown-image-placeholder" role="status">{alt || uiText("正在加载图片…", "Loading image…")}</span>;
}

type HtmlNode = { type: string; value?: string; children?: HtmlNode[] };
function embeddedImages() {
  function transform(node: HtmlNode) {
    if (node.type === "raw" && /^\s*<img\b/i.test(node.value ?? "")) {
      const template = document.createElement("template");
      template.innerHTML = node.value ?? "";
      const image = template.content.firstElementChild;
      if (image?.localName === "img" && template.content.childElementCount === 1) {
        return { type: "element", tagName: "img", properties: {
          src: image.getAttribute("src") ?? "", alt: image.getAttribute("alt") ?? "", title: image.getAttribute("title") ?? undefined,
        }, children: [] };
      }
    }
    if (node.children) node.children = node.children.map(transform);
    return node;
  }
  return transform;
}

export function MarkdownPreview({ text, path, source }: { text: string; path: string; source?: PreviewSource }) {
  const { machineId, root, macSessionId } = source ?? {};
  const components = useMemo<Components>(() => ({
    a: ({ children }) => <span>{children}</span>,
    pre: ({ node, children }) => {
      const code = node?.children[0];
      if (machineId && code?.type === "element" && code.tagName === "code" &&
        Array.isArray(code.properties.className) && code.properties.className.includes("language-mermaid")) {
        const diagram = code.children.map((child) => child.type === "text" ? child.value : "").join("").trim();
        return <Suspense fallback={<pre><code>{diagram}</code></pre>}><MermaidPreview key={diagram} code={diagram} /></Suspense>;
      }
      return <pre>{children}</pre>;
    },
    img: ({ src, alt, title }) => machineId ? <MarkdownImage src={String(src ?? "")} alt={alt ?? ""} title={title}
      documentPath={path} source={{ machineId, root: root ?? null, macSessionId }} /> : <span>{alt}</span>,
  }), [path, machineId, root, macSessionId]);
  return <article className="preview-markdown">
    <Markdown skipHtml remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[...source ? [embeddedImages] : [], [rehypeKatex, { trust: false, maxExpand: 500, maxSize: 50 }]]}
      urlTransform={(url, key, node) => key === "src" && node.tagName === "img" ? url : defaultUrlTransform(url)}
      components={components}>{text}</Markdown>
  </article>;
}
