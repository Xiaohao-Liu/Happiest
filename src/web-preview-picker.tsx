import { Copy, MousePointer2, X, Terminal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { invoke } from "./native";
import { uiText } from "./ui-language";

export type ElementCapture = { selector: string; html: string; styles: string; cancelled?: boolean };

function asContext({ selector, html, styles }: ElementCapture) {
  return { selector, html, styles };
}

export function elementContextLine(capture: ElementCapture) {
  const context = JSON.stringify(asContext(capture)).replace(/[\u007f-\u009f\u2028-\u202e\u2066-\u2069]/gu,
    (char) => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
  return " " + uiText("网页元素上下文", "Web element context") + " " + context + " ";
}

export function useWebPreviewPicker(id: string, ready: boolean, address: string) {
  const [picking, setPicking] = useState(false);
  const [capture, setCapture] = useState<ElementCapture>();
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const request = useRef(0);

  function action(action: string, selected?: ElementCapture) {
    return invoke<ElementCapture | null>("web_preview_picker", { id, action, capture: selected ?? null });
  }

  function cancel() {
    request.current++;
    setPicking(false);
    void action("cancel").catch(() => {});
  }

  useEffect(() => {
    setPicking(false);
    setCapture(undefined);
    setError("");
    setCopied(false);
    return () => { request.current++; };
  }, [id, address]);

  async function pick() {
    if (picking) { cancel(); return; }
    const token = ++request.current;
    setPicking(true);
    setCapture(undefined);
    setError("");
    setCopied(false);
    try {
      await action("start");
      const end = performance.now() + 28_000;
      while (token === request.current && performance.now() < end) {
        await new Promise((resolve) => window.setTimeout(resolve, 250));
        if (token !== request.current) return;
        const selected = await action("read");
        if (selected) {
          if (token === request.current && !selected.cancelled) setCapture(selected);
          return;
        }
      }
    } catch {
      if (token === request.current) setError(uiText("未能读取网页元素，请刷新后重试。", "Could not read the element. Refresh and try again."));
    } finally {
      if (token === request.current) cancel();
    }
  }

  async function copy() {
    if (!capture) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(asContext(capture), null, 2));
      setCopied(true);
    } catch {
      setError(uiText("无法复制网页元素。", "Could not copy the element."));
    }
  }

  const name = uiText("拾取网页元素", "Pick page element");
  return {
    cancel,
    button: <button type="button" className="icon-button" aria-pressed={picking} disabled={!ready}
      title={name} aria-label={name} onClick={() => void pick()}><MousePointer2 aria-hidden="true" /></button>,
    panel: <>
      {picking && <p className="web-preview-picker-hint" role="status">{uiText("点击网页元素，按 Esc 取消。", "Click an element. Press Esc to cancel.")}</p>}
      {capture && <div className="web-preview-picker-result">
        <code title={capture.selector}>{capture.selector}</code>
        <button type="button" className="icon-button" title={uiText("复制元素", "Copy element")}
          aria-label={uiText("复制元素", "Copy element")} onClick={() => void copy()}><Copy aria-hidden="true" /></button>
        <button type="button" className="icon-button" title={uiText("插入当前会话", "Insert into current session")}
          aria-label={uiText("插入当前会话", "Insert into current session")} onClick={() => void action("insert", capture).catch(() => {
            setError(uiText("无法插入网页元素。", "Could not insert the element."));
          })}><Terminal aria-hidden="true" /></button>
        <button type="button" className="icon-button" title={uiText("关闭元素详情", "Close element details")}
          aria-label={uiText("关闭元素详情", "Close element details")} onClick={() => setCapture(undefined)}><X aria-hidden="true" /></button>
        {copied && <span role="status">{uiText("已复制", "Copied")}</span>}
        <pre>{capture.html}{"\n"}{capture.styles}</pre>
      </div>}
      {error && <p className="web-preview-error" role="alert">{error}</p>}
    </>,
  };
}
