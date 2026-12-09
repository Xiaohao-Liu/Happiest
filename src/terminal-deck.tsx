import { FitAddon } from "@xterm/addon-fit";
import { SerializeAddon } from "@xterm/addon-serialize";
import { Terminal, type ITheme } from "@xterm/xterm";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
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

function createPane<S, M>(slot: Slot, changed: () => void) {
  const state = ref<PaneState<S, M>>({ selected: null, temporary: null, link: "idle", readOnly: false, terminalBrowsing: false });
  function set<K extends keyof PaneState<S, M>>(key: K, value: PaneState<S, M>[K]) {
    if (Object.is(state.current[key], value)) return;
    state.current = { ...state.current, [key]: value };
    changed();
  }
  const pane = {
    slot, state, set,
    active: ref<{ id: string; sessionKey?: string; machine: M; readOnly: boolean; ready: boolean; painted: boolean; managed: boolean; sharedCols?: number } | null>(null),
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

export function useTerminalPanes<S, M>() {
  const [, render] = useState(0);
  const [panes] = useState(() => [
    createPane<S, M>(0, () => render((value) => value + 1)),
    createPane<S, M>(1, () => render((value) => value + 1)),
  ] as const);
  return panes;
}

export function fitTerminalPane<S, M>(pane: TerminalPane<S, M>) {
  const xterm = pane.terminal.current;
  const fit = pane.fit.current;
  if (!xterm || !fit || !pane.element.current?.clientWidth || !pane.element.current.clientHeight) return;
  const size = fit.proposeDimensions();
  if (!size) return;
  const cols = Math.max(size.cols, pane.active.current?.sharedCols ?? 0);
  if (cols === size.cols) fit.fit();
  else if (xterm.cols !== cols || xterm.rows !== size.rows) xterm.resize(cols, size.rows);
}

type SurfaceOptions<S, M> = {
  mac: boolean; fontSize: number; theme: ITheme; clipboard: () => boolean;
  webgl: boolean; onData: (data: string, pane: TerminalPane<S, M>) => void;
  browse: (pane: TerminalPane<S, M>) => void; type: (pane: TerminalPane<S, M>) => boolean;
  bell: (pane: TerminalPane<S, M>) => void; link: (text: string, pane: TerminalPane<S, M>) => void;
};

export function useTerminalSurface<S, M>(pane: TerminalPane<S, M>, options: SurfaceOptions<S, M>) {
  const latest = useRef(options);
  latest.current = options;
  const webglLoaded = useRef(false);
  useEffect(() => {
    const element = pane.element.current;
    if (!element) return;
    const xterm = new Terminal({
      fontFamily: '"SF Mono", Menlo, "PingFang SC", "Hiragino Sans GB", "Noto Sans Mono CJK SC", "Apple Color Emoji", monospace',
      fontSize: latest.current.fontSize, lineHeight: 1.12, minimumContrastRatio: 9,
      cursorBlink: getActivity() === "foreground", macOptionClickForcesSelection: true,
      scrollback: 2000, theme: latest.current.theme || terminalThemes.dark,
    });
    const fit = new FitAddon();
    const serializer = new SerializeAddon();
    xterm.loadAddon(fit);
    xterm.loadAddon(serializer);
    xterm.open(element);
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
    const observer = new ResizeObserver(() => fitTerminalPane(pane));
    observer.observe(element);
    const activity = subscribeActivity(() => { xterm.options.cursorBlink = getActivity() === "foreground"; });
    const size = xterm.onResize(({ cols, rows }) => {
      if (pane.active.current?.ready) void invoke("terminal_resize", { attachmentId: pane.active.current.id, cols, rows }).catch(() => {});
    });
    const input = xterm.onData((data) => latest.current.onData(data, pane));
    const bell = xterm.onBell(() => latest.current.bell(pane));
    const links = bindTerminalLinks(xterm, (text) => latest.current.link(text, pane), latest.current.mac);
    return () => {
      observer.disconnect(); activity(); size.dispose(); input.dispose(); bell.dispose(); links.dispose();
      clipboard.dispose(); unbindBrowsing(); unbindIme?.(); pane.gestures.current?.dispose();
      pane.terminal.current = null;
      xterm.dispose();
    };
  }, [pane]);
  useEffect(() => {
    const xterm = pane.terminal.current;
    if (!xterm || !options.webgl || webglLoaded.current) return;
    webglLoaded.current = true;
    void import("@xterm/addon-webgl").then(({ WebglAddon }) => {
      if (pane.terminal.current !== xterm) return;
      const renderer = new WebglAddon();
      renderer.onContextLoss(() => renderer.dispose());
      try { xterm.loadAddon(renderer); } catch { renderer.dispose(); }
    }).catch(() => {});
  }, [options.webgl, pane]);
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

function readLayouts() {
  const raw = readPreference<Record<string, Partial<TerminalLayout>>>(layoutKey(), {});
  return Object.fromEntries(Object.entries(raw ?? {}).filter(([, value]) => value && typeof value === "object").map(([id, value]) => {
    const upper = typeof value.sessions?.[0] === "string" ? value.sessions[0] : null;
    const lower = typeof value.sessions?.[1] === "string" && value.sessions[1] !== upper ? value.sessions[1] : null;
    return [id, { split: value.split === true, focus: value.focus === 1 ? 1 : 0,
      ratio: typeof value.ratio === "number" ? clampRatio(value.ratio) : 0.5, sessions: [upper, lower] } satisfies TerminalLayout];
  }));
}

export function useTerminalLayout(space: string) {
  const [layouts, setLayouts] = useState(readLayouts);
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

export function TerminalPaneView<S, M>({ pane, visible, split, title, focus, onSessionDrop, children }: {
  pane: TerminalPane<S, M>; visible: boolean; split: boolean; title: string;
  focus: (slot: Slot) => void; onSessionDrop: (key: string, slot: Slot) => void; children: ReactNode;
}) {
  const state = pane.state.current;
  const occupied = Boolean(state.selected || state.temporary);
  return <div className="terminal-pane" data-slot={pane.slot} hidden={!visible} onPointerDownCapture={() => focus(pane.slot)}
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
    </div>
  </div>;
}
