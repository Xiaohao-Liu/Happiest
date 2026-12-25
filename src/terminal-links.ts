import type { IBufferRange, Terminal } from "@xterm/xterm";
import { WebLinksAddon } from "@xterm/addon-web-links";

const fileToken = /(?<![^\s([{"'`<])(?:file:\/\/[^\s<>"'`]+|"(?:\.{1,2}\/|~\/|\/)[^"\n]+"|'(?:\.{1,2}\/|~\/|\/)[^'\n]+'|`(?:\.{1,2}\/|~\/|\/)[^`\n]+`|(?:\.{1,2}\/|\/)?[\p{L}\p{N}_.@%+~-]+(?:\/[\p{L}\p{N}_.@%+~-]+)*(?:\.[a-zA-Z][a-zA-Z0-9]{0,11}|\/[\p{L}\p{N}_.@%+~-]+)(?:\/|(?::\d+){1,2}|#L\d+(?:-L\d+)?)?|(?:\.{1,2}\/|~\/|\/)[\p{L}\p{N}_.@%+~-]+(?:\/[\p{L}\p{N}_.@%+~-]+)*\/?)/gu;

export function terminalFilePath(text: string, root: string) {
  if (!text || text.length > 4096) return;
  let path = text.replace(/^(["'`])(.*)\1$/, "$2");
  if (path.startsWith("file://")) {
    try {
      const url = new URL(path);
      if (url.protocol !== "file:") return;
      path = decodeURIComponent(url.pathname);
    } catch {
      return;
    }
  } else {
    if (path.includes("://") || path.startsWith("//")) return;
    path = path.replace(/(?::\d+){1,2}$|#L\d+(?:-L\d+)?$/, "");
    if (/^[a-z][a-z\d+.-]*:/i.test(path)) return;
  }
  if (!path || /[\u0000-\u001f\u007f]/u.test(path)) return;
  if (path.startsWith("~/")) return path;
  if (path.startsWith("/")) return path;
  if (root.startsWith("/")) return root.replace(/\/$/, "") + "/" + path;
}

const webToken = /https?:\/\/[^\s<>\"']+/gi;

function linksOnLine(terminal: Terminal, lineNumber: number, pattern: RegExp) {
  const buffer = terminal.buffer.active;
  let first = lineNumber - 1;
  const earliest = Math.max(0, lineNumber - 24);
  while (first > earliest && buffer.getLine(first)?.isWrapped) first -= 1;
  const limit = Math.min(buffer.length, lineNumber + 24);
  const positions: { x: number; y: number; width: number }[] = [];
  let text = "";
  for (let row = first; row < limit && (row === first || buffer.getLine(row)?.isWrapped); row += 1) {
    const line = buffer.getLine(row)!;
    for (let column = 0; column < line.length; column += 1) {
      const cell = line.getCell(column);
      if (!cell?.getWidth()) continue;
      const chars = cell.getChars() || " ";
      const point = { x: column + 1, y: row + 1, width: cell.getWidth() };
      text += chars;
      for (let index = 0; index < chars.length; index += 1) positions.push(point);
    }
  }
  const links: { text: string; range: IBufferRange }[] = [];
  for (const match of text.matchAll(pattern)) {
    let path = match[0];
    if (pattern === webToken) {
      path = path.replace(/[.,;]+$/, "");
      const extra = path.split(")").length - path.split("(").length;
      if (extra > 0) path = path.replace(/\)+$/, (end) => end.slice(0, Math.max(0, end.length - extra)));
    } else {
      path = path.replace(/[.,;:)}\]]+$/, "");
    }
    const start = positions[match.index], end = positions[match.index + path.length - 1];
    if (!start || !end || start.y > lineNumber || end.y < lineNumber) continue;
    links.push({
      text: path,
      range: { start: { x: start.x, y: start.y }, end: { x: end.x + end.width - 1, y: end.y } },
    });
  }
  return links;
}

function rangeContains(range: IBufferRange, x: number, y: number) {
  return range.start.y <= y && range.end.y >= y &&
    (y !== range.start.y || x >= range.start.x) &&
    (y !== range.end.y || x <= range.end.x);
}

export function bindTerminalLinks(terminal: Terminal, activate: (text: string) => void, commandFileClick = false, codex = () => false) {
  const element = terminal.element;
  let hoveredLink: { text: string; range: IBufferRange } | undefined;
  let pressedLink: { text?: string; x: number; y: number } | undefined;
  const isFile = (text: string) => Boolean(terminalFilePath(text, "/"));
  const hover = (_event: MouseEvent, text: string, range: IBufferRange) => {
    hoveredLink = isFile(text) || /^https?:\/\//i.test(text) ? { text, range } : undefined;
  };
  const leave = () => { hoveredLink = undefined; };
  const open = (event: MouseEvent, text: string) => {
    if (commandFileClick && isFile(text) && !event.metaKey) return;
    if (event.button === 0) activate(text);
  };

  function linkAt(event: MouseEvent) {
    const screen = element?.querySelector(".xterm-screen")?.getBoundingClientRect();
    if (!screen || !screen.width || !screen.height ||
        event.clientX < screen.left || event.clientX >= screen.right ||
        event.clientY < screen.top || event.clientY >= screen.bottom) return;
    const x = Math.floor((event.clientX - screen.left) * terminal.cols / screen.width) + 1;
    const y = Math.floor((event.clientY - screen.top) * terminal.rows / screen.height) + terminal.buffer.active.viewportY + 1;
    // xterm has a public OSC 8 hover callback, but no public hit test for a click without prior hover.
    const cell = terminal.buffer.active.getLine(y - 1)?.getCell(x - 1) as { extended?: { urlId?: number } } | undefined;
    const core = (terminal as unknown as { _core?: { _oscLinkService?: { getLinkData(id: number): { uri: string } | undefined } } })._core;
    const uri = cell?.extended?.urlId ? core?._oscLinkService?.getLinkData(cell.extended.urlId)?.uri : undefined;
    if (uri && (isFile(uri) || /^https?:\/\//i.test(uri))) return uri;
    if (hoveredLink && rangeContains(hoveredLink.range, x, y)) return hoveredLink.text;
    return [...linksOnLine(terminal, y, webToken), ...(!commandFileClick || event.metaKey || codex() ? linksOnLine(terminal, y, fileToken) : [])].find((file) => rangeContains(file.range, x, y))?.text;
  }

  function onMouseDown(event: MouseEvent) {
    pressedLink = undefined;
    if (event.button !== 0) return;
    const text = linkAt(event);
    if (!text) return;
    // Swallow both mouse reports before xterm forwards them to Codex's file opener.
    const plainFile = commandFileClick && isFile(text) && !event.metaKey;
    if (plainFile && (!codex() || terminal.modes.mouseTrackingMode === "none" || event.altKey)) return;
    pressedLink = { text: plainFile ? undefined : text, x: event.clientX, y: event.clientY };
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function onMouseUp(event: MouseEvent) {
    if (event.button !== 0 || !pressedLink) return;
    const file = pressedLink;
    pressedLink = undefined;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (file.text && Math.hypot(event.clientX - file.x, event.clientY - file.y) < 6) activate(file.text);
  }

  element?.addEventListener("mousedown", onMouseDown, true);
  element?.addEventListener("mouseup", onMouseUp, true);
  terminal.options.linkHandler = {
    allowNonHttpProtocols: true,
    activate: open,
    hover,
    leave,
  };
  const webLinks = new WebLinksAddon(open);
  terminal.loadAddon(webLinks);
  const files = terminal.registerLinkProvider({
    provideLinks(lineNumber, callback) {
      const links = linksOnLine(terminal, lineNumber, fileToken).map((file) => ({ ...file, activate: open }));
      callback(links.length ? links : undefined);
    },
  });
  return { dispose() {
    element?.removeEventListener("mousedown", onMouseDown, true);
    element?.removeEventListener("mouseup", onMouseUp, true);
    files.dispose();
    webLinks.dispose();
  } };
}
