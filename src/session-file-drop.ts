import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState, type RefObject } from "react";

export function useSessionFileDrop(
  area: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  upload: (paths: string[]) => void,
  modal = false,
) {
  const [over, setOver] = useState(false);
  const latest = useRef({ enabled, upload });
  latest.current = { enabled, upload };

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let hasFiles = false;
    let stop: (() => void) | undefined;

    void Promise.resolve().then(() => getCurrentWindow().onDragDropEvent(({ payload }) => {
      if (disposed) return;
      if (payload.type === "leave") {
        hasFiles = false;
        setOver(false);
        return;
      }
      if (payload.type !== "over") hasFiles = payload.paths.length > 0;
      const { x, y } = payload.position;
      // Wry delivers WKWebView drag coordinates in points, not backing pixels.
      const scale = navigator.platform.startsWith("Mac") ? 1 : window.devicePixelRatio;
      const hit = document.elementFromPoint(x / scale, y / scale);
      const dialog = Array.from(document.querySelectorAll("dialog:modal")).at(-1);
      const allowed = hasFiles && latest.current.enabled &&
        Boolean(hit && area.current?.contains(hit)) && (modal ? Boolean(dialog?.contains(hit)) : !dialog);
      if (payload.type === "drop") {
        hasFiles = false;
        setOver(false);
        if (allowed) latest.current.upload(payload.paths);
      } else setOver(allowed);
    })).then((unlisten) => {
      if (disposed) unlisten();
      else stop = unlisten;
    }).catch(() => {});
    return () => { disposed = true; stop?.(); };
  }, [area, modal]);

  return enabled && over;
}
