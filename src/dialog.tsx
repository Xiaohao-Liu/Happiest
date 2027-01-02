import { ArrowLeft, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { mobileClient } from "./native";
import { uiText } from "./ui-language";
import { useSpaceVisibility } from "./retained-space";

export function Dialog({ title, busy, wide, settings, docked = false, drawer = false, sessionPopup = false, terminalOverlay = false, headerless = false, headerAction, elementRef, titleRef, back, cancel, close, children }: {
  title: string; busy: boolean; wide?: boolean; settings?: boolean; docked?: boolean; drawer?: boolean; sessionPopup?: boolean; terminalOverlay?: boolean; headerless?: boolean; headerAction?: ReactNode; elementRef?: RefObject<HTMLDialogElement | null>;
  titleRef?: RefObject<HTMLHeadingElement | null>; back?: () => void; cancel?: () => void; close: () => void; children: ReactNode;
}) {
  const internalRef = useRef<HTMLDialogElement>(null);
  const dialog = elementRef ?? internalRef;
  const titleId = useId();
  const dismiss = back ?? cancel ?? close;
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
  useLayoutEffect(() => {
    if (!busy || !headerless) return;
    const holdBusyPreview = (event: KeyboardEvent) => {
      const element = dialog.current;
      if (event.key !== "Escape" || event.isComposing || event.keyCode === 229 || event.defaultPrevented ||
          !element?.open || element.querySelector(":popover-open") ||
          Array.from(document.querySelectorAll("dialog:modal")).at(-1) !== element) return;
      // Disabling the Android back button can move focus to body. Catch Esc there before
      // Chromium emits a non-cancelable close request for the busy preview.
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", holdBusyPreview, true);
    return () => window.removeEventListener("keydown", holdBusyPreview, true);
  }, [busy, headerless]);
  const classes = "dialog" + (settings ? " settings-dialog" : "") + (wide ? " detail-dialog" : "") + (docked ? " detail-docked" : terminalOverlay ? " detail-terminal-overlay" : drawer ? " detail-drawer" : sessionPopup ? " android-detail-page" : "");
  return (
    <dialog ref={dialog} className={classes} aria-labelledby={headerless ? undefined : titleId} aria-label={headerless ? title : undefined} onKeyDown={(event) => {
      // Chromium can dispatch a non-cancelable native close request on repeated Esc.
      // Give child overlays and the IME first refusal, then navigate exactly one level.
      if (event.key !== "Escape" || event.defaultPrevented ||
          (!back && !cancel && !busy && !settings && document.querySelectorAll("dialog:modal").length < 2) ||
          event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 ||
          (event.target as Element).closest("dialog") !== event.currentTarget ||
          event.currentTarget.querySelector(":popover-open")) return;
      event.preventDefault();
      if (!busy && !event.repeat) dismiss();
    }} onCancel={(event) => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      if (!busy) dismiss();
    }}>
      {!headerless && <header className="dialog-header" data-tauri-drag-region={docked && !mobileClient && isTauri() && navigator.platform.startsWith("Mac") ? "deep" : undefined}>
        {(back || sessionPopup || terminalOverlay) && <button type="button" className={"icon-button" + (back ? " dialog-header-back" : "")}
          aria-label={uiText("返回", "Back")} onClick={back ?? close} disabled={busy}><ArrowLeft aria-hidden="true" /></button>}
        <h2 id={titleId} title={title} tabIndex={titleRef ? -1 : undefined} ref={titleRef}>{title}</h2>
        <div className="dialog-header-actions">
          {headerAction}
          {!sessionPopup && !terminalOverlay && <button type="button" className="icon-button" aria-label={uiText("关闭", "Close")} onClick={close} disabled={busy}><X /></button>}
        </div>
      </header>}
      {children}
    </dialog>
  );
}
