// Browser-only fixture. Real terminal surface, FitAddon, theme and read-only controls.
// No attachment is ready, so resizing can never write to a live PTY.
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { fitTerminalPane, MirrorSize, TerminalDeck, TerminalPaneView, useTerminalPanes } from "../../src/terminal-deck";
import { terminalThemes } from "../../src/preferences";
import "@xterm/xterm/css/xterm.css";
import "../../src/style.css";
import "../../src/desktop.css";
import "../../src/phone-workbench.css";

const noop = () => {};
const options = {
  mac: false, webgl: false, fontSize: 12, theme: terminalThemes.dark,
  clipboard: () => false, codex: () => false, type: () => false,
  browse: noop, onData: noop, bell: noop, link: noop,
};
const root = createRoot(document.querySelector("#root")!);
let pane: ReturnType<typeof useTerminalPanes>["panes"][0];

function Surface({ font, shared, layout }: { font: number; shared: number; layout: string }) {
  pane = useTerminalPanes("test", ["test"]).panes[0];
  const mirror = shared > 0;
  pane.state.current = { ...pane.state.current, selected: "demo", readOnly: mirror };
  pane.active.current = { id: "demo", ready: false, machine: {}, readOnly: mirror,
    sharedCols: shared || undefined, managed: false, painted: false };
  return <main className={"app android-client mobile-workbench show-terminal layout-" + layout}
    style={{ display: "flex", flexDirection: "column", width: "var(--layout-width)", height: "var(--layout-height)" }}>
    {mirror && <MirrorSize pane={pane} />}
    <TerminalDeck split={false} focus={0} ratio={0.5} onResize={noop} bottom={null}
      top={<TerminalPaneView pane={pane} visible split={false} title="Fit" focus={noop} onSessionDrop={noop}
        surfaceOptions={{ ...options, fontSize: font }}>{null}</TerminalPaneView>} />
  </main>;
}

document.documentElement.dataset.mobile = "";
document.documentElement.dataset.theme = "dark";
const paint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
function info() {
  const host = pane.element.current!;
  const screen = host.querySelector<HTMLElement>(".xterm-screen")!.getBoundingClientRect();
  const box = host.getBoundingClientRect();
  return { cols: pane.terminal.current!.cols, rows: pane.terminal.current!.rows,
    proposal: pane.fit.current!.proposeDimensions(), width: screen.width, room: box.width,
    fits: screen.left >= box.left - 0.5 && screen.right <= box.right + 0.5,
    scale: Number(host.dataset.mirrorScale ?? 1), actual: host.hasAttribute("data-actual-size") };
}

Object.assign(window, {
  async show(layout: string, zoom: number, font: number, shared: number) {
    document.documentElement.style.setProperty("--interface-scale", String(zoom));
    flushSync(() => root.render(<Surface {...{font, shared, layout}} />));
    await paint();
    fitTerminalPane(pane);
    await paint();
    return info();
  },
  async burst(previous: number) {
    const terminal = pane.terminal.current!;
    const screen = pane.element.current!.querySelector<HTMLElement>(".xterm-screen")!;
    if (previous) {
      terminal.resize(previous, terminal.rows);
      await paint();
    }
    // Keep the last painted width for one synchronous burst. The renderer can
    // lag behind terminal.cols by one frame. Do not fake the cell measurements.
    const hold = document.createElement("style");
    hold.textContent = ".xterm-screen { width: " + getComputedStyle(screen).width + " !important; }";
    const before = info();
    const columns = [];
    document.head.append(hold);
    try {
      for (let i = 0; i < 8; i++) {
        fitTerminalPane(pane);
        columns.push(terminal.cols);
      }
    } finally { hold.remove(); }
    await paint();
    return { before, columns, after: info() };
  },
  async toggleSize() {
    document.querySelector<HTMLButtonElement>(".terminal-readonly-notice button")!.click();
    await paint();
    return info();
  },
});
