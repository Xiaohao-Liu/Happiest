import { useState } from "react";
import { spaceQuota } from "./agent-usage";
import { minimum, remaining } from "./space-quotas";
import type { OverviewMember } from "./overview-data";
import type { Controls } from "./coordination";
import { enqueue } from "./work-log";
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

export function Composer({ members, controls, text = "", target, fleet, fixed, onSent }: {
  members: OverviewMember[]; controls: Controls; text?: string; target?: string;
  fleet?: OverviewMember[]; fixed?: boolean; onSent?: () => void;
}) {
  const choices = rank(members, fleet);
  const [selected, select] = useState(target || choices[0]?.s.key || "");
  const [value, edit] = useState(text);
  const [notice, report] = useState("");
  const [busy, setBusy] = useState(false);
  const session = choices.find(c => c.s.key === selected)?.s;
  const instruction = value.trim();
  const disabled = !session || !value.trim() || busy;
  async function send(queue: boolean) {
    if (disabled) return;
    setBusy(true);
    try {
      if (queue) enqueue(selected, instruction, session.createdAt);
      else await controls.stage(selected, instruction);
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
    <div className="co-row">
      <button disabled={disabled} onClick={() => void send(false)}>{t("立即填入", "Fill now")}</button>
      <button disabled={disabled || value.length > 2400 || session?.createdAt == null} onClick={() => void send(true)}>{t("空闲后填入", "Queue until idle")}</button>
      <small>{notice || t("检查后按回车提交", "Review and press Enter")}</small>
    </div>
  </div>;
}
