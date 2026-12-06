import { invoke } from "@tauri-apps/api/core";
import { ArrowLeft, ChevronRight, Copy, FolderOpen, LoaderCircle, PackageCheck, Puzzle, Unplug } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { pollWhileVisible } from "./activity-state";
import { keepUnchanged } from "./polling-value";
import { uiText } from "./ui-language";

type Site = { host: string; grantedAt: string; by: string };
type LogEntry = { at: string; caller: string; command: string; target: string; ok: boolean; code: string };
type DiaBrowserStatus = {
  diaInstalled: boolean;
  installedVersion: number | null;
  currentVersion: number;
  bundledExtension: string;
  extensionPath: string;
  command: string;
  connected: boolean;
  extension: { version: string; allowAll: boolean; sites: Site[] } | null;
  log: LogEntry[];
};

function describe(error: unknown) {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return uiText("Dia 浏览器操作失败。", "The Dia browser action failed.");
}

function commandName(command: string) {
  return ({
    open: uiText("打开", "Open"), read: uiText("读取", "Read"), fetch: uiText("下载", "Download"), focus: uiText("切换到", "Focus"),
    pin: uiText("固定", "Pin"), move: uiText("移动", "Move"), close: uiText("关闭", "Close"),
    revoke: uiText("撤销授权", "Revoke"), restrict: uiText("关闭全部网站授权", "Restrict"),
  } as Record<string, string>)[command] ?? command;
}

function targetLabel(target: string) {
  try {
    return new URL(target).hostname || target;
  } catch {
    return target;
  }
}

function when(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(undefined, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

const agentNote = (command: string) => uiText(
  `用 ${command} 命令通过我的 Dia 浏览器读取网页，它会带上我在 Dia 中的登录状态。先运行 ${command} --help 查看用法。第一次访问某个网站时需要我在 Dia 中授权。`,
  `Use the ${command} command to read web pages through my Dia browser with my logins. Run ${command} --help first. I approve each new site in Dia.`,
);

export function DiaBrowserSettings() {
  const [status, setStatus] = useState<DiaBrowserStatus | null>(null);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [details, setDetails] = useState(false);
  const [confirmUninstall, setConfirmUninstall] = useState(false);
  const busy = useRef(false);
  const revision = useRef(0);
  const entry = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);

  useLayoutEffect(() => {
    if (details) back.current?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      entry.current?.focus();
    }
  }, [details]);

  useEffect(() => {
    let alive = true;
    let running = false;
    const stop = pollWhileVisible(async () => {
      if (running || busy.current) return;
      running = true;
      const started = revision.current;
      const next = await invoke<DiaBrowserStatus>("dia_browser_status").catch(() => null);
      running = false;
      if (alive && next && started === revision.current) setStatus((current) => current ? keepUnchanged(current, next) : next);
    }, 3000);
    return () => { alive = false; stop(); };
  }, []);

  async function run(key: string, action: () => Promise<DiaBrowserStatus | void>) {
    if (busy.current) return;
    busy.current = true;
    revision.current++;
    setError("");
    setPending(key);
    try {
      const next = await action();
      if (next) {
        setStatus(next);
        if (key === "uninstall") setConfirmUninstall(false);
      }
    } catch (error) {
      setError(describe(error));
    } finally {
      busy.current = false;
      setPending("");
    }
  }

  function copy(key: string, text: string) {
    void navigator.clipboard.writeText(text).then(() => setCopied(key), () => setError(uiText("无法复制到剪贴板。", "Could not copy to the clipboard.")));
  }

  if (!status) return <div className="settings-content"><section>
    <h3>{uiText("Dia 浏览器", "Dia browser")}</h3>
    <p className="settings-note" role="status">{uiText("正在读取 Dia 浏览器状态…", "Checking the Dia browser…")}</p>
  </section></div>;

  const installed = status.installedVersion != null;
  const name = uiText("Dia 浏览器", "Dia browser");

  function closeDetails() {
    restoreFocus.current = true;
    setError("");
    setDetails(false);
  }

  if (!details || !installed) {
    const summary = <><Puzzle className="plugin-entry-icon" aria-hidden="true" />
      <span className="plugin-entry-name"><strong>{name}</strong>
        <small>{installed ? uiText("已安装", "Installed") : uiText("未安装", "Not installed")}</small></span></>;
    return <div className="settings-content">
      <section aria-label={uiText("插件管理", "Manage plugins")}>
        <div className="plugin-entry">
          {installed ? <button ref={entry} type="button" className="plugin-entry-info"
            disabled={Boolean(pending)} onClick={() => { setConfirmUninstall(false); setError(""); setDetails(true); }}>
            {summary}<ChevronRight className="plugin-entry-arrow" aria-hidden="true" />
          </button> : <div className="plugin-entry-info">{summary}</div>}
          {installed ? <button type="button" className="compact" disabled={Boolean(pending)}
            onClick={() => { setError(""); setConfirmUninstall(true); }}>
            {uiText("卸载", "Uninstall")}
          </button> : <button type="button" className="compact primary" disabled={Boolean(pending)}
            onClick={() => void run("install", () => invoke<DiaBrowserStatus>("dia_browser_install"))}>
            {pending === "install" && <LoaderCircle className="spinner" aria-hidden="true" />}{uiText("安装", "Install")}
          </button>}
        </div>
        {installed && confirmUninstall && <>
          <p className="settings-note">{uiText("卸载会断开 Happiest 和 Dia 的连接。若要移除 Dia 中的插件条目，请在 Dia 的扩展页操作。",
            "Uninstalling disconnects Happiest from Dia. To remove the extension entry in Dia, use Dia’s extensions page.")}</p>
          <div className="settings-actions">
            <button type="button" className="compact" disabled={Boolean(pending)}
              onClick={() => setConfirmUninstall(false)}>{uiText("取消", "Cancel")}</button>
            <button type="button" className="compact danger-button" disabled={Boolean(pending)}
              onClick={() => void run("uninstall", () => invoke<DiaBrowserStatus>("dia_browser_uninstall"))}>
              {pending === "uninstall" && <LoaderCircle className="spinner" aria-hidden="true" />}{uiText("确认卸载", "Confirm uninstall")}
            </button>
          </div>
        </>}
      </section>
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>;
  }

  const extension = status.extension;
  const reload = extension && status.bundledExtension && extension.version !== status.bundledExtension;
  const stateText = extension ? uiText(`已连接 Dia · 插件 v${extension.version}`, `Connected to Dia · extension v${extension.version}`)
    : uiText("未连接 · 打开 Dia 并启用 Dia Browser 插件", "Not connected · open Dia and enable the Dia Browser extension");

  return (
    <div className="settings-content" onKeyDown={(event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeDetails();
      }
    }}>
      <div className="plugin-detail-nav">
        <button ref={back} type="button" className="text-button" onClick={closeDetails}>
          <ArrowLeft aria-hidden="true" />{uiText("返回插件列表", "Back to plugins")}
        </button>
      </div>
      <section className="dia-browser-settings" aria-labelledby="dia-browser-heading">
        <h3 id="dia-browser-heading">{name}</h3>
        <div className="settings-row">
          <span className="sync-status" role="status"><span className={"sync-dot" + (extension ? " online" : "")} />{stateText}</span>
        </div>
        <p className="settings-note">{uiText(
          "让这台 Mac 上的 Agent 通过 Dia 读取网页、下载文件和管理标签页，可以访问你在 Dia 中登录过的网站。Agent 第一次访问某个网站时，Dia 会弹窗请你授权。Cookie 和密码始终留在 Dia 里。",
          "Lets agents on this Mac read pages, download files and manage tabs through Dia, including sites you are signed in to. Dia asks you the first time an agent visits a site. Cookies and passwords stay in Dia.")}</p>
        {!status.diaInstalled && <p className="settings-note">{uiText("没有找到 Dia。请先安装 Dia。", "Dia was not found. Install Dia first.")}</p>}
        {reload && <p className="settings-note">{uiText(
          `插件已更新到 v${status.bundledExtension}。在 Dia 打开 chrome://extensions，点 Dia Browser 的重新加载按钮。`,
          `The extension was updated to v${status.bundledExtension}. Open chrome://extensions in Dia and reload Dia Browser.`)}</p>}
        <div className="settings-actions">
          <button type="button" className="compact" disabled={Boolean(pending)}
            onClick={() => void run("install", () => invoke<DiaBrowserStatus>("dia_browser_install"))}>
            {pending === "install" ? <LoaderCircle className="spinner" aria-hidden="true" /> : <PackageCheck aria-hidden="true" />}
            {uiText("重新安装连接程序", "Reinstall host")}
          </button>
        </div>
      {!extension && (
        <section aria-labelledby="dia-browser-load-heading">
          <h3 id="dia-browser-load-heading">{uiText("在 Dia 中加载插件", "Load the extension in Dia")}</h3>
          <ol className="dia-browser-steps">
            <li>{uiText("在 Dia 地址栏打开 chrome://extensions，打开「开发者模式」。", "Open chrome://extensions in Dia and turn on Developer mode.")}</li>
            <li>{uiText("点「加载已解压的扩展程序」，选择这个文件夹：", "Click “Load unpacked” and choose this folder:")}
              <code>{status.extensionPath}</code></li>
            <li>{uiText("加载后这里会显示「已连接」。", "This page shows Connected once it loads.")}</li>
          </ol>
          <div className="settings-actions">
            <button type="button" className="compact" onClick={() => copy("path", status.extensionPath)}>
              <Copy aria-hidden="true" />{copied === "path" ? uiText("已复制", "Copied") : uiText("复制路径", "Copy path")}
            </button>
            <button type="button" className="compact" disabled={Boolean(pending)} onClick={() => void run("reveal", () => invoke("dia_browser_reveal"))}>
              <FolderOpen aria-hidden="true" />{uiText("在 Finder 中显示", "Show in Finder")}
            </button>
          </div>
        </section>
      )}

      <section aria-labelledby="dia-browser-agent-heading">
          <h3 id="dia-browser-agent-heading">{uiText("Agent 使用方式", "For agents")}</h3>
          <p className="settings-note">{uiText("Agent 在终端运行 ", "Agents run ")}<code>{status.command}</code>{uiText(
            "。Tied 组成员会自动收到说明，其他会话可以把下面的说明发给 Agent。",
            " in their terminal. Tied members are told automatically; for other sessions, send the agent the note below.")}</p>
          <div className="settings-actions">
            <button type="button" className="compact" onClick={() => copy("note", agentNote(status.command))}>
              <Copy aria-hidden="true" />{copied === "note" ? uiText("已复制", "Copied") : uiText("复制给 Agent 的说明", "Copy note for agents")}
            </button>
          </div>
      </section>

      {extension && (
        <section className="sync-devices" aria-labelledby="dia-browser-sites-heading">
          <h3 id="dia-browser-sites-heading">{uiText("已授权网站", "Allowed sites")}</h3>
          {extension.allowAll && (
            <article className="sync-device">
              <div className="sync-device-info"><strong>{uiText("所有网站", "Every site")}</strong>
                <span>{uiText("Agent 访问任何网站都不再询问。", "Agents can open any site without asking.")}</span></div>
              <button type="button" className="compact" disabled={Boolean(pending)}
                onClick={() => void run("restrict", () => invoke<DiaBrowserStatus>("dia_browser_revoke", { host: null }))}>
                <Unplug aria-hidden="true" />{uiText("关闭", "Turn off")}
              </button>
            </article>
          )}
          {extension.sites.map((site) => (
            <article className="sync-device" key={site.host}>
              <div className="sync-device-info"><strong>{site.host}</strong>
                <span>{[when(site.grantedAt), site.by].filter(Boolean).join(" · ")}</span></div>
              <button type="button" className="compact" disabled={Boolean(pending)}
                onClick={() => void run("revoke:" + site.host, () => invoke<DiaBrowserStatus>("dia_browser_revoke", { host: site.host }))}>
                <Unplug aria-hidden="true" />{uiText("撤销", "Revoke")}
              </button>
            </article>
          ))}
          {!extension.allowAll && !extension.sites.length && <p className="settings-note">{uiText("还没有始终允许的网站。", "No sites are always allowed yet.")}</p>}
          <p className="settings-note">{uiText("授权只能在 Dia 弹出的窗口里给出，这里只能撤销。", "Access is granted only in Dia’s approval window; here you can only revoke it.")}</p>
        </section>
      )}

      {status.log.length > 0 && (
        <section className="sync-devices" aria-labelledby="dia-browser-log-heading">
          <h3 id="dia-browser-log-heading">{uiText("最近访问", "Recent access")}</h3>
          {status.log.slice(0, 12).map((entry, index) => (
            <article className="sync-device" key={index}>
              <div className="sync-device-info"><strong>{commandName(entry.command)} {targetLabel(entry.target)}</strong>
                <span>{[entry.caller, when(entry.at), !entry.ok && (entry.code === "denied" ? uiText("已拒绝", "Denied") : uiText("失败", "Failed"))].filter(Boolean).join(" · ")}</span></div>
            </article>
          ))}
        </section>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      </section>
    </div>
  );
}
