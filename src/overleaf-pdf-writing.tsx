import { ArrowRight, BookOpen, Link2, PenLine, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { overleaf } from "./overleaf-controller";
import type { PdfAnchor, PdfNote } from "./overleaf-pdf-notes";
import { wordChanges } from "./overleaf-word-diff";
import { paperTask, paperTasks } from "./overleaf-writing";
import { getUiLanguage, uiText as t } from "./ui-language";

export function taskName(note: PdfNote) {
  return note.task ? paperTask(note.task, getUiLanguage() === "zh").label :
    note.review ? t("评阅", "Review") : note.mode === "text" ? t("内容", "Text") : t("排版", "Layout");
}

export function WritingTools({ draft, update }: { draft: PdfNote; update: (patch: Partial<PdfNote>) => void }) {
  const zh = getUiLanguage() === "zh";
  const choices = paperTasks[draft.mode][draft.review ? "review" : "edit"];
  const purpose = (review: boolean) => {
    if (review !== Boolean(draft.review)) update({ review, task: undefined });
  };
  return <>
    <div className="paper-purpose" role="group" aria-label={t("期望的结果", "Expected response")}>
      <button type="button" aria-pressed={!draft.review} onClick={() => purpose(false)}>
        <PenLine />{t("提交修改建议", "Propose edits")}</button>
      <button type="button" aria-pressed={Boolean(draft.review)} onClick={() => purpose(true)}>
        <BookOpen />{t("仅评阅", "Review only")}</button>
    </div>
    <div className="paper-tasks" role="group" aria-label={t("写作任务", "Writing tasks")}>
      {choices.map(task => {
        const action = paperTask(task, zh);
        return <button type="button" key={task} data-task={task} title={action.instruction}
          aria-pressed={draft.task === task} onClick={() => update({ task: draft.task === task ? undefined : task })}>
          {action.label}
        </button>;
      })}
    </div>
    {draft.task && <p className="paper-instruction">{paperTask(draft.task, zh).instruction}</p>}
  </>;
}

export function Evidence({ draft, valid, pick, update, jump }: {
  draft: PdfNote; valid?: string; pick: () => void; update: (patch: Partial<PdfNote>) => void; jump: (target: PdfAnchor) => void;
}) {
  const excerpts = draft.evidence ?? [];
  return <div className="paper-evidence">
    {excerpts.map(item => <div key={item.id}>
      <button type="button" className="paper-excerpt" title={item.quote} disabled={item.revision !== valid}
        onClick={() => jump(item)}>
        <small>{item.revision !== valid ? t("旧版 · ", "Old · ") : ""}{t("第 " + item.page + " 页", "p. " + item.page)}</small>
        <span>{item.quote}</span>
      </button>
      <button type="button" className="icon-button" aria-label={t("移除对照文字", "Remove passage")}
        onClick={() => update({ evidence: excerpts.filter(other => item !== other) })}><X /></button>
    </div>)}
    {excerpts.length < 3 && <button type="button" className="text-button paper-add-evidence" onClick={pick}>
      <Link2 />{t("添加对照文字", "Link passage")}{excerpts.length ? " · " + excerpts.length + "/3" : ""}
    </button>}
  </div>;
}

// Only fetch the selected answer. It is always rendered as inert text.
export function PaperReply({ session, grantId, ticket, followUp }: {
  session: string; grantId: string; ticket: string; followUp?: (answer: string) => void;
}) {
  const [answer, setAnswer] = useState<string>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    setError("");
    setAnswer(undefined);
    void overleaf<string>({ kind: "pdfReply", session, grantId, id: ticket })
      .then(value => {
        if (!value) throw Error(t("暂时无法获取评语。", "Feedback unavailable."));
        if (current) setAnswer(value);
      }).catch(failure => { if (current) setError(String(failure)); });
    return () => { current = false; };
  }, [session, grantId, ticket, attempt]);
  return <section className="paper-reply" aria-label={t("Agent 评语", "Agent feedback")}>
    <strong>{t("Agent 评语", "Agent feedback")}</strong>
    {error ? <div role="alert">{error} <button type="button" onClick={() => retry(attempt + 1)}>{t("重试", "Retry")}</button></div>
      : <p>{answer ?? t("读取中…", "Loading…")}</p>}
    {answer && followUp && <button className="text-button paper-follow" type="button" onClick={() => followUp(answer)}>
      {t("根据评语起草修改请求", "Draft an edit request")}<ArrowRight />
    </button>}
  </section>;
}

export function PaperComparison({ before, after, current, cancel, adopt }: {
  before: PdfAnchor; after: PdfAnchor; current: boolean; cancel: () => void; adopt: () => void;
}) {
  const area = before.mode === "area";
  const changes = useMemo(() => area ? [] : wordChanges(before.quote, after.quote), [area, before.quote, after.quote]);
  return <div className="paper-comparison">
    <strong>{t("对照新 PDF", "Compare new PDF")}</strong>
    <small>{t("第 " + before.page + " 页 → 第 " + after.page + " 页", "Page " + before.page + " → page " + after.page)}</small>
    {area && <div className="paper-crops">{[before, after].map((item, i) => <figure key={i}>
      {item.crop ? <img alt="" src={"data:image/jpeg;base64," + item.crop} /> : <span>{t("无截图", "No image")}</span>}
      <figcaption>{i ? t("新选区", "New selection") : t("原选区", "Original")}</figcaption>
    </figure>)}</div>}
    {!area && <p>{changes.map(({value, added, removed}, i) =>
      added ? <ins key={i} className="overleaf-word-added">{value}</ins> :
        removed ? <del key={i} className="overleaf-word-removed">{value}</del> : value)}</p>}
    {!current ? <span role="alert">{t("PDF 又有更新，请取消后重新选择。", "PDF changed. Cancel and select again.")}</span> :
      <span>{t("只更新这条批注的位置，不发给 Agent。", "Only the note location changes. Nothing is sent.")}</span>}
    <footer>
      <button type="button" onClick={cancel}>{t("取消", "Cancel")}</button>
      <button type="button" className="primary paper-adopt" disabled={!current} onClick={adopt}>{t("更新定位", "Use selection")}</button>
    </footer>
  </div>;
}
