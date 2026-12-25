import { useExperience } from "./recall";
import { useState } from "react";
import { spaceQuota } from "./agent-usage";
import { minimum, remaining } from "./space-quotas";
import type { OverviewMember } from "./overview-data";
import type { Controls } from "./coordination";
import { deliveries, enqueue, reviews, corrections, type ReviewItem } from "./work-log";
import { uiText as t } from "./ui-language";

export function rank(members: OverviewMember[], fleet = members) {
  return members.filter(m => !m.session.offline && !m.session.exited).map(m => {
    const s = m.session;
    const load = fleet.filter(a => a.running && a.session.machineId === s.machineId).length;
    const quota = s.machineId && (s.agent === "codex" || s.agent === "claude" || s.agent === "antigravity") ?
      spaceQuota(s.machineId, !!s.paired, s.agent) : undefined;
    const left = !quota || quota.failed ? undefined : minimum([quota.fiveHour?.usedPercent, quota.weekly?.usedPercent, quota.creditPercent]
      .map(v => v === undefined ? undefined : remaining(v)));
    const score = (left === 0 ? -500 : left ?? 30) + (m.running || m.issue ? -160 : s.activity === "idle" ? 60 : 0) - 8 * load;
    return { s, score, label: [m.role || s.title, s.agent, s.machine,
      m.issue || (m.running ? t("运行中", "Busy") : s.activity === "idle" ? t("空闲", "Idle") : t("状态未知", "Unknown")),
      left == null ? t("额度未知", "No quota data") : Math.round(left) + "%", t("负载 ", "Load ") + load].join(" · ") };
  }).sort((a,b) => b.score - a.score);
}

export function Composer({ members, controls, text = "", target, fleet, fixed, onSent, memoryGroup, memoryQuery }: {
  members: OverviewMember[]; controls: Controls; text?: string; target?: string;
  memoryGroup?: string; memoryQuery?: string; fleet?: OverviewMember[]; fixed?: boolean; onSent?: () => void;
}) {
  const choices = rank(members, fleet);
  const [selected, select] = useState(target || choices[0]?.s.key || "");
  const [value, edit] = useState(text);
  const [notice, report] = useState("");
  const [busy, setBusy] = useState(false);
  const session = choices.find(c => c.s.key === selected)?.s;
  const memory = useExperience({ enabled: !!memoryGroup, group:memoryGroup, agent:session?.id,
    query:memoryQuery || session?.title || "", budget:Math.min(1550,2398-value.trim().length) });
  const instruction = [value.trim(),memory.text].filter(Boolean).join("\n\n");
  const disabled = !session || !value.trim() || busy;
  async function send(queue: boolean) {
    if (disabled) return;
    setBusy(true);
    try {
      if (queue) enqueue(selected, instruction, session.createdAt);
      else await controls.stage(selected, instruction);
      memory.record(session.agent+" · "+session.id);
      edit("");
      report(queue ? t("已排队，填入后仍需按回车。", "Queued. Press Enter after filling.") : t("已填入", "Filled"));
      onSent?.();
    } catch (e) { report(String(e)); }
    finally { setBusy(false); }
  }
  return <div className="co-stack">
    <select disabled={fixed || busy} aria-label={t("接收会话", "Destination")} value={selected} onChange={e => select(e.target.value)}>
      {!session && <option value={selected}>{t("目标不可用", "Unavailable")}</option>}
      {choices.map(({ s, label }, i) => <option key={s.key} value={s.key}>{!i && !fixed ? t("推荐 · ", "Suggested · ") : ""}{label}</option>)}
    </select>
    <textarea rows={3} aria-label={t("指令草稿", "Instruction draft")} value={value} onChange={e => edit(e.target.value)} placeholder={t("写下指令，或回复 Agent…", "Give instructions or reply…")} />
    {memory.panel}
    <div className="co-row">
      <button disabled={disabled} onClick={() => void send(false)}>{t("立即填入", "Fill now")}</button>
      <button disabled={disabled || value.length > 2400 || session?.createdAt == null} onClick={() => void send(true)}>{t("空闲后填入", "Queue until idle")}</button>
      <small>{notice || t("检查后按回车提交", "Review and press Enter")}</small>
    </div>
  </div>;
}

type Props = { members: OverviewMember[]; controls: Controls; open: (key: string) => void };
export function Outbox({ members, controls, open }: Props) {
  const rows = deliveries.useRows();
  const names = { queued: t("等空闲", "Queued"), uncertain: t("待核实", "Uncertain"), filled: t("已填入 · 待核实", "Filled · verify"),
    confirmed: t("已确认", "Confirmed") };
  const [retry, setRetry] = useState("");
  return <section className="co">
    <h3>{t("按可用性、余量和负载推荐", "Suggested by availability, quota and load")}</h3>
    <Composer {...{ members, controls }} />
    <h3>{t("本机投递记录", "Local deliveries")}</h3>
    {!rows.length && <small>{t("暂无记录", "No deliveries yet")}</small>}
    {rows.map(r => {
      const m = members.find(m => m.session.key === r.key);
      return <article key={r.id}>
        <div className="co-row"><strong>{names[r.state]}</strong><small>{r.source} · {new Date(r.at).toLocaleString()}</small>
          {m && <button onClick={() => open(r.key)}>{m.session.title} ↗</button>}</div>
        <p>{r.text}</p>
        {r.error && <small>{r.error}</small>}
        <div className="co-row">
          {r.state !== "confirmed" && r.state !== "queued" && <>
            <button onClick={() => deliveries.put({ ...r, state: "confirmed" })}>{t("我已核实", "Mark verified")}</button>
            {m && r.source !== "Todos" && r.source !== "Tied" && <button onClick={() => setRetry(retry === r.id ? "" : r.id)}>{t("检查后重试", "Review and retry")}</button>}
          </>}
          <button onClick={() => deliveries.remove(r.id)}>{r.state === "queued" ? t("取消排队", "Cancel") : t("移除记录", "Remove")}</button>
        </div>
        {retry === r.id && <Composer members={members} controls={controls} fixed target={r.key} text={r.text} onSent={() => deliveries.remove(r.id)} />}
      </article>;
    })}
  </section>;
}

export function Acceptance({ members, controls, open }: Props) {
  const batches = reviews.useRows();
  const [retry, setRetry] = useState("");
  return <section className="co">
    <h3>{t("设计逐条验收", "Design acceptance")} <small>Web · Dia · Overleaf</small></h3>
    {!batches.length && <p>{t("设计批注填入终端后会出现在这里。", "Design notes appear here after filling the terminal.")}</p>}
    {batches.map(batch => {
      const m = members.find(m => m.session.key === batch.key);
      const count = batch.items.filter(i => i.result === "accept").length;
      const update = (index: number, patch: Partial<ReviewItem>) => {
        const latest = reviews.read(batch.id);
        if (latest) reviews.put({ ...latest, items: latest.items.map((row, i) => i === index ? { ...row, ...patch } : row) });
        setRetry("");
      };
      const correction = corrections(batch);
      return <details key={batch.id} open={count < batch.items.length}>
        <summary>{batch.source} · {batch.page} · {count}/{batch.items.length}</summary>
        <div className="co-row"><small>{new Date(batch.at).toLocaleString()}</small>
          {m && <button onClick={() => open(batch.key)}>{m.session.title} ↗</button>}</div>
        {batch.items.map((item, i) => <article key={i}>
          <small>#{i+1} · {item.label}</small><p>{item.note}</p>
          <div className="co-row">
            <button aria-pressed={item.result === "accept"} onClick={() => update(i, { result: item.result === "accept" ? undefined : "accept" })}>{t("通过", "Accept")}</button>
            <button aria-pressed={item.result === "return"} onClick={() => update(i, { result: item.result === "return" ? undefined : "return" })}>{t("返工", "Rework")}</button>
          </div>
          {item.result === "return" && <input value={item.reason ?? ""} placeholder={t("说明哪里需要调整", "What needs changing?")} onChange={e => update(i, { reason: e.target.value })} />}
        </article>)}
        {count === batch.items.length && <button onClick={() => reviews.remove(batch.id)}>{t("移除已验收记录", "Remove completed review")}</button>}
        {correction && <button onClick={() => setRetry(retry === batch.id ? "" : batch.id)}>{t("只重发返工项", "Resend only returned notes")}</button>}
        {retry === batch.id && <Composer members={members} controls={controls} fixed target={batch.key} text={correction}
          onSent={() => { reviews.put({ ...batch, items: batch.items.map(i => i.result === "return" ? { ...i, result: undefined } : i) }); setRetry(""); }} />}
      </details>;
    })}
  </section>;
}
