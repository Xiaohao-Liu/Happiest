import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useRef, useState, type RefObject } from "react";

type NativeFileDragEvent =
  | { kind: "enter"; position: { x: number; y: number }; count: number }
  | { kind: "over"; position: { x: number; y: number } }
  | { kind: "drop"; id: string; position: { x: number; y: number }; names: string[] }
  | { kind: "leave" };

type DropRegistration = {
  area: RefObject<HTMLDivElement | null>;
  modal: boolean;
  enabled: () => boolean;
  upload: (dropId: string) => void;
  setOver: (over: boolean) => void;
};

const registrations = new Set<DropRegistration>();
let stopListener: (() => void) | undefined;
let listening = false;
let seenEnter = false;
let hasFiles = false;

function pointInRect(rect: DOMRect, x: number, y: number) {
  return rect.width > 0 && rect.height > 0 &&
    x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

function pointHitsRect(rect: DOMRect, x: number, y: number) {
  const dpr = window.devicePixelRatio || 1;
  const isMac = /Mac/i.test(navigator.platform || navigator.userAgent);
  // Wry delivers WKWebView drag coordinates in points, not backing pixels.
  const primaryScale = isMac ? 1 : dpr;
  if (pointInRect(rect, x / primaryScale, y / primaryScale)) return true;
  if (dpr > 1 && isMac && (x > window.innerWidth || y > window.innerHeight)) {
    return pointInRect(rect, x / dpr, y / dpr);
  }
  return false;
}

function clearAllOver() {
  for (const reg of registrations) reg.setOver(false);
}

function resolveTarget(x: number, y: number, isDrop: boolean): DropRegistration | undefined {
  const topModal = Array.from(document.querySelectorAll("dialog:modal")).at(-1);
  // Evaluate modal drop zones first so a single drop is handled at most once by the topmost match.
  const ordered = [
    ...Array.from(registrations).filter((reg) => reg.modal),
    ...Array.from(registrations).filter((reg) => !reg.modal),
  ];
  for (const reg of ordered) {
    if (!reg.enabled()) continue;
    const target = reg.area.current;
    if (!target) continue;
    const ownerDialog = target.closest("dialog");
    const modalOk = reg.modal
      ? Boolean(ownerDialog && (!topModal || topModal === ownerDialog))
      : !topModal;
    if (!modalOk) continue;
    const fileReady = isDrop || !seenEnter || hasFiles || reg.modal;
    if (!fileReady) continue;
    const inTarget = pointHitsRect(target.getBoundingClientRect(), x, y) ||
      Boolean(reg.modal && ownerDialog && pointHitsRect(ownerDialog.getBoundingClientRect(), x, y));
    if (inTarget) return reg;
  }
  return undefined;
}

function handleNativeFileDrag(payload: NativeFileDragEvent) {
  if (payload.kind === "leave") {
    seenEnter = false;
    hasFiles = false;
    clearAllOver();
    return;
  }
  if (payload.kind === "enter") {
    seenEnter = true;
    hasFiles = payload.count > 0;
  }
  const { x, y } = payload.position;
  const winner = resolveTarget(x, y, payload.kind === "drop");
  if (payload.kind === "drop") {
    seenEnter = false;
    hasFiles = false;
    clearAllOver();
    if (winner && payload.id) winner.upload(payload.id);
    return;
  }
  for (const reg of registrations) reg.setOver(reg === winner);
}

function syncListener() {
  if (!isTauri()) return;
  if (registrations.size > 0 && !listening) {
    listening = true;
    void Promise.resolve()
      .then(() => getCurrentWebview().listen<NativeFileDragEvent>("happiest-file-drag", ({ payload }) => {
        handleNativeFileDrag(payload);
      }))
      .then((unlisten) => {
        if (registrations.size === 0) {
          unlisten();
          listening = false;
        } else {
          stopListener = unlisten;
        }
      })
      .catch(() => {
        listening = false;
      });
  } else if (registrations.size === 0 && listening) {
    listening = false;
    seenEnter = false;
    hasFiles = false;
    stopListener?.();
    stopListener = undefined;
  }
}

export function useSessionFileDrop(
  area: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  upload: (dropId: string) => void,
  modal = false,
) {
  const [over, setOver] = useState(false);
  const latest = useRef({ enabled, upload });
  latest.current = { enabled, upload };

  useEffect(() => {
    const registration: DropRegistration = {
      area,
      modal,
      enabled: () => latest.current.enabled,
      upload: (dropId) => latest.current.upload(dropId),
      setOver,
    };
    registrations.add(registration);
    syncListener();
    return () => {
      registrations.delete(registration);
      setOver(false);
      syncListener();
    };
  }, [area, modal]);

  return enabled && over;
}
