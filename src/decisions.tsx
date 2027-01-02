import { useLayoutEffect, useState } from "react";
import { BridgeRisk, RelayFiles } from "./tied-external";
import { Composer } from "./dispatch";
import { decisionKey, fingerprint, snooze, type Controls } from "./coordination";
import type { OverviewGroup, OverviewMember, OverviewSource } from "./overview-data";
import type { TiedMessage } from "./tied-exchange";
import { shelf } from "./work-log";
import { uiText as t } from "./ui-language";

const marks = shelf<{ id: string; at: number; until: number }>("marks", 200);
/** `count` is how many items an entry stands for (a room's held-back decision cards); 1 when absent. */
export type Decision = { key: string; label: string; name: string; text: string; click: () => void; count?: number;
  member?: OverviewMember; project?: OverviewGroup; token: string; groupId?: string; inline?: import("react").ReactNode };
export function useDecisionMarks() { return marks.useRows(); }
export function decisionTokens(project: OverviewGroup, source: OverviewSource) {
  const ids = source.queue.filter(q => !q.staged && q.group.id === project.id).map(q => q.id).sort();
  return fingerprint(JSON.stringify(ids));
}
export { decisionKey };
export function markOf(item: Decision, source: OverviewSource, local: ReturnType<typeof useDecisionMarks>) {
  return (item.groupId && source.inboxes[item.groupId]?.coordination?.marks[item.token]) ||
    local.find(row => row.id === item.token)?.until || 0;
}
function Approval({ project, message, controls }: { project: OverviewGroup; message: TiedMessage; controls: Controls }) {
  const [text, set] = useState(message.text);
  const [files, select] = useState<string[]>([]);
  // Keep auto-fill from picking up the original while the user edits a draft.
  const reviewing = controls.reviewing;
  useLayoutEffect(() => {
    reviewing.add(message.id);
    window.dispatchEvent(new Event("happiest-review-change"));
    return () => {
      reviewing.delete(message.id);
      window.dispatchEvent(new Event("happiest-review-change"));
    };
  }, [reviewing, message.id]);
  const name = (id: string) => project.members.find(m => m.session.id === id)?.role || id;
  return <article>
    <small>{name(message.sender)} → {name(message.target)}</small>
    <textarea disabled={controls.busy} value={text} rows={3} aria-label={t("审批内容", "Review message")} maxLength={message.bridge ? 1200 : undefined} onChange={e => { set(e.target.value); select([]); }} />
    {message.bridge && <BridgeRisk text={text} editing={true} />}
    {message.bridge?.relayKey && <RelayFiles text={text} selected={files} change={select} busy={controls.busy} />}
    <div className="co-row">
      <button disabled={controls.busy} onClick={() => void controls.resolve(project.group, message, "reject")}>{t("拒绝", "Reject")}</button>
      <button disabled={controls.busy || !text.trim() || message.bridge?.blocked} onClick={() => void controls.resolve(project.group, message, "approve", text === message.text ? undefined : text, files)}>
        {t("批准并填入终端", "Approve and fill terminal")}</button>
    </div>
  </article>;
}

export function DecisionActions({ item, until, controls, now, restore }: {
  item: Decision; until: number; controls: Controls; now: number; restore?: boolean;
}) {
  const [expanded, expand] = useState(false);
  const [error, report] = useState("");
  const { project, member, token } = item;
  const group = project?.group ?? member?.group;
  const set = async (value: number) => {
    try {
      if (group) await controls.save(group, { kind: "mark", key: token, until: value });
      else marks.put({ id: token, at: Date.now(), until: value });
    } catch (e) { report(String(e)); }
  };
  return <div className="co">
    {restore ? <div className="co-row"><span>{item.name} · {item.text}</span>
      <button onClick={() => void set(0)}>{t("恢复", "Restore")}</button>
      {until > 0 && <small>{new Date(until*1000).toLocaleString()}</small>}</div> :
    <div className="co-row">
      <button aria-expanded={expanded} onClick={() => {
        expand(!expanded);
        if (!expanded && until !== -1) void set(-1);
      }}>{expanded ? t("收起", "Close") : project ? t("审批", "Review") : t("回复", "Reply")}</button>
      <select value="" aria-label={t("稍后提醒", "Snooze")} onChange={e => void set(snooze(e.target.value, now))}>
        <option value="" disabled>{t("稍后提醒", "Snooze")}</option>
        <option value="hour">{t("一小时后", "In an hour")}</option><option value="evening">{t("晚上 7 点", "7 PM")}</option>
        <option value="tomorrow">{t("明早 9 点", "Tomorrow 9 AM")}</option>
      </select>
      <button disabled={controls.busy} onClick={() => void set(-2)}>{t("归档", "Archive")}</button>
      {until === -1 && <small>{t("已读", "Read")}</small>}
    </div>}
    {expanded && member && (member.session.approval || member.state === "approval" ?
      <button onClick={item.click}>{t("打开原始审批界面", "Review in original context")}</button> :
      <Composer members={[member]} controls={controls} fixed target={member.session.key} />)}
    {expanded && project && <>
      {controls.requests(project.group).filter(m => !m.receipt).map(m => <Approval key={m.id} project={project} message={m} controls={controls} />)}
      <button onClick={item.click}>{t("查看全部请求与成员操作", "All requests and membership actions")}</button>
    </>}
    {error && <small role="alert">{error}</small>}
  </div>;
}
