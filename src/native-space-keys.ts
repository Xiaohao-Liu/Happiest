import { listen } from "@tauri-apps/api/event";
import { useEffect } from "react";
import { currentWindowLabel } from "./multi-window";
import { invoke } from "./native";
import { shortcutBinding, shortcutEntries, type ShortcutMap } from "./workbench-shortcuts";

// AppKit reports physical virtual key codes, as KeyboardEvent.code does in the workbench.
const virtualKey: Record<string, number> = {
  KeyA: 0, KeyS: 1, KeyD: 2, KeyF: 3, KeyH: 4, KeyG: 5, KeyZ: 6, KeyX: 7, KeyC: 8, KeyV: 9,
  KeyB: 11, KeyQ: 12, KeyW: 13, KeyE: 14, KeyR: 15, KeyY: 16, KeyT: 17,
  Digit1: 18, Digit2: 19, Digit3: 20, Digit4: 21, Digit6: 22, Digit5: 23, Equal: 24,
  Digit9: 25, Digit7: 26, Minus: 27, Digit8: 28, Digit0: 29, BracketRight: 30,
  KeyO: 31, KeyU: 32, BracketLeft: 33, KeyI: 34, KeyP: 35, KeyL: 37, KeyJ: 38,
  KeyK: 40, Backslash: 42, Comma: 43, KeyN: 45, KeyM: 46, Tab: 48, Space: 49,
  F5: 96, F6: 97, F7: 98, F3: 99, F8: 100, F9: 101, F11: 103, F10: 109, F12: 111,
  F4: 118, F2: 120, F1: 122, ArrowLeft: 123, ArrowRight: 124, ArrowDown: 125, ArrowUp: 126,
};

type SpaceKey = { chord?: string; repeat?: boolean; release?: string; cancel?: boolean };

export function useNativeSpaceKeys(enabled: boolean, settings: ShortcutMap) {
  const bindings = JSON.stringify(shortcutEntries.flatMap((entry) => {
    if (entry.group !== "spaces" && !["commands", "appearance", "focusMode"].includes(entry.id)) return [];
    const chord = shortcutBinding(settings, entry.id);
    if (!chord || !/^(?:.*\+)?(?:Alt|Meta|Control)\+/.test(chord)) return [];
    const code = virtualKey[chord.split("+").at(-1)!];
    return code === undefined ? [] : [{ code, chord, preview: entry.id.startsWith("spacePreview") }];
  }));
  useEffect(() => {
    if (enabled) void invoke("set_space_preview_keys", { bindings: JSON.parse(bindings) }).catch(() => {});
  }, [enabled, bindings]);
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    const stop = listen<SpaceKey>("web-preview-space-key", ({ payload }) => {
      if (disposed) return;
      const { chord, repeat, release, cancel } = payload;
      const target = document.activeElement ?? window;
      if (release || cancel) {
        const key = release ?? "Escape";
        target.dispatchEvent(new KeyboardEvent(release ? "keyup" : "keydown", { key, code: key, bubbles: true, cancelable: true }));
        return;
      }
      if (!chord) return;
      const parts = chord.split("+");
      const code = parts.pop();
      target.dispatchEvent(new KeyboardEvent("keydown", {
        code, key: code, repeat, bubbles: true, cancelable: true, ctrlKey: parts.includes("Control"),
        metaKey: parts.includes("Meta"), altKey: parts.includes("Alt"), shiftKey: parts.includes("Shift"),
      }));
    }, { target: currentWindowLabel() });
    void stop.catch(() => {});
    return () => { disposed = true; void stop.then((unlisten) => unlisten()).catch(() => {}); };
  }, [enabled]);
}
