// Runs only after the local toolbar arms the picker in an isolated WKContentWorld.
// design-capture.js from the Dia extension is prepended (see web_preview.rs).
(() => {
  globalThis.happiestPicker?.stop();
  const controller = new AbortController();
  const capture = globalThis.happiestDesignCapture;
  const state = { result: null, stop: () => controller.abort() };
  globalThis.happiestPicker = state;

  document.addEventListener("click", (event) => {
    if (!event.isTrusted || event.button !== 0) return;
    const element = event.composedPath().find((target) => target instanceof Element);
    if (!element) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    controller.abort();
    // Same capture as the Dia design mode; the preview inserts text only, so the HTML stays shorter.
    const styles = Object.entries(capture.styles(element)).map(([property, value]) => property + ": " + value);
    state.result = { selector: capture.selector(element), html: capture.snippet(element, 4500).html, styles: styles.join("; ") };
  }, { capture: true, signal: controller.signal });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    controller.abort();
    state.result = { selector: "", html: "", styles: "", cancelled: true };
  }, { capture: true, signal: controller.signal });
  window.setTimeout(() => controller.abort(), 30000);
  return "null";
})()
