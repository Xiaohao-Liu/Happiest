import type { ReactNode } from "react";
import { roundTag } from "./council-source";
import { CalendarClock, MessagesSquare, Repeat2, ShieldAlert } from "lucide-react";
import { uiText as t } from "./ui-language";
import { meetingRisks, type Meeting, type MeetingRow, type Operation, type Participation } from "./council-meetings";
import type { OrgModel } from "./rooms-data";

export type Selection = { id: string; roomId: string };
export type MeetingProps = { meeting: Meeting; model: OrgModel; disabled: boolean; act: (operation: Operation) => void };
export function stamp(seconds?: number) {
  return seconds
    ? new Date(seconds * 1000).toLocaleString(t("zh-CN", "en-GB"), {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      })
    : "—";
}
export const short = (id?: string) => id?.slice(0, 8) || "—";
export function RoundId({ id }: { id?: string }) {
  return id ? <code className="cm-round" title={id}>{roundTag(id)}</code> : null;
}
export function stateName(state: MeetingRow["state"]) {
  return {
    preview: t("待确认邀请", "Review invitation"),
    collecting: t("征集意见", "Collecting input"),
    decision: t("待决策", "Decision needed"),
    returned: t("已退回补充", "Returned"),
    accepted: t("已接受", "Accepted"),
    expired: t("已到期", "Expired"),
    rejected: t("已拒绝", "Rejected"),
    cancelled: t("已取消", "Cancelled"),
  }[state];
}
export function Scope({ model, project }: { model: OrgModel; project: Participation }) {
  const row = model.rows.find((r) => r.id === project.group);
  return (
    <small className="cm-scope" title={[project.group, project.machine, project.roomId].filter(Boolean).join(" · ")}>
      {[row?.spaceName, row?.machine || project.machine].filter(Boolean).join(" · ")} <RoundId id={project.roomId} />
    </small>
  );
}
export function Limits({ m }: { m: MeetingRow }) {
  return (
    <div className="cm-limits">
      {[
        [<CalendarClock />, t("回复截止", "Reply by"), stamp(m.deadline)],
        [
          <Repeat2 />,
          t("讨论轮次", "Rounds"),
          m.state === "preview" ? t("最多 " + m.rounds + " 轮", "Up to " + m.rounds) : m.round + " / " + m.rounds,
        ],
        [<MessagesSquare />, t("联系预算", "Contacts"), m.used + " / " + m.budget],
      ].map(([icon, label, value]) => (
        <div key={String(label)}>
          <small>
            {icon}
            {label}
          </small>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}
export function Body({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <>
      <div className="cm-body">{children}</div>
      {footer && <footer className="cm-foot">{footer}</footer>}
    </>
  );
}
export function RiskCheck({ meeting, checked, onChange }: { meeting: Meeting; checked: boolean; onChange: (on: boolean) => void }) {
  const { risks, text } = meetingRisks(meeting);
  if (!risks.length) return null;
  return (
    <div className="cm-note warn">
      <ShieldAlert />
      {t("包含可能敏感的路径、地址或凭据", "Possible sensitive paths, addresses or credentials")}
      <div>
        {[...new Set(risks.map((x) => text.slice(x.start, x.end)))].map((hit) => (
          <mark key={hit}>{hit}</mark>
        ))}
      </div>
      <label className="cm-check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        {t("已核对这些内容可以共享", "I reviewed and approved sharing these values")}
      </label>
    </div>
  );
}
