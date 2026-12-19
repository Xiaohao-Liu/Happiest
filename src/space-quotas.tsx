import { RefreshCw } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { antigravityGroupLabel, spaceQuota, quotaRefreshInterval, refreshSpaceQuota, type QuotaAgent } from "./agent-usage";
import { agentNames, agents, type Agent } from "./agents";
import { pollWhileVisible } from "./activity-state";
import { AgentLogo } from "./agent-logo";
import { getUiLanguage, uiText } from "./ui-language";
import { interfaceScale, layoutRect } from "./workbench-scale";

export type SpaceQuotaTarget = { machineId: string; name: string; pairedMac: boolean; online: boolean; agent: Agent };

function supported(agent: Agent): agent is QuotaAgent {
  return agent === "codex" || agent === "claude" || agent === "antigravity";
}

function remaining(used: number) {
  return Math.min(100, Math.max(0, 100 - used));
}

function QuotaRing({ radius, value }: { radius: number; value?: number }) {
  return <g transform="rotate(-90 12 12)" data-low={value !== undefined && value < 20 || undefined}>
    <circle className="quota-track" cx="12" cy="12" r={radius} />
    {value !== undefined && value > 0 && <circle className="quota-fill" cx="12" cy="12" r={radius}
      pathLength="100" strokeDasharray={`${value} 100`} />}
  </g>;
}

function minimum(values: (number | undefined)[]) {
  const known = values.filter((value): value is number => value !== undefined);
  return known.length ? Math.min(...known) : undefined;
}

function QuotaButton({ agent, entries, enabled, refreshing, refresh }: {
  agent: Agent; entries: SpaceQuotaTarget[]; enabled: boolean; refreshing: boolean; refresh: () => void;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const locale = getUiLanguage() === "en" ? "en" : "zh-CN";
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const date = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const lines = entries.map((entry) => {
    const { fiveHour, weekly, credit, creditPercent, groups } = spaceQuota(entry.machineId, entry.pairedMac, agent);
    return { ...entry, window: fiveHour, weekly, credit, creditPercent, groups, online: entry.online && navigator.onLine,
      remaining: fiveHour && remaining(fiveHour.usedPercent), weekRemaining: weekly && remaining(weekly.usedPercent) };
  });
  const lowest = minimum(lines.map(line => line.remaining));
  const week = minimum(lines.map(line => line.weekRemaining));
  const usage = lines.flatMap(({ creditPercent }) => creditPercent === undefined ? [] : [creditPercent]);
  const creditRemaining = usage.length ? remaining(Math.max(...usage)) : undefined;
  const title = agentNames[agent] + " · " + uiText("额度", "Limits");
  const fiveLabel = uiText("5 小时", "5-hour"), weekLabel = uiText("周额度", "Weekly");
  const percent = (value?: number) => value === undefined ? uiText("暂无数据", "No data")
    : uiText(`剩余 ${format.format(value)}%`, `${format.format(value)}% remaining`);
  const hint = [fiveLabel + " · " + percent(lowest), weekLabel + " · " + percent(week),
    creditRemaining === undefined ? null : "Credit · " + percent(creditRemaining)].filter(Boolean).join(" / ");

  return <>
    <button type="button" className="icon-button space-quota-button" data-agent={agent} popoverTarget={id} disabled={!enabled}
      title={title + " · " + hint} aria-label={title + " · " + hint} onClick={(event) => {
        const rect = layoutRect(event.currentTarget);
        const viewportWidth = window.innerWidth / interfaceScale();
        const width = Math.min(300, viewportWidth - 16);
        const popover = panel.current;
        if (!popover) return;
        popover.style.left = `${Math.max(8, Math.min(rect.left, viewportWidth - width - 8))}px`;
        popover.style.top = `${rect.bottom + 5}px`;
      }}>
      <span className="space-quota-dial">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <QuotaRing radius={10.5} value={lowest} />
          <QuotaRing radius={7.5} value={week} />
        </svg>
        <span className="space-quota-center" aria-hidden="true">
          <AgentLogo agent={agent} />
          <span className="space-quota-number">{lowest === undefined ? "–" : Math.round(lowest)}</span>
        </span>
      </span>
      {creditRemaining !== undefined && <span className="quota-credit-bar" aria-hidden="true"><i style={{ height: creditRemaining + "%" }} /></span>}
    </button>
    <div id={id} ref={panel} popover="auto" className="space-quota-popover" aria-label={title} role="region">
      <header><strong>{title}</strong>{supported(agent) && <button type="button" className="icon-button"
        disabled={refreshing || !enabled || !lines.some(({ online }) => online)}
        title={uiText("刷新额度", "Refresh limit")} aria-label={uiText("刷新额度", "Refresh limit")} onClick={refresh}>
        <RefreshCw className={refreshing ? "spinner" : undefined} aria-hidden="true" />
      </button>}</header>
      {!supported(agent) ? <p>{uiText("暂无可读取的五小时额度。", "No five-hour quota data is available.")}</p> : <ul>
        {lines.map((line) => <li key={line.machineId}>
          <span><strong>{line.name}</strong>{line.remaining !== undefined &&
            <strong data-low={line.remaining < 20}>{fiveLabel} · {percent(line.remaining)}</strong>}</span>
          {line.weekly && <small className="space-quota-group"><span>{weekLabel} · {percent(line.weekRemaining)}</span>
            {line.weekly.resetsAt != null && <span>{uiText("重置", "Resets")} {date.format(line.weekly.resetsAt * 1000)}</span>}</small>}
          {line.creditPercent !== undefined && <small className="space-quota-group">{"Credit · " + percent(remaining(line.creditPercent))}
            {line.credit && ` (${uiText("已用", "Used")} ${format.format(line.credit.used)} / ${format.format(line.credit.limit)})`}</small>}
          {line.groups.length > 1 ? <>
            {!line.online && <small>{uiText("离线 · 上次读取", "Offline · Last reading")}</small>}
            {line.groups.map((group) => {
              const groupRemaining = remaining(group.window.usedPercent);
              return <small key={group.name} className="space-quota-group">
                <span>{antigravityGroupLabel(group.name)} · <span data-low={groupRemaining < 20}>{uiText("剩余", "Remaining")} {format.format(groupRemaining)}%</span></span>
                {group.window.resetsAt != null && <span>{uiText("重置", "Resets")} {date.format(group.window.resetsAt * 1000)}</span>}
              </small>;
            })}
          </> : <small>{!line.online ? (line.window || line.weekly || line.creditPercent !== undefined ? uiText("离线 · 上次读取", "Offline · Last reading") : uiText("离线", "Offline"))
            : line.window || line.weekly || line.creditPercent !== undefined ? null : uiText("暂无额度数据", "Limit data unavailable")}
          {line.window?.resetsAt != null && ` ${uiText("重置", "Resets")} ${date.format(line.window.resetsAt * 1000)}`}</small>}
        </li>)}
      </ul>}
    </div>
  </>;
}

export function SpaceQuotas({ targets, enabled }: { targets: SpaceQuotaTarget[]; enabled: boolean }) {
  const signature = JSON.stringify(targets);
  const live = useRef({ targets, enabled });
  live.current = { targets, enabled };
  const [, renderReadings] = useState(0);
  const [refreshing, setRefreshing] = useState<Agent>();

  function canQuery(target: SpaceQuotaTarget) {
    return live.current.enabled && navigator.onLine && document.visibilityState === "visible" &&
      live.current.targets.some((entry) => entry.online && entry.agent === target.agent &&
        entry.machineId === target.machineId && entry.pairedMac === target.pairedMac);
  }

  async function refresh(targets: SpaceQuotaTarget[], force: boolean, current: () => boolean) {
    const machines = new Map<string, SpaceQuotaTarget[]>();
    for (const target of targets) {
      if (!supported(target.agent) || !canQuery(target)) continue;
      const group = machines.get(target.machineId) ?? [];
      group.push(target);
      machines.set(target.machineId, group);
    }
    for (const group of machines.values()) {
      if (!current()) break;
      const ready = group.filter(canQuery);
      if (!ready.length) continue;
      const { machineId, pairedMac } = ready[0];
      const quotaAgents = ready.map(({ agent }) => agent).filter(supported);
      await refreshSpaceQuota(machineId, pairedMac, quotaAgents, force, () => current() && ready.every(canQuery)).catch(() => {});
      if (current()) renderReadings((value) => value + 1);
    }
  }

  useEffect(() => {
    if (!enabled || !live.current.targets.length) return;
    let disposed = false;
    let running = false;
    function update() {
      if (disposed || running || document.hidden) return;
      running = true;
      renderReadings((value) => value + 1);
      void refresh(live.current.targets, false, () => !disposed).finally(() => {
        running = false;
      });
    }
    const stop = pollWhileVisible(update, quotaRefreshInterval);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      disposed = true;
      stop();
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, [signature, enabled]);

  if (!targets.length) return null;
  return <div className="space-quotas">{agents.map((agent) => {
    const entries = targets.filter((target) => target.agent === agent);
    return entries.length ? <QuotaButton key={agent} agent={agent} entries={entries} enabled={enabled}
      refreshing={refreshing === agent} refresh={() => {
        if (refreshing) return;
        setRefreshing(agent);
        void refresh(entries, true, () => live.current.enabled).finally(() => setRefreshing(undefined));
      }} /> : null;
  })}</div>;
}
