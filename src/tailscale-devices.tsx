import { hosted } from "./workspace-client";
import { Laptop, Network, RefreshCw, Server, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { invoke } from "./native";
import { emptyEndpoint, machineName, type Endpoint, type Profile, type TailscaleIdentity } from "./machines";
import { uiText as t } from "./ui-language";

type Device = TailscaleIdentity & { hostName: string; os: string; online: boolean | null; addresses: string[]; lastSeen: string | null };
type Status = { state: "missing" | "unavailable" | "stopped" | "needsLogin" | "starting" | "running"; tailnet: string; account: string; peers: Device[] };
const unavailable: Status = { state: "unavailable", tailnet: "", account: "", peers: [] };
let cached: { status: Status; at: number } | undefined;
let pending: Promise<Status> | undefined;

function readStatus(force = false) {
  if (pending) return pending;
  if (!force && cached && Date.now() - cached.at < 5000) return Promise.resolve(cached.status);
  pending = invoke<Status>("tailscale_status").then((status) => status ?? unavailable, () => unavailable)
    .then((status) => { cached = { status, at: Date.now() }; return status; })
    .finally(() => { pending = undefined; });
  return pending;
}

export async function checkTailnetOffline(target: Endpoint, mac: boolean) {
  if (!mac || !target.tailscale) return false;
  const status = await readStatus();
  return status.state === "running" && status.peers.some(({ nodeId, online }) => nodeId === target.tailscale?.nodeId && online === false);
}

function useStatus(enabled: boolean, interval: number) {
  const [status, setStatus] = useState<Status>();
  const [revision, refresh] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    const read = () => void readStatus(true).then((value) => { if (mounted) setStatus(value); });
    read();
    const timer = window.setInterval(read, interval);
    return () => { mounted = false; window.clearInterval(timer); };
  }, [enabled, interval, revision]);
  return { status, refresh: () => refresh((value) => value + 1) };
}

export function useTailnetOffline(enabled: boolean) {
  const { status } = useStatus(enabled, 30_000);
  const ids = new Set(status?.state === "running" ? status.peers.filter(({ online }) => online === false).map(({ nodeId }) => nodeId) : []);
  return (machine: Endpoint) => enabled && Boolean(machine.tailscale && ids.has(machine.tailscale.nodeId));
}

export function withTailscaleHint(message: string, target: Endpoint, onPhone: boolean) {
  if (hosted() && target.tailscale) return message + " " + t("请确认主机的 Tailscale 已连接。", "Check the host's Tailscale connection.");
  return onPhone && target.tailscale ? message + " " + t("请确认手机上的 Tailscale 已连接。", "Make sure Tailscale is connected on this phone.") : message;
}

function addressOf(device: Device, preferIp: boolean) {
  const ip = device.addresses.find((address) => !address.includes(":")) ?? device.addresses[0];
  return preferIp ? ip || device.dnsName : device.dnsName || ip;
}

function deviceMatches(device: Device, profile: Profile) {
  const host = profile.host.toLowerCase().replace(/\.$/, "");
  return profile.tailscale?.nodeId === device.nodeId ||
    [device.dnsName, ...device.addresses].filter(Boolean).includes(host);
}

const isMobile = ({ os }: Device) => /^(android|ios)$/i.test(os);
const deviceName = (device: Device) => device.hostName || addressOf(device, false);

export function TailscaleDevices({ profiles, choose }: { profiles: Profile[]; choose: (endpoint: Endpoint) => void }) {
  const [login, setLogin] = useState(false);
  const [loginFailed, setLoginFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [preferIp, setPreferIp] = useState(false);
  const { status, refresh } = useStatus(true, login ? 2000 : 15_000);

  async function signIn() {
    if (login) return;
    setLogin(true);
    setLoginFailed(false);
    try { setLoginFailed(!await invoke<boolean>("tailscale_login")); }
    catch { setLoginFailed(true); }
    finally { setLogin(false); refresh(); }
  }

  function select(device: Device, host: string) {
    choose({ ...emptyEndpoint, host, name: deviceName(device), tailscale: { nodeId: device.nodeId, dnsName: device.dnsName } });
  }

  function deviceRow(device: Device) {
    const used = profiles.filter((profile) => deviceMatches(device, profile));
    const address = addressOf(device, preferIp);
    const replacement = used.find((profile) => profile.tailscale?.nodeId === device.nodeId &&
      ![device.dnsName, ...device.addresses].filter(Boolean).includes(profile.host.toLowerCase()) && address);
    const Icon = isMobile(device) ? Smartphone : /linux/i.test(device.os) ? Server : Laptop;
    const lastSeen = device.lastSeen && new Date(device.lastSeen);
    const seen = lastSeen && !Number.isNaN(lastSeen.valueOf()) ? lastSeen.toLocaleString() : "";
    const state = device.online === true ? t("在线", "Online") : device.online === false ? t("离线", "Offline") : t("状态未知", "Status unknown");
    return <li key={device.nodeId} className="tailscale-device">
      <button type="button" className="nav-row" disabled={Boolean(used.length || !address)} onClick={() => address && select(device, address)}>
        <span className="nav-icon"><Icon aria-hidden="true" /></span>
        <span className="nav-text">
          <strong>{deviceName(device)}</strong>
          <small>{[device.dnsName, ...device.addresses].filter(Boolean).join(" · ")}</small>
          <small>{[device.os, state, seen && t("最后在线", "Last seen") + " " + seen].filter(Boolean).join(" · ")}</small>
        </span>
        {!!used.length && <span className="tailscale-added">{t("已添加", "Added")}</span>}
      </button>
      {replacement && address && <div className="tailscale-address-change">
        <span>{t("地址已变更", "Address changed")} · {machineName(replacement)} · {address}</span>
        <button type="button" className="compact" onClick={() => select(device, address)}>{t("用新地址添加", "Add at new address")}</button>
      </div>}
    </li>;
  }

  const query = search.trim().toLowerCase();
  const visible = status?.peers.filter((device) =>
    [device.hostName, device.dnsName, device.os, ...device.addresses].some((text) => text.toLowerCase().includes(query))) ?? [];
  const phones = visible.filter(isMobile);
  return <section className="tailscale-picker" aria-label={t("Tailscale 机器", "Tailscale machines")}>
    <header className="settings-heading">
      <h3><Network aria-hidden="true" /> Tailscale</h3>
      <button type="button" className="icon-button" onClick={refresh} aria-label={t("刷新列表", "Refresh list")}><RefreshCw aria-hidden="true" /></button>
    </header>
    {status?.state === "running" ? <>
      <p className="settings-note">{[status.tailnet, status.account].filter(Boolean).join(" · ")}</p>
      <div className="tailscale-search">
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
          aria-label={t("搜索 Tailscale 机器", "Search Tailscale machines")} placeholder={t("搜索机器或地址", "Search machines or addresses")} />
        <label><input type="checkbox" checked={preferIp} onChange={(event) => setPreferIp(event.target.checked)} />{t("使用 Tailscale IP", "Use Tailscale IP")}</label>
      </div>
      {!!visible.length ? <div className="tailscale-results">
        <ul>{visible.filter((device) => !isMobile(device)).map(deviceRow)}</ul>
        {!!phones.length && <details open={query ? true : undefined}><summary>{t("其他设备", "Other devices")} · {phones.length}</summary><ul>{phones.map(deviceRow)}</ul></details>}
      </div> : <p className="settings-note">{t("没有匹配的机器。", "No matching machines.")}</p>}
    </> : !status || status.state === "starting" ? <p role="status">{t("正在读取 Tailscale 状态…", "Reading Tailscale status…")}</p>
      : hosted() ? <p>{t("请在远程主机检查 Tailscale 状态和登录。也可直接输入目标机器的地址。", "Check the Tailscale connection on the host, or enter a machine address directly.")}</p>
      : status.state === "missing" ? <p>{t("请在这台 Mac 安装 Tailscale。", "Install Tailscale on this Mac.")}
        {" "}<button type="button" className="text-button" onClick={() => void invoke("open_web_link", { url: "https://tailscale.com/download/mac" }).catch(() => {})}>
          {t("官网下载", "Official download")}</button></p>
      : <>
        <p>{status.state === "unavailable" ? t("无法读取状态。请打开 Tailscale 并确认已连接。", "Status is unavailable. Open Tailscale and check the connection.")
          : t("在 Tailscale 客户端完成登录后，机器列表会自动刷新。", "The list refreshes after you sign in through Tailscale.")}</p>
        {status.state !== "unavailable" && <button type="button" className="compact primary" disabled={login} onClick={() => void signIn()}>
          {login ? t("等待 Tailscale 登录…", "Waiting for Tailscale sign-in…") : t("登录 Tailscale", "Sign in to Tailscale")}
        </button>}
        {loginFailed && <p role="status">{t("请打开 Tailscale 应用完成登录或恢复连接。", "Open the Tailscale app to finish signing in or reconnect.")}</p>}
      </>}
  </section>;
}
