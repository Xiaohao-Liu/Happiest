import type { Terminal } from "@xterm/xterm";

// WebKit can commit Shift + IME punctuation as insertText after a keydown.
// xterm normally expects a matching keypress in that sequence.
export function bindMacTerminalIme(terminal: Terminal, surface: HTMLElement) {
  let composing = false;
  let useNativeInput = false;
  const start = () => { composing = true; useNativeInput = false; };
  const end = () => { composing = false; };
  const reset = () => { composing = false; useNativeInput = false; };
  const textarea = terminal.textarea;

  terminal.attachCustomKeyEventHandler((event) => {
    if (event.type === "keydown") {
      const printable = [...event.key].length === 1;
      useNativeInput = !composing && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey &&
        (event.keyCode === 229 || printable);
    }
    if (event.type === "keyup") useNativeInput = false;
    if (event.type === "keypress" && (composing || event.isComposing)) return false;
    return !useNativeInput;
  });

  function input(event: Event) {
    if (!(event instanceof InputEvent) || event.target !== textarea || !useNativeInput || composing || event.isComposing ||
        event.inputType !== "insertText" || !event.data) return;
    useNativeInput = false;
    event.stopImmediatePropagation();
    if (textarea) textarea.value = "";
    terminal.input(event.data, true);
  }

  surface.addEventListener("input", input, true);
  textarea?.addEventListener("compositionstart", start);
  textarea?.addEventListener("compositionend", end);
  textarea?.addEventListener("blur", reset);
  return () => {
    surface.removeEventListener("input", input, true);
    textarea?.removeEventListener("compositionstart", start);
    textarea?.removeEventListener("compositionend", end);
    textarea?.removeEventListener("blur", reset);
  };
}
