import { RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { readPreference } from "./preferences";
import { mobileClient } from "./native";
import { uiText } from "./ui-language";
import { texShortcutLabel, texShortcutLabels } from "./overleaf-tex-shortcuts";

export const macShortcuts = !mobileClient && /Mac/i.test(navigator.platform);
const primary = macShortcuts ? "Meta" : "Control";
const keyName = "happiest.workbenchShortcuts";

type Entry = { id: string; zh: string; en: string; default: string; group: "general" | "spaces" | "sessions" | "terminal"; macOnly?: boolean; desktopOnly?: boolean; splitOnly?: boolean };

export const shortcutEntries: Entry[] = [
  { id: "commands", zh: "命令栏", en: "Command bar", default: primary + "+KeyK", group: "general", desktopOnly: true },
  { id: "focusMode", zh: "专注模式", en: "Focus mode", default: primary + "+Shift+KeyF", group: "general", desktopOnly: true },
  { id: "appearance", zh: "外观设置", en: "Appearance", default: primary + "+Comma", group: "general", desktopOnly: true },
  { id: "new", zh: "新建会话", en: "New session", default: primary + "+KeyN", group: "general" },
  { id: "newWindow", zh: "新建窗口", en: "New window", default: "Meta+Shift+KeyN", group: "general", macOnly: true },
  { id: "sidebar", zh: "收起或展开侧栏", en: "Toggle sidebar", default: primary + "+Backslash", group: "general", desktopOnly: true },
  { id: "spacePrevious", zh: "上一个空间", en: "Previous space", default: primary + "+Alt+ArrowLeft", group: "spaces" },
  { id: "spaceNext", zh: "下一个空间", en: "Next space", default: primary + "+Alt+ArrowRight", group: "spaces" },
  { id: "spacePreview", zh: "预览下一个空间", en: "Preview next space", default: macShortcuts ? "Alt+Tab" : "Control+Alt+Space", group: "spaces" },
  { id: "spacePreviewPrevious", zh: "预览上一个空间", en: "Preview previous space", default: macShortcuts ? "Alt+Shift+Tab" : "Control+Alt+Shift+Space", group: "spaces" },
  { id: "sessionPrevious", zh: "上一个会话", en: "Previous session", default: primary + "+Alt+ArrowUp", group: "sessions" },
  { id: "sessionNext", zh: "下一个会话", en: "Next session", default: primary + "+Alt+ArrowDown", group: "sessions" },
  { id: "sessionRecent", zh: "最近查看的会话", en: "Last viewed session", default: "Control+Tab", group: "sessions" },
  { id: "composer", zh: "聚焦会话输入框", en: "Focus composer", default: primary + "+KeyL", group: "terminal" },
  { id: "sessionSearch", zh: "一键跳转", en: "Jump anywhere", default: "Meta+KeyT", group: "sessions", macOnly: true },
  { id: "layout", zh: "切换终端排布", en: "Toggle terminal layout", default: primary + "+Shift+KeyD", group: "terminal", splitOnly: true },
  { id: "pane", zh: "切换终端格子", en: "Focus other terminal pane", default: primary + "+Shift+KeyE", group: "terminal", splitOnly: true },
  { id: "fontMore", zh: "放大终端字号", en: "Increase terminal font", default: primary + "+Equal", group: "terminal" },
  { id: "fontLess", zh: "缩小终端字号", en: "Decrease terminal font", default: primary + "+Minus", group: "terminal" },
  { id: "fontReset", zh: "恢复默认终端字号", en: "Reset terminal font", default: primary + "+Digit0", group: "terminal" },
  { id: "refresh", zh: "刷新文件或网页预览", en: "Refresh file or web preview", default: "Meta+KeyR", group: "general", macOnly: true },
  { id: "previewDesign", zh: "网页预览设计模式", en: "Web preview design mode", default: "Alt+Shift+KeyD", group: "general", macOnly: true },
  ...Array.from({ length: 9 }, (_, i): Entry => ({
    id: "space" + (i + 1), zh: "转到第 " + (i + 1) + " 个空间", en: "Go to space " + (i + 1),
    default: (macShortcuts ? "Control" : "Alt") + "+Digit" + (i + 1), group: "spaces",
  })),
  ...Array.from({ length: 9 }, (_, i): Entry => ({
    id: "session" + (i + 1), zh: "转到第 " + (i + 1) + " 个会话", en: "Go to session " + (i + 1),
    default: primary + "+Digit" + (i + 1), group: "sessions",
  })),
];

export type ShortcutMap = Partial<Record<string, string | null>>;
const modifiers = ["Control", "Meta", "Alt", "Shift"] as const;
type Modifier = typeof modifiers[number];
function pressed(event: KeyboardEvent | React.KeyboardEvent, mod: Modifier) {
  return event[mod === "Control" ? "ctrlKey" : mod === "Meta" ? "metaKey" : mod === "Alt" ? "altKey" : "shiftKey"];
}
function validCode(code: string) {
  return /^(Key[A-Z]|Digit[0-9]|Arrow(Up|Down|Left|Right)|Tab|Space|Comma|Backslash|Bracket(Left|Right)|Equal|Minus|F[1-9]|F1[0-2])$/.test(code);
}

export function eventShortcut(event: KeyboardEvent | React.KeyboardEvent) {
  if (!validCode(event.code)) return "";
  return [...modifiers.filter((mod) => pressed(event, mod)), event.code].join("+");
}

export function shortcutAllowed(event: KeyboardEvent, spaceNavigation = false, allowEditor = false) {
  if (event.defaultPrevented || event.isComposing || event.key === "Process" || event.getModifierState("AltGraph") ||
      document.querySelector("dialog:modal, [popover]:popover-open")) return false;
  const target = event.target;
  if (!(target instanceof Element)) return true;
  if (spaceNavigation && (event.ctrlKey || event.metaKey || event.altKey)) return true;
  if (target.closest(".xterm, .terminal")) return macShortcuts && event.metaKey;
  return allowEditor || !target.closest("input, textarea, select, [contenteditable='true']");
}

export function shortcutBinding(settings: ShortcutMap, id: string) {
  return settings[id] === undefined ? shortcutEntries.find((entry) => entry.id === id)?.default : settings[id];
}

const labels: Record<string, string> = { Comma: ",", ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", Tab: "Tab",
  Space: "Space", Backslash: "\\", BracketLeft: "[", BracketRight: "]", Equal: "=", Minus: "-" };
export function shortcutText(binding?: string | null) {
  if (!binding) return "—";
  return binding.split("+").map((part) => {
    if (part === "Meta") return macShortcuts ? "⌘" : "Meta";
    if (part === "Control") return macShortcuts ? "⌃" : "Ctrl";
    if (part === "Alt") return macShortcuts ? "⌥" : "Alt";
    if (part === "Shift") return macShortcuts ? "⇧" : "Shift";
    return labels[part] ?? part.replace(/^(Key|Digit)/, "");
  }).join(macShortcuts ? "" : "+");
}

export function shortcutAria(binding?: string | null) {
  return binding?.split("+").map((part) => part.replace(/^(Key|Digit)/, "")).join("+");
}

export function shortcutAccelerator(binding?: string | null) {
  return binding?.replace(/Meta/g, "Super").replace(/(?:Key|Digit)([A-Z0-9])/g, "$1");
}

export function readShortcuts(): ShortcutMap { return readPreference(keyName, {}); }

function availableOnDevice(entry: Entry) {
  return (!entry.macOnly || macShortcuts) && (!entry.desktopOnly || !mobileClient);
}

export function useShortcuts(actions: Partial<Record<string, () => boolean | void>>) {
  const [settings, setSettings] = useState(readShortcuts);
  const latest = useRef(actions);
  latest.current = actions;
  useEffect(() => {
    localStorage.setItem(keyName, JSON.stringify(settings));
    window.dispatchEvent(new Event("happiest-shortcuts"));
  }, [settings]);
  useEffect(() => {
    function handle(event: KeyboardEvent) {
      if (event.repeat) return;
      const chord = eventShortcut(event);
      if (!chord) return;
      const entry = shortcutEntries.find((entry) => availableOnDevice(entry) &&
        latest.current[entry.id] && shortcutBinding(settings, entry.id) === chord);
      if (!entry || !shortcutAllowed(event, entry.group === "spaces", ["sessionSearch","commands","appearance"].includes(entry.id) && event.metaKey) || latest.current[entry.id]?.() === false) return;
      event.preventDefault();
      event.stopPropagation();
    }
    window.addEventListener("keydown", handle, true);
    return () => window.removeEventListener("keydown", handle, true);
  }, [settings]);
  return [settings, setSettings] as const;
}

export function ShortcutSettings({ settings, change, split = false }: { settings: ShortcutMap; change: (settings: ShortcutMap) => void; split?: boolean }) {
  const [capture, setCapture] = useState("");
  const [error, setError] = useState("");
  const entries = shortcutEntries.filter((entry) => availableOnDevice(entry) && (!entry.splitOnly || split));
  const title = (entry: Entry) => uiText(entry.zh, entry.en);
  const groups = [
    { id: "general", name: uiText("通用", "General") },
    { id: "spaces", name: uiText("空间", "Spaces") },
    { id: "sessions", name: uiText("会话", "Sessions") },
    { id: "terminal", name: uiText("终端", "Terminal") },
  ];
  function bind(event: React.KeyboardEvent, id: string) {
    if (id !== capture) return;
    if (event.key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey) { setCapture(""); return; }
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") { setCapture(""); setError(""); return; }
    if (event.key === "Backspace" || event.key === "Delete") { change({ ...settings, [id]: null }); setCapture(""); return; }
    const binding = eventShortcut(event);
    if (!binding) return;
    if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      setError(uiText("请加入 Command、Ctrl 或 Alt。", "Include Command, Ctrl or Alt."));
      return;
    }
    const conflict = entries.find((entry) => entry.id !== id && shortcutBinding(settings, entry.id) === binding);
    if (conflict) { setError(uiText("已用于 ", "Already used by ") + title(conflict)); return; }
    setError("");
    change({ ...settings, [id]: binding });
    setCapture("");
  }
  return <div className="settings-content shortcut-settings">
    <p className="settings-note">{macShortcuts ? uiText("空间快捷键始终可用；终端内其他快捷键需含 ⌘。", "Space shortcuts work in editors and terminals; other terminal shortcuts require ⌘.")
      : uiText("终端内保留空间快捷键，其他按键传给终端。", "Space shortcuts remain available in the terminal; other keys go to the terminal.")}</p>
    <div className="settings-actions"><button type="button" className="compact" onClick={() => { change({}); setCapture(""); setError(""); }}>
      <RotateCcw />{uiText("恢复全部默认", "Reset all shortcuts")}
    </button></div>
    {groups.map((group) => <section key={group.id}>
      <h3>{group.name}</h3>
      {entries.filter((entry) => entry.group === group.id).map((entry) => <div key={entry.id} className="settings-row">
        <span>{title(entry)}</span>
        <button type="button" className="compact shortcut-binding" data-capture={capture === entry.id} aria-label={title(entry) + " · " + shortcutText(shortcutBinding(settings, entry.id))}
          onClick={() => { setCapture(entry.id); setError(""); }} onBlur={() => { setCapture(""); setError(""); }} onKeyDown={(event) => bind(event, entry.id)}>
          {capture === entry.id ? uiText("按下新快捷键", "Press new shortcut") : shortcutText(shortcutBinding(settings, entry.id))}
        </button>
        {capture === entry.id && error && <span className="form-error" role="alert">{error}</span>}
      </div>)}
    </section>)}
    {macShortcuts && <section>
      <h3>{uiText("Overleaf 编辑器", "Overleaf editor")}</h3>
      {texShortcutLabels.map(({ key, zh, en }) => <div key={key} className="settings-row">
        <span>{uiText(zh, en)}</span><kbd>{texShortcutLabel(key, macShortcuts)}</kbd>
      </div>)}
      <p className="settings-note">{uiText("按 Esc 再按 Tab 可将焦点移出编辑器。", "Press Escape, then Tab, to move focus out of the editor.")}</p>
    </section>}
  </div>;
}

type TerminalNavigation = {
  spaceIds: string[]; numberedSpaces?: string[]; space: string; sessionKeys: string[]; current?: string;
  selectSpace: (space: string) => void; selectSession: (session: string) => boolean;
};

export function useNavigationShortcuts({ spaceIds, numberedSpaces = spaceIds, space, sessionKeys, current, selectSpace, selectSession }: TerminalNavigation) {
  const history = useRef(new Map<string, string[]>());
  useEffect(() => {
    if (!current || !sessionKeys.includes(current)) return;
    const previous = history.current.get(space) ?? [];
    history.current.set(space, [current, ...previous.filter((item) => item !== current)].slice(0, 8));
  }, [current, space, sessionKeys]);
  function step(choices: string[], key: string | undefined, direction: number) {
    if (!choices.length) return;
    const index = key === undefined ? -1 : choices.indexOf(key);
    return choices[index < 0 ? direction > 0 ? 0 : choices.length - 1 : (index + direction + choices.length) % choices.length];
  }
  function goSpace(id?: string) { if (!id || id === space) return false; selectSpace(id); }
  function goSession(id?: string) { if (!id || id === current) return false; return selectSession(id); }
  const numbers = (family: string, select: (index: number) => boolean | void) =>
    Object.fromEntries(Array.from({ length: 9 }, (_, i) => [family + (i + 1), () => select(i)]));
  return {
    spacePrevious: () => goSpace(step(spaceIds, space, -1)),
    spaceNext: () => goSpace(step(spaceIds, space, 1)),
    sessionPrevious: () => goSession(step(sessionKeys, current, -1)),
    sessionNext: () => goSession(step(sessionKeys, current, 1)),
    sessionRecent: () => goSession(history.current.get(space)?.find((item) => item !== current && sessionKeys.includes(item))),
    ...numbers("space", (index) => goSpace(numberedSpaces[index])),
    ...numbers("session", (index) => goSession(sessionKeys[index])),
  };
}

export function usePreviewBinding(id = "refresh") {
  const [binding, setBinding] = useState(() => shortcutBinding(readShortcuts(), id));
  useEffect(() => {
    const update = () => setBinding(shortcutBinding(readShortcuts(), id));
    window.addEventListener("storage", update);
    window.addEventListener("happiest-shortcuts", update);
    return () => { window.removeEventListener("storage", update); window.removeEventListener("happiest-shortcuts", update); };
  }, [id]);
  return macShortcuts ? binding : undefined;
}
