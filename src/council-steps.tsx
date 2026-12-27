import { Check } from "lucide-react";
import { meetingProgress, type Meeting } from "./council-meetings";
import { uiText as t } from "./ui-language";

type Page = "discussion" | "decision" | "actions" | "plan";
export function CouncilSteps({ meeting, page, disabled, change }: {
  meeting?: Meeting; page: Page; disabled: boolean; change: (page: Page) => void;
}) {
  const {step,submitted,total,delivered,actions} = meetingProgress(meeting);
  const stage = page === "plan" ? 5 : step;
  const active = step === 1 ? 1 : {discussion:2,decision:3,actions:4,plan:5}[page];
  const labels = [t("邀请","Invite"),t("收集意见","Input"),t("决策卡","Decision"),t("行动回执","Receipts"),"Todos"];
  const counts = ["", total ? submitted+"/"+total : "", meeting?.version ? "V"+meeting.version : "",
    actions ? delivered+"/"+actions : "", meeting?.todos?.length || ""];
  const enabled: Array<Page | false | undefined> = [
    false, step > 1 && !meeting?.readOnly && "discussion", !!meeting?.card && "decision",
    step === 4 && !meeting?.readOnly && "actions", step === 4 && !!meeting?.todos.length && !meeting.readOnly && "plan",
  ];
  return <nav className="cm-steps" aria-label={t("会议进度","Meeting progress")}>
    {labels.map((label,i) => {
      const num = i+1, target = enabled[i];
      const attrs = {"data-step":num, "data-done":num < stage || undefined, "aria-current":num === stage ? "step" as const : undefined};
      const content = <><i>{num < stage ? <Check aria-hidden="true" /> : num}</i><span>{label}</span>
        {!!counts[i] && <small>{counts[i]}</small>}</>;
      return target && page !== "plan" ?
        <button key={i} {...attrs} type="button" onClick={()=>change(target)} disabled={disabled} aria-pressed={num===active}>{content}</button>
        : <span key={i} {...attrs}>{content}</span>;
    })}
  </nav>;
}
