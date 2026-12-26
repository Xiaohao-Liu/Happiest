import { ArrowLeft, X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { mobileClient } from "./native";
import { uiText } from "./ui-language";
import { useSpaceVisibility } from "./retained-space";

export function Dialog({ title, busy, wide, settings, docked = false, drawer = false, sessionPopup = false, terminalOverlay = false, headerAction, elementRef, back, close, children }: {
  title: string; busy: boolean; wide?: boolean; settings?: boolean; docked?: boolean; drawer?: boolean; sessionPopup?: boolean; terminalOverlay?: boolean; headerAction?: ReactNode; elementRef?: RefObject<HTMLDialogElement | null>;
  back?: () => void; close: () => void; children: ReactNode;
}) {
  const internalRef = useRef<HTMLDialogElement>(null);
  const dialog = elementRef ?? internalRef;
  const titleId = useId();
  const visible = useSpaceVisibility();
  useEffect(() => {
    const element = dialog.current;
    if (!visible) element?.close();
    else if (docked || terminalOverlay) element?.show();
    else element?.showModal();
    return () => element?.close();
  }, [docked, terminalOverlay]);
  useEffect(() => {
    if (docked || terminalOverlay) return;
    const element = dialog.current;
    if (!visible) element?.close();
    else if (element && !element.open) element.showModal();
  }, [visible, docked, terminalOverlay]);
  const classes = "dialog" + (settings ? " settings-dialog" : "") + (wide ? " detail-dialog" : "") + (docked ? " detail-docked" : terminalOverlay ? " detail-terminal-overlay" : drawer ? " detail-drawer" : sessionPopup ? " android-detail-page" : "");
  return (
    <dialog ref={dialog} className={classes} aria-labelledby={titleId} onKeyDown={(event) => {
      // Chromium can dispatch a non-cancelable native close request on repeated Esc.
      // Give child overlays and the IME first refusal, then navigate exactly one level.
      if ((!back && !busy && !settings) || event.key !== "Escape" || event.defaultPrevented ||
          event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
          (event.target as Element).closest("dialog") !== event.currentTarget ||
          event.currentTarget.querySelector(":popover-open")) return;
      event.preventDefault();
      if (!busy && !event.repeat) (back ?? close)();
    }} onCancel={(event) => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      if (!busy) (back ?? close)();
    }}>
      <header className="dialog-header" data-tauri-drag-region={docked && !mobileClient && isTauri() && navigator.platform.startsWith("Mac") ? "deep" : undefined}>
        {(back || sessionPopup || terminalOverlay) && <button type="button" className={"icon-button" + (back ? " dialog-header-back" : "")}
          aria-label={uiText("返回", "Back")} onClick={back ?? close} disabled={busy}><ArrowLeft aria-hidden="true" /></button>}
        <h2 id={titleId} title={title}>{title}</h2>
        <div className="dialog-header-actions">
          {headerAction}
          {!sessionPopup && !terminalOverlay && <button type="button" className="icon-button" aria-label={uiText("关闭", "Close")} onClick={close} disabled={busy}><X /></button>}
        </div>
      </header>
      {children}
    </dialog>
  );
}
