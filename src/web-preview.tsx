import { ChevronRight, Compass, Minus, PanelRightOpen, Pin, RefreshCw, SquareArrowOutUpRight, X } from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useRef, useState } from "react";
import { invoke, mobileClient } from "./native";
import { getUiLanguage, uiText } from "./ui-language";
import { useWebPreviewPicker, type ElementCapture } from "./web-preview-picker";
import { shortcutAria, shortcutText, usePreviewBinding } from "./workbench-shortcuts";

export type WebDestination = "preview" | "window";
const nativePreviewShortcut = !mobileClient && isTauri() && navigator.platform.startsWith("Mac") ? "Meta+R" : undefined;
export type WebPreviewSource = {
  machineId: string;
  machineName: string;
  session?: string;
  originalUrl?: string;
  forwardedUrl?: string;
  forward?: { id: string; name: string | null; remotePort: number };
};
export type OpenWebLink = (url: string, destination: WebDestination, source: WebPreviewSource) => Promise<void>;
export type FloatingPreview = { label: string; url: string; source?: WebPreviewSource; minimized: boolean };

export function useWebElementInsert(receive: (capture: ElementCapture) => void, enabled: boolean) {
  usePreviewEvents<ElementCapture>("web-preview-insert-element", receive, enabled);
}

export function openWebPreviewWindow(url: string, source?: WebPreviewSource, id?: string) {
  return invoke<FloatingPreview>("open_web_preview_window", { url, id, source, language: getUiLanguage() });
}

export function usePreviewEvents<T>(event: string, callback: (payload: T) => void, enabled = true) {
  const latest = useRef(callback);
  latest.current = callback;
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    const stop = listen<T>(event, ({ payload }) => { if (!disposed) latest.current(payload); },
      { target: getCurrentWebview().label });
    void stop.catch(() => {});
    return () => { disposed = true; void stop.then((remove) => remove()).catch(() => {}); };
  }, [event, enabled]);
}

export function usePreviewRefreshShortcut(enabled: boolean) {
  usePreviewEvents("refresh-preview", () => {
    const modal = document.activeElement?.closest("dialog:modal") ?? Array.from(document.querySelectorAll("dialog:modal")).at(-1);
    const buttons = (modal ?? document).querySelectorAll<HTMLButtonElement>("button[data-preview-refresh]:enabled");
    Array.from(buttons).find((button) => button.getClientRects().length > 0)?.click();
  }, enabled && !!nativePreviewShortcut);
}

function failure(error: unknown) {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return uiText("无法打开网页预览。", "Could not open the web preview.");
}

function overlaps(a: DOMRect, b: DOMRect) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

export type WebPreviewEntry = {
  key: string;
  url: string;
  space?: string;
  address?: string;
  source: WebPreviewSource;
  // Restored from the previous launch; the page loads only when the user reopens it.
  dormant?: boolean;
};

export function dockedWebPreview(url: string, key: string): WebPreviewEntry {
  return { key, url, source: { machineId: "local", machineName: uiText("本机", "This Mac") } };
}

export function previewOutputUrl(source: WebPreviewSource, address: string) {
  if (!source.forward) return address;
  return address === source.forwardedUrl ? source.originalUrl : undefined;
}

export function readSavedWebPreviews(value: unknown): WebPreviewEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): WebPreviewEntry[] => {
    const source = item?.source;
    if (typeof item?.key !== "string" || typeof item.url !== "string" || !/^https?:\/\//i.test(item.url) ||
      typeof source?.machineId !== "string" || typeof source.machineName !== "string") return [];
    const forward = source.forward;
    const validForward = forward && typeof forward.id === "string" && Number.isInteger(forward.remotePort)
      ? { id: forward.id, name: typeof forward.name === "string" ? forward.name : null, remotePort: forward.remotePort }
      : undefined;
    return [{ key: item.key, url: item.url, dormant: true, space: typeof item.space === "string" ? item.space : undefined,
      source: { machineId: source.machineId, machineName: source.machineName,
        session: typeof source.session === "string" ? source.session : undefined,
        originalUrl: typeof source.originalUrl === "string" ? source.originalUrl : undefined,
        forwardedUrl: typeof source.forwardedUrl === "string" ? source.forwardedUrl : undefined, forward: validForward } }];
  }).slice(0, 40);
}

export function savedWebPreviews(items: WebPreviewEntry[]) {
  return items.map(({ key, url, address, source, space }) => ({ key, url: address ?? url, source, space }));
}

export type ListedWebPreview = WebPreviewEntry & { status: "window" | "right" | "minimized" };

export function WebPreviewShelf({ items, onRestore, onClose }: {
  items: ListedWebPreview[];
  onRestore: (key: string) => void | Promise<void>;
  onClose: (key: string) => void | Promise<void>;
}) {
  const [expanded, setExpanded] = useState(true);
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState("");
  if (!items.length) return null;

  async function manage(key: string, action: typeof onRestore) {
    setBusy(key);
    setError("");
    try {
      await action(key);
    } catch (error) {
      setError(failure(error));
    } finally {
      setBusy(undefined);
    }
  }

  return <section className="web-preview-shelf">
    <button type="button" className="web-preview-shelf-toggle" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
      <ChevronRight aria-hidden="true" />
      <span>{uiText("打开的网页", "Open pages")}</span>
      <span className="web-preview-shelf-count">{items.length}</span>
    </button>
    {expanded && <ul>
      {items.map((item) => {
        const address = item.address ?? item.url;
        const label = address.replace(/^https?:\/\//i, "").replace(/\/$/, "");
        const Icon = item.status === "window" ? SquareArrowOutUpRight : item.status === "right" ? PanelRightOpen : Minus;
        const status = item.status === "window" ? uiText("独立窗口", "Separate window")
          : item.status === "right" ? uiText("右侧窗口", "Right panel") : uiText("最小化", "Minimized");
        const { machineName, forward } = item.source;
        const forwardLabel = forward ? forward.name || uiText("端口转发", "Port forward") + " " + forward.remotePort : null;
        const context = [machineName, forwardLabel].filter(Boolean).join(" · ");
        return <li key={item.key} data-status={item.status}>
          <button type="button" className="web-preview-shelf-restore" disabled={busy !== undefined}
            aria-current={item.status === "right" || undefined} aria-label={[label, context, status].join(", ")}
            title={address + "\n" + context + " · " + status} onClick={() => void manage(item.key, onRestore)}>
            <Icon aria-hidden="true" />
            <span className="web-preview-shelf-address">{label}</span>
            <span className="web-preview-shelf-context">
              {forward?.name && <span className="web-preview-shelf-forward">{forward.name}</span>}
              <span>{machineName}</span>
            </span>
          </button>
          <button type="button" className="icon-button" disabled={busy !== undefined}
            aria-label={uiText("关闭网页预览", "Close web preview") + " " + label}
            title={uiText("关闭网页预览", "Close web preview")} onClick={() => void manage(item.key, onClose)}><X /></button>
        </li>;
      })}
    </ul>}
    {error && <p className="web-preview-error" role="alert">{error}</p>}
  </section>;
}

export function WebPreview({ url, source, activation, standalone = false, close, minimize, onNavigate, onTitle, onPopOut }: {
  url: string;
  source?: WebPreviewSource;
  activation?: number;
  standalone?: boolean;
  close?: () => void;
  minimize?: () => void;
  onNavigate?: (address: string) => void;
  onTitle?: (url: string, title: string) => void;
  onPopOut?: (window: FloatingPreview) => void;
}) {
  const [id, setId] = useState(() => crypto.randomUUID());
  const area = useRef<HTMLDivElement>(null);
  const relayout = useRef<() => void>(undefined);
  const [address, setAddress] = useState(url);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [pinned, setPinned] = useState(false);
  const picker = useWebPreviewPicker(id, ready, address);
  const binding = usePreviewBinding();
  usePreviewRefreshShortcut(standalone);
  usePreviewEvents<[string, string]>("web-preview-page", ([source, current]) => {
    if (source !== id) return;
    setAddress(current);
    onNavigate?.(current);
  });
  usePreviewEvents<[string, string, string]>("web-preview-title", ([source, current, title]) => {
    if (source === id) onTitle?.(current, title);
  }, Boolean(onTitle));

  useEffect(() => {
    const surface = area.current;
    if (!surface) return;
    let disposed = false;
    let frame = 0;
    let lastLayout = "";
    let pending: Promise<void> | undefined;
    const todosSelector = ".todos-island, .todos-panel";
    function schedule() {
      if (disposed || frame) return;
      frame = requestAnimationFrame(update);
    }
    function update() {
      frame = 0;
      if (disposed || pending || !surface) return;
      const rect = surface.getBoundingClientRect();
      // The native child WebView is above the app's HTML, including the popover top layer.
      const island = !standalone ? document.querySelector(".todos-island")?.getBoundingClientRect() : undefined;
      const panel = !standalone ? document.querySelector(".todos-panel:popover-open")?.getBoundingClientRect() : undefined;
      const x = Math.max(0, Math.round(rect.left));
      const y = Math.max(0, Math.round(rect.top), island && overlaps(rect, island) ? Math.ceil(island.bottom) : 0);
      const width = Math.min(window.innerWidth, Math.round(rect.right)) - x;
      const height = Math.min(window.innerHeight, Math.round(rect.bottom)) - y;
      const bounds = width > 0 && height > 0 && !document.hidden && !document.querySelector("dialog:modal") &&
        !(panel && overlaps(rect, panel))
        ? { x, y, width, height } : null;
      const layout = JSON.stringify(bounds);
      if (layout === lastLayout) return;
      lastLayout = layout;
      pending = invoke<void>("web_preview_layout", { id, url, bounds }).then(() => {
        if (!disposed && bounds) { setReady(true); setError(""); }
      }).catch((error) => {
        if (!disposed) setError(failure(error));
      }).finally(() => {
        pending = undefined;
        schedule();
      });
    }
    const resize = new ResizeObserver(schedule);
    resize.observe(surface);
    if (!standalone) document.querySelectorAll(todosSelector).forEach((node) => resize.observe(node));
    function onToggle(event: Event) {
      if (event.target instanceof HTMLElement && event.target.matches(".todos-panel")) schedule();
    }
    const overlays = new MutationObserver((changes) => {
      // Terminal output and sidebar renders do not affect the native preview's stacking.
      let todosChanged = false;
      const dialogChanged = changes.map((change) => {
        if (change.type === "attributes") {
          return change.target instanceof HTMLElement &&
            (change.attributeName === "open" ? change.target instanceof HTMLDialogElement : change.target.contains(surface));
        }
        if (!standalone) {
          for (const node of change.addedNodes) {
            if (node instanceof Element && node.matches(todosSelector)) {
              resize.observe(node);
              todosChanged = true;
            }
          }
          for (const node of change.removedNodes) {
            if (node instanceof Element && node.matches(todosSelector)) {
              resize.unobserve(node);
              todosChanged = true;
            }
          }
        }
        return [...change.addedNodes, ...change.removedNodes].some((node) =>
          node instanceof Element && (node.matches("dialog[open]") || node.querySelector("dialog[open]")));
      }).some(Boolean);
      if (dialogChanged || todosChanged) schedule();
    });
    overlays.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "hidden"] });
    if (!standalone) document.addEventListener("toggle", onToggle, true);
    window.addEventListener("resize", schedule);
    document.addEventListener("visibilitychange", schedule);
    relayout.current = () => { lastLayout = ""; schedule(); };
    schedule();
    return () => {
      disposed = true;
      relayout.current = undefined;
      cancelAnimationFrame(frame);
      resize.disconnect();
      overlays.disconnect();
      if (!standalone) document.removeEventListener("toggle", onToggle, true);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("visibilitychange", schedule);
      void Promise.resolve(pending).then(() => invoke("web_preview_action", { id, action: "dispose" })).catch(() => {});
    };
  }, [id, url, standalone]);

  useEffect(() => { if (activation !== undefined) relayout.current?.(); }, [activation]);

  async function act(action: "refresh" | "window" | "dock" | "browser" | "close" | "minimize" | "pin" | "unpin") {
    if (busy) return;
    if (action !== "pin" && action !== "unpin") picker.cancel();
    if (action === "close" && !standalone) {
      close?.();
      return;
    }
    if (action === "minimize" && !standalone) {
      minimize?.();
      return;
    }
    if (action === "refresh" && !ready) {
      setError("");
      setId(crypto.randomUUID());
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (action === "window") {
        onPopOut?.(await openWebPreviewWindow(address, source, id));
      } else {
        await invoke("web_preview_action", { id, action, url: address });
        if (action === "browser") {
          if (standalone) await invoke("web_preview_action", { id, action: "close" });
          else close?.();
        }
        if (action === "pin" || action === "unpin") setPinned(action === "pin");
      }
    } catch (error) {
      setError(failure(error));
    } finally {
      setBusy(false);
    }
  }

  function tool(name: string, action: Parameters<typeof act>[0], Icon: typeof X, pressed?: boolean) {
    const shortcut = action === "refresh" ? binding : undefined;
    return <button type="button" className="icon-button" aria-label={name} title={shortcut ? name + " · " + shortcutText(shortcut) : name} disabled={busy}
      data-preview-refresh={action === "refresh" ? "" : undefined} aria-keyshortcuts={shortcutAria(shortcut)}
      aria-pressed={pressed} onClick={() => void act(action)}><Icon aria-hidden="true" /></button>;
  }

  return <section className="web-preview" aria-label={uiText("网页预览", "Web preview")}>
    <header className="web-preview-controls" data-tauri-drag-region={standalone ? "" : undefined}>
      <span className="web-preview-address" title={address} data-tauri-drag-region={standalone ? "" : undefined}>{address}</span>
      {picker.button}
      {tool(uiText("刷新网页", "Refresh page"), "refresh", RefreshCw)}
      {standalone ? tool(uiText("移到右侧预览", "Move to right preview"), "dock", PanelRightOpen)
        : tool(uiText("在独立窗口打开", "Open in separate window"), "window", SquareArrowOutUpRight)}
      {standalone && tool(uiText("固定在 Happiest 上方", "Keep above Happiest"), pinned ? "unpin" : "pin", Pin, pinned)}
      {tool(uiText("在外部浏览器打开", "Open in external browser"), "browser", Compass)}
      {tool(uiText("收起到侧栏", "Minimize to sidebar"), "minimize", Minus)}
      {tool(uiText("关闭网页预览", "Close web preview"), "close", X)}
    </header>
    {error && <p className="web-preview-error" role="alert">{error}</p>}
    {picker.panel}
    <div ref={area} className="web-preview-surface" />
  </section>;
}
