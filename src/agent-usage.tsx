import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { androidClient, invoke, macTerminal } from "./native";
import { getUiLanguage, uiText } from "./ui-language";
import { agentAvailable, agentNames, type AgentAvailability } from "./agents";

export type QuotaWindow = { usedPercent: number; minutes: number | null; resetsAt: number | null };
export type QuotaGroup = { name: string; windows: QuotaWindow[] };
export type QuotaAgent = "claude" | "codex" | "antigravity";
export const quotaRefreshInterval = 300_000;
const manualRefreshInterval = 20_000;
const quotaAgents: QuotaAgent[] = ["claude", "codex", "antigravity"];
type AntigravityUsage = {
  state: "available" | "unavailable" | "missing";
  windows: QuotaWindow[];
  groups?: QuotaGroup[];
};
type Usage = {
  codex: {
    state: "available" | "unavailable" | "missing";
    windows: QuotaWindow[];
    credits?: { hasCredits: boolean; unlimited: boolean; balance: string | null };
    monthlyCreditLimit?: { used: number; limit: number; remainingPercent: number; resetsAt: number | null };
  };
  claude: {
    state: "available" | "noData"; inputTokens: number; outputTokens: number; cacheTokens: number; partial: boolean;
    quota?: { source: "cli" | "cache"; observedAt: number; windows: QuotaWindow[]; creditUsedPercent?: number } | null;
  };
  antigravity?: AntigravityUsage;
  antigravityInstalled: boolean;
};

type UsageEntry = {
  full?: Usage;
  fullAt: number;
  codex?: Usage["codex"];
  claude?: Usage["claude"]["quota"];
  antigravity?: AntigravityUsage;
  failed?: Set<QuotaAgent>;
  attempted: Partial<Record<QuotaAgent, number>>;
};
const cache = new Map<string, UsageEntry>();
const pending = new Map<string, Promise<void>>();

function usageKey(machineId: string, pairedMac: boolean) {
  return JSON.stringify([machineId, pairedMac]);
}

function usageEntry(key: string) {
  const cached = cache.get(key);
  if (cached) return cached;
  if (cache.size >= 64) {
    const oldest = [...cache.keys()].find((candidate) => !pending.has(candidate));
    if (oldest) cache.delete(oldest);
  }
  const entry: UsageEntry = { fullAt: 0, attempted: {} };
  cache.set(key, entry);
  return entry;
}

function requestUsage(machineId: string, pairedMac: boolean, agents: QuotaAgent[], refreshClaude: boolean, quotaOnly: boolean) {
  const key = usageKey(machineId, pairedMac);
  const entry = usageEntry(key);
  for (const agent of agents) {
    if (agent !== "claude" || refreshClaude) entry.attempted[agent] = Date.now();
  }
  const args = { refreshClaude, quotaAgents: agents, quotaOnly };
  const request = (pairedMac ? macTerminal<Usage>("machineAgentUsage", args)
    : invoke<Usage>("machine_agent_usage", { machineId, ...args }))
    .then((usage) => {
      if (!usage?.codex || !usage?.claude) throw new Error("Usage unavailable");
      for (const agent of agents) {
        const available = agent === "claude" ? !!usage.claude.quota : usage[agent]?.state === "available";
        if (available) entry.failed?.delete(agent);
        else (entry.failed ??= new Set()).add(agent);
      }
      if (agents.includes("codex") && (usage.codex.state === "available" || !entry.codex)) entry.codex = usage.codex;
      if (agents.includes("claude") && usage.claude.quota &&
          (!entry.claude || usage.claude.quota.observedAt >= entry.claude.observedAt)) entry.claude = usage.claude.quota;
      if (agents.includes("antigravity") && usage.antigravity &&
          (usage.antigravity.state === "available" || entry.antigravity?.state !== "available")) entry.antigravity = usage.antigravity;
      if (!quotaOnly) {
        entry.full = usage;
        entry.fullAt = Date.now();
      }
    }).catch((error) => {
      for (const agent of agents) (entry.failed ??= new Set()).add(agent);
      throw error;
    }).finally(() => { pending.delete(key); if (!androidClient) window.dispatchEvent(new Event("menu-usage")); });
  pending.set(key, request);
  return request;
}

function isDue(entry: UsageEntry, agent: QuotaAgent, force: boolean) {
  const lastAttempt = entry.attempted[agent];
  return lastAttempt === undefined || Date.now() - lastAttempt >= (force ? manualRefreshInterval : quotaRefreshInterval);
}

export function antigravityGroupLabel(name: string) {
  const key = name.trim().toLowerCase();
  if (key === "gemini models") return uiText("Gemini 模型", "Gemini Models");
  if (key === "claude and gpt models") return uiText("Claude 与 GPT 模型", "Claude and GPT models");
  return name;
}

export function quotaLabel(agent: QuotaAgent) {
  return androidClient && agent === "antigravity" ? "Antigravity · Gemini" : agentNames[agent];
}

function isGemini(group: { name: string }) {
  return /^gemini\b/i.test(group.name.trim());
}

function orderedGroups(usage?: AntigravityUsage) {
  const groups = usage?.groups ?? [];
  return androidClient ? [...groups].sort((a, b) => Number(isGemini(b)) - Number(isGemini(a))) : groups;
}

function activeWindow(windows: QuotaWindow[] | undefined, minutes: number) {
  return windows?.find((window) => window.minutes === minutes && (window.resetsAt === null || window.resetsAt * 1000 > Date.now()));
}

function antigravityGroupsFor(antigravity: AntigravityUsage | undefined, minutes: number) {
  return orderedGroups(antigravity).flatMap((group) => {
    const window = activeWindow(group.windows, minutes);
    return window ? [{ name: group.name, window }] : [];
  });
}

function quotaWindowFor(entry: UsageEntry | undefined, agent: QuotaAgent, minutes: number) {
  if (agent === "codex") return activeWindow(entry?.codex?.windows, minutes);
  if (agent === "claude") return activeWindow(entry?.claude?.windows, minutes);
  const all = antigravityGroupsFor(entry?.antigravity, minutes);
  // The server's combined window may reflect Claude/GPT, even when Gemini is missing.
  const groups = androidClient ? all.filter(isGemini) : all;
  if (groups.length) {
    return groups.reduce((tightest, current) => {
      const a = current.window;
      const b = tightest.window;
      if (a.usedPercent !== b.usedPercent) return a.usedPercent > b.usedPercent ? current : tightest;
      if ((a.resetsAt !== null) !== (b.resetsAt !== null)) return a.resetsAt !== null ? current : tightest;
      return (a.resetsAt ?? Infinity) < (b.resetsAt ?? Infinity) ? current : tightest;
    }).window;
  }
  return androidClient ? undefined : activeWindow(entry?.antigravity?.windows, minutes);
}

export function spaceQuota(machineId: string, pairedMac: boolean, agent: QuotaAgent) {
  const entry = cache.get(usageKey(machineId, pairedMac));
  const codex = agent === "codex" ? entry?.codex : undefined;
  const limit = codex?.monthlyCreditLimit;
  const credit = limit && limit.limit > 0 && Number.isFinite(limit.used) && limit.used >= 0 &&
    (limit.resetsAt == null || limit.resetsAt * 1000 > Date.now()) ? limit : undefined;
  const creditPercent = credit ? Math.min(100, 100 * credit.used / credit.limit)
    : agent === "claude" ? entry?.claude?.creditUsedPercent : undefined;
  return { failed: entry?.failed?.has(agent), credits: codex?.credits, creditPercent, fiveHour: quotaWindowFor(entry, agent, 300), weekly: quotaWindowFor(entry, agent, 10080), credit,
    groups: agent === "antigravity" ? antigravityGroupsFor(entry?.antigravity, 300) : [] };
}

export async function refreshSpaceQuota(machineId: string, pairedMac: boolean, agents: QuotaAgent[], force: boolean, canQuery: () => boolean) {
  const key = usageKey(machineId, pairedMac);
  while (pending.has(key)) await pending.get(key)?.catch(() => {});
  if (!canQuery()) return;
  const entry = usageEntry(key);
  const due = agents.filter((agent) => isDue(entry, agent, force));
  if (due.length) await requestUsage(machineId, pairedMac, due, due.includes("claude"), true);
}

export function AgentQuotaSummary({ machineId, pairedMac = false, availability }: {
  machineId: string; pairedMac?: boolean; availability?: AgentAvailability;
}) {
  const enabled = quotaAgents.filter((agent) => agentAvailable(agent, availability));
  const signature = enabled.join(",");
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    void refreshSpaceQuota(machineId, pairedMac, enabled, refresh > 0, () => active && navigator.onLine)
      .catch(() => { if (active) setFailed(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [machineId, pairedMac, signature, refresh]);
  if (!enabled.length) return null;

  const entry = cache.get(usageKey(machineId, pairedMac));
  const visible = enabled.filter((agent) => !(agent === "antigravity" && !availability && entry?.antigravity?.state === "missing"));
  if (!visible.length) return null;
  const locale = getUiLanguage() === "en" ? "en" : "zh-CN";
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const label = uiText("Agent 额度余量", "Agent limits remaining");
  function quota(agent: QuotaAgent, minutes: number) {
    const window = quotaWindowFor(entry, agent, minutes);
    if (!window) return <span>–</span>;
    const value = Math.max(0, Math.min(100, 100 - window.usedPercent));
    const reset = window.resetsAt ? new Date(window.resetsAt * 1000).toLocaleString(locale) : "";
    const groups = agent === "antigravity" ? antigravityGroupsFor(entry?.antigravity, minutes) : [];
    const hint = groups.length > 1
      ? groups.map((group) => {
          const rem = Math.max(0, Math.min(100, 100 - group.window.usedPercent));
          const groupReset = group.window.resetsAt ? ` (${uiText("重置", "Resets")} ${shortReset(group.window.resetsAt)})` : "";
          return `${antigravityGroupLabel(group.name)}: ${number.format(rem)}%${groupReset}`;
        }).join(" · ")
      : reset ? `${uiText("重置", "Resets")} ${reset}` : undefined;
    return <span className="fleet-quota-cell" title={hint}>
      <span>{number.format(value)}%</span><progress aria-label={agentNames[agent] + " " + quotaName(minutes)} max={100} value={value} />
      {window.resetsAt !== null && <small>{uiText("重置", "Resets")} {shortReset(window.resetsAt)}</small>}
    </span>;
  }
  return <section className="fleet-quota-summary">
    <header><strong>{label}</strong>
      <button type="button" className="icon-button" disabled={loading} onClick={() => setRefresh((value) => value + 1)}
        aria-label={uiText("刷新 Agent 用量", "Refresh agent usage")} title={uiText("刷新 Agent 用量", "Refresh agent usage")}>
        <RefreshCw className={loading ? "spinner" : undefined} aria-hidden="true" />
      </button>
    </header>
    <table aria-label={label}>
      <thead><tr><th scope="col">Agent</th><th scope="col">{uiText("5 小时", "5h")}</th><th scope="col">{uiText("每周", "Weekly")}</th><th scope="col">Credits</th></tr></thead>
      <tbody>{visible.map((agent) => <tr key={agent}><th scope="row">{quotaLabel(agent)}</th>
        <td>{quota(agent, 300)}</td><td>{quota(agent, 10_080)}</td>
        <td>{agent === "codex" ? <CodexCredits codex={entry?.codex} compact /> : "–"}</td></tr>)}</tbody>
    </table>
    {failed && <small role="status">{uiText("暂时无法刷新额度", "Could not refresh limits")}</small>}
  </section>;
}

async function fetchUsage(machineId: string, pairedMac: boolean, force: boolean): Promise<Usage> {
  const key = usageKey(machineId, pairedMac);
  while (pending.has(key)) await pending.get(key)?.catch(() => {});
  const entry = usageEntry(key);
  if (!entry.full || Date.now() - entry.fullAt >= (force ? manualRefreshInterval : 120_000)) {
    const due = quotaAgents.filter((agent) => agent === "claude" && !force
      ? !entry.claude : isDue(entry, agent, force));
    await requestUsage(machineId, pairedMac, due, force, false);
  }
  const full = entry.full!;
  return {
    ...full,
    codex: entry.codex ?? full.codex,
    claude: { ...full.claude, quota: entry.claude },
    antigravity: entry.antigravity ?? full.antigravity,
  };
}

export function shortReset(resetsAt: number) {
  const date = new Date(resetsAt * 1000);
  const locale = getUiLanguage() === "en" ? "en" : "zh-CN";
  const time = date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false });
  return date.getTime() - Date.now() < 86_400_000 ? time
    : `${date.toLocaleDateString(locale, { month: "numeric", day: "numeric" })} ${time}`;
}

function quotaName(minutes: number | null) {
  if (minutes === 300) return uiText("5 小时额度", "5-hour limit");
  if (minutes === 10_080) return uiText("每周额度", "Weekly limit");
  if (minutes === null) return uiText("额度", "Limit");
  if (minutes % 60 === 0) return uiText(`${minutes / 60} 小时额度`, `${minutes / 60}-hour limit`);
  return uiText(`${minutes} 分钟额度`, `${minutes}-minute limit`);
}

function CodexCredits({ codex, compact = false }: { codex?: Usage["codex"]; compact?: boolean }) {
  const credit = codex?.credits;
  const monthly = codex?.monthlyCreditLimit;
  const number = new Intl.NumberFormat(getUiLanguage() === "en" ? "en" : "zh-CN", { maximumFractionDigits: 2 });
  const balance = credit?.unlimited ? uiText("不限", "Unlimited") : credit?.hasCredits
    ? credit.balance === null ? uiText("可用", "Available") : number.format(Number(credit.balance)) : undefined;
  const balanceHint = credit?.hasCredits && !credit.unlimited && credit.balance === null
    ? uiText("账号有可用 Credits，Codex 未提供余额。", "Credits are available. Codex did not provide the balance.") : undefined;
  const monthLabel = uiText("月度 Credit 用量", "Monthly credit usage");
  if (!balance && !monthly) return compact ? <span>–</span> : null;
  const monthlyValue = monthly ? `${number.format(monthly.used)} / ${number.format(monthly.limit)}` : "";
  const reset = monthly?.resetsAt ? `${uiText("重置", "Resets")} ${shortReset(monthly.resetsAt)}` : undefined;
  return <div className={compact ? "fleet-quota-cell" : "quota-window"}>
    {balance && <span title={balanceHint}>{compact ? balance : `Credits · ${balance}`}</span>}
    {monthly && (compact ? <span title={[monthLabel, monthlyValue, reset].filter(Boolean).join(" · ")}>
      {uiText("月用量", "Monthly")} {monthlyValue}
    </span> : <>
      <div className="gpu-util-label"><span>{monthLabel}</span><strong>{monthlyValue}</strong></div>
      <progress max={100} value={monthly.remainingPercent} aria-label={monthLabel + " · " + uiText("剩余", "Remaining")} />
      {reset && <small>{reset}</small>}
    </>)}
  </div>;
}

export function AgentUsage({ machineId, pairedMac = false }: { machineId: string; pairedMac?: boolean }) {
  const [usage, setUsage] = useState<Usage>();
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let visible = true;
    setLoading(true);
    setFailed(false);
    void fetchUsage(machineId, pairedMac, refresh > 0)
      .then((result) => { if (visible) setUsage(result); })
      .catch(() => { if (visible) setFailed(true); })
      .finally(() => { if (visible) setLoading(false); });
    return () => { visible = false; };
  }, [machineId, pairedMac, refresh]);

  const locale = getUiLanguage() === "en" ? "en" : "zh-CN";
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const formatDate = (seconds: number) => new Date(seconds * 1000).toLocaleString(locale, {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
  const claudeQuota = usage?.claude.quota;
  const claudeWindows = claudeQuota?.windows.filter(({ resetsAt }) => resetsAt === null || resetsAt * 1000 > Date.now()) ?? [];
  const codexWindows = usage?.codex.windows.filter(({ resetsAt }) => resetsAt === null || resetsAt * 1000 > Date.now()) ?? [];
  const antigravityGroups = orderedGroups(usage?.antigravity)
    .map((group) => ({
      name: group.name,
      windows: group.windows.filter(({ resetsAt }) => resetsAt === null || resetsAt * 1000 > Date.now()),
    }))
    .filter((group) => group.windows.length > 0);
  const antigravityWindows = antigravityGroups.length === 0
    ? (usage?.antigravity?.windows.filter(({ resetsAt }) => resetsAt === null || resetsAt * 1000 > Date.now()) ?? [])
    : [];
  const showAntigravity = Boolean(usage?.antigravityInstalled || (usage?.antigravity && usage.antigravity.state !== "missing"));
  return <section className="agent-usage">
    <div className="detail-section-heading">
      <h3>{uiText("Agent 用量", "Agent usage")}</h3>
      <button type="button" className="icon-button" disabled={loading}
        aria-label={uiText("刷新 Agent 用量", "Refresh agent usage")}
        title={uiText("刷新 Agent 用量", "Refresh agent usage")}
        onClick={() => setRefresh((value) => value + 1)}><RefreshCw /></button>
    </div>
    {loading && !usage && <p className="file-origin" role="status">{uiText("正在读取 Agent 用量…", "Loading agent usage…")}</p>}
    {failed && <p className="file-origin" role="status">{usage
      ? uiText("刷新失败，显示上次读取的数据。", "Refresh failed. Showing the last reading.")
      : uiText("无法读取用量。请检查目标机器的 Python 3 和连接。", "Could not read usage. Check the connection and Python 3 on this machine.")}</p>}
    {usage && <div className="agent-usage-cards">
      <article className="gpu-card">
        <h4>Codex</h4>
        {codexWindows.map(({ usedPercent, minutes, resetsAt }) => {
          const remaining = Math.max(0, Math.min(100, 100 - usedPercent));
          return <div key={minutes} className="quota-window">
            <div className="gpu-util-label"><span>{quotaName(minutes)}</span><strong>{uiText("剩余", "Remaining")} {number.format(remaining)}%</strong></div>
            <progress max={100} value={remaining} aria-label={quotaName(minutes) + " · " + uiText("剩余", "Remaining")} />
            {resetsAt !== null && <small>{uiText("重置", "Resets")} · {formatDate(resetsAt)}</small>}
          </div>;
        })}
        {codexWindows.length === 0 && usage.codex.state !== "available" && <p className="file-origin">{usage.codex.state === "missing"
          ? uiText("找不到 Codex CLI。", "Codex CLI was not found.")
          : uiText("CLI 未返回账号额度。", "The CLI did not return account limits.")}</p>}
        <CodexCredits codex={usage.codex} />
        <small>{uiText("该机器上登录的 Codex 账号", "Codex account signed in on this machine")}</small>
      </article>
      <article className="gpu-card">
        <h4>Claude Code</h4>
        {claudeQuota && claudeWindows.length > 0 ? <>
          {claudeWindows.map(({ usedPercent, minutes, resetsAt }) => {
            const remaining = Math.max(0, Math.min(100, 100 - usedPercent));
            return <div key={minutes} className="quota-window">
              <div className="gpu-util-label"><span>{quotaName(minutes)}</span>
                <strong>{uiText("剩余", "Remaining")} {number.format(remaining)}%</strong></div>
              <progress max={100} value={remaining} aria-label={quotaName(minutes) + " · " + uiText("剩余", "Remaining")} />
              {resetsAt !== null && <small>{uiText("重置", "Resets")} · {formatDate(resetsAt)}</small>}
            </div>;
          })}
          <small className="file-origin">{claudeQuota.source === "cli" ? uiText("CLI 查询", "CLI reading") : uiText("CLI 缓存", "CLI cache")} · {formatDate(claudeQuota.observedAt)}</small>
        </> : <p className="file-origin">{uiText(
          "暂无订阅余量。可点刷新，或在 Claude Code 输入 /usage 后再刷新。",
          "Subscription limits unavailable. Refresh here or run /usage in Claude Code and refresh again.",
        )}</p>}
        <small>{uiText("过去 7 天 · 本机日志", "Last 7 days · Local logs")}</small>
        {usage.claude.state === "available" ? <>
          <p className="agent-token-total">{number.format(usage.claude.inputTokens + usage.claude.outputTokens + usage.claude.cacheTokens)} tokens</p>
          <dl className="gpu-metrics">
            <div><dt>{uiText("输入", "Input")}</dt><dd>{number.format(usage.claude.inputTokens)}</dd></div>
            <div><dt>{uiText("输出", "Output")}</dt><dd>{number.format(usage.claude.outputTokens)}</dd></div>
            <div><dt>{uiText("缓存", "Cache")}</dt><dd>{number.format(usage.claude.cacheTokens)}</dd></div>
          </dl>
        </> : <p className="file-origin">{uiText("没有找到近期用量记录。", "No recent usage records found.")}</p>}
        {usage.claude.partial && <small>{uiText("只统计了部分日志。", "Only part of the log history was scanned.")}</small>}
      </article>
      {showAntigravity && <article className="gpu-card">
        <h4>Antigravity</h4>
        {antigravityGroups.length > 0 ? antigravityGroups.map((group) => {
          const groupLabel = antigravityGroupLabel(group.name);
          return <div key={group.name} className="quota-group">
            {(androidClient || antigravityGroups.length > 1) && <small className="quota-group-title">{groupLabel}</small>}
            {group.windows.map(({ usedPercent, minutes, resetsAt }, index) => {
              const remaining = Math.max(0, Math.min(100, 100 - usedPercent));
              return <div key={`${minutes ?? "limit"}-${index}`} className="quota-window">
                <div className="gpu-util-label"><span>{quotaName(minutes)}</span><strong>{uiText("剩余", "Remaining")} {number.format(remaining)}%</strong></div>
                <progress max={100} value={remaining} aria-label={`${groupLabel} · ${quotaName(minutes)} · ${uiText("剩余", "Remaining")}`} />
                {resetsAt !== null && <small>{uiText("重置", "Resets")} · {formatDate(resetsAt)}</small>}
              </div>;
            })}
          </div>;
        }) : antigravityWindows.length > 0 ? antigravityWindows.map(({ usedPercent, minutes, resetsAt }, index) => {
          const remaining = Math.max(0, Math.min(100, 100 - usedPercent));
          return <div key={`${minutes ?? "limit"}-${index}`} className="quota-window">
            <div className="gpu-util-label"><span>{quotaName(minutes)}</span><strong>{uiText("剩余", "Remaining")} {number.format(remaining)}%</strong></div>
            <progress max={100} value={remaining} aria-label={quotaName(minutes) + " · " + uiText("剩余", "Remaining")} />
            {resetsAt !== null && <small>{uiText("重置", "Resets")} · {formatDate(resetsAt)}</small>}
          </div>;
        }) : <p className="file-origin">{usage.antigravity?.state === "missing"
          ? uiText("找不到 Antigravity CLI。", "Antigravity CLI was not found.")
          : uiText("CLI 未返回账号额度。", "The CLI did not return account limits.")}</p>}
        <small>{uiText("该机器上登录的 Antigravity 账号", "Antigravity account signed in on this machine")}</small>
      </article>}
    </div>}
  </section>;
}
