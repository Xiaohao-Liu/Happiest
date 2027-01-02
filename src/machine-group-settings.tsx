import { gatewayChain } from "./machine-groups";
import { Dialog } from "./dialog";
import { SelectField } from "./select-field";
import { ChevronRight, Plug, Terminal, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { invoke } from "./native";
import type { MachineStatus } from "./remote-details";
import { endpointId, machineAddress, machineName, type Endpoint, type Profile } from "./machines";
import { uiText as t } from "./ui-language";

function formatGiB(size: number) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(size) + " GiB";
}

type MachineGroupActions = {
  online: (machine: Profile) => boolean; active: (machine: Profile) => boolean;
  terminal: (machine: Profile) => void; connect: (machine: Profile) => void; remove: (machine: Profile) => void;
};

function MemberCard({ member, profiles, path, actions }: {
  member: Profile; profiles: Profile[]; path: Set<string>; actions: MachineGroupActions;
}) {
  const id = endpointId(member);
  const online = actions.online(member);
  const detailId = useId();
  const [expanded, setExpanded] = useState(false);
  const [hardware, setHardware] = useState<MachineStatus | "failed">();
  const request = useRef<Promise<MachineStatus> | undefined>(undefined);
  useEffect(() => {
    if (!online) {
      request.current = undefined;
      setHardware(undefined);
      return;
    }
    if (!expanded || hardware) return;
    let active = true;
    const pending = request.current ??= invoke<MachineStatus>("machine_status", { machineId: id });
    void pending.then((status) => {
      if (active) setHardware(status);
    }, () => {
      if (request.current === pending) request.current = undefined;
      if (active) setHardware("failed");
    });
    return () => { active = false; };
  }, [id, online, expanded, hardware]);
  const name = machineName(member);
  const state = actions.active(member) ? t("正在连接", "Connecting") : online ? t("在线", "Online") : t("未连接", "Disconnected");
  const children = profiles.filter((profile) => profile.gatewayId === id && !path.has(endpointId(profile)));
  return <li>
    <article className="machine-member-card">
      <button type="button" className="machine-member-toggle" aria-expanded={expanded} aria-controls={detailId}
        aria-label={t("硬件详情 · ", "Hardware details · ") + name} onClick={() => {
          if (!expanded && hardware === "failed") setHardware(undefined);
          setExpanded(!expanded);
        }}>
        <ChevronRight aria-hidden="true" />
        <span className="machine-member-info">
          <strong title={name}>{name}</strong>
          <small title={machineAddress(member) + " · " + state}>{machineAddress(member)} · {state}</small>
        </span>
      </button>
      <span className="settings-heading-actions">
        <button type="button" className="icon-button" title={t("打开临时终端", "Open temporary terminal")}
          aria-label={t("打开临时终端 · ", "Open temporary terminal · ") + name} onClick={() => actions.terminal(member)}><Terminal /></button>
        <button type="button" className="icon-button" title={t("管理连接", "Manage connection")}
          aria-label={t("管理连接 · ", "Manage connection · ") + name} onClick={() => actions.connect(member)}><Plug /></button>
        <button type="button" className="icon-button" title={t("移除机器", "Remove machine")}
          aria-label={t("移除机器 · ", "Remove machine · ") + name} onClick={() => actions.remove(member)}><Trash2 /></button>
      </span>
      <div id={detailId} className="machine-member-hardware" hidden={!expanded}>
        {expanded && (!online ? <p>{t("连接机器后可查看硬件详情。", "Connect to this machine to view hardware details.")}</p>
          : hardware && hardware !== "failed" ? <MemberHardware hardware={hardware} />
          : <p role="status">{hardware === "failed" ? t("硬件信息暂不可读", "Hardware information unavailable")
            : t("正在读取硬件信息…", "Loading hardware information…")}</p>)}
      </div>
    </article>
    {children.length > 0 && <ul className="machine-member-list">
      {children.map((child) => <MemberCard key={endpointId(child)} member={child} profiles={profiles}
        actions={actions} path={new Set([...path, endpointId(child)])} />)}
    </ul>}
  </li>;
}

function MemberHardware({ hardware }: { hardware: MachineStatus }) {
  const gpus = new Map<string, number>();
  for (const gpu of hardware.gpus) {
    const label = gpu.memoryTotal != null ? `${gpu.name} · ${formatGiB(gpu.memoryTotal / 1024)}` : gpu.name;
    gpus.set(label, (gpus.get(label) ?? 0) + 1);
  }
  const summary = [hardware.os, hardware.arch, hardware.cores != null && t(`${hardware.cores} 核`, `${hardware.cores} cores`),
    hardware.memoryTotal != null && t(`内存 ${formatGiB(hardware.memoryTotal / 1024 ** 3)}`, `${formatGiB(hardware.memoryTotal / 1024 ** 3)} RAM`)].filter(Boolean).join(" · ");
  return <>
    {gpus.size > 0 && <ul aria-label={t("GPU 型号与显存", "GPU models and memory")}>
      {[...gpus].map(([model, count]) => <li key={model}>{count > 1 && <strong>{count} × </strong>}{model}</li>)}
    </ul>}
    {summary && <p>{summary}</p>}
    {gpus.size === 0 && <p>{hardware.gpuNote ?? t("未检测到 GPU", "No GPUs detected")}</p>}
  </>;
}

export function MachineGroupSettings({ machine, profiles, fold, change, add, ...actions }: {
  machine: Profile; profiles: Profile[]; fold?: boolean; change: (profile: Profile) => void; add: (endpoint: Endpoint) => void;
} & MachineGroupActions) {
  const [name, setName] = useState(machine.machineGroup ?? "");
  if (machine.local || machine.syncMac) return null;
  const id = endpointId(machine), members = profiles.filter((p) => p.gatewayId === id);
  const group = <section className="settings-content">
    <div className="settings-heading">{!fold && <h3>{t("机器组", "Machine group")}</h3>}
      <button className="compact" type="button" onClick={() => add({ host: "", port: "22", username: machine.username, gatewayId: id })}>
        {t("添加组内机器", "Add group machine")}</button></div>
    <label className="settings-row"><span>{t("组名", "Group name")}</span>
      <input value={name} maxLength={60} placeholder={machineName(machine)} onChange={(e) => setName(e.target.value)}
        onBlur={() => { if (name.trim() !== (machine.machineGroup ?? "")) change({ ...machine, machineGroup: name.trim() || undefined, updatedAt: Date.now() }); }} /></label>
    <p className="settings-note">{t("组内机器经此机器转发 SSH，各自核对指纹和登录。", "Group machines use this gateway; each verifies its own SSH key and login.")}</p>
    {members.length > 0 && <ul className="machine-member-list">
      {members.map((member) => <MemberCard key={endpointId(member)} member={member} profiles={profiles}
        actions={actions} path={new Set([id, endpointId(member)])} />)}
    </ul>}
    {!members.length && <p className="settings-note">{t("尚未添加组内机器。", "No group machines yet.")}</p>}
  </section>;
  if (!fold) return group;
  return <details className="phone-machine-group">
    <summary>{t("机器组设置", "Machine group settings")}
      {members.length > 0 && <small>{members.length}</small>}<ChevronRight aria-hidden="true" />
    </summary>
    {group}
  </details>;
}

export function MachineGroupCreator({ profiles, create }: { profiles: Profile[]; create: (machine: Profile) => void }) {
  const [opened, setOpened] = useState(false), [gateway, setGateway] = useState(""), [label, setLabel] = useState("");
  const candidates = profiles.filter((p) => !p.local && !p.syncMac);
  const selected = candidates.find((p) => endpointId(p) === gateway);
  return <>
    <button className="compact" type="button" disabled={!candidates.length} onClick={() => { setOpened(true); setGateway(""); setLabel(""); }}>
      {t("新增机器组", "Add machine group")}</button>
    {opened && <Dialog title={t("新增机器组", "Add machine group")} busy={false} close={() => setOpened(false)}>
      <form onSubmit={(event) => { event.preventDefault(); if (selected && label.trim()) { create({ ...selected, machineGroup: label.trim(), updatedAt: Date.now() }); setOpened(false); } }}>
        <label>{t("组名", "Group name")}<input required autoFocus maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} /></label>
        <div className="form-field">{t("代理入口", "Gateway")}
          <SelectField label={t("代理入口", "Gateway")} value={gateway} onChange={setGateway}
            options={candidates.map((p) => ({ value: endpointId(p), label: machineName(p) }))} /></div>
        <p className="settings-note">{t("使用已注册机器作为代理，在它的详情中添加组内机器。", "Use a registered machine as gateway, then add members from its details.")}</p>
        <footer className="dialog-actions"><button type="button" onClick={() => setOpened(false)}>{t("取消", "Cancel")}</button>
          <button className="primary" disabled={!selected || !label.trim()}>{t("创建并打开详情", "Create and open details")}</button></footer>
      </form>
    </Dialog>}
  </>;
}

export function GatewayPicker({ endpoint, profiles, change }: { endpoint: Endpoint; profiles: Profile[]; change: (endpoint: Endpoint) => void }) {
  const options = profiles.filter((p) => {
    if (p.local || p.syncMac) return false;
    try { gatewayChain({ ...endpoint, gatewayId: endpointId(p) }, profiles); return true; } catch { return false; }
  });
  return <div className="form-field">{t("通过机器连接", "Connect through machine")}
    <SelectField label={t("代理机器", "Gateway machine")} value={endpoint.gatewayId ?? ""}
      onChange={(gatewayId) => change({ ...endpoint, gatewayId: gatewayId || undefined, proxyJump: undefined, sshAlias: undefined })}
      options={[{ value: "", label: t("直接连接", "Direct connection") }, ...options.map((p) => ({ value: endpointId(p), label: p.machineGroup || machineName(p) }))]} />
  </div>;
}
