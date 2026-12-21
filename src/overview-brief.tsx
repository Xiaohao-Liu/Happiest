import { invoke } from "@tauri-apps/api/core";
import { CalendarPlus, ChevronDown, LoaderCircle, RefreshCw, Sparkles } from "lucide-react";
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useActivity } from "./activity-state";
import { briefRows, type OverviewGroup } from "./overview-data";
import { getUiLanguage, uiText as t } from "./ui-language";

type Provider = "codex" | "claude";
type Result = { summary: string; next: string };
type Report = { signature: string; at: number; result?: Result; error?: string };
export type Digest = { provider: Provider; autoScope?: string; busy?: boolean; report?: Report };
type Props = {
  projects: OverviewGroup[]; scope: string; active: boolean; desktop: boolean; searching: boolean;
  digest: Digest; change: Dispatch<SetStateAction<Digest>>; plan?: (title: string, text: string) => void;
};

const names = { codex: "GPT-6.2 Sol", claude: "Claude Haiku 5.5" };
const interval = 300_000;

export function BriefPanel({ projects, scope, active, desktop, searching, digest, change, plan }: Props) {
  const foreground = useActivity() === "foreground";
  const rows = briefRows(projects);
  const english = getUiLanguage() === "en";
  const { provider, report } = digest;
  const auto = digest.autoScope === scope;
  const signature = JSON.stringify([provider, english, scope, rows]);
  const current = report?.signature === signature ? report : undefined;
  const result = current?.result;
  const busy = digest.busy;
  const [expanded, setExpanded] = useState(false);
  const lock = useRef(false);
  const generate = async () => {
    if (!active || !desktop || busy || lock.current || !rows.length) return;
    lock.current = true;
    change(prev => ({ ...prev, busy: true }));
    const response: Report = { signature, at: Date.now() };
    try {
      response.result = await invoke<Result>("overview_brief", { provider, projects: rows, english });
    } catch (e) {
      response.error = typeof e === "string" ? e : (e as { message?: string })?.message || t("无法生成简报", "Brief unavailable");
    } finally {
      lock.current = false;
      change(prev => prev.provider === provider ? { ...prev, busy: false, report: response } : prev);
    }
  };
  const generateRef = useRef(generate);
  generateRef.current = generate;
  useEffect(() => {
    if (!active || !desktop || !foreground || !auto || busy || searching || !rows.length || current) return;
    const delay = Math.max(1800, (report?.at ?? 0) + interval - Date.now());
    const timer = window.setTimeout(() => void generateRef.current(), delay);
    return () => clearTimeout(timer);
  }, [active, desktop, foreground, auto, busy, searching, signature, report, rows.length]);

  if (!projects.length) return null;
  const running = projects.filter(p => p.running.length).length;
  const pending = projects.filter(p => p.issues.length || p.pending);
  const missing = projects.filter(p => !p.board || p.board.monitor.lastError).length;
  const local = t(`${projects.length} 个项目中有 ${running} 个在运行。`, `${running} of ${projects.length} projects running. `)
    + (pending.length ? pending.slice(0, 2).map(p => p.name).join(t("、", ", ")) +
      t((pending.length > 2 ? "等 " + pending.length + " 个项目" : "") + "需要你处理。", (pending.length > 2 ? " and others" : "") + " need your input. ") : "")
    + (missing ? t(missing + " 个项目缺少最新监控数据。", missing + " without current monitor data.") : "");
  const title = result ? names[provider] : t("项目简报", "Project brief");
  return <div className="ov-brief">
    <div className="ov-brief-line">
      <Sparkles /><strong>{title}</strong>
      {result && <time>{new Date(current!.at).toTimeString().slice(0, 5)}</time>}
      {desktop && <button className="ov-brief-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {busy ? <LoaderCircle className="spinner" /> : auto && !searching ? t("自动整理", "Auto") : t("AI 整理", "AI brief")}<ChevronDown />
      </button>}
    </div>
    <p>{result?.summary || local}</p>
    {result && rows.length < projects.length && <small>{t("仅汇总有监控数据的前 ", "Includes the first ") + rows.length + t(" 个项目", " monitored projects")}</small>}
    {result?.next && <p className="ov-next"><b>{t("建议", "Next")}</b> {result.next}
      {plan && <button title={t("带入 Todos 草稿", "Add to Todos draft")} onClick={() => plan(t("项目简报", "Project brief"), result.next)}><CalendarPlus /></button>}</p>}
    {current?.error && <p role="alert">{current.error} {t("已显示本地数据。", "Showing local data.")}</p>}
    {expanded && desktop && <div className="ov-ai-controls">
      <p>{t("将当前范围内的项目名、监控摘要、待决策问题和统计发给所选模型。", "Share scoped project names, monitor summaries, decisions and counts with this model.")}
        {t("涵盖 " + rows.length + " / " + projects.length + " 个项目，最多 24 个。", rows.length + " of " + projects.length + " projects, up to 24.")}</p>
      <div>
        <select aria-label={t("简报模型", "Brief model")} disabled={busy} value={provider}
          onChange={e => change({ provider: e.target.value as Provider })}>
          <option value="codex">{names.codex}</option><option value="claude">{names.claude}</option>
        </select>
        <label><input type="checkbox" checked={auto && !searching} disabled={busy || searching} onChange={e => change({ ...digest, autoScope: e.target.checked ? scope : undefined })} />
          {t("当前范围有变化时整理 · 5 分钟", "Auto for scope · 5 min")}</label>
        <button className="compact ov-generate" disabled={busy || !rows.length} onClick={() => void generate()}>
          <RefreshCw />{t("立即整理", "Generate")}</button>
      </div>
      {!rows.length && <p>{t("需要至少一个正常更新的项目监控。", "A working project monitor is required.")}</p>}
    </div>}
  </div>;
}

export type Refresh = () => Promise<{ machines: number; projects: number }>;

export function RefreshButton({ refresh }: { refresh: Refresh }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [failed, setFailed] = useState(false);
  const label = t("刷新看板", "Refresh dashboard");
  useEffect(() => {
    if (!status || failed) return;
    const timeout = window.setTimeout(() => setStatus(""), 4500);
    return () => clearTimeout(timeout);
  }, [status, failed]);
  async function run() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const { machines, projects } = await refresh();
      setFailed(!!(machines || projects));
      setStatus(machines || projects ? t(machines + " 台机器、" + projects + " 个项目未刷新",
        machines + " machines, " + projects + " projects unavailable") : new Date().toTimeString().slice(0, 8));
    } catch {
      setStatus(t("刷新失败", "Refresh failed"));
      setFailed(true);
    } finally { setBusy(false); }
  }
  return <button className="ov-refresh" title={label + (status ? " · " + status : "")} disabled={busy} aria-label={label}
    data-failed={failed} onClick={() => void run()}>
    <span aria-live="polite">{busy ? t("刷新中", "Refreshing") : failed ? status : t("自动刷新", "Live") + (status ? " · " + status : "")}</span>
    <RefreshCw className={busy ? "spinner" : ""} />
  </button>;
}
