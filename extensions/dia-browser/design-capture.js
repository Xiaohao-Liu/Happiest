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
    if (typeof element.region === 'string' && !(element instanceof Element)) {
      return { selector: element.region, tag: '@region', styles: {}, html: '', truncated: false,
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } };
    }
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

  // A region is anchored to document coordinates and can be restored after a reload.
  function region(selector) {
    const values = /^@region\((-?\d+),(-?\d+),(\d+),(\d+)\)$/.exec(selector);
    if (!values) return null;
    const [x, y, width, height] = values.slice(1).map(Number);
    return { isConnected: true, region: selector,
      getBoundingClientRect: () => new DOMRect(x - scrollX, y - scrollY, width, height),
      scrollIntoView: () => scrollTo(x + (width - innerWidth) / 2, y + (height - innerHeight) / 2) };
  }

  function gestures(active, elementAt, highlight, pick) {
    let origin, leaf, current, lastWheel = -Infinity;
    const reset = () => { origin = leaf = current = null; lastWheel = -Infinity; };
    const target = event => {
      const hit = elementAt(event);
      if (leaf !== hit) { leaf = current = hit; lastWheel = -Infinity; }
      return current;
    };
    const wheel = event => {
      if (!active() || !event.altKey || !event.deltaY || !target(event)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.timeStamp - lastWheel < 130) return;
      lastWheel = event.timeStamp;
      if (event.deltaY < 0) {
        if (current.parentElement && current.parentElement !== document.documentElement) current = current.parentElement;
      } else {
        let child = leaf;
        while (child && child.parentElement !== current) child = child.parentElement;
        current = child || leaf;
      }
      highlight(current);
    };
    const box = event => {
      const x = Math.max(0, Math.min(innerWidth, event.clientX)), y = Math.max(0, Math.min(innerHeight, event.clientY));
      const rect = [Math.min(origin.x, x) + scrollX, Math.min(origin.y, y) + scrollY, Math.abs(x - origin.x), Math.abs(y - origin.y)];
      return region('@region(' + rect.map(Math.round).join(',') + ')');
    };
    const down = event => {
      if (!active() || !event.isTrusted || event.button !== 0 || !event.isPrimary || !target(event)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      origin = { x: event.clientX, y: event.clientY, pointer: event.pointerId, element: current };
      try { leaf.setPointerCapture(event.pointerId); } catch {}
    };
    const move = event => {
      if (!active()) return;
      if (!origin) { highlight(target(event)); return; }
      if (event.pointerId === origin.pointer) { event.stopImmediatePropagation(); highlight(box(event)); }
    };
    const up = event => {
      if (!origin || !active() || !event.isTrusted || event.pointerId !== origin.pointer) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const area = box(event);
      const rect = area.getBoundingClientRect();
      const selected = rect.width >= 6 && rect.height >= 6 ? area : origin.element;
      reset();
      const tail = new AbortController();
      const options = { capture: true, signal: tail.signal };
      for (const type of ['mouseup', 'click']) window.addEventListener(type, release => {
        if (!release.isTrusted || release.button !== 0 || (type === 'click' && !release.detail)) return;
        release.preventDefault();
        release.stopImmediatePropagation();
        if (type === 'click') tail.abort();
      }, options);
      // Opening a note blurs the previously focused form field during pointerup.
      // Only a window blur should cancel our guard against the following click.
      window.addEventListener('pointerdown', () => tail.abort(), options);
      window.addEventListener('blur', () => tail.abort(), { signal: tail.signal });
      pick(selected);
    };
    const handlers = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: reset, blur: reset, wheel };
    return enabled => {
      reset();
      for (const [type, handler] of Object.entries(handlers))
        window[enabled ? 'addEventListener' : 'removeEventListener'](type, handler, { capture: true, passive: false });
    };
  }

  function draggable(tray, grip) {
    let drag;
    grip.style.cursor = 'grab';
    grip.style.touchAction = 'none';
    grip.onpointerdown = event => {
      if (event.button !== 0) return;
      const rect = tray.getBoundingClientRect();
      drag = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      grip.setPointerCapture(event.pointerId);
      event.preventDefault();
    };
    grip.onpointermove = event => {
      if (!drag) return;
      Object.assign(tray.style, { translate: 'none', transform: 'none',
        left: Math.max(0, Math.min(innerWidth - tray.offsetWidth, event.clientX - drag.x)) + 'px',
        top: Math.max(0, Math.min(innerHeight - tray.offsetHeight, event.clientY - drag.y)) + 'px' });
    };
    grip.onlostpointercapture = () => { drag = null; };
  }

  async function reference(file) {
    if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type) || file.size > 20 * 1024 * 1024) throw Error();
    const image = await createImageBitmap(file);
    try {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 960 / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      const shot = canvas.toDataURL('image/png');
      if (!shot.startsWith('data:image/png;base64,') || shot.length >= 4000000) throw Error();
      return shot;
    } finally { image.close(); }
  }

  function extra(tag, note, shot = null) {
    return { tag, selector: tag, html: '', note, shot, styles: {}, rect: { x: 0, y: 0, width: 0, height: 0 } };
  }

  globalThis.happiestDesignCapture = { reference, extra, gestures, draggable, region, selector, snippet, styles, ancestors, capture, viewRect, fullyVisible, MAX_HTML };
})();
