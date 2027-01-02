import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { CalendarDays, ChevronRight, CircleHelp, CircleX, Cloud, Info, Keyboard, Laptop, MessagesSquare, Puzzle, RefreshCw, Search, Server, SlidersHorizontal } from "lucide-react";
import { Dialog } from "./dialog";
import { settingsPages, type SettingsPage } from "./jump-places";
import { androidClient } from "./native";
import { PluginNavigation } from "./plugin-settings";
import { preference, searchPreferences, type Preference } from "./settings-preferences";
import { uiText as t } from "./ui-language";
import { hosted, workspaceState } from "./workspace-client";
import packageMeta from "../package.json";
import "./phone-settings.css";

export type PhoneSettingsSummary = {
  theme: "light" | "dark" | "system"; font: number; sessions: number; machines: number;
  paired: boolean; background?: boolean; veryHappy: boolean; hd: boolean;
};

type Plugin = "veryHappy" | "todos";
export type SettingsDestination = SettingsPage | "index" | Plugin;
type Target = { page: SettingsPage; field?: Preference | Plugin };
type Row = Target & { title: string; detail: string; update?: boolean };

const icons = { general: SlidersHorizontal, workspace: Laptop, sessions: MessagesSquare, machines: Server,
  sync: RefreshCw, plugins: Puzzle, shortcuts: Keyboard, about: Info };
const split = window.matchMedia("(min-width: 840px)");
function watchWidth(notify: () => void) {
  split.addEventListener("change", notify);
  return () => split.removeEventListener("change", notify);
}

function descriptions(summary: PhoneSettingsSummary, update: boolean): Record<SettingsPage, string> {
  const theme = summary.theme === "system" ? t("跟随系统", "System theme") : summary.theme === "light" ? t("浅色", "Light") : t("深色", "Dark");
  return {
    general: theme + " · " + t("终端 ", "Terminal ") + summary.font + " px",
    sessions: t("管理空间 · " + summary.sessions + " 个会话", "Manage spaces · " + summary.sessions + (summary.sessions === 1 ? " session" : " sessions")),
    workspace: hosted() ? (workspaceState().link?.name || t("远程工作区", "Remote workspace")) : t("本地工作区 · 连接远程主机", "Local workspace · Connect to a host"),
    machines: summary.machines ? t("已添加 " + summary.machines + " 台机器", summary.machines + (summary.machines === 1 ? " saved machine" : " saved machines")) : t("添加 SSH 机器", "Add an SSH machine"),
    sync: update ? t("有可用更新", "Update available") : !summary.paired ? t("扫码配对 Mac", "Pair with Mac via QR code")
      : summary.background ? t("已配对 Mac · 后台同步已开启", "Paired with Mac · Background sync on") : t("已配对 Mac", "Paired with Mac"),
    plugins: (summary.veryHappy ? "Very Happy · " : "") + "Todos" + (androidClient ? t(" · 实验", " · Experiments") : ""),
    shortcuts: t("外接键盘与按键绑定", "Physical keyboard bindings"),
    about: "Happiest " + packageMeta.version,
  };
}

const keywords = {
  general: "偏好 外观 appearance preferences",
  sessions: "空间 新建 搜索 管理 排序 修改 spaces search reorder rename",
  workspace: "主机 配对 远程 服务器 Tailscale 连接 地址 remote pairing host server address",
  machines: "连接 SSH 主机 分组 自动重连 通知 端口 文件 hosts groups connections reconnect notifications ports files",
  sync: "后台 扫码 配对 同步 更新 background Mac pair QR updates",
  plugins: "插件 扩展 extensions",
  shortcuts: "键盘 快捷键 keyboard bindings",
  about: "版本 开发者 version developer",
};

const normalized = (text: string) => text.normalize("NFKC").toLowerCase().trim();
function categories(info: PhoneSettingsSummary, update: boolean, query: string) {
  const summaries = descriptions(info, update);
  const pages = settingsPages().map(([page, zh, en]) => ({
    page, title: t(zh, en), detail: summaries[page], update: page === "sync" && update, terms: [zh, en, keywords[page], summaries[page]].join(" "),
  }));
  const keys = normalized(query).split(/\s+/);
  const matches = (text: string) => keys.every(key => normalized(text).includes(key));
  const group = (title: string, order: SettingsPage[]): {title: string; rows: Row[]} => ({
    title, rows: order.flatMap(page => pages.filter(row => row.page === page)),
  });
  if (!query.trim()) return [
    group(t("偏好设置", "Preferences"), ["general", "sessions"]),
    group(t("连接与同步", "Connections"), ["workspace", "machines", "sync"]),
    group(t("更多", "More"), ["plugins", "shortcuts", "about"]),
  ];
  const results: Row[] = [];
  if (info.veryHappy && matches("Very Happy VeryHappy 账号 登录 用户名 账户 sign in login account")) {
    results.push({ page: "plugins", field: "veryHappy", title: "Very Happy", detail: t("插件 · 账号与机器", "Plugins · Account and machines") });
  }
  if (matches("Todos 待办 计划")) {
    results.push({ page: "plugins", field: "todos", title: "Todos", detail: t("插件", "Plugins") });
  }
  for (const field of searchPreferences(matches, androidClient, info.hd, info.paired && !hosted())) {
    const sync = field === "background";
    results.push({ page: sync ? "sync" : "general", field, title: preference(field).label,
      detail: sync ? t("局域网同步", "LAN sync") : t("通用", "General") });
  }
  results.push(...pages.filter(item => matches(item.terms) && !results.some(result => result.page === item.page)));
  return [{ title: t("搜索结果", "Results"), rows: results }];
}

export function PhoneSettings({ dialog, page, select, close, summary, update, machine, children }: {
  dialog: RefObject<HTMLDialogElement | null>; page: SettingsPage | "index"; select: (page: SettingsDestination) => void;
  close: () => void; summary: PhoneSettingsSummary; update: boolean;
  machine?: { title: string; back: () => void; content: ReactNode }; children: ReactNode;
}) {
  const wide = useSyncExternalStore(watchWidth, () => split.matches);
  const [query, setQuery] = useState("");
  const [plugin, setPlugin] = useState<{ back: () => void }>();
  const [target, setTarget] = useState<Target>();
  const heading = useRef<HTMLHeadingElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const scroll = useRef(0);
  const pluginOrigin = useRef<{ name: string | null; scroll: number } | null>(null);
  const root = page === "index" && !wide;
  const active = page === "index" ? "general" : page;
  const title = t("设置", "Settings");
  const pageTitle = settingsPages().find(([key]) => key === active);
  const detailTitle = pageTitle ? t(pageTitle[1], pageTitle[2]) : title;
  const groups = categories(summary, update, query);
  const selectedField = groups.some(group => group.rows.some(row => row.field === target?.field)) ? target?.field : undefined;
  const directPlugin = target?.field === "veryHappy" || target?.field === "todos";
  const navigate = ({ page, field }: Target) => {
    search.current?.blur();
    if (page === "plugins" && plugin && !field) plugin.back();
    scroll.current = list.current?.scrollTop ?? 0;
    setTarget({ page, field });
    select(field === "veryHappy" || field === "todos" ? field : page);
  };

  // The first focus after showModal announces the page without opening the soft keyboard.
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => {
    if (root && list.current) {
      list.current.scrollTop = scroll.current;
      const button = Array.from(list.current.querySelectorAll("button")).find(button =>
        button.dataset.settingsPage === target?.page && button.dataset.field === target?.field);
      (button ?? heading.current)?.focus({ preventScroll: true });
      return;
    }
    if (!body.current) return;
    if (active !== "plugins") pluginOrigin.current = null;
    if (plugin) {
      body.current.scrollTop = 0;
      heading.current?.focus({ preventScroll: true });
      return;
    }
    if (pluginOrigin.current) {
      const { name, scroll } = pluginOrigin.current;
      pluginOrigin.current = null;
      body.current.scrollTop = scroll;
      const button = Array.from(body.current.querySelectorAll<HTMLButtonElement>(".plugin-entry-info"))
        .find(entry => entry.getAttribute("aria-label") === name);
      (button ?? heading.current)?.focus({ preventScroll: true });
      return;
    }
    const field = target?.page === active && target.field;
    const row = field && body.current.querySelector<HTMLElement>('[data-preference="' + field + '"]');
    if (row) {
      row.scrollIntoView({ block: "center", behavior: "instant" });
      row.querySelector<HTMLElement>("input:checked, input[role=switch], button")?.focus({ preventScroll: true });
      row.dataset.found = "";
      const timer = window.setTimeout(() => { delete row.dataset.found; }, 1800);
      return () => { clearTimeout(timer); delete row.dataset.found; };
    }
    body.current.scrollTop = 0;
    if (!list.current?.getClientRects().length) heading.current?.focus({ preventScroll: true });
  }, [root, active, target, plugin]);

  const pluginBack = plugin && directPlugin ? () => {
    // On tablets the directory and the plugin list stay visible. A later plugin
    // opened from that list must use its own Back action, not the search shortcut.
    if (wide) setTarget({ page: "plugins" });
    select(wide ? "plugins" : "index");
  } : plugin?.back;
  const back = machine?.back ?? pluginBack ?? (!wide && !root ? () => select("index") : undefined);
  const clear = () => { setQuery(""); search.current?.focus(); };
  return <Dialog elementRef={dialog} title={machine?.title ?? (wide || root ? title : detailTitle)}
    busy={false} settings={!machine} wide={!!machine} titleRef={heading} back={back}
    cancel={query ? () => { setQuery(""); heading.current?.focus({ preventScroll: true }); } : undefined} close={close}>
    <div className="settings-pages mobile-settings" hidden={!!machine} data-split={wide}>
      <div className="mobile-settings-index" hidden={!wide && !root}>
        <div className="mobile-settings-search" role="search">
          <Search aria-hidden="true" />
          <input ref={search} type="search" value={query} maxLength={80} enterKeyHint="search" autoComplete="off"
            aria-label={t("搜索设置", "Search settings")} placeholder={t("搜索设置", "Search settings")}
            onChange={event => { setQuery(event.target.value); if (list.current) list.current.scrollTop = 0; }}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              if (event.key === "Enter" && !event.repeat && query.trim() && groups[0]?.rows.length) {
                event.preventDefault();
                navigate(groups[0].rows[0]);
              }
            }} />
          {query && <button type="button" className="icon-button" aria-label={t("清除搜索", "Clear search")} onClick={clear}><CircleX /></button>}
        </div>
        <nav ref={list} aria-label={t("设置分类", "Settings categories")}>
          {groups.map(group => <section key={group.title}>
            <h3 aria-live={query.trim() ? "polite" : undefined}>{group.title}{query.trim() && " · " + group.rows.length}</h3>
            {!group.rows.length && <div className="mobile-settings-empty" role="status">
              <CircleHelp aria-hidden="true" />{t("未找到相关设置", "No matching settings")}
              <button type="button" onClick={clear}>{t("清除搜索", "Clear search")}</button>
            </div>}
            {group.rows.map(row => {
              const Icon = row.field === "veryHappy" ? Cloud : row.field === "todos" ? CalendarDays : icons[row.page];
              return <button type="button" key={row.field ?? row.page} data-settings-page={row.page} data-field={row.field}
                aria-current={wide && active === row.page && row.field === selectedField ? "page" : undefined}
                onClick={() => navigate(row)}>
                <Icon aria-hidden="true" />
                <span><strong>{row.title}</strong><small data-update={row.update}>{row.detail}</small></span>
                {!wide && <ChevronRight aria-hidden="true" />}
              </button>;
            })}
          </section>)}
        </nav>
      </div>
      {!root && <div key={active} ref={body} className="settings-body" data-page={active} role="region" aria-label={detailTitle}
        onClickCapture={event => {
          if (page === "index" && wide) select("general");
          const button = (event.target as Element).closest<HTMLButtonElement>(".plugin-entry-info");
          if (button) pluginOrigin.current = { name: button.getAttribute("aria-label"), scroll: event.currentTarget.scrollTop };
        }}>
        {wide && <h3 className="mobile-settings-title">{detailTitle}</h3>}
        <PluginNavigation.Provider value={setPlugin}>{children}</PluginNavigation.Provider>
      </div>}
    </div>
    {machine?.content}
  </Dialog>;
}
