import { workspaceStorage as localStorage } from "./workspace-storage";
import { useEffect, useRef, useState, type SetStateAction } from "react";
import { invoke } from "./native";
import { uiText } from "./ui-language";
import { htmlPageUrl, htmlPagePath, isWebPreviewUrl } from "./html-page";
import { readPreference } from "./preferences";
import { rememberOutput, setOutputTitle } from "./session-outputs";
import { loopbackLink, type Forward } from "./port-links";
import {
  dockedWebPreview, openWebPreviewWindow, previewOutputUrl, readSavedWebPreviews, savedWebPreviews, usePreviewEvents,
  type FloatingPreview, type OpenWebLink, type WebDestination, type WebPreviewEntry, type WebPreviewSource,
} from "./web-preview";

type PreviewPage = { source?: WebPreviewSource; url: string; draftKey?: string };
type PreviewTitle = PreviewPage & { title: string };

export function initialDockedPreview(params: URLSearchParams) {
  const url = params.get("dock-web-preview");
  if (!url || !isWebPreviewUrl(url)) return;
  const entry = dockedWebPreview(url, params.get("preview-draft") || crypto.randomUUID());
  try {
    const source: unknown = JSON.parse(params.get("dock-web-source") ?? "null");
    const parsed = readSavedWebPreviews([{ ...entry, source }])[0];
    if (parsed) entry.source = parsed.source;
  } catch { /* The page can still open without the original source. */ }
  return entry;
}

export function useWorkbenchWebPreviews(enabled: boolean, storageKey: string, space: string, initial?: WebPreviewEntry) {
  const [docked, setDocked] = useState<WebPreviewEntry[]>(() => [
    ...(enabled ? readSavedWebPreviews(readPreference(storageKey, [])) : []), ...(initial ? [initial] : []),
  ].map((preview) => ({ ...preview, space: preview.space ?? space })));
  const [floating, setFloating] = useState<FloatingPreview[]>([]);
  const [activeKeys, setActiveKeys] = useState<Record<string, string | null>>(() => ({ [space]: initial?.key ?? null }));
  const activeKey = activeKeys[space] ?? null;
  const [activation, setActivation] = useState(0);
  const windowsRevision = useRef(0);
  usePreviewEvents<FloatingPreview[]>("web-preview-windows", (windows) => {
    windowsRevision.current += 1;
    setFloating(windows);
  }, enabled);
  usePreviewEvents<PreviewPage>("web-preview-docked", ({ url, source, draftKey }) => {
    addDocked(url, source, draftKey);
  }, enabled);
  usePreviewEvents<PreviewTitle>("web-preview-title-changed", ({ source, url, title }) => {
    if (source) updateTitle(source, url, title);
  }, enabled);
  usePreviewEvents<PreviewPage>("web-preview-address-changed", ({ source, url }) => {
    if (source?.session && !source.forward && !htmlPagePath(url)) rememberOutput(source.session, { kind: "web", target: url });
  }, enabled);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    function refresh() {
      const revision = ++windowsRevision.current;
      void invoke<FloatingPreview[]>("list_web_preview_windows").then((windows) => {
        if (active && revision === windowsRevision.current && Array.isArray(windows)) setFloating(windows);
      }).catch(() => {});
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => { active = false; window.removeEventListener("focus", refresh); };
  }, [enabled]);

  useEffect(() => {
    if (enabled) localStorage.setItem(storageKey, JSON.stringify(savedWebPreviews(docked)));
  }, [enabled, storageKey, docked]);

  function setActiveKey(action: SetStateAction<string | null>, destination = space) {
    setActiveKeys((current) => ({
      ...current, [destination]: typeof action === "function" ? action(current[destination] ?? null) : action,
    }));
  }

  function activate(key: string, destination = space) {
    setActiveKey(key, destination);
    setActivation((value) => value + 1);
  }

  function addDocked(url: string, source?: WebPreviewSource, draftKey?: string) {
    const entry = dockedWebPreview(url, draftKey || crypto.randomUUID());
    setDocked((current) => [...current, { ...entry, space, source: source ?? entry.source }]);
    activate(entry.key);
  }

  function addFloating(window: FloatingPreview) {
    setFloating((current) => current.some(({ label }) => label === window.label) ? current : [...current, window]);
  }

  const open: OpenWebLink = async (url, destination, source) => {
    if (!enabled) return invoke("open_web_link", { url });
    if (destination === "window") addFloating(await openWebPreviewWindow(url, source));
    else addDocked(url, source);
  };

  function close(key: string) {
    setActiveKeys((current) => Object.fromEntries(Object.entries(current).filter(([, active]) => active !== key)));
    setDocked((current) => current.filter((preview) => preview.key !== key));
  }

  function updateTitle(source: WebPreviewSource, url: string, title: string) {
    const address = previewOutputUrl(source, url);
    if (source.session && address) setOutputTitle(source.session, address, title);
  }

  async function manage(key: string, action: "restore" | "close") {
    const window = floating.find(({ label }) => label === key);
    if (window) {
      const found = await invoke<boolean>("manage_web_preview_window", { label: key, action });
      if (!found) {
        setFloating((current) => current.filter(({ label }) => label !== key));
        if (action === "restore") {
          const preview = { ...dockedWebPreview(window.url, window.draftKey || key), space };
          if (window.source) preview.source = window.source;
          setDocked((current) => [...current, { ...preview, dormant: true }]);
          const restored = await restoreForwardedAddress(preview);
          setDocked((current) => current.map((item) => item.key === preview.key ? { ...restored, dormant: false } : item));
          activate(preview.key);
        }
      }
      return;
    }
    const preview = docked.find((item) => item.space === space && item.key === key);
    if (!preview) return;
    if (action === "close") return close(key);
    if (preview.dormant) {
      const restored = await restoreForwardedAddress(preview);
      setDocked((current) => current.map((item) => item.key === key ? { ...restored, dormant: false } : item));
    }
    activate(key);
  }

  return {
    docked, floating, activeKey, activation, open,
    openForward(url: string, source: WebPreviewSource, closeDetails?: () => void) {
      closeDetails?.();
      return open(url, "preview", { ...source, session: undefined });
    },
    htmlOpener(source: WebPreviewSource, destination: WebDestination, closeDetails: () => void, report: (error: unknown) => void) {
      if (!enabled) return undefined;
      return (path: string, owner?: string) => {
        const url = htmlPageUrl(source.machineId, path);
        if (!url) { report(new Error(uiText("HTML 文件路径无效。", "Invalid HTML file path."))); return; }
        const session = owner ?? source.session;
        if (session) rememberOutput(session, { kind: "file", target: path });
        closeDetails();
        void open(url, destination, { ...source, session }).catch(report);
      };
    },
    manage, close, setActiveKey, setDocked, updateTitle,
    popOut(key: string, window: FloatingPreview) { close(key); addFloating(window); },
    navigate(preview: WebPreviewEntry, address: string) {
      if (preview.source.session && !preview.source.forward && address !== preview.url && !htmlPagePath(address)) {
        rememberOutput(preview.source.session, { kind: "web", target: address });
      }
      setDocked((current) => current.map((item) => item.key === preview.key ? { ...item, address } : item));
    },
  };
}

async function restoreForwardedAddress(preview: WebPreviewEntry): Promise<WebPreviewEntry> {
  const { source } = preview;
  if (!source.forward) return preview;
  const forwards = await invoke<Forward[]>("list_port_forwards", { machineId: source.machineId });
  const current = forwards.find(({ id }) => id === source.forward?.id);
  const forward = current
    ? current.active ? current : await invoke<Forward>("retry_port_forward", { id: current.id })
    : await invoke<Forward>("start_port_forward", {
      machineId: source.machineId, remotePort: source.forward.remotePort,
      remoteHost: loopbackLink(source.originalUrl ?? preview.url)?.remoteHost ?? "localhost",
      localPort: 0, name: source.forward.name,
    });
  if (forward.active === false) throw Error(forward.error || uiText("转发未启动。", "Forward unavailable."));
  const url = new URL(preview.url);
  const forwarded = source.forwardedUrl ? new URL(source.forwardedUrl) : undefined;
  url.port = String(forward.localPort);
  if (forwarded) forwarded.port = String(forward.localPort);
  return { ...preview, url: url.href, source: { ...source, forward, forwardedUrl: forwarded?.href } };
}
