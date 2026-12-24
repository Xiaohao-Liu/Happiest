import { onBackButtonPress } from "@tauri-apps/api/app";
import { isTauri } from "@tauri-apps/api/core";
import { createContext, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { androidClient, invoke } from "./native";

const layers = new WeakMap<HTMLElement, () => boolean>();
const layerSelector = "[data-android-back-layer]";
export const TerminalReturn = createContext<(() => void) | undefined>(undefined);

export function useAndroidBackLayer<T extends HTMLElement>(ref: RefObject<T | null>, back: () => boolean) {
  const latest = useRef(back);
  latest.current = back;
  useLayoutEffect(() => {
    if (!androidClient || !ref.current) return;
    const element = ref.current;
    element.setAttribute("data-android-back-layer", "");
    layers.set(element, () => latest.current());
    return () => {
      element.removeAttribute("data-android-back-layer");
      layers.delete(element);
    };
  }, [ref]);
}

function backWithinDialogs() {
  const dialogs = document.querySelectorAll<HTMLDialogElement>("dialog[open]");
  // Modal dialogs sit above inline inspectors in the browser’s top layer.
  const modal = Array.from(document.querySelectorAll<HTMLDialogElement>("dialog:modal")).at(-1);
  // A different Space can retain an open inspector inside a hidden view.
  const top = modal ?? Array.from(dialogs).reverse().find(dialog => dialog.getClientRects().length);
  if (!top) return false;

  const candidates = Array.from(top.querySelectorAll<HTMLElement>(layerSelector)).reverse();
  if (top.matches(layerSelector)) candidates.push(top);
  for (const element of candidates) {
    if (element.getClientRects().length && layers.get(element)?.()) return true;
  }
  const cancel = new Event("cancel", { cancelable: true });
  if (top.dispatchEvent(cancel)) top.close();
  return true;
}

export function useAndroidBackNavigation(backFromTerminal: () => boolean) {
  const latest = useRef(backFromTerminal);
  latest.current = backFromTerminal;
  useEffect(() => {
    if (!androidClient || !isTauri()) return;
    let active = true;
    let handling = false;
    const listener = onBackButtonPress(async () => {
      if (!active || handling) return;
      handling = true;
      try {
        // Android normally consumes Back for the IME first. On versions that
        // also deliver the callback to the Activity, consume it here.
        const keyboardClosed = await invoke<boolean>("android_back", { background: false }).catch(() => false);
        if (!active || keyboardClosed) return;

        const popover = CSS.supports("selector(:popover-open)")
          ? Array.from(document.querySelectorAll<HTMLElement>(":popover-open")).at(-1)
          : undefined;
        if (popover) {
          popover.hidePopover();
          if (popover.id) document.querySelector<HTMLButtonElement>(
            `button[popovertarget="${CSS.escape(popover.id)}"]`,
          )?.focus({ preventScroll: true });
          return;
        }
        if (backWithinDialogs() || latest.current()) return;
        await invoke("android_back", { background: true });
      } catch (error) {
        console.error("Android Back failed", error);
      } finally {
        handling = false;
      }
    });
    void listener.catch((error) => console.error("Android Back listener unavailable", error));
    return () => {
      active = false;
      void listener.then((handle) => handle.unregister()).catch(() => {});
    };
  }, []);
}
