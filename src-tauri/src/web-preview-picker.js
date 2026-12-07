// Runs only after the local toolbar arms the picker in an isolated WKContentWorld.
(() => {
  globalThis.happiestPicker?.stop();
  const controller = new AbortController();
  const properties = ["display", "position", "width", "height", "margin", "padding", "gap",
    "align-items", "justify-content", "color", "background-color", "font-family",
    "font-size", "font-weight", "line-height", "border", "border-radius"];
  const safeAttributes = new Set(["id", "class", "role", "title", "alt", "type", "name", "width", "height"]);
  const state = { result: null, stop: () => controller.abort() };
  globalThis.happiestPicker = state;

  function selector(element) {
    const parts = [];
    for (let node = element; node && parts.length < 8; node = node.parentElement) {
      if (node.id && node.id.length <= 120) {
        const id = "#" + CSS.escape(node.id);
        if (node.ownerDocument.querySelectorAll(id).length === 1) {
          parts.unshift(id);
          break;
        }
      }
      let part = CSS.escape(node.localName);
      if (node.parentElement) {
        let index = 1;
        for (let previous = node.previousElementSibling; previous; previous = previous.previousElementSibling) {
          if (previous.localName === node.localName) index++;
        }
        part += ":nth-of-type(" + index + ")";
      }
      parts.unshift(part);
    }
    return parts.join(" > ").slice(0, 500);
  }

  function htmlSnippet(root) {
    const size = { nodes: 0 };
    const escape = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    function render(node, depth) {
      if (++size.nodes > 80 || depth > 6) return "";
      if (node.nodeType === Node.TEXT_NODE) return escape((node.textContent ?? "").slice(0, 180));
      if (!(node instanceof Element) || ["script", "style", "template"].includes(node.localName)) return "";
      const name = node.localName;
      const attrs = [...node.attributes]
        .filter(({ name }) => safeAttributes.has(name) || name.startsWith("aria-"))
        .slice(0, 18).map(({ name, value }) => " " + name + '="' + escape(value.slice(0, 160)) + '"').join("");
      const start = "<" + name + attrs + ">";
      if (["area", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"].includes(name)) return start;
      let inner = "";
      for (const child of node.childNodes) {
        if (inner.length > 4000 || size.nodes >= 80) break;
        inner += render(child, depth + 1);
      }
      return start + inner + "</" + name + ">";
    }
    return render(root, 0).slice(0, 4500);
  }

  document.addEventListener("click", (event) => {
    if (!event.isTrusted || event.button !== 0) return;
    const element = event.composedPath().find((target) => target instanceof Element);
    if (!element) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    controller.abort();
    const css = getComputedStyle(element);
    const styles = properties.map((property) => property + ": " + css.getPropertyValue(property).trim().slice(0, 160));
    state.result = { selector: selector(element), html: htmlSnippet(element), styles: styles.join("; ") };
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
