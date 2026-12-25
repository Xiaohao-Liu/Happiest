import { reviews } from "./work-log";
import { uiText as t } from "./ui-language";

export type ReviewRef = { batch: string; index: number };
export function NoteAcceptance({ reference, note }: { reference: ReviewRef; note: string }) {
  const batch = reviews.useRows().find(row => row.id === reference.batch);
  const item = batch?.items[reference.index];
  if (!batch || !item || item.note !== note) return null;
  return <select aria-label={t("逐条验收", "Review annotation")} value={item.result || ""}
    title={t("在工作概览的设计验收中重发返工项", "Resend returned notes from Overview → Acceptance")}
    onChange={e => {
      const latest = reviews.read(batch.id);
      const result = e.target.value === "accept" ? "accept" : e.target.value === "return" ? "return" : undefined;
      if (latest) reviews.put({ ...latest, items: latest.items.map((row,i) => i === reference.index ? { ...row, result } : row) });
    }}>
    <option value="">{t("待验收", "Pending")}</option>
    <option value="accept">{t("通过", "Accept")}</option>
    <option value="return">{t("返工", "Rework")}</option>
  </select>;
}
