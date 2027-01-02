import { workspaceStorage as localStorage } from "./workspace-storage";
import { FitAddon } from "@xterm/addon-fit";
import { SerializeAddon } from "@xterm/addon-serialize";
import { Terminal, type ITheme } from "@xterm/xterm";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { useSpaceVisibility } from "./retained-space";
import { getActivity, subscribeActivity } from "./activity-state";
import { invoke } from "./native";
import { bindTerminalBrowsing } from "./terminal-browsing";
import { bindOsc52 } from "./terminal-clipboard";
import { bindTerminalGestures } from "./terminal-gestures";
import { bindMacTerminalIme } from "./terminal-ime";
import { bindTerminalLinks } from "./terminal-links";
import { readPreference, terminalThemes } from "./preferences";
import { windowStorageKey } from "./multi-window";
import { uiText } from "./ui-language";

export type TerminalSurface = { xterm: Terminal; fit: FitAddon; serializer: SerializeAddon };
export type Slot = 0 | 1;
export const slots = [0, 1] as const;
export type TerminalLink = "idle" | "opening" | "live" | "closed";

type PaneState<S, M> = {
  selected: S | null;
  temporary: M | null;
  link: TerminalLink;
  readOnly: boolean;
  terminalBrowsing: boolean;
  space?: string;
};
const ref = <T,>(current: T): RefObject<T> => ({ current });

function createPane<S, M>(slot: Slot, homeSpace: string, address: number, changed: () => void) {
  // slot is the visual top/bottom position; address identifies its retained native lease.
  const state = ref<PaneState<S, M>>({ selected: null, temporary: null, link: "idle", readOnly: false, terminalBrowsing: false });
  function set<K extends keyof PaneState<S, M>>(key: K, value: PaneState<S, M>[K]) {
    if (Object.is(state.current[key], value)) return;
    state.current = { ...state.current, [key]: value };
    changed();
  }
  const pane = {
    slot, homeSpace, address, state, set,
    active: ref<{ id: string; sessionKey?: string; machine: M; readOnly: boolean; ready: boolean; painted: boolean; managed: boolean; sharedCols?: number; mirror?: { cols: number; rows: number } } | null>(null),
    swap: ref<((next?: TerminalSurface) => TerminalSurface) | null>(null),
    terminal: ref<Terminal | null>(null),
    area: ref<HTMLDivElement | null>(null),
    element: ref<HTMLDivElement | null>(null),
    fit: ref<FitAddon | null>(null),
    serializer: ref<SerializeAddon | null>(null),
    gestures: ref<ReturnType<typeof bindTerminalGestures> | null>(null),
    browsing: ref(false),
    inputWait: ref<Promise<void> | null>(null),
  };
  return pane;
}

export type TerminalPane<S, M> = ReturnType<typeof createPane<S, M>>;

export function useTerminalPanes<S, M>(space: string, validSpaces: readonly string[]) {
  const [, render] = useState(0);
  const groups = useRef(new Map<string, {
    panes: readonly [TerminalPane<S, M>, TerminalPane<S, M>];
    workspacePanel: RefObject<HTMLElement | null>; inspectorPanel: RefObject<HTMLDialogElement | null>; previewPanel: RefObject<HTMLElement | null>;
  }>());
  const next = useRef(0);
  function get(id: string) {
    let group = groups.current.get(id);
    if (!group) {
      const changed = () => render((value) => value + 1);
      group = { panes: [createPane<S, M>(0, id, next.current++, changed), createPane<S, M>(1, id, next.current++, changed)],
        workspacePanel: ref<HTMLElement | null>(null), inspectorPanel: ref<HTMLDialogElement | null>(null), previewPanel: ref<HTMLElement | null>(null) };
      groups.current.set(id, group);
    }
    return group;
  }
  const current = get(space);
  useEffect(() => {
    for (const id of groups.current.keys()) if (!validSpaces.includes(id)) groups.current.delete(id);
  }, [JSON.stringify(validSpaces)]);
  return { ...current, get, groups: groups.current, allPanes: [...groups.current.values()].flatMap((group) => [...group.panes]) };
}

export function fitTerminalPane<S, M>(pane: TerminalPane<S, M>) {
  const xterm = pane.terminal.current;
  const fit = pane.fit.current;
  if (!xterm || !fit || !pane.element.current?.clientWidth || !pane.element.current.clientHeight) return;
  const size = fit.proposeDimensions();
  if (!size) return;
  // FitAddon uses the renderer's cell metrics. The painted screen can still
  // have the previous width after xterm.cols changes during a burst of fits.
  const fitted = size.cols;
  const host = pane.element.current;
  const mirror = pane.active.current?.mirror;
  const shared = mirror?.cols ?? pane.active.current?.sharedCols ?? 0;
  let rows = size.rows;
  host.toggleAttribute("data-host-mirror", !!mirror);
  if (host.closest(".android-client") || mirror || host.dataset.mirrorScale) {
    // Read-only tmux clients must retain the writer's columns. Scale only
    // the local view, with an explicit original-size mode for reading details.
    const scale = host.hasAttribute("data-actual-size") ? 1
      : Math.min(1, shared > fitted ? fitted / shared : 1, mirror ? size.rows / mirror.rows : 1);
    if (!shared) delete host.dataset.actualSize;
    if (scale < 1) {
      host.dataset.mirrorScale = String(scale);
      host.style.setProperty("--mirror-scale", String(scale));
      rows = Math.min(300, Math.floor(rows / scale));
    } else if (host.dataset.mirrorScale) {
      delete host.dataset.mirrorScale;
      host.style.removeProperty("--mirror-scale");
    }
  }
  const cols = mirror?.cols ?? Math.max(fitted, shared);
  if (mirror) rows = mirror.rows;
  if (Number.isFinite(cols) && Number.isFinite(rows) && (xterm.cols !== cols || xterm.rows !== rows))
    xterm.resize(cols, rows);
}

export type SurfaceOptions<S, M> = {
  codex: (pane: TerminalPane<S, M>) => boolean;
  mac: boolean; fontSize: number; theme: ITheme; clipboard: () => boolean;
  webgl: boolean; onData: (data: string, pane: TerminalPane<S, M>) => void;
  browse: (pane: TerminalPane<S, M>) => void; type: (pane: TerminalPane<S, M>) => boolean;
  bell: (pane: TerminalPane<S, M>) => void; link: (text: string, pane: TerminalPane<S, M>) => void;
  dispose?: (pane: TerminalPane<S, M>) => void;
};

// Like GTK's cursor blink timeout: a focused cursor blinks after input, output or focus, then rests, so a terminal the
// user is only reading does not restyle it every frame (performance budget in DEVELOPMENT.md).
const cursorBlinkMs = 10_000;
// WebGL renderers of terminals that are on screen. A hidden terminal gives its context back and draws with the DOM.
const webglRenderers = new WeakMap<Terminal, { dispose(): void } | "loading">();

function releaseWebgl(xterm: Terminal) {
  const renderer = webglRenderers.get(xterm);
  webglRenderers.delete(xterm);
  if (!renderer || renderer === "loading") return;
  const canvases = Array.from(xterm.element?.querySelectorAll("canvas") ?? []);
  renderer.dispose();
  // Disposing removes the canvas; losing the context frees its GPU memory now rather than at garbage collection.
  for (const canvas of canvases) {
    if (!canvas.isConnected) (canvas.getContext("webgl2") as WebGL2RenderingContext | null)?.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

export function useTerminalSurface<S, M>(pane: TerminalPane<S, M>, options: SurfaceOptions<S, M>, shown = true) {
  const visible = useSpaceVisibility() && shown;
  const visibility = useRef(visible);
  visibility.current = visible;
  const latest = useRef(options);
  latest.current = options;
  const blink = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    const element = pane.element.current;
    if (!element) return;
    function create(host: HTMLElement) {
      const xterm = new Terminal({
        fontFamily: '"SF Mono", Menlo, "PingFang SC", "Hiragino Sans GB", "Noto Sans Mono CJK SC", "Apple Color Emoji", monospace',
        fontSize: latest.current.fontSize, lineHeight: 1.12, minimumContrastRatio: 9,
        cursorBlink: visibility.current && getActivity() === "foreground", macOptionClickForcesSelection: true,
        scrollback: 2000, theme: latest.current.theme || terminalThemes.dark,
      });
      const fit = new FitAddon();
      const serializer = new SerializeAddon();
      xterm.loadAddon(fit);
      xterm.loadAddon(serializer);
      xterm.open(host);
      return { xterm, fit, serializer };
    }

    function mount(element: HTMLElement, surface: TerminalSurface) {
      const { xterm, fit, serializer } = surface;
      if (xterm.element && !element.contains(xterm.element)) {
        element.appendChild(xterm.element);
        if (xterm.options.fontSize !== latest.current.fontSize) xterm.options.fontSize = latest.current.fontSize;
      }
      let lastActive = performance.now(), blinkTimer = 0;
      const updateBlink = () => {
        window.clearTimeout(blinkTimer);
        blinkTimer = 0;
        const left = cursorBlinkMs - (performance.now() - lastActive);
        const on = visibility.current && getActivity() === "foreground" && left > 0;
        if (xterm.options.cursorBlink !== on) xterm.options.cursorBlink = on;
        if (on) blinkTimer = window.setTimeout(updateBlink, left);
      };
      // Output can arrive many times a second: only note the time; the pending timer looks again when it fires.
      const wake = () => { lastActive = performance.now(); if (!blinkTimer) updateBlink(); };
      blink.current = updateBlink;
      updateBlink();
      pane.terminal.current = xterm;
      pane.fit.current = fit;
      pane.serializer.current = serializer;
      const unbindIme = latest.current.mac ? bindMacTerminalIme(xterm, element) : undefined;
      const clipboard = bindOsc52(xterm, () => latest.current.clipboard());
      const unbindBrowsing = bindTerminalBrowsing(xterm, element, () => pane.browsing.current, latest.current.mac, () => latest.current.type(pane));
      if (element.parentElement) {
        pane.gestures.current = bindTerminalGestures(xterm, element.parentElement, () => {
          const current = pane.active.current;
          return current ? { id: current.id, managed: current.ready && !current.readOnly && current.managed } : undefined;
        }, (id, lines) => pane.active.current?.id === id
          ? invoke("terminal_scroll_history", { attachmentId: id, lines }) : Promise.resolve(), () => latest.current.browse(pane));
      }
      // A retained pane reports zero size while hidden. Preserve its last useful
      // bounds so revealing an unchanged terminal needs no second layout pass.
      let width = 0, height = 0, scale = 0, fontSize = 0;
      const observer = new ResizeObserver(([entry]) => {
        if (!visibility.current || !entry || pane.terminal.current !== xterm) return;
        const rect = entry.contentRect;
        if (!rect.width || !rect.height || (width === rect.width && height === rect.height && scale === devicePixelRatio && fontSize === latest.current.fontSize)) return;
        width = rect.width;
        height = rect.height;
        scale = devicePixelRatio;
        fontSize = latest.current.fontSize;
        fitTerminalPane(pane);
      });
      observer.observe(element);
      const activity = subscribeActivity(() => { lastActive = performance.now(); updateBlink(); });
      const written = xterm.onWriteParsed(wake);
      element.addEventListener("focusin", wake);
      const size = xterm.onResize(({ cols, rows }) => {
        if (pane.active.current?.ready && !pane.active.current.mirror) void invoke("terminal_resize", { attachmentId: pane.active.current.id, cols, rows }).catch(() => {});
      });
      const input = xterm.onData((data) => { wake(); if (visibility.current) latest.current.onData(data, pane); });
      const bell = xterm.onBell(() => latest.current.bell(pane));
      const links = bindTerminalLinks(xterm, (text) => latest.current.link(text, pane), latest.current.mac, () => latest.current.codex(pane));
      return () => {
        observer.disconnect(); activity(); size.dispose(); input.dispose(); bell.dispose(); links.dispose(); written.dispose();
        element.removeEventListener("focusin", wake);
        clipboard.dispose(); unbindBrowsing(); unbindIme?.(); pane.gestures.current?.dispose();
        pane.gestures.current = null;
        window.clearTimeout(blinkTimer);
        blink.current = () => {};
        xterm.options.cursorBlink = false;
        xterm.element?.remove();
      };
    }

    let current = create(element);
    let unbind = mount(element, current);
    pane.swap.current = (next) => {
      const previous = current;
      unbind();
      current = next ?? create(element);
      if (current.xterm.options.theme !== previous.xterm.options.theme)
        current.xterm.options.theme = previous.xterm.options.theme;
      unbind = mount(element, current);
      return previous;
    };
    return () => {
      latest.current.dispose?.(pane);
      unbind();
      pane.swap.current = null;
      pane.terminal.current = null;
      pane.fit.current = null;
      pane.serializer.current = null;
      releaseWebgl(current.xterm);
      current.xterm.dispose();
    };
  }, [pane]);
  useLayoutEffect(() => {
    const terminal = pane.terminal.current;
    if (!terminal) return;
    blink.current();
    if (!visible) terminal.blur();
    else if (!latest.current.mac) fitTerminalPane(pane);
  }, [visible, pane]);
  useEffect(() => {
    const xterm = pane.terminal.current;
    if (!xterm) return;
    if (!options.webgl || !visible) {
      releaseWebgl(xterm);
      return;
    }
    if (webglRenderers.has(xterm)) return;
    webglRenderers.set(xterm, "loading");
    void import("@xterm/addon-webgl").then(({ WebglAddon }) => {
      // Hidden or replaced while the renderer loaded.
      if (pane.terminal.current !== xterm || webglRenderers.get(xterm) !== "loading") return;
      const renderer = new WebglAddon();
      renderer.onContextLoss(() => { if (webglRenderers.get(xterm) === renderer) releaseWebgl(xterm); else renderer.dispose(); });
      try { xterm.loadAddon(renderer); webglRenderers.set(xterm, renderer); fitTerminalPane(pane); }
      catch { webglRenderers.delete(xterm); renderer.dispose(); }
    }).catch(() => { webglRenderers.delete(xterm); });
  }, [options.webgl, visible, pane]);
  useEffect(() => {
    const xterm = pane.terminal.current;
    if (!xterm) return;
    xterm.options.theme = options.theme;
    xterm.options.fontSize = options.fontSize;
    fitTerminalPane(pane);
  }, [options.theme, options.fontSize, pane]);
}

export const sessionDragType = "application/x-happiest-session";
export type TerminalLayout = { split: boolean; focus: Slot; ratio: number; sessions: [string | null, string | null] };
const layoutKey = () => windowStorageKey("happiest.terminalLayouts");
const defaults: TerminalLayout = { split: false, focus: 0, ratio: 0.5, sessions: [null, null] };
const clampRatio = (value: number) => Math.min(0.72, Math.max(0.28, value));

function readLayouts(key = layoutKey()) {
  const raw = readPreference<Record<string, Partial<TerminalLayout>>>(key, {});
  return Object.fromEntries(Object.entries(raw ?? {}).filter(([, value]) => value && typeof value === "object").map(([id, value]) => {
    const upper = typeof value.sessions?.[0] === "string" ? value.sessions[0] : null;
    const lower = typeof value.sessions?.[1] === "string" && value.sessions[1] !== upper ? value.sessions[1] : null;
    return [id, { split: value.split === true, focus: value.focus === 1 ? 1 : 0,
      ratio: typeof value.ratio === "number" ? clampRatio(value.ratio) : 0.5, sessions: [upper, lower] } satisfies TerminalLayout];
  }));
}

export function useTerminalLayout(space: string) {
  const [layouts, setLayouts] = useState(() => readLayouts());
  const current = useRef(layouts);
  current.current = layouts;
  useEffect(() => { localStorage.setItem(layoutKey(), JSON.stringify(layouts)); }, [layouts]);
  function update(change: (layout: TerminalLayout) => TerminalLayout, id = space) {
    const previous = current.current[id] ?? defaults;
    const next = change(previous);
    if (previous === next) return;
    current.current = { ...current.current, [id]: next };
    setLayouts(current.current);
  }
  return { value: layouts[space] ?? defaults,
    restoreFrom(window: string) {
      const restored = readLayouts("happiest.terminalLayouts:" + window);
      current.current = restored;
      setLayouts(restored);
    },
    read: (id: string) => current.current[id] ?? defaults,
    update,
    remember: (slot: Slot, key: string, id = space) => update((layout) => {
      if (layout.sessions[slot] === key) return layout;
      const sessions: TerminalLayout["sessions"] = [...layout.sessions];
      sessions[slot] = key;
      if (sessions[1 - slot] === key) sessions[1 - slot] = null;
      return { ...layout, sessions };
    }, id),
  };
}

export function TerminalDeck({ top, bottom, split, focus, ratio, onResize }: {
  top: ReactNode; bottom: ReactNode; split: boolean; focus: Slot; ratio: number; onResize: (value: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  return <div ref={container} className="terminal-deck" data-split={split} data-focus={focus}
    style={{ "--terminal-ratio": (ratio * 100) + "%" } as CSSProperties}>
    {top}
    {split && <div className="terminal-splitter" role="separator" tabIndex={0} aria-orientation="horizontal"
      aria-label={uiText("调整终端分隔比例", "Resize terminal panes")} aria-valuemin={28} aria-valuemax={72} aria-valuenow={Math.round(ratio * 100)}
      onPointerDown={(event) => { if (event.button === 0) { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); } }}
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId) || !container.current) return;
        const bounds = container.current.getBoundingClientRect();
        onResize(clampRatio((event.clientY - bounds.top) / bounds.height));
      }} onDoubleClick={() => onResize(0.5)}
      onKeyDown={(event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        onResize(clampRatio(ratio + (event.key === "ArrowUp" ? -0.04 : 0.04)));
      }} />}
    {bottom}
  </div>;
}

function TerminalSurface<S, M>({ pane, options, shown }: { pane: TerminalPane<S, M>; options: SurfaceOptions<S, M>; shown: boolean }) {
  useTerminalSurface(pane, options, shown);
  return null;
}

export function TerminalPaneView<S, M>({ pane, visible, split, title, focus, onSessionDrop, children, surfaceOptions }: {
  pane: TerminalPane<S, M>; visible: boolean; split: boolean; title: string;
  focus: (slot: Slot) => void; onSessionDrop: (key: string, slot: Slot) => void; children: ReactNode;
  surfaceOptions?: SurfaceOptions<S, M>;
}) {
  const state = pane.state.current;
  const occupied = Boolean(state.selected || state.temporary);
  return <div className="terminal-pane" data-slot={pane.slot} data-link={state.link} hidden={!visible} onPointerDownCapture={() => focus(pane.slot)}
    onFocusCapture={() => focus(pane.slot)}
    onDragOver={(event) => {
      if (split && event.dataTransfer.types.includes(sessionDragType)) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }
    }} onDrop={(event) => {
      const key = split && event.dataTransfer.getData(sessionDragType);
      if (!key) return;
      event.preventDefault();
      onSessionDrop(key, pane.slot);
    }}>
    {split && <div className="terminal-pane-title" title={title}>
      {title || (pane.slot === 0 ? uiText("上方终端", "Top terminal") : uiText("下方终端", "Bottom terminal"))}
      {state.link === "opening" && <span>{uiText("正在连接", "Connecting")}</span>}
      {state.link === "closed" && <span>{uiText("已分离", "Detached")}</span>}
      {state.readOnly && state.link === "live" && <span>{uiText("只读", "Read-only")}</span>}
    </div>}
    <div ref={pane.area} className={"terminal-area" + (occupied ? " has-session" : "") + (state.readOnly ? " terminal-mirror" : "")}>
      <div ref={pane.element} className="terminal" tabIndex={-1} aria-hidden={!occupied} />
      {children}
      {surfaceOptions && <TerminalSurface pane={pane} options={surfaceOptions} shown={visible} />}
    </div>
  </div>;
}

export function MirrorSize<S, M>({ pane }: { pane: TerminalPane<S, M> }) {
  const [actual, setActual] = useState(false);
  useLayoutEffect(() => {
    const host = pane.element.current;
    if (host?.hasAttribute("data-actual-size")) {
      delete host.dataset.actualSize;
      fitTerminalPane(pane);
    }
  }, [pane]);
  return <div className="terminal-readonly-notice">{uiText("只读预览", "Read-only preview")}
    <button className="compact" onClick={() => {
      const host = pane.element.current;
      if (!host) return;
      host.toggleAttribute("data-actual-size", !actual);
      setActual(!actual);
      fitTerminalPane(pane);
    }}>{actual ? uiText("适应宽度", "Fit width") : uiText("原始大小", "Actual size")}</button>
  </div>;
}
