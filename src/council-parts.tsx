import type { ReactNode } from "react";
import { uiText as t } from "./ui-language";
import type { Meeting, MeetingRow, Operation } from "./council-meetings";

export type MeetingProps = { meeting: Meeting; disabled: boolean; act: (operation: Operation) => void };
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
export function Body({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  return (
    <>
      <div className="cm-body">{children}</div>
      {footer && <footer className="cm-foot">{footer}</footer>}
    </>
  );
}
