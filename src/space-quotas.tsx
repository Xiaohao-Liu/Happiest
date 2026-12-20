import { RefreshCw } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { antigravityGroupLabel, spaceQuota, quotaRefreshInterval, refreshSpaceQuota, type QuotaAgent } from "./agent-usage";
import { agentNames, agents, type Agent } from "./agents";
import { getActivity, pollWhileVisible } from "./activity-state";
import { machineName, type Profile } from "./machines";
import { AgentLogo } from "./agent-logo";
import { getUiLanguage, uiText } from "./ui-language";
import { interfaceScale, layoutRect } from "./workbench-scale";

type SpaceQuotaTarget = { machineId: string; name: string; pairedMac: boolean; online: boolean; agent: Agent };

export function spaceQuotaTargets(sessions: { machineId: string; machine: Profile; agent: Agent }[],
  isOnline: (machineId: string, pairedMac: boolean) => boolean) {
  const targets = new Map<string, SpaceQuotaTarget>();
  for (const { machineId, machine, agent } of sessions) {
    const key = JSON.stringify([machineId, agent]);
    if (targets.has(key)) continue;
    const pairedMac = Boolean(machine.syncMac);
    targets.set(key, { machineId, name: machineName(machine), pairedMac, online: isOnline(machineId, pairedMac), agent });
  }
  return [...targets.values()];
}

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

function QuotaBar({ value }: { value?: number }) {
  return <span className="quota-bar" data-unknown={value === undefined || undefined}>
    <i style={{ width: (value ?? 0) + "%" }} />
  </span>;
}

function minimum(values: (number | undefined)[]) {
  const known = values.filter((value): value is number => value !== undefined);
  return known.length ? Math.min(...known) : undefined;
}

function positionPanel(button: HTMLButtonElement, panel: HTMLDivElement) {
  const rect = layoutRect(button);
  const scale = interfaceScale();
  const viewportWidth = window.innerWidth / scale;
  const width = Math.min(300, viewportWidth - 16);
  const height = window.innerHeight / scale;
  const above = rect.top > height / 2;
  panel.style.left = `${Math.max(8, Math.min(rect.left, viewportWidth - width - 8))}px`;
  panel.style.top = above ? "auto" : `${rect.bottom + 5}px`;
  panel.style.bottom = above ? `${height - rect.top + 5}px` : "auto";
  panel.style.maxHeight = `min(53dvh, 340px, ${(above ? rect.top : height - rect.bottom) - 13}px)`;
}

// A click pins a hover preview. Touch and keyboard activation keep the native toggle.
function useQuotaPanel(hover: boolean) {
  const panel = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const cancel = () => window.clearTimeout(timer.current);
  const closePreview = () => {
    cancel();
    const popup = panel.current;
    if (popup?.hasAttribute("data-preview") && popup.matches(":popover-open")) popup.hidePopover();
  };
  useEffect(() => {
    if (!hover) return;
    window.addEventListener("blur", closePreview);
    return () => {
      window.removeEventListener("blur", closePreview);
      closePreview();
    };
  }, [hover]);
  function enter(event: PointerEvent<HTMLButtonElement>) {
    const button = event.currentTarget;
    cancel();
    if (!hover || event.pointerType !== "mouse" || button.disabled) return;
    timer.current = window.setTimeout(() => {
      const popup = panel.current;
      if (!popup || button.disabled || !button.matches(":hover") || popup.matches(":popover-open") ||
          document.querySelector("dialog:modal, :popover-open:not(.space-quota-popover[data-preview])")) return;
      positionPanel(button, popup);
      popup.dataset.preview = "";
      popup.showPopover();
    }, 140);
  }
  function leave() {
    cancel();
    if (panel.current?.hasAttribute("data-preview")) timer.current = window.setTimeout(closePreview, 180);
  }
  function click(event: MouseEvent<HTMLButtonElement>) {
    cancel();
    const popup = panel.current;
    if (!popup) return;
    if (popup.hasAttribute("data-preview") && popup.matches(":popover-open")) event.preventDefault();
    delete popup.dataset.preview;
    positionPanel(event.currentTarget, popup);
  }
  return { panel, enter, leave, click, cancel };
}

function QuotaButton({ agent, entries, enabled, compact, refreshing, refresh }: {
  compact: boolean;
  agent: Agent; entries: SpaceQuotaTarget[]; enabled: boolean; refreshing: boolean; refresh: () => void;
}) {
  const id = useId();
  const popup = useQuotaPanel(compact && enabled);
  const locale = getUiLanguage() === "en" ? "en" : "zh-CN";
  const format = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }), [locale]);
  const date = useMemo(() => new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }), [locale]);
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
      title={compact ? undefined : title + " · " + hint} aria-label={title + " · " + hint}
      onPointerEnter={popup.enter} onPointerLeave={popup.leave} onClick={popup.click}>
      {compact ? <span className="quota-bars" aria-hidden="true">
        <QuotaBar value={lowest} />
        {week !== undefined && <QuotaBar value={week} />}
      </span> : <>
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
      </>}
    </button>
    <div id={id} ref={popup.panel} popover="auto" className="space-quota-popover" aria-label={title} role="region"
      onPointerEnter={popup.cancel} onPointerLeave={popup.leave}>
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

export function SpaceQuotas({ targets, enabled, compact, onRead }: { onRead?: () => void; targets: SpaceQuotaTarget[]; enabled: boolean; compact: boolean }) {
  const signature = JSON.stringify(targets);
  const live = useRef({ targets, enabled });
  live.current = { targets, enabled };
  const [reading, renderReadings] = useState(0);
  useEffect(() => { if (reading) onRead?.(); }, [reading]);
  const [refreshing, setRefreshing] = useState<Agent>();

  function canQuery(target: SpaceQuotaTarget) {
    return live.current.enabled && navigator.onLine && document.visibilityState === "visible" && (!compact || getActivity() === "foreground") &&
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
      if (disposed || running || document.hidden || (compact && getActivity() !== "foreground")) return;
      running = true;
      renderReadings((value) => value + 1);
      void refresh(live.current.targets, false, () => !disposed).finally(() => {
        running = false;
      });
    }
    // Schedule the five-minute period from the first read, after quick switches settle.
    let stop: (() => void) | undefined;
    function start() {
      stop = pollWhileVisible(update, quotaRefreshInterval);
      window.addEventListener("online", update);
      window.addEventListener("offline", update);
    }
    const initial = compact ? window.setTimeout(start, 250) : undefined;
    if (!compact) start();
    return () => {
      disposed = true;
      window.clearTimeout(initial);
      stop?.();
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, [signature, enabled, compact]);

  if (!targets.length) return null;
  return <div className="space-quotas" role="group" aria-label={uiText("空间额度", "Space limits")}>{agents.map((agent) => {
    const entries = targets.filter((target) => target.agent === agent);
    return entries.length ? <QuotaButton key={agent} agent={agent} entries={entries} enabled={enabled} compact={compact}
      refreshing={refreshing === agent} refresh={() => {
        if (refreshing) return;
        setRefreshing(agent);
        void refresh(entries, true, () => live.current.enabled).finally(() => setRefreshing(undefined));
      }} /> : null;
  })}</div>;
}
