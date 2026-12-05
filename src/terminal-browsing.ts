import type { Terminal } from "@xterm/xterm";

const terminalKeyCodes: Readonly<Record<string, number>> = {
  Backspace: 8, Tab: 9, Enter: 13, Escape: 27, PageUp: 33, PageDown: 34,
  End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40,
  Insert: 45, Delete: 46,
  F1: 112, F2: 113, F3: 114, F4: 115, F5: 116, F6: 117,
  F7: 118, F8: 119, F9: 120, F10: 121, F11: 122, F12: 123,
};

export function bindTerminalBrowsing(
  terminal: Terminal,
  surface: HTMLElement,
  browsing: () => boolean,
  mac: boolean,
  resumeTyping: () => boolean,
) {
  function keepUnfocused(event: FocusEvent) {
    if (!browsing() || event.target !== terminal.textarea) return;
    event.stopImmediatePropagation();
    surface.focus({ preventScroll: true });
  }

  // xterm allows selecting over mouse-tracking apps with Option on Mac and Shift elsewhere.
  let forwardingSelection = false;
  function selectText(event: MouseEvent) {
    if (forwardingSelection || !browsing() || event.button !== 0) return;
    if (!event.metaKey && !event.ctrlKey && !event.altKey) surface.focus({ preventScroll: true });
    if (terminal.modes.mouseTrackingMode === "none" || (mac ? event.altKey : event.shiftKey) || !event.target) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    forwardingSelection = true;
    try {
      event.target.dispatchEvent(new MouseEvent("mousedown", {
        bubbles: true, cancelable: true, composed: true, detail: event.detail,
        view: event.view, button: event.button, buttons: event.buttons,
        clientX: event.clientX, clientY: event.clientY, screenX: event.screenX, screenY: event.screenY,
        altKey: mac || event.altKey, shiftKey: !mac || event.shiftKey, metaKey: event.metaKey, ctrlKey: event.ctrlKey,
      }));
    } finally {
      forwardingSelection = false;
    }
  }

  function startTyping(event: KeyboardEvent) {
    if (event.target !== surface || !browsing() || event.defaultPrevented || event.metaKey) return;
    if (event.isComposing || event.key === "Process" || event.key === "Dead") {
      resumeTyping();
      return;
    }
    const printable = [...event.key].length === 1;
    const special = Object.hasOwn(terminalKeyCodes, event.key) ? terminalKeyCodes[event.key] : undefined;
    if (!printable && !special) return;
    const lowerKey = event.key.toLowerCase();
    if (event.ctrlKey && !event.altKey && (lowerKey === "v" || (lowerKey === "c" && terminal.hasSelection()))) return;
    if (!resumeTyping()) return;
    event.preventDefault();
    if (printable && !event.ctrlKey && (!event.altKey || mac)) {
      terminal.input(event.key, true);
      return;
    }
    // Let xterm translate the first editing key using the terminal's current
    // cursor mode and modifiers, just as it does after the textarea gains focus.
    const replay = new KeyboardEvent("keydown", {
      key: event.key, code: event.code, location: event.location, repeat: event.repeat,
      shiftKey: event.shiftKey, ctrlKey: event.ctrlKey, altKey: event.altKey, cancelable: true,
    });
    Object.defineProperty(replay, "keyCode", { value: event.keyCode || special || event.key.toUpperCase().charCodeAt(0) });
    terminal.textarea?.dispatchEvent(replay);
  }

  function paste(event: ClipboardEvent) {
    if (event.target !== surface || !browsing() || event.defaultPrevented) return;
    const text = event.clipboardData?.getData("text/plain");
    if (!text || !resumeTyping()) return;
    event.preventDefault();
    terminal.paste(text);
  }

  function copySelection(event: ClipboardEvent) {
    if (!browsing() || !surface.isConnected || !surface.getClientRects().length || !terminal.hasSelection() ||
        window.getSelection()?.toString() || !event.clipboardData ||
        (event.target instanceof Element && event.target.closest("input, textarea, [contenteditable], dialog:modal"))) return;
    event.clipboardData.setData("text/plain", terminal.getSelection());
    event.preventDefault();
  }

  surface.addEventListener("focus", keepUnfocused, true);
  surface.addEventListener("mousedown", selectText, true);
  surface.addEventListener("keydown", startTyping);
  surface.addEventListener("paste", paste);
  window.addEventListener("copy", copySelection);
  return () => {
    surface.removeEventListener("focus", keepUnfocused, true);
    surface.removeEventListener("mousedown", selectText, true);
    surface.removeEventListener("keydown", startTyping);
    surface.removeEventListener("paste", paste);
    window.removeEventListener("copy", copySelection);
  };
}
