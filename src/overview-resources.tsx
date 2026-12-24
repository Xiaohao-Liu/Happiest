import { ArrowUpRight, ChevronDown, ChevronRight, Gauge, RefreshCw, Server } from "lucide-react";
import { useLayoutEffect, useState, type RefObject } from "react";
import { AgentLogo } from "./agent-logo";
import { agentAvailable, agentNames, agents, type Agent } from "./agents";
import { antigravityGroupLabel, quotaLabel, shortReset, spaceQuota } from "./agent-usage";
import { androidClient } from "./native";
import { machineStateLabels } from "./machine-state";
import type { FleetMachine } from "./remote-details";
import { minimum, remaining, useQuotaReadings, type SpaceQuotaTarget } from "./space-quotas";
import { uiText as t } from "./ui-language";

export type Resources = {
  machines: FleetMachine[]; pairedReady: boolean; fleet: () => void; details: (id: string) => void;
};
export type RefreshLimits = RefObject<(() => Promise<void>) | null>;

function percent(value?: number) {
  return value === undefined ? "—" : Math.round(value * 10) / 10 + "%";
}

function reading(target: SpaceQuotaTarget) {
  const quota = spaceQuota(target.machineId, target.pairedMac, target.agent);
  const windows = [quota.fiveHour, quota.weekly, quota.credit];
  const amounts = [quota.fiveHour?.usedPercent, quota.weekly?.usedPercent, quota.creditPercent]
    .map(value => value !== undefined && Number.isFinite(value) ? remaining(value) : undefined);
  return { target, quota, windows, amounts };
}

function Limit({ value }: { value?: number }) {
  return <span className="or-value" data-low={value !== undefined && value < 20}>
    {percent(value)}<i>{value !== undefined && <b style={{ width: value + "%" }} />}</i>
  </span>;
}

function QuotaRows({ agent, entries, inspect }: {
  agent: Agent; entries: SpaceQuotaTarget[]; inspect: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const rows = entries.map(reading);
  const labels = [t("5 小时", "5h"), t("每周", "Week"), "Credit"];
  const name = agent === "claude" ? "Claude" : androidClient && agent === "antigravity" ? "Gemini" : agentNames[agent];
  const values = labels.map((_, index) => minimum(rows.map(row => row.amounts[index])));
  const hint = labels.map((label, i) => label + " " + percent(values[i])).join(" · ");
  return <div className="or-agent" data-agent={agent}>
    <button className="or-row" aria-expanded={expanded} aria-label={quotaLabel(agent) + " · " + hint}
      onClick={() => setExpanded(!expanded)}>
      <span><AgentLogo agent={agent} tooltip={false} />{name}{expanded ? <ChevronDown /> : <ChevronRight />}</span>
      {values.map((value, i) => <Limit key={i} value={value} />)}
    </button>
    {expanded && <div className="or-readings">
      {rows.map(({ target, quota, amounts, windows }) =>
        <button key={target.machineId} onClick={() => inspect(target.machineId)}>
          <strong>{target.name}<ArrowUpRight /></strong>
          {quota.failed && <small>{t("未能刷新", "Refresh failed")}</small>}
          {amounts.every(v => v === undefined) && <small>{t("暂无额度数据", "No limits available")}</small>}
          {amounts.map((value, i) => value !== undefined && <span key={i}>
            <span>{labels[i]}</span><b data-low={value < 20}>{percent(value)}</b>
            {windows[i]?.resetsAt != null && <small>{t("重置 ", "Resets ")}{shortReset(windows[i].resetsAt)}</small>}
          </span>)}
          {quota.credits?.unlimited ? <small>{t("Credit 不限", "Unlimited credits")}</small> :
            quota.credits?.balance != null && <small>{t("Credit 余额 ", "Credit balance ")}{quota.credits.balance}</small>}
          {quota.groups.length > 1 && quota.groups.map(({ name, window }) =>
            <small key={name}>{antigravityGroupLabel(name)} · {percent(remaining(window.usedPercent))}</small>)}
        </button>)}
    </div>}
  </div>;
}

export function OverviewResources({ resources, active, desktop, refreshRef }: {
  resources: Resources; active: boolean; desktop: boolean; refreshRef: RefreshLimits;
}) {
  const { machines, pairedReady, fleet, details } = resources;
  const [all, setAll] = useState(false);
  const ordered = [...machines].sort((a, b) => Number(b.state === "online") - Number(a.state === "online")
    || b.waiting - a.waiting || b.active - a.active);
  const online = machines.filter(m => m.state === "online");
  const targets = online.flatMap(m => m.pairedMac && !pairedReady ? [] :
    agents.filter(agent => agentAvailable(agent, m.agents)).map(agent => ({
      machineId: m.id, name: m.name, pairedMac: !!m.pairedMac, online: true, agent,
    })));
  const { manual, refreshing } = useQuotaReadings({ targets, desktop, enabled: active });
  useLayoutEffect(() => {
    refreshRef.current = () => manual();
    return () => { refreshRef.current = null; };
  });
  const failed = targets.some(target => spaceQuota(target.machineId, target.pairedMac, target.agent).failed);
  const refreshLabel = t("刷新 Agent 余量", "Refresh agent limits");
  const viewAll = t("打开机器概览", "Open machine overview");
  return <div className="ov-resources">
    <section>
      <div className="or-heading"><Gauge /><h3>{t("Agent 余量", "Agent limits")}</h3>
        <button className="icon-button" disabled={!!refreshing || !targets.length} aria-label={refreshLabel}
          title={refreshLabel} onClick={() => void manual()}><RefreshCw className={refreshing ? "spinner" : ""} /></button>
      </div>
      {targets.length ? <>
        <div className="or-row or-labels">
          <span>{online.length > 1 ? t("在线最低值", "Lowest online") : "Agent"}</span>
          <span>{t("5 小时", "5h")}</span><span>{t("每周", "Week")}</span><span>Credit</span>
        </div>
        {agents.map(agent => {
          const entries = targets.filter(t => t.agent === agent);
          return !!entries.length && <QuotaRows key={agent} agent={agent} entries={entries} inspect={details} />;
        })}
        {failed && <p role="status">{t("部分余量未刷新，可能显示上次读数。", "Some limits may be out of date.")}</p>}
      </> : <p>{t("暂无可读取余量的在线 Agent。", "No connected agents with readable limits.")}</p>}
    </section>
    <section>
      <div className="or-heading"><Server /><h3>{t("机器概览", "Machines")}</h3>
        <small>{online.length} / {machines.length} {t("在线", "online")}</small>
        {!!machines.length && <button className="icon-button" aria-label={viewAll} title={viewAll} onClick={fleet}><ArrowUpRight /></button>}
      </div>
      {!machines.length && <p>{t("还没有连接机器。", "No machines connected yet.")}</p>}
      {ordered.slice(0, all ? undefined : 3).map(machine => {
        const live = machine.state === "online";
        return <button className="or-machine" key={machine.id} data-state={machine.state} onClick={() => details(machine.id)}
          title={machine.address + " · " + machineStateLabels[machine.state]}>
          <i /><strong>{machine.name}</strong>
          {live ? <>
            {!!machine.waiting && <small className="or-wait">{t(machine.waiting + " 待确认", machine.waiting + " waiting")}</small>}
            <small>{t(machine.active + " 运行", machine.active + " running")} · {t(machine.sessions + " 会话", machine.sessions + " total")}</small>
          </> : <small>{machineStateLabels[machine.state]}</small>}
          <ChevronRight />
        </button>;
      })}
      {ordered.length > 3 && <button className="text-button" onClick={() => setAll(!all)}>
        {all ? t("收起", "Show less") : t("显示全部 ", "Show all ") + ordered.length}</button>}
    </section>
  </div>;
}
