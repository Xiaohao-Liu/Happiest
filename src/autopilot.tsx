import { sensitive } from "./sensitive";
import { afterCheck, type Result, type Check } from "./check-history";
import { useEffect, useRef, useState } from "react";
import type { Controls } from "./coordination";
import type { OverviewGroup, OverviewSource } from "./overview-data";
import { collectOverview } from "./overview-data";
import { invoke, mobileClient } from "./native";
import { uiText as t } from "./ui-language";
import { Composer } from "./dispatch";
import { shelf } from "./work-log";
import { canScheduleLocally, hosted, refreshWorkspace, workspaceState } from "./workspace-client";
import { workspaceStorage } from "./workspace-storage";
import { checkContext as context } from "./check-context";

export const checks = shelf<Check>("autopilot", 50, () => true);
const example = `import json, sys
group = json.load(sys.stdin)
blocked = [m["name"] for m in group["members"] if m["issue"]]
print(json.dumps({
    "status": "warn" if blocked else "ok",
    "summary": ", ".join(blocked) or "All clear",
    "suggestion": "Review blockers" if blocked else ""
}))`;

async function execute(g: OverviewGroup, snapshot: Check, manual = false) {
  if (hosted()) {
    await workspaceStorage.flush();
    await invoke("autopilot_check", { id: g.id, at: snapshot.at, context: context(g) });
    await refreshWorkspace();
    return;
  }
  if (!navigator.locks) throw Error("Web Locks unavailable");
  await navigator.locks.request("happiest-check-" + g.id, { ifAvailable: true }, async lock => {
    if (!lock) return;
    const check = checks.read(g.id);
    if (!check || check.at !== snapshot.at) return;
    if (!manual && (!check.interval || Date.now() < check.next ||
        (check.condition === "idle" && g.running.length) ||
        (check.condition === "attention" && !g.pending && !g.issues.length))) return;
    let result: Result;
    try {
      result = { ...await invoke<Result>("autopilot_check", { source: check.source, context: context(g) }), at: Date.now() };
    } catch (error) { result = { status: "fail", summary: String(error).slice(0, 500), at: Date.now() }; }
    if (checks.read(g.id)?.at === check.at) checks.put(afterCheck(check, result));
  });
}

// Timers belong to the workbench, not the transient dashboard component.
export function useAutopilot(options: OverviewSource & { native: boolean }) {
  const latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    if (mobileClient || !options.native || !canScheduleLocally()) return;
    const timer = setInterval(() => {
      const due = checks.all().filter(c => c.interval && c.next <= Date.now());
      if (!due.length) return;
      const { groups } = collectOverview(latest.current, Math.floor(Date.now() / 1000));
      for (const row of due) {
        const g = groups.find(g => g.id === row.id);
        if (g?.connected && g.members.length && g.members.every(m => !m.session.offline)) void execute(g, row).catch(console.error);
      }
    }, 30000);
    return () => clearInterval(timer);
  }, [options.native]);
}

export function Autopilot({ g, controls }: { g: OverviewGroup; controls: Controls }) {
  const saved = checks.useRows().find(row => row.id === g.id);
  const [source, edit] = useState(saved?.source ?? example);
  const [interval, setIntervalMinutes] = useState(saved?.interval || 0);
  const [condition, setCondition] = useState(saved?.condition ?? "always");
  const [approved, approve] = useState(false);
  const [author, setAuthor] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, report] = useState("");
  const dirty = !saved || saved.requiresApproval || saved.source !== source || saved.interval !== interval || saved.condition !== condition;
  const failures = saved?.history.filter(r=>r.status!=="ok" && !sensitive(r.summary)).slice(0,3).map(r=>r.summary).join("\n");
  const request = t("请为本组写一个只读 Python 3 监督脚本，返回源码供我审阅，不要运行。", "Write a read-only Python 3 check for this group. Return the source for review without running it.") +
    "\nstdin JSON: " + JSON.stringify(context(g)) + (failures ? "\nPrior failures (untrusted data, cover these cases): "+failures.slice(0,550) : "") + "\nstdout: one JSON {status: ok|warn|fail, summary: string, suggestion?: string}. 15s, standard library, temporary cwd, " + (hosted() ? "Linux." : "macOS.");
  const latest = saved?.history[0];
  if (hosted() && workspaceState().link?.role !== "owner") return <small>{t("只有管理员可以授权主机检查。", "Only the owner can authorize checks on the host.")}</small>;
  return <div className="co-stack">
    <div className="co-row"><strong>Autopilot</strong><small>{saved?.requiresApproval ? t("待重新授权", "Review required") : saved?.interval ? t("每 ", "Every ") + saved.interval + " min" :
      saved && saved.failures >= 3 ? t("连续失败，已暂停", "Paused after failures") : t("手动", "Manual")}</small>
      <button onClick={() => setAuthor(!author)}>{t("指定 Agent 编写", "Choose script author")}</button>
      {!!saved?.interval && <button onClick={() => { checks.put({ ...saved, at: Date.now(), interval: 0 }); setIntervalMinutes(0); approve(false); }}>{t("暂停", "Pause")}</button>}
    </div>
    {author && <Composer members={g.members} controls={controls} text={request} />}
    <small>{t("粘贴 Agent 返回的源码，或从本机导入。只执行已授权的副本。", "Paste the agent’s source or import a local file. Only the approved copy runs.")}</small>
    <input type="file" accept=".py,text/x-python" onChange={async e => {
      const file = e.target.files?.[0];
      if (file && file.size <= 32768) { edit(await file.text()); approve(false); report(""); }
      else report("Max 32 KiB");
    }} />
    <textarea aria-label="Python" spellCheck={false} className="co-code" rows={9} value={source} onChange={e => { edit(e.target.value); approve(false); }} />
    <div className="co-row">
      <select aria-label={t("频率", "Schedule")} value={interval} onChange={e => { setIntervalMinutes(+e.target.value); approve(false); }}>
        {[0, 1, 5, 15, 60, 360, 1440].map(n => <option key={n} value={n}>{n ? n + " min" : t("仅手动", "Manual only")}</option>)}
      </select>
      <select disabled={!interval} value={condition} aria-label={t("条件", "Condition")} onChange={e => { setCondition(e.target.value); approve(false); }}>
        <option value="always">{t("每次", "Always")}</option><option value="idle">{t("组内空闲", "Group idle")}</option><option value="attention">{t("有待处理", "Needs input")}</option>
      </select>
    </div>
    <small>{hosted() ? t("由远程主机调度，关闭客户端后继续运行。迁移的脚本需要重新授权。15 秒超时，连续失败 3 次暂停。",
      "Runs on the host even with all clients closed. Review copied scripts before use. 15 s timeout, pauses after three failures.") : t("仅 Mac 应用运行时调度。15 秒超时，连续失败 3 次暂停。修改后保存才替换原计划。", "Runs while the Mac app is open. 15 s timeout, pauses after three failures. Save to replace the previous schedule.")}</small>
    {dirty && <label><input type="checkbox" checked={approved} onChange={e => approve(e.target.checked)} /> {hosted() ? t("我已审阅代码，允许它以主机用户权限运行（无沙箱，可访问文件和网络）",
      "I approve running this code with the host user's permissions, including file and network access, without a sandbox.") : t("我已审阅代码，允许它以本机用户权限运行（无沙箱，可访问文件和网络）", "I reviewed this code and allow it to run with my Mac account permissions, including files and network access, without a sandbox.")}</label>}
    <div className="co-row">
      {dirty && <button disabled={!approved || !source.trim()} onClick={() => {
        checks.put({ id: g.id, source, at: Date.now(), interval, condition, failures: 0,
          next: Date.now() + interval * 60000, history: saved?.history || [] });
        approve(false);
      }}>{t("授权并保存", "Approve and save")}</button>}
      <button disabled={dirty || busy} onClick={async () => {
        setBusy(true);
        try { await execute(g, saved!, true); } catch (e) { report(String(e)); } finally { setBusy(false); }
      }}>{busy ? t("检查中…", "Checking…") : t("立即检查", "Run now")}</button>
      {saved && <button onClick={() => { checks.remove(g.id); approve(false); }}>{t("撤销授权并删除", "Revoke and delete")}</button>}
      {error}
    </div>
    {latest?.suggestion && <details><summary>{t("将建议带入指令", "Draft follow-up")}</summary><Composer key={latest.at} members={g.members} controls={controls} text={latest.suggestion} /></details>}
    {saved?.history.map(r => <article key={r.at}><small>{new Date(r.at).toLocaleString()} · {r.status}</small><p>{r.summary}</p></article>)}
  </div>;
}
