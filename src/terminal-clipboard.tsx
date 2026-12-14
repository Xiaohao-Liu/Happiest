import { Copy, FileText } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { Terminal } from "@xterm/xterm";
import { invoke } from "./native";
import { uiText } from "./ui-language";
import { layoutRect } from "./workbench-scale";
import { useSpaceVisibility } from "./retained-space";

const maxOscCharacters = Math.ceil(64 * 1024 / 3) * 4;

export function osc52Text(body: string) {
  const separator = body.indexOf(";");
  if (separator < 0 || !/^[cps01234567]*$/.test(body.slice(0, separator))) return undefined;
  const payload = body.slice(separator + 1);
  if (!payload || payload === "?" || payload.length > maxOscCharacters || !/^[a-z0-9+/]+={0,2}$/i.test(payload)) return undefined;
  try {
    const bytes = Uint8Array.from(atob(payload), (character) => character.charCodeAt(0));
    if (bytes.length > 64 * 1024) return undefined;
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return text.includes("\0") ? undefined : text;
  } catch {
    return undefined;
  }
}

export function bindOsc52(terminal: Terminal, enabled: () => boolean) {
  return terminal.parser.registerOscHandler(52, (body) => {
    if (enabled()) {
      const text = osc52Text(body);
      if (text) void invoke("terminal_clipboard_write", { text }).catch(() => {});
    }
    return true;
  });
}

const stripControls = (text: string) => text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/gu, "");
const heading = (text: string) => stripControls(text).replace(/[\r\n\t]+/g, " ").slice(0, 180);

export function terminalContext(terminal: Terminal, session: string, machine: string) {
  const buffer = terminal.buffer.active;
  const lines: string[] = [];
  for (let i = Math.max(0, buffer.length - 200); i < buffer.length; i++) {
    const line = buffer.getLine(i);
    if (!line) continue;
    const text = stripControls(line.translateToString(true));
    if (line.isWrapped && lines.length) lines[lines.length - 1] += text;
    else lines.push(text);
  }
  const encoder = new TextEncoder();
  const prefix = heading(session) + " · " + heading(machine) + "\n\n";
  const output = encoder.encode(lines.join("\n").trimEnd());
  let start = Math.max(0, output.length - (32 * 1024 - encoder.encode(prefix).length));
  while ((output[start] & 0xc0) === 0x80) start++;
  return prefix + new TextDecoder().decode(output.subarray(start));
}

export function TerminalContextMenu({ surface, terminal, session, machine, enabled }: {
  surface: RefObject<HTMLDivElement | null>; terminal: RefObject<Terminal | null>;
  session: string; machine: string; enabled: boolean;
}) {
  const popover = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("");
  const [selection, setSelection] = useState(false);
  const visible = useSpaceVisibility();

  useEffect(() => {
    const area = surface.current;
    if (!visible) popover.current?.hidePopover();
    if (!area || !enabled || !visible) return;
    let hold: number | undefined;
    let origin: { x: number; y: number } | undefined;
    function show(x: number, y: number) {
      const menu = popover.current;
      if (!menu || document.querySelector("dialog:modal")) return;
      setStatus("");
      setSelection(Boolean(terminal.current?.hasSelection()));
      const layout = layoutRect(area!);
      const scale = area!.getBoundingClientRect().width / layout.width || 1;
      menu.style.left = Math.max(8, Math.min(x / scale, window.innerWidth / scale - 200)) + "px";
      menu.style.top = Math.max(8, Math.min(y / scale, window.innerHeight / scale - 85)) + "px";
      menu.showPopover();
    }
    function cancel() { window.clearTimeout(hold); origin = undefined; }
    function down(event: PointerEvent) {
      cancel();
      if (event.pointerType !== "touch") return;
      origin = { x: event.clientX, y: event.clientY };
      hold = window.setTimeout(() => show(event.clientX, event.clientY), 550);
    }
    function move(event: PointerEvent) {
      if (origin && Math.hypot(origin.x - event.clientX, origin.y - event.clientY) > 10) cancel();
    }
    function menu(event: MouseEvent) {
      event.preventDefault();
      cancel();
      show(event.clientX, event.clientY);
    }
    area.addEventListener("contextmenu", menu, true);
    area.addEventListener("pointerdown", down);
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerup", cancel);
    area.addEventListener("pointercancel", cancel);
    return () => {
      cancel();
      area.removeEventListener("contextmenu", menu, true);
      area.removeEventListener("pointerdown", down);
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerup", cancel);
      area.removeEventListener("pointercancel", cancel);
    };
  }, [enabled, surface, terminal, visible]);

  async function copy(context: boolean) {
    const term = terminal.current;
    if (!term) return;
    const text = context ? terminalContext(term, session, machine) : term.getSelection();
    try {
      await invoke("terminal_clipboard_write", { text });
      popover.current?.hidePopover();
    } catch {
      try {
        await navigator.clipboard.writeText(text);
        popover.current?.hidePopover();
      } catch {
        setStatus(uiText("无法复制。", "Could not copy."));
      }
    }
  }

  return <div ref={popover} popover="auto" className="session-action-menu terminal-context-menu">
    {selection && <button type="button" onClick={() => void copy(false)}><Copy />{uiText("复制选区", "Copy selection")}</button>}
    <button type="button" onClick={() => void copy(true)}><FileText />{uiText("复制上下文", "Copy context")}</button>
    {status && <span role="alert">{status}</span>}
  </div>;
}
