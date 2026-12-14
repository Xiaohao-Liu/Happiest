import DOMPurify from "dompurify";
import { useEffect, useState, useSyncExternalStore } from "react";
import { uiText } from "./ui-language";

const maxDiagramLength = 32_000;
let rendering = Promise.resolve();

function theme() {
  return document.documentElement.dataset.theme === "light" ? "default" : "dark";
}

function watchTheme(change: () => void) {
  const observer = new MutationObserver(change);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

export default function MermaidPreview({ code }: { code: string }) {
  const currentTheme = useSyncExternalStore(watchTheme, theme);
  const [image, setImage] = useState<{ url: string; width?: number; alt: string }>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!code || code.length > maxDiagramLength) {
      setFailed(true);
      return;
    }
    let active = true;
    let url: string | undefined;
    setImage(undefined);
    setFailed(false);
    const task = rendering.then(async () => {
      if (!active) return;
      const { default: mermaid } = await import("mermaid");
      if (!active) return;
      mermaid.initialize({
        theme: currentTheme, securityLevel: "strict", startOnLoad: false, htmlLabels: false,
        suppressErrorRendering: true, maxTextSize: maxDiagramLength, maxEdges: 250,
        // A file's directives cannot change the preview's renderer settings.
        secure: [...Object.keys(mermaid.mermaidAPI.defaultConfig), "htmlLabels", "dompurifyConfig"],
      });
      const container = document.createElement("div");
      container.className = "mermaid-render-target";
      container.setAttribute("aria-hidden", "true");
      document.body.append(container);
      try {
        const { svg } = await mermaid.render("markdown-diagram-" + crypto.randomUUID(), code, container);
        if (!active) return;
        const fragment = DOMPurify.sanitize(svg, {
          USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ["foreignObject"], RETURN_DOM_FRAGMENT: true,
        });
        const vector = fragment.querySelector("svg");
        if (!vector) throw new Error("Missing diagram");
        const width = Number(vector.getAttribute("viewBox")?.trim().split(/[\s,]+/)[2]);
        const alt = vector.querySelector("title")?.textContent || uiText("Mermaid 图表", "Mermaid diagram");
        url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(vector)], { type: "image/svg+xml" }));
        setImage({ url, width: width > 0 ? Math.ceil(width) : undefined, alt });
      } finally {
        container.remove();
      }
    });
    rendering = task.catch(() => { if (active) setFailed(true); });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [code, currentTheme]);

  return <div className="markdown-mermaid">
    {image && !failed ? <img src={image.url} width={image.width} alt={image.alt} onError={() => setFailed(true)} /> : <>
      {failed && <p role="status">{uiText("无法预览 Mermaid 图表。", "Could not preview the Mermaid diagram.")}</p>}
      <pre><code>{code}</code></pre>
    </>}
  </div>;
}
