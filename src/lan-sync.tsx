import { SwitchRow } from "./setting-controls";
import { PhoneSettingsSheet } from "./phone-settings-sheet";
import { preference } from "./settings-preferences";
import { uiText } from "./ui-language";
import { invoke } from "./native";
import { Download, PackageCheck, Upload, Copy, LoaderCircle, QrCode, RefreshCw, ScanLine, Smartphone, Unplug } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { pollWhileVisible } from "./activity-state";
import { keepUnchanged } from "./polling-value";

export type SyncConnection = "checking" | "online" | "offline";
export function syncUnavailable(error: unknown) {
  return Boolean(error && typeof error === "object" && "kind" in error && error.kind === "syncUnavailable");
}
type ConnectedPhone = {
  id: string; model: string; manufacturer: string; variant: "phone" | "hd"; version: string;
  online: boolean; lastSeenSecs?: number | null; address?: string | null;
  update: { version: string; status: "offered" | "downloaded" | "installed" } | null;
};
type HostStatus = { active: boolean; devices: number; clients?: ConnectedPhone[]; publicAccess?: boolean };
export type AndroidUpdatePrompt = { update: { id: string; version: string; size: number }; ready: boolean };

export function useAndroidUpdate(paired: boolean) {
  const [update, setUpdate] = useState<AndroidUpdatePrompt | null>(null);
  const active = useRef(false);
  useEffect(() => {
    if (!paired || !/Android/i.test(navigator.userAgent)) {
      setUpdate(null);
      return;
    }
    let disposed = false;
    async function check() {
      if (disposed || active.current || document.visibilityState !== "visible") return;
      active.current = true;
      try {
        const response = await invoke<AndroidUpdatePrompt | null>("lan_android_check");
        if (!disposed) setUpdate((current) => keepUnchanged(current, response));
      } catch {
        // Older Mac builds continue to support regular workspace synchronization.
      } finally {
        active.current = false;
      }
    }
    const stop = pollWhileVisible(check, 8000);
    return () => {
      disposed = true;
      stop();
    };
  }, [paired]);

  async function download(id: string) {
    await invoke("lan_android_download", { id });
    setUpdate((current) => current?.update.id === id ? { ...current, ready: true } : current);
  }

  return { update, download };
}
type Offer = { code: string; expiresIn: number; devices: number };

function lastSeen(seconds: number) {
  if (seconds < 60) return uiText("刚刚连接", "Seen just now");
  if (seconds < 3600) return uiText(`${Math.floor(seconds / 60)} 分钟前连接`, `Seen ${Math.floor(seconds / 60)} min ago`);
  return uiText(`${Math.floor(seconds / 3600)} 小时前连接`, `Seen ${Math.floor(seconds / 3600)} h ago`);
}

function describe(error: unknown) {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return uiText("局域网同步发生错误。", "LAN sync failed.");
}

export function MacSync({ initial, onStatus }: { initial: HostStatus; onStatus: (status: HostStatus) => void }) {
  const [status, setStatus] = useState(initial);
  const [offer, setOffer] = useState<(Offer & { image: string; expiresAt: number }) | null>(null);
  const [clock, setClock] = useState(Date.now);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [publicChoice, setPublicChoice] = useState<boolean>();
  const allowPublic = publicChoice ?? Boolean(status.publicAccess);
  const [confirmStop, setConfirmStop] = useState(false);
  const [staging, setStaging] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const statusRevision = useRef(0);

  function update(next: HostStatus) {
    statusRevision.current++;
    setStatus(next);
    onStatus(next);
  }

  useEffect(() => {
    let alive = true;
    let pending = false;
    let previous: HostStatus | undefined;
    const stop = pollWhileVisible(async () => {
      if (offer) setClock(Math.min(Date.now(), offer.expiresAt));
      if (pending) return;
      pending = true;
      const revision = statusRevision.current;
      const status = await invoke<HostStatus>("lan_host_status").catch(() => null);
      pending = false;
      if (!alive || !status || revision !== statusRevision.current) return;
      const next = { ...status, clients: status.clients?.map((client) => ({
        ...client,
        lastSeenSecs: client.lastSeenSecs == null ? client.lastSeenSecs : Math.floor(client.lastSeenSecs / 60) * 60,
      })) };
      if (keepUnchanged(previous, next) === previous) return;
      previous = next;
      setStatus((current) => keepUnchanged(current, next));
      onStatus(next);
    }, 1000);
    return () => { alive = false; stop(); };
  }, [onStatus, offer]);

  async function generate() {
    setError("");
    setCopied(false);
    setPending(true);
    try {
      const code = await invoke<Offer>("lan_host_offer", { allowPublic });
      const { toDataURL } = await import("qrcode");
      const image = await toDataURL(code.code, { width: 720, errorCorrectionLevel: "M", margin: 3 });
      const now = Date.now();
      setClock(now);
      setOffer({ ...code, image, expiresAt: now + code.expiresIn * 1000 });
      update(await invoke<HostStatus>("lan_host_status"));
      setPublicChoice(undefined);
    } catch (error) {
      setError(describe(error));
    } finally {
      setPending(false);
    }
  }

  async function stop() {
    setError("");
    setPending(true);
    try {
      await invoke("lan_host_stop");
      setOffer(null);
      setConfirmStop(false);
      update(await invoke<HostStatus>("lan_host_status"));
    } catch (error) {
      setError(describe(error));
    } finally {
      setPending(false);
    }
  }

  async function revoke(device: ConnectedPhone) {
    if (revoking !== device.id) {
      setRevoking(device.id);
      return;
    }
    setError("");
    setPending(true);
    try {
      await invoke("lan_host_revoke", { id: device.id });
      update(await invoke<HostStatus>("lan_host_status"));
    } catch (error) {
      setError(describe(error));
    } finally {
      setRevoking(null);
      setPending(false);
    }
  }

  async function sendUpdate(device: ConnectedPhone) {
    setError("");
    setStaging(device.id);
    try {
      if (await invoke<boolean>("lan_host_stage_update", { deviceId: device.id })) {
        update(await invoke<HostStatus>("lan_host_status"));
      }
    } catch (error) {
      setError(describe(error));
    } finally {
      setStaging(null);
    }
  }

  const remaining = offer ? Math.max(0, Math.ceil((offer.expiresAt - clock) / 1000)) : 0;
  const used = offer && status.devices > offer.devices;

  return (
    <div className="settings-content sync-settings">
      <section aria-labelledby="sync-heading">
        <h3 id="sync-heading">{uiText("同步", "Sync")}</h3>
        <div className="settings-row">
          <span className="sync-status" role="status"><span className={"sync-dot" + (status.active ? " online" : "")} />
            {status.active ? uiText(`同步已开启 · ${status.devices} 台已配对设备`, `Sync on · ${status.devices} paired devices`) : uiText("同步已关闭", "Sync is off")}</span>
        </div>
        <label className="settings-row"><span>{uiText("允许公网连接（生成配对码时应用）", "Allow public connections (applies when generating the pairing code)")}</span>
          <input type="checkbox" role="switch" checked={allowPublic} disabled={pending}
            onChange={(event) => setPublicChoice(event.target.checked)} /></label>
        <p className="settings-note">{uiText("扫码将授权此设备打开、输入和结束这台 Mac 上由 Happiest 管理的 Agent 会话。请只将二维码提供给你信任的设备。", "Scanning grants this device access to open, interact with, and end sessions managed by Happiest on this Mac. Share this QR code only with trusted devices.")}
          {allowPublic && " " + uiText("公网连接需要把路由器的 TCP 47728 端口转发到此 Mac，并在手机填写公网 IPv4 地址后扫码；终端和同步共用这个端口。", "Public access needs TCP port 47728 forwarded to this Mac; enter the public IPv4 address on the phone, then scan. Terminal access and sync share this port.")}</p>
        {offer && remaining > 0 && !used && (
          <div className="sync-code">
            <img src={offer.image} alt={uiText("Happiest 局域网配对二维码", "Happiest LAN pairing QR code")} />
            <p>{uiText(`一次性配对码 · ${remaining} 秒后过期`, `One-time pairing code · expires in ${remaining}s`)}</p>
            <button type="button" className="compact" onClick={() => void navigator.clipboard.writeText(offer.code)
              .then(() => setCopied(true), () => setError(uiText("无法复制配对码，请使用手机扫码。", "Could not copy the pairing code. Scan it with your phone.")))}>
              <Copy aria-hidden="true" />{copied ? uiText("已复制", "Copied") : uiText("复制配对码", "Copy pairing code")}
            </button>
          </div>
        )}
        {used && <p className="settings-note" role="status">{uiText("手机已配对。", "Phone paired.")}</p>}
        {offer && !used && !remaining && <p className="settings-note">{uiText("配对码已过期。", "Pairing code expired.")}</p>}
        {confirmStop && <p className="settings-note">{uiText("关闭本机与已配对设备的同步。", "Turn off sync with paired devices.")}</p>}
        <div className="settings-actions">
          {confirmStop ? <>
            <button type="button" className="compact" onClick={() => setConfirmStop(false)} disabled={pending}>{uiText("取消", "Cancel")}</button>
            <button type="button" className="compact danger-button" disabled={pending} onClick={() => void stop()}>{uiText("停止同步", "Stop sync")}</button>
          </> : <>
            {status.active && <button type="button" className="compact" disabled={pending} onClick={() => setConfirmStop(true)}><Unplug aria-hidden="true" />{uiText("停止同步", "Stop sync")}</button>}
            <button type="button" className="compact primary" disabled={pending} onClick={() => void generate()}>
              {pending ? <LoaderCircle className="spinner" aria-hidden="true" /> : <QrCode aria-hidden="true" />}{offer ? uiText("生成新二维码", "Generate new QR code") : uiText("生成配对二维码", "Generate pairing QR code")}
            </button>
          </>}
        </div>
      </section>
      <section className="sync-devices" aria-labelledby="sync-devices-heading">
        <h3 id="sync-devices-heading">{uiText("已同步设备", "Synced devices")}</h3>
        {!status.devices && <p className="settings-note">{uiText("还没有已配对设备。", "No paired devices yet.")}</p>}
        {(status.clients ?? []).map((device) => {
            const title = [device.manufacturer, device.model].filter(Boolean).join(" ") || uiText("Android 设备", "Android device");
            const online = status.active && device.online;
            const statusText = device.update && {
              offered: uiText("等待手机下载", "Waiting for download"), downloaded: uiText("手机下载完成", "Downloaded on phone"), installed: uiText("已安装", "Installed"),
            }[device.update.status];
            return (
              <article className="sync-device" data-offline={!online || undefined} key={device.id} aria-label={title}>
                <Smartphone aria-hidden="true" />
                <div className="sync-device-info">
                  <strong>{title}</strong>
                  <span>{device.variant === "hd" && uiText("旧版 HD 应用 · ", "Legacy HD app · ")}{device.version && `v${device.version} · `}{online ? uiText("在线", "Online") : uiText("离线", "Offline")}</span>
                  {device.lastSeenSecs != null && <span>{lastSeen(device.lastSeenSecs)}{device.address ? " · " + device.address : ""}</span>}
                  {device.update && <span>v{device.update.version} · {statusText}</span>}
                </div>
                {status.active && device.version && <button type="button" className="compact" disabled={Boolean(staging) || pending} onClick={() => void sendUpdate(device)}>
                  {staging === device.id ? <LoaderCircle className="spinner" aria-hidden="true" /> : <Upload aria-hidden="true" />}{uiText("发送更新", "Send update")}
                </button>}
                <button type="button" className={"compact" + (revoking === device.id ? " danger-button" : "")} disabled={pending}
                  onClick={() => void revoke(device)} onBlur={() => setRevoking((id) => id === device.id ? null : id)}
                  title={uiText("撤销这台设备的同步和终端权限", "Revoke this device’s sync and terminal access")}>
                  <Unplug aria-hidden="true" />{revoking === device.id ? uiText("确认取消配对", "Confirm unpair") : uiText("取消配对", "Unpair")}
                </button>
              </article>
            );
        })}
      </section>
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  );
}

export function PhoneSync({ background, paired, state, savedAddress, displayName, edit, terminalAccess, initialAddress, manualAddress, pair, forget, refresh, android }: {
  background?: { enabled?: boolean; configure: (value: boolean) => Promise<void> };
  paired: boolean;
  state: SyncConnection;
  savedAddress: string;
  displayName: string;
  edit: (address: string, displayName: string) => Promise<void>;
  initialAddress: string;
  terminalAccess?: boolean;
  manualAddress: boolean;
  pair: (code: string, address?: string) => Promise<void>;
  forget: () => Promise<void>;
  refresh: () => Promise<void>;
  android: ReturnType<typeof useAndroidUpdate>;
}) {
  const [pending, setPending] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [updateNotice, setUpdateNotice] = useState("");
  const [address, setAddress] = useState(initialAddress || savedAddress);
  const [replacing, setReplacing] = useState(false);
  const [editing, setEditing] = useState(Boolean(initialAddress && paired));
  const editAddress = useRef<HTMLInputElement>(null);
  const [unpairTarget, setUnpairTarget] = useState<string>();
  const [nameDraft, setNameDraft] = useState(displayName);
  const [failedAddress, setFailedAddress] = useState("");
  useEffect(() => { setUnpairTarget(undefined); }, [savedAddress, paired]);
  function cancelEdit() {
    setEditing(false);
    setError("");
    setAddress(savedAddress);
  }

  function editConnection() {
    setAddress(savedAddress);
    setNameDraft(displayName);
    setError("");
    setEditing(true);
  }

  async function submitPair(value: string) {
    const target = manualAddress ? address.trim() : "";
    const [host, port = "47728"] = target.split(":");
    if (target && (!/^\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?$/.test(target)
      || host.split(".").some((byte) => Number(byte) > 255)
      || Number(port) < 1 || Number(port) > 65535)) {
      throw new Error(uiText("请输入正确的 IPv4 地址和端口。", "Enter a valid IPv4 address and port."));
    }
    setFailedAddress("");
    try {
      await pair(value, target || undefined);
      setReplacing(false);
    } catch (error) {
      if (syncUnavailable(error)) setFailedAddress(target);
      throw error;
    }
  }

  async function updatePhone() {
    const prompt = android.update;
    if (!prompt) return;
    setUpdateNotice("");
    if (!prompt.ready) {
      await android.download(prompt.update.id);
      return;
    }
    const result = await invoke<{ needsPermission: boolean }>("lan_android_install", { id: prompt.update.id });
    if (result.needsPermission) setUpdateNotice(uiText("在系统设置允许 Happiest 安装应用后，返回再点「安装更新」。", "Allow Happiest to install apps in system settings, then return and select Install update."));
  }


  async function run(action: () => Promise<void>) {
    setError("");
    setPending(true);
    try {
      await action();
    } catch (error) {
      setError(describe(error));
    } finally {
      setPending(false);
    }
  }

  async function scanCode() {
    const { scan, Format } = await import("@tauri-apps/plugin-barcode-scanner");
    const result = await scan({ windowed: false, formats: [Format.QRCode] });
    if (result.content) await submitPair(result.content);
  }

  return (
    <div className="settings-content">
    <section className="sync-panel phone-sync" aria-labelledby="phone-sync-heading">
      <h3 id="phone-sync-heading">{uiText("同步", "Sync")}</h3>
      {paired && !replacing ? (
        <>
          <div className="sync-status" role="status"><span className={"sync-dot " + state} />
            {state === "online" ? uiText("已连接 Mac", "Connected to Mac") : state === "checking" ? uiText("正在连接 Mac…", "Connecting to Mac…") : uiText("Mac 离线", "Mac offline")}
            {displayName && <strong>{displayName}</strong>}
            <code>{savedAddress || uiText("配对地址", "Paired address")}</code>
          </div>
          {background && <>
            <SwitchRow {...preference("background")} checked={background.enabled === true}
              change={value => { if (!pending) void run(() => background.configure(value)); }} />
            <p className="settings-note">{uiText("退到后台后自动同步工作区和 Todos。系统省电模式可能延迟更新。",
              "Sync your workspace and Todos in the background. Battery saver may delay updates.")}</p>
          </>}
          {manualAddress && terminalAccess === false && <p className="settings-note">{uiText("请用新版 Mac 的 Happiest 生成二维码，再扫码授权本机会话。", "Generate a QR code in the latest Happiest for Mac, then scan it to authorize local sessions.")}</p>}
          {android.update && (
            <section className="sync-update" aria-label={uiText("Happiest 更新", "Happiest update")}>
              <div>
                <strong>Happiest v{android.update.update.version}</strong>
                <p>{android.update.ready ? uiText("下载完成，可打开 Android 安装界面。", "Download complete. Ready to open the Android installer.") : `Mac 已发送更新 · ${(android.update.update.size / 1048576).toFixed(1)} MiB`}</p>
              </div>
              <button type="button" className="primary compact" disabled={pending} onClick={() => void run(updatePhone)}>
                {pending ? <LoaderCircle className="spinner" /> : android.update.ready ? <PackageCheck /> : <Download />}
                {android.update.ready ? uiText("安装更新", "Install update") : uiText("下载更新", "Download update")}
              </button>
              {updateNotice && <p className="sync-update-notice" role="status">{updateNotice}</p>}
            </section>
          )}
          <div className="sync-actions settings-actions">
            <button type="button" onClick={event => { event.currentTarget.focus({ preventScroll: true }); editConnection(); }} disabled={pending}>{uiText("编辑 Mac 连接", "Edit Mac connection")}</button>
            {terminalAccess === false && <button type="button" onClick={() => { setReplacing(true); setError(""); }} disabled={pending}>
              {uiText("扫码授权终端", "Scan to authorize terminal access")}</button>}
            <button type="button" onClick={event => { event.currentTarget.focus({ preventScroll: true }); setUnpairTarget(savedAddress); }} disabled={pending}>
              <Unplug aria-hidden="true" />{uiText("取消配对", "Unpair")}
            </button>
            <button type="button" className="primary" onClick={() => void run(refresh)} disabled={pending}><RefreshCw />{uiText("立即同步", "Sync now")}</button>
          </div>
          {editing && <PhoneSettingsSheet name="phone-edit-connection" title={uiText("编辑 Mac 连接", "Edit Mac connection")} busy={pending} close={cancelEdit}>
            <form onSubmit={(event) => {
              event.preventDefault();
              void run(async () => { await edit(address.trim(), nameDraft.trim()); setEditing(false); });
            }}>
              <label>{uiText("显示名称", "Display name")}<input value={nameDraft} maxLength={64} disabled={pending} autoComplete="off" enterKeyHint="next"
                onKeyDown={event => {
                  if (event.key !== "Enter" || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
                  event.preventDefault();
                  editAddress.current?.focus();
                }}
                onChange={(event) => setNameDraft(event.target.value)} /></label>
              <label>{uiText("Mac 连接地址", "Mac connection address")}<input ref={editAddress} value={address}
                placeholder="192.168.1.20:47728" maxLength={22} autoCapitalize="none" autoComplete="off" inputMode="url" enterKeyHint="go" spellCheck={false} disabled={pending}
                onChange={(event) => setAddress(event.target.value)} /></label>
              {error && <p className="form-error" role="alert">{error}</p>}
              <div className="settings-actions">
                <button type="button" disabled={pending} onClick={cancelEdit}>{uiText("取消", "Cancel")}</button>
                <button className="primary" type="submit" disabled={pending}>{uiText("保存并连接", "Save and connect")}</button>
              </div>
            </form>
          </PhoneSettingsSheet>}
          {unpairTarget === savedAddress && <PhoneSettingsSheet name="phone-unpair" title={uiText("取消与 Mac 的配对？", "Unpair this Mac?")}
            close={() => setUnpairTarget(undefined)}>
            <p>{displayName || savedAddress}</p>
            <p>{uiText("将停止同步并断开通过这台 Mac 连接的终端。之后可以重新扫码配对。",
              "Sync will stop and terminals connected through this Mac will disconnect. You can scan a new code to pair again.")}</p>
            <div className="settings-actions">
              <button type="button" onClick={() => setUnpairTarget(undefined)}>{uiText("保留配对", "Keep paired")}</button>
              <button type="button" className="danger-button" disabled={pending}
                onClick={() => { setUnpairTarget(undefined); void run(forget); }}>{uiText("确认取消配对", "Confirm unpair")}</button>
            </div>
          </PhoneSettingsSheet>}
        </>
      ) : (
        <>
          <p className="settings-note">{uiText("扫描 Mac 同步页上的配对二维码。", "Scan the pairing code shown in Sync on the Mac.")}</p>
          {manualAddress && <div className="sync-address-fields">
            <label>{uiText("Mac IPv4 地址（可选）", "Mac IPv4 address (optional)")}<input placeholder="例如 203.0.113.8:47728" value={address}
              maxLength={22} autoCapitalize="none" spellCheck={false} disabled={pending}
              onChange={(event) => setAddress(event.target.value)} /></label>
          </div>}
          {manualAddress && <p className="settings-note">{uiText("使用公网地址配对时，Mac 需要允许公网连接。", "Public pairing requires public access on the Mac.")}</p>}
          {(failedAddress || (!paired && savedAddress && state === "offline")) && <div className="sync-status" role="status">
            <span className="sync-dot offline" />{uiText("Mac 离线 · 未完成配对", "Mac offline · Pairing incomplete")} <code>{failedAddress || savedAddress}</code>
          </div>}
          <div className="sync-actions settings-actions">
            <button type="button" onClick={() => setPasteOpen((value) => !value)} disabled={pending}>{uiText("粘贴配对码", "Paste pairing code")}</button>
            <button type="button" className="primary" onClick={() => void run(scanCode)} disabled={pending}><ScanLine /> {pending ? uiText("正在配对…", "Pairing…") : uiText("扫描 Mac 二维码", "Scan Mac QR code")}</button>
          </div>
          {replacing && <button type="button" className="text-button" disabled={pending} onClick={() => setReplacing(false)}>{uiText("返回已配对设备", "Back to paired devices")}</button>}
          {pasteOpen && (
            <form onSubmit={(event) => { event.preventDefault(); void run(() => submitPair(code)); }}>
              <label>{uiText("配对码", "Pairing code")}<textarea value={code} onChange={(event) => setCode(event.target.value)} maxLength={2200} autoCapitalize="none" spellCheck={false} /></label>
              <div className="sync-actions settings-actions"><button type="submit" disabled={pending || !code.trim()}><Smartphone />{uiText("配对", "Pair")}</button></div>
            </form>
          )}
        </>
      )}
      {!editing && error && <p className="form-error" role="alert">{error}</p>}
    </section>
    </div>
  );
}
