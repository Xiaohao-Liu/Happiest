import { Check, Copy, KeyRound, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import type { HostOperation, TiedHost, TiedHostCandidate, TiedHostSpec } from "./tied-exchange";
import { uiText } from "./ui-language";

export type HostAction = (operation: HostOperation, payload?: Record<string, unknown>) =>
  Promise<{ hosts?: TiedHost[]; candidates?: TiedHostCandidate[] } | undefined>;

const hostName = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
const hostTarget = /^[A-Za-z0-9_[][A-Za-z0-9._%+@:[\],-]{0,254}$/;

function spec({ name, destination, port, jump, note }: TiedHostSpec): TiedHostSpec {
  return { name, destination, port, jump, note };
}

function quote(value: string) {
  return /^[A-Za-z0-9._%+@:/=,[\]-]+$/.test(value) ? value : "'" + value.replaceAll("'", "'\\''") + "'";
}

function copyIdCommand(host: TiedHost) {
  const direct = host.automatic ? ["-o", "HostName=" + host.destination.split("@").at(-1)!.replace(/^\[|\]$/g, ""),
    "-o", "ProxyJump=none", "-o", "ProxyCommand=none", "-o", "StrictHostKeyChecking=yes", "-o", "ForwardAgent=no", "-o", "ControlPath=none"] : [];
  return ["ssh-copy-id", ...direct, ...(host.port ? ["-p", String(host.port)] : []),
    ...(host.jump ? ["-o", "ProxyJump=" + host.jump] : []), host.destination].map(quote).join(" ");
}

export function hostStatusText(status?: TiedHost["status"]) {
  switch (status) {
    case "ok": return uiText("可用", "Ready");
    case "hostkey": return uiText("主机指纹未确认", "Host key not confirmed");
    case "changed": return uiText("主机密钥已变化", "Host key changed");
    case "auth": return uiText("需要免密登录", "Key login required");
    case "unreachable": return uiText("无法连接", "Unreachable");
    default: return uiText("尚未检测", "Not tested");
  }
}

export function tiedHostIssues(hosts?: TiedHost[]) {
  return (hosts ?? []).filter((host) => host.status !== "ok").length;
}

export function TiedHosts({ hosts, ready, action }: { hosts: TiedHost[]; ready: boolean; action: HostAction }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");
  const [adding, setAdding] = useState<"config" | "manual" | "registered" | null>(null);
  const [candidates, setCandidates] = useState<TiedHostCandidate[]>();
  const [chosen, setChosen] = useState<string[]>([]);
  const [manual, setManual] = useState({ name: "", destination: "", port: "", jump: "", note: "", password: "" });
  const [passwords, setPasswords] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<{ name: string; note: string }>();

  const manualHosts = hosts.filter((host) => !host.automatic);
  const availableSlots = 16 - manualHosts.length;

  async function perform(label: string, operation: HostOperation, payload?: Record<string, unknown>) {
    if (busy) return undefined;
    setBusy(label);
    setError("");
    try {
      const result = await action(operation, payload);
      if (!result) throw new Error(uiText("Tied 组所在的机器暂时无法访问。", "The Tied group’s machine is unavailable."));
      return result;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      return undefined;
    } finally { setBusy(""); }
  }

  async function saveHosts(next: TiedHostSpec[]) {
    return await perform(uiText("正在保存并检测远程主机…", "Saving and testing remote hosts…"), "hosts_save", { hosts: next });
  }

  // The password only travels to the Tied group’s machine for this one login; nothing keeps it afterwards.
  async function installKey(name: string, password: string) {
    const result = await perform(uiText("正在用密码登录并配置免密登录…", "Logging in with the password to set up key login…"),
      "hosts_password", { name, password });
    setPasswords((current) => ({ ...current, [name]: "" }));
    return result;
  }

  async function openAdding(mode: "config" | "manual" | "registered") {
    if (busy) return;
    setAdding(mode);
    setChosen([]);
    if (mode !== "manual") {
      setCandidates(undefined);
      const result = await perform(mode === "registered" ? uiText("正在从当前机器检测连通性…", "Testing reachability from this machine…") : uiText("正在读取 ssh 配置…", "Reading ssh config…"), mode === "registered" ? "hosts_registered" : "hosts_discover");
      setCandidates(result?.candidates ?? []);
    }
  }

  const port = manual.port.trim() ? Number(manual.port) : null;
  const manualValid = hostName.test(manual.name.trim()) && hostTarget.test(manual.destination.trim())
    && (port === null || (Number.isInteger(port) && port > 0 && port < 65536))
    && (!manual.jump.trim() || hostTarget.test(manual.jump.trim()))
    && !hosts.some((host) => host.name === manual.name.trim());

  async function addManual() {
    if (!manualValid) return;
    const added: TiedHostSpec = { name: manual.name.trim(), destination: manual.destination.trim(), port,
      jump: manual.jump.trim() || null, note: manual.note.trim() };
    const password = manual.password;
    const result = await saveHosts([...manualHosts.map(spec), added]);
    if (!result) return;
    setManual({ name: "", destination: "", port: "", jump: "", note: "", password: "" });
    setAdding(null);
    if (password && result.hosts?.find(({ name }) => name === added.name)?.status === "auth") await installKey(added.name, password);
  }

  function candidateExists(candidate: TiedHostCandidate) {
    return hosts.some((host) => host.name === candidate.name || (host.destination === candidate.destination
      && (host.port ?? 22) === (candidate.port ?? 22) && (host.jump ?? null) === candidate.jump));
  }

  function selectGroup(id: string) {
    const members = (candidates ?? []).filter((candidate) => candidate.groupId === id && candidate.reachable && !candidateExists(candidate));
    members.sort((first, second) => Number(Boolean(first.jump)) - Number(Boolean(second.jump)));
    setChosen(members.slice(0, availableSlots).map(({ name }) => name));
  }

  async function addChosen() {
    // Jump hosts from ssh config stay in the config; ssh applies them when it resolves the alias.
    const picked = (candidates ?? []).filter(({ name }) => chosen.includes(name))
      .map(({ name, destination, port, jump }): TiedHostSpec => ({
        name, destination, port: adding === "registered" ? port ?? null : null, jump: adding === "registered" ? jump : null, note: "",
      }));
    if (picked.length && await saveHosts([...manualHosts.map(spec), ...picked].slice(0, 16))) setAdding(null);
  }


  return <section className="tied-hosts" aria-label={uiText("远程主机", "Remote hosts")} aria-busy={Boolean(busy)}>
    <div className="tied-card-heading">
      <h3>{uiText("远程主机", "Remote hosts")}</h3>
      <span className="tied-hosts-actions">
        {hosts.length > 0 && <button type="button" className="compact" disabled={Boolean(busy) || !ready}
          onClick={() => void perform(uiText("正在检测远程主机…", "Testing remote hosts…"), "hosts_probe")}>
          <RefreshCw aria-hidden="true" />{uiText("重新检测", "Test again")}</button>}
        {availableSlots > 0 && <button type="button" className="compact" disabled={Boolean(busy) || !ready} aria-expanded={adding !== null}
          onClick={() => adding ? setAdding(null) : void openAdding("config")}>
          <Plus aria-hidden="true" />{uiText("添加远程主机", "Add remote host")}</button>}
      </span>
    </div>
    <p className="tied-settings-note">{uiText(
      "组内 agent 留在 Tied 组所在的机器上，通过这台机器自己的 ssh 配置访问远程主机。Happiest 不保存密码或密钥，只有「可用」的远程主机会写进协作说明。修改立即生效。",
      "Agents stay on the Tied group’s machine and reach these remote hosts with its own ssh setup. Happiest stores no passwords or keys; only ready hosts appear in the briefing. Changes apply immediately.")}</p>

    {adding && <div className="tied-host-add">
      <div className="settings-choices" role="group" aria-label={uiText("添加方式", "How to add")}>
        {(["config", "registered", "manual"] as const).map((mode) => <label key={mode}>
          <input type="radio" disabled={Boolean(busy)} name="tied-host-mode" checked={adding === mode} onChange={() => void openAdding(mode)} />
          <span>{mode === "config" ? uiText("从 ssh config 选择", "From ssh config") : mode === "registered" ? uiText("从已注册机器导入", "Registered machines") : uiText("手动输入", "Enter manually")}</span>
        </label>)}
      </div>
      {adding !== "manual" ? <>
        {adding === "registered" && <>
          <p className="settings-note">{uiText("按登记的 SSH 路径检测。机器组成员经代理机器连接。",
            "Tests each registered SSH route. Group members connect through their gateway.")}</p>
          {[...new Map((candidates ?? []).flatMap(({ groupId, group }) => groupId && group ? [[groupId, group] as const] : []))]
            .map(([id, group]) => <button type="button" className="compact" key={id}
              disabled={Boolean(busy)} onClick={() => selectGroup(id)}>
              {uiText("选择机器组：", "Select group: ")}{group}</button>)}
        </>}
        {candidates === undefined ? null : candidates.length === 0
          ? <p className="tied-settings-note">{uiText("没有可导入的机器，可以切换添加方式。",
            "No machines available to import. Try another source.")}</p>
          : <ul className="tied-host-candidates">
            {candidates.map((candidate) => {
              const exists = candidateExists(candidate);
              const unavailable = adding === "registered" && !candidate.reachable;
              const destination = candidate.resolved + (candidate.jump ? uiText(" · 经 ", " · via ") + candidate.jump : "");
              return <li key={candidate.name}><label>
                <input type="checkbox" disabled={exists || unavailable || !chosen.includes(candidate.name) && chosen.length >= availableSlots} checked={exists || chosen.includes(candidate.name)}
                  onChange={(event) => setChosen(event.target.checked ? [...chosen, candidate.name] : chosen.filter((name) => name !== candidate.name))} />
                <span className="tied-host-candidate-address">
                  <strong>{candidate.name}{candidate.group ? " · " + candidate.group : ""}</strong>
                  <span>{destination}</span>
                </span>
                {exists && <small>{uiText("已添加", "Added")}</small>}{unavailable && <small>{uiText("从当前机器不可达", "Unreachable from here")}</small>}
                {!exists && !unavailable && candidate.routeStatus && candidate.routeStatus !== "ok" && <small>{uiText("需核对 SSH 路径", "SSH route needs attention")}</small>}
              </label></li>;
            })}
          </ul>}
        <div className="tied-message-actions">
          <button type="button" className="compact" onClick={() => setAdding(null)}>{uiText("取消", "Cancel")}</button>
          <button type="button" className="primary compact" disabled={!chosen.length || chosen.length > availableSlots || Boolean(busy)} onClick={() => void addChosen()}>
            {uiText(`添加所选 (${chosen.length})`, `Add selected (${chosen.length})`)}</button>
        </div>
      </> : <>
        <div className="tied-host-fields">
          <label><span>{uiText("名称", "Name")}</span><input value={manual.name} placeholder="gpu-01" maxLength={40}
            onChange={(event) => setManual({ ...manual, name: event.target.value })} /></label>
          <label><span>{uiText("目标", "Destination")}</span><input value={manual.destination} placeholder={uiText("别名或 user@host", "alias or user@host")} maxLength={255}
            onChange={(event) => setManual({ ...manual, destination: event.target.value })} /></label>
          <label><span>{uiText("端口", "Port")}</span><input value={manual.port} inputMode="numeric" placeholder="22" maxLength={5}
            onChange={(event) => setManual({ ...manual, port: event.target.value.replace(/\D/g, "") })} /></label>
          <label><span>{uiText("跳板机", "Jump host")}</span><input value={manual.jump} placeholder={uiText("可选", "Optional")} maxLength={255}
            onChange={(event) => setManual({ ...manual, jump: event.target.value })} /></label>
          <label><span>{uiText("首次密码", "First-time password")}</span><input type="password" autoComplete="off" value={manual.password}
            placeholder={uiText("可选，仅用于配置免密登录", "Optional, only to set up key login")} maxLength={1024}
            onChange={(event) => setManual({ ...manual, password: event.target.value })} /></label>
          <label className="tied-host-note-field"><span>{uiText("用途", "Purpose")}</span><input value={manual.note} maxLength={200}
            placeholder={uiText("例如：A100 训练机，数据在 /data/proj", "e.g. A100 training box, data in /data/proj")}
            onChange={(event) => setManual({ ...manual, note: event.target.value })} /></label>
        </div>
        <div className="tied-message-actions">
          <button type="button" className="compact" onClick={() => setAdding(null)}>{uiText("取消", "Cancel")}</button>
          <button type="button" className="primary compact" disabled={!manualValid || Boolean(busy)} onClick={() => void addManual()}>
            {uiText("添加并检测", "Add and test")}</button>
        </div>
      </>}
    </div>}

    {hosts.map((host) => <article className="tied-host-row" key={host.name} data-status={host.status ?? "unknown"}>
      <span className="tied-host-dot" aria-hidden="true" />
      <div className="tied-host-main">
        <div className="tied-host-title">
          <strong>{host.name}</strong>
          <span className="tied-host-state">{hostStatusText(host.status)}</span>
          {host.automatic && <span className="tied-host-state">{uiText("来自机器组", "Machine group")}</span>}
          {!host.automatic && <span className="tied-host-tools">
            <button type="button" className="icon-button" disabled={Boolean(busy)} aria-label={uiText("编辑用途 · ", "Edit purpose · ") + host.name}
              title={uiText("编辑用途", "Edit purpose")} onClick={() => setEditing({ name: host.name, note: host.note })}><Pencil aria-hidden="true" /></button>
            <button type="button" className="icon-button" disabled={Boolean(busy)} aria-label={uiText("移除 · ", "Remove · ") + host.name}
              title={uiText("移除", "Remove")} onClick={() => void saveHosts(manualHosts.filter(({ name }) => name !== host.name).map(spec))}><Trash2 aria-hidden="true" /></button>
          </span>}
        </div>
        <code title={host.resolved}>{host.command}{host.resolved && host.resolved !== host.destination ? "  →  " + host.resolved : ""}</code>
        {editing?.name === host.name
          ? <div className="tied-host-edit">
            <input autoFocus value={editing.note} maxLength={200} aria-label={uiText("用途", "Purpose")}
              onChange={(event) => setEditing({ ...editing, note: event.target.value })} />
            <button type="button" className="compact" onClick={() => setEditing(undefined)}>{uiText("取消", "Cancel")}</button>
            <button type="button" className="primary compact" disabled={Boolean(busy)} onClick={() => void saveHosts(manualHosts.map((item) =>
              item.name === host.name ? { ...spec(item), note: editing.note.trim() } : spec(item))).then((saved) => { if (saved) setEditing(undefined); })}>
              {uiText("保存", "Save")}</button>
          </div>
          : host.note && <p className="tied-host-note">{host.note}</p>}
        {host.status === "hostkey" && <div className="tied-host-help security-notice">
          {host.fingerprints?.length ? <>
            <span>{uiText("核对看到的主机指纹，与远程主机管理员提供的一致后再确认：", "Compare the fingerprint with the one from the remote host's administrator before confirming:")}</span>
            {host.fingerprints.map(({ fingerprint, type }) => <code key={fingerprint}>{type} {fingerprint}</code>)}
            <button type="button" className="primary compact" disabled={Boolean(busy)} onClick={() => void perform(uiText("正在写入主机指纹…", "Saving host key…"),
              "hosts_trust", { name: host.name, fingerprints: host.fingerprints!.map(({ fingerprint }) => fingerprint) })}>
              <Check aria-hidden="true" />{uiText("确认指纹", "Confirm fingerprint")}</button>
          </> : <span>{uiText("无法自动读取指纹（例如经跳板机连接）。请在机器终端执行一次下面的命令确认指纹，然后重新检测：",
            "The fingerprint can't be read automatically (for example through a jump host). Run this once in a terminal on the machine, then test again:")} <code>{host.command}</code></span>}
        </div>}
        {host.status === "auth" && <div className="tied-host-help">
          <span>{uiText("agent 只能使用免密登录。输入一次远程主机的密码，Happiest 会把这台机器的公钥加入远程主机的 authorized_keys；密码只用于这一次，不会保存。机器上没有密钥时会生成 ~/.ssh/id_ed25519。",
            "Agents need key login. Enter the remote host's password once and Happiest adds this machine's public key to the remote host's authorized_keys. The password is used only for this login and never stored. A key is created at ~/.ssh/id_ed25519 if the machine has none.")}</span>
          <span className="tied-host-password">
            <input type="password" autoComplete="off" maxLength={1024} aria-label={uiText("远程主机密码 · ", "Server password · ") + host.name}
              placeholder={uiText("远程主机密码", "Server password")} value={passwords[host.name] ?? ""}
              onChange={(event) => setPasswords({ ...passwords, [host.name]: event.target.value })}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                if (passwords[host.name] && !busy) void installKey(host.name, passwords[host.name]!);
              }} />
            <button type="button" className="compact" disabled={Boolean(busy) || !passwords[host.name]}
              onClick={() => void installKey(host.name, passwords[host.name]!)}>
              <KeyRound aria-hidden="true" />{uiText("配置免密登录", "Set up key login")}</button>
          </span>
          <span>{uiText("也可以在机器终端执行下面的命令，再点「重新检测」：", "Or run this in a terminal on the machine, then test again:")}</span>
          <span className="tied-host-command"><code>{copyIdCommand(host)}</code>
            <button type="button" className="icon-button" aria-label={uiText("复制命令", "Copy command")} title={copied === host.name ? uiText("已复制", "Copied") : uiText("复制命令", "Copy command")}
              onClick={() => void navigator.clipboard.writeText(copyIdCommand(host)).then(() => setCopied(host.name), () => {})}><Copy aria-hidden="true" /></button></span>
        </div>}
        {host.status === "changed" && <p className="tied-host-help">{uiText(
          "远程主机的主机密钥和这台机器记录的不一致，可能是重装了系统，也可能是连接被冒充。请先向管理员核实，再手动更新这台机器的 ~/.ssh/known_hosts。",
          "The remote host's key differs from the one recorded on this machine. Verify with its administrator before updating ~/.ssh/known_hosts manually.")}</p>}
        {(host.status === "unreachable" || host.status === "changed") && host.detail && <small className="tied-host-detail">{host.detail}</small>}
      </div>
    </article>)}

    {!hosts.length && !adding && <p className="tied-settings-note">{ready
      ? uiText("还没有远程主机。", "No remote hosts yet.")
      : uiText("等待 Tied 组所在的机器提供远程主机列表。", "Waiting for the Tied group’s machine.")}</p>}
    {busy && <p className="tied-settings-note" role="status">{busy}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </section>;
}
