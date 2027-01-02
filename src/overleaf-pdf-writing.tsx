import { ArrowRight, BookOpen, ChevronDown, ChevronUp, Link2, MessageCircle, PenLine, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { overleaf } from "./overleaf-controller";
import { continueNote, parseAnswer, type PaperAnswer, type PdfAnchor, type PdfNote } from "./overleaf-pdf-notes";
import { wordChanges } from "./overleaf-word-diff";
import { paperTask, paperTasks } from "./overleaf-writing";
import { getUiLanguage, uiText as t } from "./ui-language";

export function taskName(note: PdfNote) {
  return note.task ? paperTask(note.task, getUiLanguage() === "zh").label :
    note.review ? t("评阅", "Review") : note.mode === "text" ? t("内容", "Text") : t("排版", "Layout");
}

export function PaperQuote({ text }: { text: string }) {
  const quote = useRef<HTMLQuoteElement>(null);
  const [expanded, expand] = useState(false);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const node = quote.current;
    if (expanded || !node) return;
    const measure = () => setClipped(node.scrollHeight > node.clientHeight + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return () => observer.disconnect();
  }, [expanded, text]);
  const toggle = expanded ? t("收起引文", "Collapse quote") : t("展开引文", "Expand quote");
  return <div className="paper-quote">
    <blockquote ref={quote} data-expanded={expanded}>{text}</blockquote>
    {clipped && <button type="button" className="icon-button" aria-expanded={expanded}
      title={toggle} aria-label={toggle} onClick={() => expand(!expanded)}>
      {expanded ? <ChevronUp /> : <ChevronDown />}
    </button>}
  </div>;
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

export function PaperHistory({ draft, detach }: { draft: PdfNote; detach?: () => void }) {
  const prior = draft.priorReview;
  const history = draft.thread?.filter(item => item !== prior) ?? [];
  return <>
    {history.length > 0 && <details className="paper-history"><summary>
      {t("之前的讨论 · " + history.length, "Earlier discussion · " + history.length)}
    </summary>
      {history.map((turn, i) => <div key={i}><strong>{turn.question}</strong><p>{turn.reply}</p></div>)}
    </details>}
    {prior && <details className="paper-reply paper-prior">
      <summary>{detach ? t("随附上轮评语", "Include last reply") : t("上轮评语", "Previous reply")}</summary>
      <strong>{prior.question}</strong><p>{prior.reply}</p>
      {detach && <button type="button" onClick={detach}>{t("不附带这条评语", "Omit feedback")}</button>}
    </details>}
  </>;
}

// Only fetch the selected answer. It is always rendered as inert text.
export function PaperReply({ session, grantId, ticket, draft, followUp }: {
  session: string; grantId: string; ticket: string; draft: PdfNote; followUp?: (note: PdfNote) => void;
}) {
  const [answer, setAnswer] = useState<PaperAnswer>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    setError("");
    setAnswer(undefined);
    void overleaf<unknown>({ kind: "pdfReply", session, grantId, id: ticket, structured: true })
      .then(value => {
        const reply = parseAnswer(value);
        if (!reply) throw Error(t("暂时无法获取评语。", "Feedback unavailable."));
        if (current) setAnswer(reply);
      }).catch(failure => { if (current) setError(String(failure)); });
    return () => { current = false; };
  }, [session, grantId, ticket, attempt]);

  const propose = t("核对原文和证据，针对评语中有依据的问题提出最小修改。", "Check the source and evidence. Propose minimal edits for substantiated issues in the feedback.");
  function start(review: boolean, message: string) {
    if (!answer || !followUp) return;
    const question = [draft.task && taskName(draft), draft.message].filter(Boolean).join(" ");
    followUp(continueNote(draft, { question, reply: answer.text }, review, message));
  }
  return <section className="paper-reply" aria-label={t("Agent 评语", "Agent feedback")}>
    <strong>{t("Agent 评语", "Agent feedback")}</strong>
    {error ? <div role="alert">{error} <button type="button" onClick={() => retry(attempt + 1)}>{t("重试", "Retry")}</button></div>
      : <p>{answer?.text ?? t("读取中…", "Loading…")}</p>}
    {answer && followUp && <>
      {answer.options.length > 0 && <div className="paper-choices">
        <small>{t("选择方案起草修改，可继续编辑", "Pick an option to draft an editable request")}</small>
        {answer.options.map((option, i) => <button type="button" key={option} data-option={i}
          onClick={() => start(false, t("请按以下方向核对原文并提出最小修改。", "Check the source and propose minimal changes. ") + option)}>
          <span>{String.fromCharCode(65 + i)}</span><span>{option}</span>
          {!i && <small>{t("推荐", "Suggested")}</small>}
        </button>)}
      </div>}
      <div className="paper-actions">
        <button className="paper-discuss" type="button" onClick={() => start(true, "")}>
          <MessageCircle />{t("继续追问", "Ask again")}</button>
        <button className="paper-follow" type="button" onClick={() => start(false, propose)}>
          {answer.options.length ? t("自拟修改", "Custom edit") : t("起草修改请求", "Draft an edit")}<ArrowRight />
        </button>
      </div>
    </>}
  </section>;
}

export function PaperComposer({ draft, valid, pick, update, jump }: Parameters<typeof Evidence>[0]) {
  return <>
    <WritingTools draft={draft} update={update} />
    <textarea maxLength={4000} aria-label={t("批注", "Note")} placeholder={draft.task
      ? t("补充要求（可选）", "Additional instructions (optional)") : draft.review ? t("希望 Agent 核对什么？", "What should the Agent check?")
      : draft.mode === "text" ? t("这段文字需要怎么改？", "How should this read?") : t("描述间距、位置或尺寸的调整…", "Describe the spacing, position or size…")}
      value={draft.message} onChange={event => update({ message: event.target.value })} />
    {draft.crop && <label className="pdf-design-crop">
      <input type="checkbox" checked={Boolean(draft.attach)} onChange={event => update({ attach: event.target.checked })} />
      {t("附上框内截图", "Include selected area image")}
      <img src={"data:image/jpeg;base64," + draft.crop} alt="" />
    </label>}
    <Evidence draft={draft} valid={valid} pick={pick} update={update} jump={jump} />
  </>;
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
