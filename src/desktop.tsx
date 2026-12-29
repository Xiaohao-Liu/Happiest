import { NativeForm } from "./native-form";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown, Command, Ellipsis, Globe, Maximize2, Minimize2, Search, X } from "lucide-react";
import { invoke, mobileClient } from "./native";
import { readPreference, terminalThemes, type Theme } from "./preferences";
import { uiText as t } from "./ui-language";
import { useSessionOutputs, type SessionOutput } from "./session-outputs";
import { ChoiceRow } from "./setting-controls";
import { machineName, sessionKey, type Profile, type Session } from "./machines";

type Look = { density: "compact" | "comfortable"; terminal: Theme | "inherit" };
const lookKey = "happiest.desktop.appearance";
const initial: Look = { density: "comfortable", terminal: "inherit" };
export type Appearance = ReturnType<typeof useAppearance>;
type Mode = Theme | "system";
const themeKey = "happiest.theme";

export function useAppearance(space: Theme | undefined) {
  const [theme, setTheme] = useState<Mode>(() => {
    const saved = readPreference<Mode>(themeKey, "system");
    return saved === "dark" || saved === "light" ? saved : "system";
  });
  const [look, setLook] = useState<Look>(() => {
    const saved = readPreference<Partial<Look>>(lookKey, {});
    return {
      density: saved?.density === "compact" ? "compact" : initial.density,
      terminal: saved?.terminal === "light" || saved?.terminal === "dark" ? saved.terminal : initial.terminal,
    };
  });
  const [dark, setDark] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const change = () => setDark(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  const effective = space ?? (theme === "system" ? dark ? "dark" : "light" : theme);
  const terminal = !mobileClient && (look.terminal === "dark" || look.terminal === "light") ? look.terminal : effective;
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.density = look.density;
    root.dataset.terminal = terminal;
    root.style.setProperty("--terminal-paper", terminalThemes[terminal].background);
    root.toggleAttribute("data-desktop", !mobileClient);
    root.toggleAttribute("data-mobile", mobileClient);
    localStorage.setItem(lookKey, JSON.stringify(look));
    localStorage.setItem(themeKey, JSON.stringify(theme));
  }, [look, terminal, theme]);
  return { theme, setTheme, effective, terminal, look, change: (value: Partial<Look>) => setLook(old => ({ ...old, ...value })) };
}

export function DesktopChoices({ model }: { model: Appearance }) {
  const { look, change } = model;
  return <>
    <ChoiceRow label={t("终端主题", "Terminal theme")} value={look.terminal}
      options={{ inherit: t("跟随界面", "Match app"), light: t("明亮", "Light"), dark: t("暗黑", "Dark") }} change={terminal => change({ terminal })} />
  </>;
}

type Action = { title: string; symbol: string; detail: string; search: string; selected: boolean; run: () => void };
type Panel = { kind: "commands" | "appearance" | "menu"; title: string; entries: Action[] };
const action = (title: string, symbol: string, run: () => void, detail = "", search = "", selected = false): Action =>
  ({ title, symbol, run, detail, search, selected });

export async function presentNative(panel: Panel) {
  const request = { ...panel, dark: document.documentElement.dataset.theme === "dark",
    entries: panel.entries.map(({ run: _, ...item }) => item) };
  const i = await invoke<number>("mac_panel", { request }).catch(() => -2);
  if (i === -1) return true;
  if (!Number.isInteger(i) || !panel.entries[i]) return false;
  window.setTimeout(() => panel.entries[i].run(), 0);
  return true;
}

export function nativeContext(button: HTMLElement) {
  const menu = document.getElementById(button.getAttribute("popovertarget") || "");
  if (!menu) { button.click(); return; }
  const symbols: Record<string, string> = { pin: "pin", "pin-off": "pin.slash", pencil: "pencil", "repeat-2": "arrow.triangle.2.circlepath",
    "arrow-right-left": "arrow.left.arrow.right", "door-open": "door.left.hand.open", mail: "envelope", bell: "bell", "bell-off": "bell.slash", archive: "archivebox", "trash-2": "trash" };
  const entries = Array.from(menu.querySelectorAll("button:not(:disabled)"), element => {
    const icon = Array.from(element.querySelector("svg")?.classList ?? []).find(c => c.startsWith("lucide-"));
    return action(element.textContent?.trim() || element.getAttribute("aria-label") || "…", symbols[icon?.slice(7) ?? ""] ?? "doc.on.doc", () => {
      if (element.isConnected) (element as HTMLElement).click();
    });
  });
  void presentNative({ kind: "menu", title: "", entries }).then(ok => { if (!ok) button.click(); });
}

type Workspace = Session & { machine: Profile; machineId: string };
type Options<T> = {
  native: boolean; appearance: Appearance; current: T | null; sessions: T[]; machines: Profile[];
  spaces: { id: string; name: string }[]; space: (id: string) => void; machine: (p: Profile) => void;
  title: (s: T) => string; select: (s: T) => void; output: (s: T, o: SessionOutput) => void;
  create?: () => void; rotate?: () => void; edit: (s: T) => void; files: (s: T) => void;
  end: (s: T) => void; forward?: () => void; split?: () => void; web?: (url: string) => void;
  settings: () => void; jump: () => void; busy: boolean; canFocus: boolean;
  /** Rooms and org chart in the overview, and each Tied group's room panel. */
  rooms?: () => void; groupRooms?: { title: string; open: () => void }[];
};

export function useDesktop<T extends Workspace>(options: Options<T>) {
  const { current, appearance, native, busy } = options;
  const [focus, setFocus] = useState(false);
  const [fallback, setFallback] = useState<Panel>();
  const [url, setUrl] = useState(false);
  const outputs = useSessionOutputs();
  const showing = useRef(false);
  const focused = focus && options.canFocus;
  const toggleFocus = () => { if (options.canFocus) setFocus(v => !v); };
  useEffect(() => { if (!options.canFocus) setFocus(false); }, [options.canFocus]);
  useEffect(() => {
    if (!focused) return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || document.querySelector("dialog:modal, [popover]:popover-open")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setFocus(false);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [focused]);

  async function present(panel: Panel) {
    if (showing.current || busy) return;
    showing.current = true;
    try {
      if (!native || !await presentNative(panel)) setFallback(panel);
    } finally { showing.current = false; }
  }
  const preferences = () => {
    const entries = [action(t("所有设置", "All settings"), "gearshape", options.settings, "Happiest")];
    function group(label: string, values: string[], selected: number, update: (idx: number) => void) {
      values.forEach((v, i) => entries.push(action(v, "circle", () => update(i), label, "", selected === i)));
    }
    const modes = ["system","light","dark"] as const;
    const themes = [t("明亮","Light"), t("暗黑","Dark")];
    group(t("主题","Theme"), [t("跟随系统","System"), ...themes], modes.indexOf(appearance.theme), i => appearance.setTheme(modes[i]));
    group(t("终端","Terminal"), [t("跟随界面","Match app"), ...themes], ["inherit","light","dark"].indexOf(appearance.look.terminal),
      i => appearance.change({ terminal: i === 0 ? "inherit" : i === 1 ? "light" : "dark" }));
    group(t("会话密度","Session density"), [t("舒适","Comfortable"), t("紧凑","Compact")], Number(appearance.look.density === "compact"),
      i => appearance.change({ density: i ? "compact" : "comfortable" }));
    void present({ kind: "appearance", title: t("外观设置", "Appearance"), entries });
  };
  function contextual() {
    const items: Action[] = [];
    if (current) {
      items.push(action(t("编辑名称和标签","Edit name and tags"), "pencil", () => options.edit(current)));
      if (options.rotate) items.push(action(t("轮转 Agent","Switch agent"), "arrow.triangle.2.circlepath", options.rotate));
      items.push(action(t("会话文件和详情","Session files and details"), "folder", () => { setFocus(false); options.files(current); }));
    }
    if (options.forward) items.push(action(t("端口转发", "Port forwarding"), "network", options.forward));
    if (options.web) items.push(action(t("打开网页预览","Open web preview"), "globe", () => { setFocus(false); setUrl(true); }));
    if (options.canFocus) items.push(action(focused ? t("退出专注模式","Leave focus mode") : t("专注模式","Focus mode"), "viewfinder", toggleFocus));
    if (options.split) items.push(action(t("切换终端排布","Toggle split terminals"), "rectangle.split.1x2", options.split));
    return items;
  }
  function commands() {
    const entries: Action[] = [];
    if (options.create) entries.push(action(t("新建会话","New session"), "plus", options.create));
    entries.push(...contextual(), action(t("外观设置","Appearance"), "paintpalette", preferences),
      action(t("设置","Settings"), "gearshape", options.settings), action(t("全局跳转","Jump anywhere"), "magnifyingglass", options.jump));
    if (options.rooms) entries.push(action(t("Rooms 与组织架构", "Rooms and org chart"), "person.3", options.rooms, t("总览", "Overview"), "room org"));
    for (const room of options.groupRooms ?? []) entries.push(action(t("打开 Room 面板 · ", "Open room panel · ") + room.title, "door.left.hand.open", room.open, "Tied", "room"));
    const byKey = new Map(options.sessions.map(s => [sessionKey(s), s]));
    for (const s of options.sessions) entries.push(action(options.title(s), "terminal", () => options.select(s), machineName(s.machine), [s.agent, s.cwd].join(" ")));
    for (const space of options.spaces) entries.push(action(space.name, "square.grid.2x2", () => options.space(space.id), t("空间","Space")));
    for (const machine of options.machines) entries.push(action(machineName(machine), "desktopcomputer", () => options.machine(machine), machine.host));
    for (const output of outputs) {
      const owner = byKey.get(output.session);
      if (owner) entries.push(action(output.kind === "web" ? output.title || output.target : output.target.split("/").at(-1) || "/",
        output.kind === "web" ? "globe" : "doc", () => { setFocus(false); options.output(owner, output); }, options.title(owner), output.target));
    }
    void present({ title: t("搜索会话、机器、最近文件或操作", "Search sessions, machines, recent files or actions"), kind: "commands", entries });
  }
  function menu() {
    const entries = contextual();
    if (current) entries.push(action(t("结束并移除会话","End and remove session"), "trash", () => options.end(current)));
    void present({ title: t("会话操作","Session actions"), kind:"menu", entries });
  }
  const search = t("命令栏", "Command bar");
  const name = t("会话操作","Session actions");
  return { commands, preferences, toggleFocus, focused, address: () => setUrl(true),
    title: current && !mobileClient ? { role: "button", tabIndex: 0, onClick: menu, onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); menu(); }
    } } : {},
    caret: current && !mobileClient && <ChevronDown size={13} />,
    more: current && !mobileClient && <button className="icon-button desktop-more" disabled={busy} title={name} aria-label={name} onClick={menu}><Ellipsis /></button>,
    search: (key: string) => !mobileClient && <button className="command-entry" disabled={busy} onClick={commands} title={search} aria-label={search}>
      <Search size={14} /><span>{t("搜索或执行操作", "Search or run…")}</span><kbd>{key}</kbd></button>,
    overlay: <>
      {focused && <button className="leave-focus" onClick={toggleFocus} aria-label={t("退出专注模式","Leave focus mode")}><Minimize2 size={15} /> Esc</button>}
      {fallback && <Palette panel={fallback} close={() => setFallback(undefined)} />}
      {url && <Address close={() => setUrl(false)} open={options.web} />}
    </>,
  };
}

function Palette({ panel, close }: { panel: Panel; close: () => void }) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const ref = useRef<HTMLDialogElement>(null);
  const rows = panel.entries.filter(row => query.toLowerCase().trim().split(/\s+/).every(word =>
    [row.title, row.detail, row.search].join(" ").toLowerCase().includes(word)));
  useLayoutEffect(() => { ref.current?.showModal(); ref.current?.querySelector("input")?.focus(); }, []);
  useEffect(() => { ref.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: "nearest" }); }, [index]);
  const choose = (item: Action) => { close(); item.run(); };
  return <dialog className="dialog desktop-palette" ref={ref} aria-label={panel.title} onCancel={close}
    onClick={e => { if (e.target === ref.current) close(); }}>
    <header><Command size={18} /><input aria-label={panel.title} placeholder={panel.title} value={query}
      onChange={e => { setQuery(e.target.value); setIndex(0); }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") { e.preventDefault(); close(); return; }
        if (!rows.length) return;
        if (e.key === "Enter") { e.preventDefault(); choose(rows[index]); }
        if (["ArrowDown", "ArrowUp"].includes(e.key)) { e.preventDefault(); setIndex((index + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length); }
      }} /><button onClick={close}><X size={14} /></button></header>
    <div role="listbox">{rows.map((row, i) => <button role="option" key={i} aria-selected={index === i} onClick={() => choose(row)}>
      {row.selected && <Check size={14} />} {row.title}<small>{row.detail}</small></button>)}
      {!rows.length && <p>{t("没有匹配项","No matches")}</p>}</div>
  </dialog>;
}

type AddressProps = { open?: (url: string) => void; close: () => void };
function Address({ open, close }: AddressProps) {
  const name = t("打开网页预览", "Open web preview");
  const hint = t("请输入 HTTP 或 HTTPS 地址", "Enter an HTTP or HTTPS URL");
  function submit(value: string) {
    let url: URL;
    try { url = new URL(value); } catch { return false as const; }
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return false as const;
    close();
    open?.(url.href);
  }
  return <NativeForm title={name} web cancel={close} hint={hint} submit={t("打开", "Open")}
    fields={[{ label: t("网址", "Address"), value: "", placeholder: "https://", limit: 8192 }]}
    save={([value]) => submit(value)}>
    <AddressDialog name={name} hint={hint} close={close} submit={submit} />
  </NativeForm>;
}

function AddressDialog({ name, hint, submit, close }: { name: string; hint: string; submit: (value: string) => false | void; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => { ref.current?.showModal(); ref.current?.querySelector("input")?.focus(); }, []);
  return <dialog ref={ref} className="dialog desktop-palette" onCancel={close} aria-label={name}>
    <form onSubmit={e => {
      e.preventDefault();
      const input = e.currentTarget.querySelector("input")!;
      if (submit(input.value) === false) { input.setCustomValidity(hint); input.reportValidity(); }
    }}>
      <Globe size={16} /><input required aria-label={name} placeholder="https://" onInput={e => e.currentTarget.setCustomValidity("")} />
      <button type="submit">{name}</button><button type="button" onClick={close}><X size={14} /></button>
    </form>
  </dialog>;
}
