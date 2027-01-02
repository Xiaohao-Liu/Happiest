import { useLayoutEffect, useRef, useState } from "react";
import { hosted, workspaceState } from "./workspace-client";
import { Bell, BellOff, ChevronRight, Ellipsis, Info, LayoutGrid, LoaderCircle, Plus, RefreshCw, Server, Terminal as TerminalIcon } from "lucide-react";
import { PhoneSettingsSheet } from "./phone-settings-sheet";
import { mobileClient } from "./native";
import { SwitchRow } from "./setting-controls";
import { MachineGroupCreator } from "./machine-group-settings";
import { machineStateLabels } from "./machine-state";
import { endpointId, machineAddress, machineName, type Profile } from "./machines";
import type { NearbyMac } from "./nearby-macs";
import { uiText } from "./ui-language";

export function MachineSettings({ topLevelMachines, nearbyCandidates, connectedId, macOffline, machineStates, installing,
  busy, canOpenTerminal, connectionOptions, agentCompletions, openFleet, createGroup, selectMachine, add, pair, inspect, terminal }: {
  topLevelMachines: Profile[]; nearbyCandidates: NearbyMac[]; connectedId?: string | null; macOffline: boolean;
  machineStates: ReadonlyMap<string, keyof typeof machineStateLabels>; installing: { has(id: string): boolean };
  busy: boolean; canOpenTerminal: boolean;
  connectionOptions: { autoConnect(id: string): boolean; toggleAutoConnect(id: string): void };
  agentCompletions: { isMuted(id: string): boolean; toggleMute(id: string): void };
  openFleet(): void; createGroup(machine: Profile): void; selectMachine(machine: Profile): void;
  add(): void; pair(host: string): void; inspect(machine: Profile): void; terminal(): void;
}) {
  const owner = !hosted() || workspaceState().link?.role === "owner";
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = list.current;
    if (!node) return;
    const measure = () => {
      if (node.scrollHeight > node.clientHeight) node.tabIndex = 0;
      else node.removeAttribute("tabindex");
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [topLevelMachines.length, nearbyCandidates.length]);
  return (
    <div className="settings-content">
    <section className="machine-settings" aria-labelledby="machines-title">
      <div className="settings-heading">
        <h3 id="machines-title">{uiText("机器", "Machines")}</h3>
        <span className="settings-heading-actions">
          <button type="button" className="icon-button" aria-label={uiText("机器概览", "Machine overview")} title={uiText("机器概览", "Machine overview")}
            disabled={topLevelMachines.length === 0} onClick={openFleet}><LayoutGrid aria-hidden="true" /></button>
          {owner && <><MachineGroupCreator profiles={topLevelMachines} create={createGroup} />
          <button type="button" className="compact" disabled={busy} onClick={add}>
            <Plus aria-hidden="true" />{uiText("新增机器", "Add machine")}
          </button></>}
        </span>
      </div>
      {topLevelMachines.length === 0 && nearbyCandidates.length === 0 && <p className="nav-empty">{uiText("还没有添加机器", "No machines added")}</p>}
      <div className="machine-scroll" role="region" aria-label={uiText("机器列表", "Machine list")} ref={list}>
      {topLevelMachines.map((machine) => {
        const id = endpointId(machine);
        const isConnected = id === connectedId;
        const syncOffline = machine.syncMac && macOffline;
        const state = machineStates.get(id) ?? "offline";
        const canReconnect = owner && !machine.veryHappy && !machine.local && !machine.syncMac;
        return (
          <div className="machine-item" key={id}>
            {!mobileClient && canReconnect && <button type="button" className="icon-button machine-mute" aria-pressed={connectionOptions.autoConnect(id)}
              aria-label={uiText("启动时自动重连", "Reconnect on startup")} title={uiText("启动时自动重连", "Reconnect on startup")}
              onClick={() => connectionOptions.toggleAutoConnect(id)}><RefreshCw /></button>}
            {!mobileClient && <button type="button" className="icon-button machine-mute" aria-pressed={agentCompletions.isMuted(id)}
              aria-label={uiText("机器通知静音", "Mute machine notifications")} title={uiText("机器通知静音", "Mute machine notifications")}
              onClick={() => agentCompletions.toggleMute(id)}>{agentCompletions.isMuted(id) ? <BellOff /> : <Bell />}</button>}
            <button className="nav-row machine-row" aria-current={isConnected}
              disabled={busy} onClick={() => selectMachine(machine)} title={machineName(machine) + " · " + machineAddress(machine)}>
              <span className="nav-icon"><Server aria-hidden="true" /></span>
              <span className="nav-text">
                <strong>{machine.machineGroup ? machine.machineGroup + " · " : ""}{machineName(machine)}{machine.tailscale && <span className="tailscale-badge">Tailscale</span>}</strong>
                <small>{state === "tailscaleOffline" ? machineStateLabels.tailscaleOffline : installing.has(id) ? uiText("正在安装 CLI…", "Installing CLI…") : syncOffline ? uiText("同步离线", "Sync offline") : machine.syncMac ? uiText("已配对的 Mac · ", "Paired Mac · ") + machine.host : machine.local || machine.name ? machineAddress(machine) :
                  machine.username + (machine.port !== "22" ? " · " + machine.port : "")}</small>
              </span>
            {installing.has(id) ? <span className="machine-installing" title={uiText("正在安装 CLI", "Installing CLI")} aria-label={uiText("正在安装 CLI", "Installing CLI")}>
              <LoaderCircle className="spinner" aria-hidden="true" />
            </span> : state !== "offline" ? <span className="status-dot machine-status-dot"
              data-state={state} role="img" title={machineStateLabels[state]} aria-label={machineStateLabels[state]} /> : <ChevronRight className="row-arrow" aria-hidden="true" />}
            </button>
            <button className="icon-button machine-options details-button" aria-label={machineName(machine) + uiText(" 的机器详情", " · Machine details")} title={uiText("机器详情", "Machine details")}
              disabled={busy} onClick={event => { event.currentTarget.focus({ preventScroll: true }); inspect(machine); }}><Info /></button>
            {mobileClient && <PhoneMachineOptions machine={machine} muted={agentCompletions.isMuted(id)} mute={() => agentCompletions.toggleMute(id)}
              reconnect={canReconnect ? connectionOptions.autoConnect(id) : undefined} toggleReconnect={() => connectionOptions.toggleAutoConnect(id)} />}
          </div>
        );
      })}
      {nearbyCandidates.map((mac) => <button type="button" className="nav-row machine-row" key={mac.host}
          disabled={busy} onClick={() => pair(mac.host)}>
          <span className="nav-icon"><Server aria-hidden="true" /></span>
          <span className="nav-text"><strong>{mac.name}</strong><small>{uiText("附近的 Mac · ", "Nearby Mac · ")}{mac.host}</small></span>
          <Plus className="row-arrow" aria-hidden="true" />
        </button>)}
      </div>
      {canOpenTerminal && <div className="settings-actions">
        <button type="button" className="compact" aria-label={uiText("打开临时终端", "Open temporary terminal")}
          disabled={busy} onClick={terminal}>
          <TerminalIcon aria-hidden="true" />{uiText("临时终端", "Temporary terminal")}
        </button>
      </div>}
    </section>
    </div>
  );
}

function PhoneMachineOptions({ machine, muted, mute, reconnect, toggleReconnect }: {
  machine: Profile; muted: boolean; mute: () => void; reconnect?: boolean; toggleReconnect: () => void;
}) {
  const [open, setOpen] = useState(false);
  const name = machineName(machine);
  return <>
    <button type="button" className="icon-button machine-more" aria-haspopup="dialog"
      aria-label={name + uiText(" · 更多设置", " · More settings")} onClick={event => {
        event.currentTarget.focus({ preventScroll: true });
        setOpen(true);
      }}><Ellipsis aria-hidden="true" /></button>
    {open && <PhoneSettingsSheet name="phone-machine-options" title={name} close={() => setOpen(false)}>
      <p>{machineAddress(machine)}</p>
      {reconnect !== undefined && <SwitchRow label={uiText("启动时自动重连", "Reconnect on startup")} checked={reconnect} change={toggleReconnect} />}
      <SwitchRow label={uiText("机器通知静音", "Mute machine notifications")} checked={muted} change={mute} />
    </PhoneSettingsSheet>}
  </>;
}
