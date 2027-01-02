import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, CloudOff, Laptop, LoaderCircle, RefreshCw, ScanLine, Server, ShieldCheck, X } from "lucide-react";
import { configure, dismissWorkspaceIssue, hosted, refreshWorkspace, updateWorkspace, watchWorkspace, workspaceMessage,
  workspaceState, type Snapshot, type WorkspaceLink } from "./workspace-client";
import { changeSource, copyWorkspace, inspectCopy, openWorkspace, openRecovery, previewCopy, verifyCopy, type CopySummary } from "./workspace-migration";
import { androidClient, invoke, mobileClient } from "./native";
import { reserveScheduler, releaseScheduler } from "./workspace-keys";
import { SwitchRow } from "./setting-controls";
import { uiText as t } from "./ui-language";
import "./workspace-settings.css";

function roleLabel(role: WorkspaceLink["role"]) {
  return role === "owner" ? t("管理员", "Owner") : role === "control" ? t("可操作", "Control") : t("只读", "View only");
}
function HostInfo({ host }: { host: WorkspaceLink }) {
  return <div className="workspace-identity">
    <Server aria-hidden="true" />
    <div><strong>{host.name}</strong><span>{host.address} · {roleLabel(host.role)}</span></div>
    <code title="SHA-256"><ShieldCheck aria-hidden="true" />{host.fingerprint}</code>
  </div>;
}
function Overview({ info }: { info: CopySummary }) {
  return <>
    <div className="workspace-totals">
      {[[info.machines, t("机器", "Machines")], [info.spaces, t("空间", "Spaces")], [info.sessions, t("会话归属", "Sessions")],
        [info.groups, "Tied"], [info.forwards, t("转发", "Forwards")]].map(([number, label]) =>
        <div key={label}><strong>{number}</strong><span>{label}</span></div>)}
    </div>
    {info.localSessions > 0 && <p className="settings-note">{t(
      "保留 " + info.localSessions + " 个 Mac 本机会话的归属。进程和项目文件仍在 Mac，不会关联到主机上的同名会话。",
      info.localSessions + " Mac sessions retain their assignments. Processes and files stay on this Mac, separate from matching sessions on the server.")}</p>}
  </>;
}
export function WorkspaceSettings() {
  const { link, online, snapshot, issue } = useSyncExternalStore(watchWorkspace, workspaceState);
  const [code, setCode] = useState("");
  const [name, setName] = useState(mobileClient ? "Android" : "Mac");
  const [address, setAddress] = useState(link?.address ?? "");
  const [invitation, setInvitation] = useState<WorkspaceLink>();
  const [editing, edit] = useState(false);
  const [forget, confirmForget] = useState(false);
  const [test, setTest] = useState<Snapshot>();
  const [copy, setCopy] = useState<CopySummary | null>(null);
  const [preview, setPreview] = useState<CopySummary>();
  const [credentials, setCredentials] = useState(false);
  const [restored, setRestored] = useState(false);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const busy = useRef(false);
  const active = hosted();
  const owner = link?.role === "owner";
  const canMigrate = !mobileClient && owner;
  const health = active ? snapshot : test;
  const run = async (label: string, action: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    setError("");
    setPending(label);
    try { await action(); }
    catch (reason) { setError(workspaceMessage(reason)); }
    finally { busy.current = false; setPending(""); }
  };
  useEffect(() => {
    let live = true;
    setAddress(link?.address ?? "");
    setCode("");
    setInvitation(undefined);
    setCredentials(false);
    setRestored(false);
    edit(false);
    confirmForget(false);
    setError("");
    setCopy(null);
    setPreview(undefined);
    setTest(undefined);
    if (canMigrate) void inspectCopy().then(saved => { if (live) setCopy(saved); })
      .catch(reason => { if (live) setError(workspaceMessage(reason)); });
    return () => { live = false; };
  }, [link?.id, link?.address]);
  const scan = () => run(t("读取配对码", "Reading QR code"), async () => {
    const { scan, Format } = await import("@tauri-apps/plugin-barcode-scanner");
    const result = await scan({ windowed:false, formats:[Format.QRCode] });
    if (!result.content) return;
    const code = result.content.trim();
    setInvitation(undefined);
    setCode(code);
    setInvitation(await configure("inspect",{ code }));
  });
  const review = () => run(t("读取本地工作区", "Reading workspace"), async () => {
    setPreview(await previewCopy());
  });
  const repeat = t("重新校验", "Verify again");
  const check = () => run(repeat, async () => setCopy(await verifyCopy()));
  const open = () => run(t("正在连接主机", "Connecting"), async () => {
    const current = canMigrate ? await inspectCopy() : null;
    if (workspaceState().link !== link) throw Error(t("配对已变化，请重新核对。", "Pairing changed. Review this host again."));
    await openWorkspace(current);
  });
  const source = copy?.verified && copy.digest === health?.receipt?.digest ? copy.receipt?.attempt : undefined;
  const needsHandoff = health?.scheduler?.pending || health?.scheduler?.local;
  const reloadBackup = async () => {
    if (workspaceState().link !== link) return;
    const saved = await inspectCopy().catch(() => null);
    if (workspaceState().link === link && saved) {
      setCopy(saved);
      setPreview(undefined);
    }
  };
  const toggle = (local = false) => run(t("更新调度", "Saving"), async () => {
    // Block local jobs before asking the host to start. If the acknowledgement
    // is lost, keeping jobs paused here is safer than sending them twice.
    if (source && !copy?.cleared) reserveScheduler(link!.id);
    const next = await invoke<Snapshot["scheduler"]>("workspace_schedule", {
      digest: health?.receipt?.digest, source, enabled: !local && !health?.scheduler.running, local,
    });
    if (source && !copy?.cleared && next.local) releaseScheduler(link!.id);
    await refreshWorkspace();
  });
  return <div className="settings-content workspace-settings">
    <section>
      <h3>{t("当前工作区", "Current workspace")}</h3>
      <div className="workspace-identity">
        {active ? <Server /> : <Laptop />}
        <div><strong>{active ? link?.name : t("本地工作区", "Local workspace")}</strong>
          <span>{active ? online ? [roleLabel(link!.role), health?.timeZone, health?.version].filter(Boolean).join(" · ") : t("已断开，显示缓存", "Disconnected, showing cache")
            : t("由这台设备管理连接和会话", "Connections and sessions are managed on this device")}</span></div>
        {active && <button className="compact" disabled={!!pending} onClick={() => void run(t("返回本地", "Returning"), () => updateWorkspace("local"))}>
          {t("返回本地", "Use local")}</button>}
      </div>
      {active && <p className="settings-note">{t("切换会重新载入所有工作台窗口，已保存的草稿各自保留。主机上的会话会继续运行。",
        "All workbench windows reload on switching. Saved drafts stay in their workspace. Hosted sessions keep running.")}</p>}
      {active && health?.scheduler && <div className="settings-row">
        <span>{t("主机后台调度", "Host scheduling")} · {health.scheduler.local ? t("已交还 Mac", "Assigned to Mac")
          : health.scheduler.pending ? t("待原 Mac 交接", "Waiting for the original Mac")
          : health.scheduler.running ? t("运行中", "Running") : t("已暂停", "Paused")}</span>
        {owner && (!!source || !(health.scheduler.local || health.scheduler.pending)) && <div className="settings-actions">
          {source && !copy?.cleared && health.scheduler.paused && !health.scheduler.pending && !health.scheduler.local &&
            <button className="compact" disabled={!!pending || !online} onClick={() => toggle(true)}>{t("交还这台 Mac", "Hand back to Mac")}</button>}
          <button className="compact" disabled={!!pending || !online} onClick={() => toggle()}>
            {health.scheduler.running ? t("暂停", "Pause") : t("启动", "Start")}</button>
        </div>}
      </div>}
      {!active && localStorage.getItem("happiest.remote.schedulerOwner") && <p className="settings-note">
        {t("原工作区的调度已交给主机。如需恢复本机调度，请在远程工作区暂停调度并选择「交还这台 Mac」。", "Schedules are assigned to the host. To resume them here, pause the remote scheduler and choose Hand back to Mac.")}</p>}
    </section>
    <section>
      <h3>{active ? t("连接与验证", "Connection") : link ? t("配对主机", "Paired host") : t("连接远程工作区", "Connect to a remote workspace")}</h3>
      {!link ? <>
        <p className="settings-note">{t("在主机运行配对命令，填入 Tailscale 名称和端口。每台设备使用独立的配对码，十分钟内有效。",
          "Run on the host with its Tailscale name and port. Each device needs its own code, valid for ten minutes.")}</p>
        <code className="workspace-example">./happiest-server pair <span>--address</span> my-pc:46987{androidClient && <> <span>--role control</span> <span>--qr</span></>}</code>
        {androidClient && !invitation && <div className="settings-actions">
          <button className="compact" disabled={!!pending} onClick={scan}><ScanLine aria-hidden="true" />{t("扫码配对", "Scan QR code")}</button>
        </div>}
        <label className="settings-row tied-setting-input"><span>{t("配对码", "Pairing code")}</span>
          <input type="password" autoComplete="off" spellCheck={false} value={code} disabled={!!pending}
            placeholder="happiest-ws1.…" onChange={event => { setCode(event.target.value); setInvitation(undefined); }} /></label>
        {invitation && <>
          <HostInfo host={invitation} />
          <p className="settings-note">{t("请比对主机终端显示的 SHA-256 指纹。", "Compare the SHA-256 fingerprint with the host terminal.")}</p>
          <label className="settings-row tied-setting-input"><span>{t("设备名称", "Device name")}</span>
            <input value={name} maxLength={64} onChange={event => setName(event.target.value)} /></label>
        </>}
        <div className="settings-actions">{invitation
          ? <button className="primary compact" disabled={!!pending || !name.trim()} onClick={() => void run(t("配对中", "Pairing"), async () => {
            await updateWorkspace("pair", { code, name }); setInvitation(undefined); setCode("");
          })}>{t("指纹一致，配对", "Fingerprint matches, pair")}</button>
          : <button className="primary compact" disabled={!!pending || !code.trim()} onClick={() => void run(t("读取配对码", "Checking code"),
            async () => setInvitation(await configure("inspect", { code })))}>{t("查看主机", "Review host")}</button>}</div>
      </> : <>
        {active ? <div className="workspace-connection">
          <span>{link.address}</span>
          <code title="SHA-256"><ShieldCheck aria-hidden="true" />{link.fingerprint}</code>
        </div> : <HostInfo host={link} />}
        {editing && <label className="settings-row tied-setting-input"><span>{t("主机地址", "Address")}</span>
          <input value={address} autoCapitalize="off" spellCheck={false} onChange={event => setAddress(event.target.value)} /></label>}
        {test && (!active || online) && <p className="settings-note" role="status">{t("连接正常", "Connected")} · {test.timeZone} · {test.version}</p>}
        {!active && <p className="settings-note">{!canMigrate
          ? t("切换后可使用主机上的机器和会话。本地数据保留，可随时返回。", "Use the machines and sessions on this host. Your local workspace is kept and you can switch back at any time.")
          : t("打开远程工作区会切换所有窗口。本地数据保留，需要复制时请先预览迁移。",
          "Opening the remote workspace switches all windows and keeps local data. To copy it, preview migration first.")}</p>}
        <div className="settings-actions">
          <button className="compact" disabled={!!pending} onClick={() => { edit(!editing); setAddress(link.address); }}>
            {editing ? t("取消", "Cancel") : t("修改地址", "Edit address")}</button>
          {editing ? <button className="primary compact" disabled={!!pending || !address.trim()} onClick={() => void run(t("验证主机", "Verifying"), async () => {
            await updateWorkspace("address", { address }); edit(false);
          })}>{t("验证并保存", "Verify & save")}</button> : <>
            <button className="compact" disabled={!!pending} onClick={() => void run(t("检查连接", "Checking"), async () => {
              if (active) {
                dismissWorkspaceIssue();
                await refreshWorkspace();
                if (workspaceState().online) setTest(workspaceState().snapshot);
              } else setTest(await configure("test"));
            })}>{t("检查连接", "Check connection")}</button>
            {!active && <button className="primary compact" disabled={!!pending} onClick={open}>{t("打开远程工作区", "Open remote workspace")}</button>}
          </>}
        </div>
      </>}
    </section>
    {canMigrate && (!active || copy) && <section>
      <h3>{t("工作区迁移", "Workspace migration")}</h3>
      {copy?.verified ? <>
        {copy.pending != null ? <div className="workspace-feedback" role="status">
          {copy.pending ? t("上次清除尚未完成，备份仍保留", "Local clearing was interrupted. Your backup is safe.")
            : t("上次恢复尚未完成，备份仍保留", "Restoration was interrupted. Your backup is safe.")}</div>
          : <div className="workspace-verified" role="status"><Check aria-hidden="true" />{copy.cleared ? t("本地副本已清除，备份仍保留", "Local copy cleared, backup kept")
            : restored ? t("已恢复本地副本，备份仍保留", "Local copy restored, backup kept")
            : t("已复制并校验，本地原件已保留", "Verified copy, local originals retained")}</div>}
        <Overview info={copy} />
        <p className="settings-note">{t("已复制的登录凭据", "Copied sign-ins")} · {copy.receipt?.credentials ?? 0} · SHA-256 {copy.digest.slice(0, 16)}</p>
        <p className="settings-note">{copy.cleared
          ? !active ? t("主机离线也可以恢复备份。打开后会重载所有窗口，确认恢复前不会写入。", "Restore even if the host is offline. All windows reload. No data is restored until you confirm.")
          : t("恢复会使用复制时的备份。主机上的后续修改将保留，本地有新内容时会停止恢复。",
              "Restore uses the original backup. Later changes on the host are kept. New local data blocks restoration.")
          : active && restored
          ? t("点上方「返回本地」即可查看。调度归属未改变，离线恢复不会启动第二套调度。",
              "Choose Use local above to see the restored workspace. Offline recovery does not start a second scheduler.")
          : active && needsHandoff
          ? t("调度仍在原 Mac。请先在上方启动主机调度，再决定是否清除本地副本。",
              "Scheduling is still on the original Mac. Start host scheduling above before clearing the local copy.")
          : active ? t("可一直保留本地数据。清除前会再次校验并单独确认。项目文件、钥匙串和运行中的进程均保留。",
          "Keeping the local copy is fine. Clearing requires another check and confirmation. Files, Keychain and running processes are kept.")
          : t("打开远程工作区并核对会话后，可在此单独清除原件。", "Open the remote workspace and check sessions before optionally clearing local data here.")}</p>
        <div className="settings-actions">
          <button className="compact" disabled={!!pending || (active && !online)} onClick={check}>{repeat}</button>
          {!active && copy.cleared && <button className="compact" disabled={!!pending}
            onClick={() => void run(t("检查备份", "Checking backup"), () => openRecovery(copy.digest))}>
            {t("打开备份恢复", "Open backup recovery")}</button>}
          {active && <button className={copy.cleared ? "compact" : "compact danger-text"} disabled={!!pending || (!copy.cleared && (!online || !source || !!needsHandoff))}
            onClick={() => void run(t("核对本地备份", "Checking backup"), async () => {
              try {
                const saved = await changeSource(!copy.cleared);
                if (saved) { setCopy(saved); setRestored(!saved.cleared); }
              } catch (error) {
                await reloadBackup();
                throw error;
              }
            })}>{copy.pending != null ? t("继续未完成的操作", "Resume interrupted operation")
              : copy.cleared ? t("恢复本地副本…", "Restore local copy…") : t("清除本地副本…", "Clear local copy…")}</button>}
        </div>
      </> : <>
        <p className="settings-note">{t("先在 Mac 备份，再复制到空主机。校验成功前不会启用副本。未发送的指令与草稿保留在原设备。",
          "Back up on Mac, then copy to an empty host. The copy is verified before use. Unsent commands and drafts stay on this Mac.")}</p>
        {copy && <div className="settings-row"><span>{t("有尚未校验的备份", "Unverified backup")}</span><button className="compact" disabled={!!pending} onClick={check}>{repeat}</button></div>}
        {preview && <>
          <Overview info={preview} />
          {preview.available ? <>
            <SwitchRow label={t("同时复制已保存的登录凭据", "Include saved sign-ins")} checked={credentials} change={setCredentials} />
            <p className="settings-note">{credentials ? t("经系统确认后复制 SSH、Very Happy 和 Overleaf 登录。主机加密保存，原钥匙串保留。",
              "SSH, Very Happy and Overleaf sign-ins are copied after system confirmation. The host encrypts them. Keychain is unchanged.") :
              t("在主机上重新登录。系统 SSH 配置和 Agent 登录不会迁移。", "Sign in again on the host. System SSH configuration and agent sign-ins stay in place.")}</p>
          </> : <p className="settings-note">{t("主机已有工作区内容，已阻止覆盖。请使用空的数据目录。", "The host already has data. Choose an empty server data directory.")}</p>}
        </>}
        {!active && <div className="settings-actions">
          <button className="compact" disabled={!!pending} onClick={review}>{preview ? t("刷新预览", "Refresh preview") : t("预览迁移", "Preview migration")}</button>
          {preview?.available && <button className="primary compact" disabled={!!pending} onClick={() => void run(t("正在备份、复制并校验", "Backing up, copying and verifying"), async () => {
            try {
              const saved = await copyWorkspace(preview.digest, credentials);
              if (saved) { setCopy(saved); setPreview(undefined); }
            } catch (error) {
              // A lost response can hide a committed copy. Offer a read-only
              // verification of the durable attempt before another transfer.
              await reloadBackup();
              throw error;
            }
          })}>{t("复制到主机", "Copy to host")}</button>}
        </div>}
      </>}
    </section>}
    {link && !active && <div className="settings-actions">
      {forget && <><span>{t("将移除配对与同步缓存。保留本机未发送的草稿和主机数据。", "Remove pairing and synced cache. Unsent drafts on this device and server data are kept.")}</span>
        <button className="compact" onClick={() => confirmForget(false)}>{t("取消", "Cancel")}</button></>}
      <button className="compact" disabled={!!pending} onClick={() => forget ? void run(t("断开配对", "Removing"), async () => {
        await updateWorkspace("forget"); confirmForget(false);
      }) : confirmForget(true)}>{forget ? t("确认断开", "Confirm removal") : t("断开配对…", "Remove pairing…")}</button>
    </div>}
    {(pending || error || issue) && <div className="workspace-feedback" role="status">
      {pending && <LoaderCircle className="spin" aria-hidden="true" />}{pending || error || issue}
    </div>}
  </div>;
}

export function WorkspaceNotice({ settings }: { settings: () => void }) {
  const { link, online, checked, issue } = useSyncExternalStore(watchWorkspace, workspaceState);
  if (!link?.active || (online && !issue)) return null;
  return <div className="workspace-notice" role="status">
    {online ? <Server /> : <CloudOff />}
    <span>{online ? issue || t("只读", "View only") : t("主机已断开", "Host offline") +
      (checked ? t(" · 缓存于 ", " · Cached ") + new Date(checked).toLocaleString() : "")}</span>
    <button className="compact" onClick={settings}>{link.name}</button>
    {!online && <button className="icon-button" aria-label={t("重连", "Reconnect")} onClick={() => void refreshWorkspace()}><RefreshCw /></button>}
    {issue && online && <button className="icon-button" aria-label={t("关闭", "Dismiss")} onClick={dismissWorkspaceIssue}><X /></button>}
  </div>;
}
