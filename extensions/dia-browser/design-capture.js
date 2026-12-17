// Happiest design capture, shared by the Dia design mode and Happiest's web preview picker.
// Captures only the element the user clicked: a unique selector, trimmed HTML with a little parent structure,
// key computed styles and its size. Form values are never read; password fields are masked; cookies,
// storage and the rest of the page are not touched.
(() => {
  const MAX_HTML = 8192;
  const STYLE_PROPERTIES = ["display", "position", "box-sizing", "width", "height", "margin", "padding", "gap",
    "flex-direction", "align-items", "justify-content", "grid-template-columns", "color", "background-color",
    "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "text-align", "border",
    "border-radius", "box-shadow", "opacity"];
  const SAFE_ATTRIBUTES = new Set(["id", "class", "role", "title", "alt", "type", "name", "width", "height", "for", "placeholder", "disabled", "checked"]);
  const VOID = new Set(["area", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
  const SKIP = new Set(["script", "style", "template", "noscript"]);
  const escape = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  function isUnique(selector, element) {
    try {
      const found = element.ownerDocument.querySelectorAll(selector);
      return found.length === 1 && found[0] === element;
    } catch {
      return false;
    }
  }

  function selector(element) {
    const parts = [];
    for (let node = element; node && node.nodeType === Node.ELEMENT_NODE && parts.length < 16; node = node.parentElement) {
      if (node.id && node.id.length <= 120) {
        const id = "#" + CSS.escape(node.id);
        if (isUnique(id, node)) {
          parts.unshift(id);
          break;
        }
      }
      let part = CSS.escape(node.localName);
      if (node.parentElement) {
        let index = 1;
        let count = 0;
        for (const sibling of node.parentElement.children) {
          if (sibling.localName !== node.localName) continue;
          count++;
          if (sibling === node) index = count;
        }
        if (count > 1) part += ":nth-of-type(" + index + ")";
      }
      parts.unshift(part);
      if (isUnique(parts.join(" > "), element)) break;
    }
    return parts.join(" > ").slice(0, 600);
  }

  function attributes(node) {
    const password = node.localName === "input" && String(node.getAttribute("type")).toLowerCase() === "password";
    const parts = [];
    for (const { name, value } of node.attributes) {
      if (!(SAFE_ATTRIBUTES.has(name) || name.startsWith("aria-")) || name === "value") continue;
      if (password && name === "placeholder") continue;
      parts.push(" " + name + '="' + escape(value.slice(0, 160)) + '"');
      if (parts.length >= 18) break;
    }
    if (password) parts.push(' data-happiest="masked"');
    return parts.join("");
  }

  /** Element HTML without form values or scripts, cut at `limit` characters. */
  function snippet(root, limit = MAX_HTML) {
    let nodes = 0;
    let truncated = false;
    function render(node, depth, budget) {
      if (budget <= 0 || ++nodes > 400 || depth > 12) { truncated = true; return ""; }
      if (node.nodeType === Node.TEXT_NODE) return escape((node.textContent ?? "").replace(/\s+/g, " ").slice(0, 300));
      if (node.nodeType !== Node.ELEMENT_NODE || SKIP.has(node.localName)) return "";
      const name = node.localName;
      const start = "<" + name + attributes(node) + ">";
      if (VOID.has(name)) return start;
      if (name === "textarea" || name === "select") return start + "</" + name + ">";
      let inner = "";
      for (const child of node.childNodes) {
        const left = budget - start.length - inner.length;
        if (left <= 0) { truncated = true; break; }
        inner += render(child, depth + 1, left);
      }
      return start + inner + "</" + name + ">";
    }
    let html = render(root, 0, limit);
    if (html.length > limit) { html = html.slice(0, limit); truncated = true; }
    return { html, truncated };
  }

  function ancestors(element) {
    const chain = [];
    for (let node = element.parentElement; node && node.localName !== "html" && chain.length < 4; node = node.parentElement) {
      let label = node.localName;
      if (node.id) label += "#" + node.id.slice(0, 40);
      const classes = [...node.classList].slice(0, 2).map((name) => "." + name.slice(0, 30)).join("");
      chain.unshift(label + classes);
    }
    return chain;
  }

  function styles(element) {
    const computed = getComputedStyle(element);
    const result = {};
    for (const property of STYLE_PROPERTIES) result[property] = computed.getPropertyValue(property).trim().slice(0, 160);
    return result;
  }

  function capture(element) {
    const rect = element.getBoundingClientRect();
    const { html, truncated } = snippet(element);
    const parents = ancestors(element);
    return {
      selector: selector(element),
      html: parents.length ? "<!-- inside: " + parents.map((part) => part.replace(/-{2,}|[<>]/g, "-")).join(" > ") + " -->\n" + html : html,
      truncated,
      styles: styles(element),
      rect: { x: Math.round(rect.left), y: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) },
      tag: element.localName,
    };
  }

  // Converts a getBoundingClientRect() rect to the visible view's coordinates (the WKWebView snapshot space, in points):
  // pinch zoom scales and offsets the visual viewport; the result is clipped to what is on screen, or null when nothing is.
  // devicePixelRatio does not enter here: the snapshot is taken in points and rendered at the screen's backing scale.
  function viewRect(rect, viewport) {
    const scale = Number(viewport.scale) > 0 ? Number(viewport.scale) : 1;
    const left = (rect.left - (Number(viewport.offsetLeft) || 0)) * scale, top = (rect.top - (Number(viewport.offsetTop) || 0)) * scale;
    const x = Math.max(0, Math.floor(left)), y = Math.max(0, Math.floor(top));
    const right = Math.min(viewport.width * scale, Math.ceil(left + rect.width * scale));
    const bottom = Math.min(viewport.height * scale, Math.ceil(top + rect.height * scale));
    return right - x >= 1 && bottom - y >= 1 ? { x, y, width: right - x, height: bottom - y } : null;
  }

  // True when the whole element is inside the visual viewport, so it can be captured without scrolling.
  function fullyVisible(rect, viewport) {
    const left = Number(viewport.offsetLeft) || 0, top = Number(viewport.offsetTop) || 0;
    return rect.left >= left && rect.top >= top && rect.right <= left + viewport.width && rect.bottom <= top + viewport.height;
  }

  globalThis.happiestDesignCapture = { selector, snippet, styles, ancestors, capture, viewRect, fullyVisible, MAX_HTML };
})();
