// Web preview design mode, run in an isolated WKContentWorld after the preview toolbar turns it on.
// design-capture.js from the Dia extension is prepended (see web_preview_design.rs). The page script only draws the
// hover and annotation outlines and reads element geometry. Note text stays in Happiest.
(() => {
  const existing = globalThis.happiestPreviewDesign;
  if (existing) return "null";
  const capture = globalThis.happiestDesignCapture;
  const host = document.createElement("happiest-preview-design");
  const root = host.attachShadow({ mode: "closed" });
  // Styles go through the CSSOM so a page's style-src policy cannot block them.
  Object.assign(host.style, { all: "initial", position: "fixed", inset: "0", zIndex: "2147483647", pointerEvents: "none" });
  const annotations = document.createElement("div");
  annotations.style.pointerEvents = "none";
  const outline = document.createElement("div");
  function outlineStyle(element) {
    Object.assign(element.style, { position: "fixed", display: "none", pointerEvents: "none",
      boxSizing: "border-box", borderWidth: "1px", borderStyle: "dashed", borderColor: "var(--annotation-color)", background: "var(--annotation-fill)", borderRadius: "7px" });
  }
  outlineStyle(outline);
  root.append(annotations, outline);
  let markers = [];
  let frame = 0;
  let clicked = null;
  let edited = null;
  let watching = false;

  function mount() {
    if (host.isConnected) return;
    document.querySelectorAll("happiest-preview-design").forEach((overlay) => overlay.remove());
    (document.body ?? document.documentElement).append(host);
  }
  function unmountIfUnused() {
    if (!state.picking && !markers.length) host.remove();
  }

  // Distinct IDs keep a queued screenshot from matching an element on a replacement page.
  const firstId = crypto.getRandomValues(new Uint32Array(1))[0] >>> 1;
  const state = { queue: [], elements: new Map(), next: firstId, picking: false };
  globalThis.happiestPreviewDesign = state;
  const viewport = () => {
    const visual = globalThis.visualViewport;
    return visual ? { width: visual.width, height: visual.height, scale: visual.scale, offsetLeft: visual.offsetLeft, offsetTop: visual.offsetTop }
      : { width: innerWidth, height: innerHeight, scale: 1, offsetLeft: 0, offsetTop: 0 };
  };
  const elementAt = (event) => {
    const element = event.composedPath().find((node) => node instanceof Element);
    return element && element !== host && element !== document.documentElement ? element : null;
  };
  function place(box, rect) {
    Object.assign(box.style, { display: "block", left: rect.left + "px", top: rect.top + "px",
      width: rect.width + "px", height: rect.height + "px" });
  }
  function highlight(element) {
    if (!element || markers.some((marker) => marker.element === element)) {
      outline.style.display = "none";
      return;
    }
    place(outline, element.getBoundingClientRect());
  }
  function locate(selector) {
    try {
      const matches = document.querySelectorAll(selector);
      return matches.length === 1 && !host.contains(matches[0]) ? matches[0] : null;
    } catch { return null; }
  }
  function drawMarkers() {
    const view = viewport();
    return markers.map((marker) => {
      const { key, selector, box, pin } = marker;
      if (!marker.element?.isConnected) marker.element = locate(selector);
      const rect = marker.element?.getBoundingClientRect() ?? null;
      const onScreen = rect && rect.width > 0 && rect.height > 0 && capture.viewRect(rect, view);
      box.style.display = "none";
      pin.style.display = "none";
      if (onScreen) {
        place(box, rect);
        const x = Math.max(view.offsetLeft + 2, Math.min(rect.right + 4, view.offsetLeft + view.width - 30));
        const y = Math.max(view.offsetTop + 2, Math.min(rect.top, view.offsetTop + view.height - 26));
        Object.assign(pin.style, { display: key === edited ? "none" : "block", left: x + "px", top: y + "px" });
      }
      return { key, found: Boolean(rect), x: onScreen?.x ?? null, y: onScreen?.y ?? null, width: onScreen?.width ?? 0 };
    });
  }
  function scheduleMarkers() {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; drawMarkers(); });
  }
  const visual = globalThis.visualViewport;
  function watchMarkers(watch) {
    if (watch === watching) return;
    watching = watch;
    const method = watch ? "addEventListener" : "removeEventListener";
    window[method]("scroll", scheduleMarkers, true);
    window[method]("resize", scheduleMarkers);
    visual?.[method]("scroll", scheduleMarkers);
    visual?.[method]("resize", scheduleMarkers);
  }
  state.anchors = () => {
    if (!host.isConnected) return "null";
    const result = JSON.stringify({ anchors: drawMarkers(), clicked });
    clicked = null;
    return result;
  };
  state.annotations = ({ marks, selected, editing, jump, dark }) => {
    edited = editing;
    host.style.setProperty("--annotation-color", dark ? "#c7b6ff" : "#5941aa");
    host.style.setProperty("--annotation-ink", dark ? "#20173a" : "#ffffff");
    host.style.setProperty("--annotation-fill", dark ? "rgba(199, 182, 255, 0.25)" : "rgba(89, 65, 170, 0.25)");
    const previous = new Map(markers.map((marker) => [marker.key, marker]));
    markers = marks.map(({ key, selector, number, pickedId }) => {
      const old = previous.get(key);
      const picked = state.elements.get(pickedId);
      const element = old?.element?.isConnected ? old.element : picked?.isConnected ? picked : locate(selector);
      const box = old?.box ?? document.createElement("div");
      const pin = old?.pin ?? document.createElement("button");
      if (!old) {
        outlineStyle(box);
        pin.type = "button";
        Object.assign(pin.style, { all: "initial", position: "fixed", cursor: "pointer", pointerEvents: "auto", minWidth: "22px", height: "22px",
          borderRadius: "6px", textAlign: "center", color: "var(--annotation-ink)", background: "var(--annotation-color)",
          boxShadow: "0 2px 7px #0004", font: "650 11px/22px system-ui" });
        pin.addEventListener("click", (event) => { if (event.isTrusted) clicked = key; });
        annotations.append(box, pin);
      }
      pin.textContent = String(number);
      pin.setAttribute("aria-label", (navigator.language.startsWith("zh") ? "打开批注 " : "Open annotation ") + number);
      Object.assign(box.style, { borderWidth: key === selected ? "2px" : "1px" });
      previous.delete(key);
      return { key, selector, element, box, pin };
    });
    for (const { box, pin } of previous.values()) { box.remove(); pin.remove(); }
    if (markers.length) mount();
    watchMarkers(Boolean(markers.length));
    unmountIfUnused();
    if (jump) markers.find(({ key }) => key === jump)?.element?.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    return host.isConnected ? state.anchors() : JSON.stringify({ anchors: [], clicked: null });
  };
  state.clear = () => {
    state.stop();
    return state.annotations({ marks: [] });
  };
  const isPicking = () => state.picking && host.isConnected;
  const onMove = (event) => { if (isPicking()) highlight(elementAt(event)); };
  const onLeave = (event) => { if (!event.relatedTarget) highlight(null); };
  const pick = (event) => {
    if (!isPicking() || !event.isTrusted || !event.isPrimary || event.button !== 0) return;
    const element = elementAt(event);
    if (!element) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (state.queue.length >= 20) return;
    const id = state.next++;
    const item = capture.capture(element);
    state.elements.set(id, element);
    if (state.elements.size > 60) state.elements.delete(state.elements.keys().next().value);
    state.queue.push({ id, ...item });
    state.stop();
    // Selection happens on press. Consume the rest of that press without blocking the next click.
    const tail = new AbortController();
    const options = { capture: true, signal: tail.signal };
    for (const type of ["pointerup", "mouseup", "click"]) {
      window.addEventListener(type, (release) => {
        if (!release.isTrusted || release.button !== 0 || (type === "click" && !release.detail)) return;
        release.preventDefault();
        release.stopImmediatePropagation();
        if (type === "click") tail.abort();
      }, options);
    }
    for (const type of ["pointerdown", "pointercancel", "blur"]) {
      window.addEventListener(type, () => tail.abort(), options);
    }
  };
  const block = (event) => { if (isPicking() && elementAt(event)) { event.preventDefault(); event.stopImmediatePropagation(); } };
  const onKey = (event) => {
    if (event.key !== "Escape" || !isPicking()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    state.stop();
  };
  const onBlur = () => highlight(null);
  const types = ["mousedown", "mouseup", "pointerup", "click", "auxclick", "dblclick"];
  state.stop = () => {
    state.picking = false;
    highlight(null);
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerout", onLeave, true);
    window.removeEventListener("pointerdown", pick, true);
    window.removeEventListener("blur", onBlur);
    for (const type of types) window.removeEventListener(type, block, true);
    window.removeEventListener("keydown", onKey, true);
    unmountIfUnused();
    return "null";
  };
  state.resume = () => {
    if (isPicking()) return;
    state.queue.length = 0;
    state.picking = true;
    mount();
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerout", onLeave, true);
    window.addEventListener("pointerdown", pick, true);
    window.addEventListener("blur", onBlur);
    for (const type of types) window.addEventListener(type, block, true);
    window.addEventListener("keydown", onKey, true);
  };
  // New picks since the last read, and whether the user is still picking (Esc in the page stops it).
  state.read = () => JSON.stringify({ items: state.queue.splice(0), picking: isPicking() });
  // Brings one picked element on screen, hides the outline and returns its rect in view points for the snapshot.
  state.measure = (id) => {
    const element = state.elements.get(id);
    if (!element?.isConnected) return "null";
    highlight(null);
    let rect = capture.viewRect(element.getBoundingClientRect(), viewport());
    if (!rect) {
      element.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      rect = capture.viewRect(element.getBoundingClientRect(), viewport());
    }
    host.style.visibility = "hidden";
    return JSON.stringify(rect);
  };
  state.finishShot = () => {
    host.style.visibility = "";
    return "null";
  };
  return "null";
})()
