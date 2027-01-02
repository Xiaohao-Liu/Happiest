import { FileUp, Trash2 } from "lucide-react";
import { lazy, Suspense, useMemo, useState } from "react";
import { Dialog } from "./dialog";
import type { ReviewBlock, ReviewDecision, Suggestion } from "./overleaf-controller";
import { getUiLanguage, uiText as t } from "./ui-language";
import { linkedNotes, proposalTag, type PdfNote } from "./overleaf-pdf-notes";
import { paperTask } from "./overleaf-writing";
import { paperChecks, unindexedCitations } from "./overleaf-paper-checks";
import type { Index } from "./overleaf-tex-index";
import { wordChanges, wordMarks } from "./overleaf-word-diff";

const TexEditor = lazy(() => import("./overleaf-tex").then(({ TexEditor }) => ({ default: TexEditor })));


export function displayStatus(status: Suggestion["status"]) {
  return ({
    pending: t("待批准", "Pending approval"), unconfirmed: t("待核对", "Unconfirmed"), conflicted: t("有冲突", "Conflict"),
    rejected: t("已拒绝", "Rejected"), applied: t("已应用", "Applied"),
  })[status];
}

function ReviewNotes({ notes }: { notes: PdfNote[] }) {
  const zh = getUiLanguage() === "zh";
  const page = (n: number) => t("第 " + n + " 页", "p. " + n);
  return <aside className="overleaf-paper-links" aria-label={t("关联批注", "Linked notes")}>
    {notes.map(note => <details key={note.id}>
      <summary>
        <strong>PDF{note.serial && " #" + note.serial} · {page(note.page)}{note.task && " · " + paperTask(note.task, zh).label}</strong>
        <span>{note.quote || note.message || t("框选区域", "Selected area")}</span>
      </summary>
      {note.quote && <p><strong>{t("选区", "Selection")}</strong>{note.quote}</p>}
      {note.evidence?.map(item => <p key={item.id}><strong>{t("对照", "Evidence")} · {page(item.page)}</strong>{item.quote}</p>)}
      {note.priorReview && <>
        <p><strong>{t("原问题", "Question")}</strong>{note.priorReview.question}</p>
        <p><strong>{t("评语", "Feedback")}</strong>{note.priorReview.reply}</p>
      </>}
      {note.task && <p><strong>{t("任务", "Task")}</strong>{paperTask(note.task, zh).instruction}</p>}
      {note.message && <p><strong>{t("要求", "Request")}</strong>{note.message}</p>}
    </details>)}
  </aside>;
}

function ReviewChecks({ before, after, indexes }: { before: string; after: string; indexes: Map<string, Index> }) {
  const checks = useMemo(() => paperChecks(before, after), [before, after]);
  const [expanded, expand] = useState(false);
  if (!checks) return <small>{t("段落过长或结构复杂，请手动核对数值、引用和公式。", "Long or complex paragraph. Check values, references and math manually.")}</small>;
  if (!checks.length) return null;
  const missing = expanded ? unindexedCitations(checks, indexes) : [];
  const names = { numbers: t("数值", "Values"), citations: t("引用键", "Citations"),
    references: t("交叉引用", "References"), math: t("公式", "Math") };
  return <details className="overleaf-paper-checks" onToggle={e => expand(e.currentTarget.open)}>
    <summary>{t("建议核对", "Check changes to")} · {checks.map(c => names[c.kind]).join(" · ")}</summary>
    {checks.map(check => <div key={check.kind}><strong>{names[check.kind]}</strong>
      <code>{check.before.join(" · ") || "—"}</code><span>→</span><code>{check.after.join(" · ") || "—"}</code>
    </div>)}
    {!missing ? <small>{t("尚未载入 .bib 索引，请手动核对新增引用。", "No .bib index loaded. Check new citations manually.")}</small>
      : !!missing.length && <small>{t("已载入的 .bib 索引中未找到以下新增键", "New keys not found in loaded .bib indexes")} · {missing.join(", ")}</small>}
  </details>;
}

function ParagraphDiff({ block }: { block: ReviewBlock }) {
  const before = block.before ?? "";
  const after = block.after ?? "";
  const changes = useMemo(() => wordChanges(before, after), [before, after]);
  return <pre className="overleaf-diff" aria-label={t("段落差分", "Paragraph diff")}>
    {changes.map(({ value, added, removed }, index) => added ? <ins key={index} className="overleaf-word-added">{value}</ins>
      : removed ? <del key={index} className="overleaf-word-removed">{value}</del> : value)}
  </pre>;
}

function UploadReview({ suggestion, busy, error, decide, close }: ReviewProps) {
  const items = suggestion.files ?? [];
  const uploaded = items.filter((file) => file.status === "applied").length;
  const reviewing = suggestion.status === "pending";
  const conflicted = suggestion.status === "conflicted";
  const unconfirmed = suggestion.status === "unconfirmed" && !suggestion.dismissed;
  return <Dialog title={t("Overleaf 上传审批", "Review Overleaf upload")} busy={busy} close={close}>
    <div className="overleaf-review">
      <div className="overleaf-review-summary">
        <code title={suggestion.path}>{suggestion.path}</code>
        <span role="status">{t(`已上传 ${uploaded}/${items.length} 个文件`, `${uploaded}/${items.length} uploaded`)}</span>
      </div>
      <p className="overleaf-review-description">{suggestion.description}</p>
      {(error || suggestion.error) && <p className="detail-inline-error" role="alert">{error || suggestion.error}</p>}
      {unconfirmed && <p className="settings-note">{t("部分文件可能已经上传，请检查目标目录。", "Check the destination folder for any files already uploaded.")}</p>}
      <ul className="overleaf-review-blocks overleaf-upload-files">
        {items.map((item) => <li key={item.name} className="overleaf-review-block" title={item.sha256}>
          <FileUp aria-hidden="true" /><div><strong>{item.name}</strong>{item.temporary && <small>
            {t("待核对的临时文件名", "Temporary filename to check")} <code>{item.temporary}</code>
          </small>}</div>
          <span>{new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(item.size >= 1048576 ? item.size / 1048576 : item.size >= 1024 ? item.size / 1024 : item.size)}
            {item.size >= 1048576 ? " MiB" : item.size >= 1024 ? " KiB" : " B"}</span>
          <span>{({
            pending: t("待批准", "Pending"), applied: t("已上传", "Uploaded"), rejected: t("已拒绝", "Rejected"),
            skipped: t("未上传", "Skipped"), unconfirmed: t("待核对", "Unconfirmed"),
          })[item.status]}</span>
        </li>)}
      </ul>
      <footer className="dialog-actions overleaf-review-actions">
        {busy && <span role="status">{t("正在上传…", "Uploading…")}</span>}
        {(reviewing || conflicted) && <button type="button" className="compact" disabled={busy}
          onClick={() => void decide({ kind: "reject" })}>{t("拒绝上传", "Reject upload")}</button>}
        {reviewing && <button type="button" className="primary compact" disabled={busy}
          onClick={() => void decide({ kind: "approve" })}>{t("批准并上传全部", "Approve and upload all")}</button>}
        {unconfirmed && <button type="button" className="compact" disabled={busy}
          onClick={async () => { if (await decide({ kind: "reject" })) close(); }}>{t("关闭报告", "Dismiss report")}</button>}
      </footer>
    </div>
  </Dialog>;
}

function ParagraphEditors({ block, text, revision, dark, paths, indexes, busy, onChange, onSave }: {
  block: ReviewBlock; text: string; revision: string; dark: boolean; paths: string[]; indexes: Map<string, Index>;
  busy: boolean; onChange: (text: string) => void; onSave: () => void;
}) {
  const before = block.before ?? "";
  const marks = useMemo(() => wordMarks(before, text), [before, text]);
  const originalLabel = t("原文", "Original");
  const proposedLabel = t("建议稿", "Proposed");
  return <Suspense fallback={<p className="settings-note" role="status">{t("正在加载编辑器…", "Loading editors…")}</p>}>
    <div className="overleaf-review-comparison">
      <section className="overleaf-review-pane">
        <header><strong>{originalLabel}</strong><span>{t("只读", "Read only")}</span></header>
        <TexEditor draft={{ text: before, clean: before, version: revision }} firstLine={block.line}
          label={originalLabel} marks={marks.original} readOnly dark={dark} paths={paths} indexes={indexes} />
      </section>
      <section className="overleaf-review-pane">
        <header><strong>{proposedLabel}</strong></header>
        <TexEditor draft={{ text, clean: block.after ?? "", version: revision }} firstLine={block.line}
          label={proposedLabel} marks={marks.proposed} autoFocus readOnly={busy} dark={dark} paths={paths} indexes={indexes}
          onDraft={(draft) => { if (draft.text !== text) onChange(draft.text); }} onSave={onSave} />
      </section>
    </div>
  </Suspense>;
}

type ReviewProps = {
  suggestion: Suggestion; busy: boolean; error?: string;
  notes?: PdfNote[];
  dark: boolean; paths: string[]; indexes: Map<string, Index>;
  decide: (decision: ReviewDecision) => Promise<boolean>; close: () => void;
};

function DeleteReview({ suggestion, busy, error, decide, close }: ReviewProps) {
  const pending = suggestion.status === "pending";
  const uncertain = suggestion.status === "unconfirmed";
  const rejectable = pending || suggestion.status === "conflicted";
  const items = suggestion.deletions ?? [suggestion];
  const batch = items.length > 1;
  const count = items[0].descendants ?? 0;
  return <Dialog title={t("Overleaf 删除审批", "Review Overleaf deletion")} busy={busy} close={close}>
    <div className="overleaf-review">
      <div className="overleaf-review-summary">
        {batch ? <strong>{t(`${items.length} 个文件`, `${items.length} files`)}</strong>
          : <code title={suggestion.path}>{suggestion.path}</code>}
        <span role="status">{displayStatus(suggestion.status)}</span>
      </div>
      {batch ? <ul className="overleaf-review-blocks overleaf-deletion-files">
        {items.map((item) => <li key={item.path} className="overleaf-review-block">
          <code>{item.path}</code>
          {item.status !== "pending" && <span>{item.status === "skipped" ? t("未执行", "Not attempted")
            : item.status === "applied" ? t("已删除", "Deleted") : displayStatus(item.status)}</span>}
          <p>{item.description}</p>
        </li>)}
      </ul> : <p className="overleaf-review-description">{suggestion.description}</p>}
      {suggestion.directory && <p className="settings-note">{t(
        `将删除此文件夹及其包含的 ${count} 个文件或子文件夹。`,
        count === 1 ? "This deletes the folder and 1 item inside it." : `This deletes the folder and ${count} items inside it.`,
      )}</p>}
      {(error || suggestion.error) && <p role="alert" className="detail-inline-error">{error || suggestion.error}</p>}
      {uncertain && <p className="settings-note">{t("请在 Overleaf 核对删除结果。应用不会重发请求。", "Check the deletion results in Overleaf. Happiest will not replay the request.")}</p>}
      <footer className="dialog-actions overleaf-review-actions">
        {busy && <span role="status">{t("正在处理…", "Working…")}</span>}
        {(rejectable || uncertain) && <button type="button" className="compact" disabled={busy}
          onClick={async () => { if (await decide({ kind: "reject" })) close(); }}>
          {uncertain ? t("关闭报告", "Dismiss report") : t("拒绝删除", "Reject deletion")}</button>}
        {pending && <button type="button" className="compact danger-button" disabled={busy} onClick={() => void decide({ kind: "approve" })}>
          <Trash2 aria-hidden="true" />{batch ? t(`确认删除 ${items.length} 个文件`, `Confirm deletion of ${items.length} files`) : t("确认删除", "Confirm deletion")}</button>}
      </footer>
    </div>
  </Dialog>;
}

export function OverleafReview(props: ReviewProps) {
  if (props.suggestion.kind === "upload") return <UploadReview {...props} />;
  if (props.suggestion.kind === "delete") return <DeleteReview {...props} />;
  return <TextReview {...props} />;
}

function TextReview({ suggestion, busy, error, decide, close, dark, paths, indexes, notes }: ReviewProps) {
  const linked = linkedNotes(notes ?? [], suggestion.description);
  const description = linked.reduce((text, note) => text.replaceAll(proposalTag(note)!, ""), suggestion.description).trim();
  const [editing, setEditing] = useState<{ id: number; text: string }>();
  const changes = suggestion.blocks ?? [];
  const pending = changes.filter((block) => block.status === "pending");
  const applied = changes.filter((block) => block.status === "applied").length;
  const canApprove = suggestion.status === "pending" && !editing && !busy;
  const reviewable = suggestion.status === "pending";
  const conflicted = suggestion.status === "conflicted";
  const editedBlock = editing && pending.find((block) => block.id === editing.id);
  const canUpdate = Boolean(editedBlock && editing && !busy && editing.text !== editedBlock.before && editing.text !== editedBlock.after);
  async function updateDiff() {
    if (!canUpdate || !editing) return;
    if (await decide({ kind: "edit", block: editing.id, text: editing.text })) setEditing(undefined);
  }

  return <Dialog title={t("Overleaf 写入审批", "Review Overleaf changes")} wide busy={busy} close={close}>
    <section className="overleaf-review">
      <div className="overleaf-review-summary">
        <code title={suggestion.path}>{suggestion.path}</code>
        <span role="status">{displayStatus(suggestion.status)} · {t(`${applied}/${changes.length} 段已应用`, `${applied}/${changes.length} applied`)}</span>
      </div>
      {description && <p className="overleaf-review-description">{description}</p>}
      {!!linked.length && <ReviewNotes notes={linked} />}
      {conflicted && <p className="detail-inline-error" role="alert">{t("线上版本已变化。请让 Agent 读取最新内容后重新提交。", "The online version changed. Ask the Agent to read it again and submit a new suggestion.")}</p>}
      {suggestion.status === "unconfirmed" && <p className="detail-inline-error" role="status">{t("Overleaf 未确认结果。核对只会读取线上内容。", "Overleaf did not confirm the result. Verification only reads the online source.")}</p>}
      {error && <p className="detail-inline-error" role="alert">{error}</p>}
      <div className="overleaf-review-blocks">
        {pending.map((block) => <section key={block.id} className="overleaf-review-block">
          <div className="overleaf-review-summary">
            <strong>{t(`第 ${block.line} 行`, `Line ${block.line}`)}</strong>
            {reviewable && editing?.id !== block.id && <div className="overleaf-review-buttons">
              <button type="button" className="text-button" disabled={busy || Boolean(editing)}
                onClick={() => setEditing({ id: block.id, text: block.after ?? "" })}>{t("编辑", "Edit")}</button>
              <button type="button" className="text-button" disabled={!canApprove}
                onClick={() => void decide({ kind: "reject", block: block.id })}>{t("拒绝", "Reject")}</button>
              <button type="button" className="compact" disabled={!canApprove}
                onClick={() => void decide({ kind: "approve", block: block.id })}>{t("确认本段", "Confirm paragraph")}</button>
            </div>}
          </div>
          {editing?.id === block.id ? <>
            <ParagraphEditors block={block} text={editing.text} revision={suggestion.revision} dark={dark}
              paths={paths} indexes={indexes} busy={busy} onSave={() => void updateDiff()}
              onChange={(text) => setEditing({ id: block.id, text })} />
            <div className="overleaf-review-buttons">
              <button type="button" className="text-button" disabled={busy} onClick={() => setEditing(undefined)}>{t("取消编辑", "Cancel edit")}</button>
              <button type="button" className="compact" disabled={!canUpdate} onClick={() => void updateDiff()}>
                {t("更新差分", "Update diff")}
              </button>
            </div>
          </> : <>
            {!!linked.length && <ReviewChecks before={block.before ?? ""} after={block.after ?? ""} indexes={indexes} />}
            <ParagraphDiff block={block} />
          </>}
        </section>)}
      </div>
      <footer className="dialog-actions overleaf-review-actions">
        {busy && <span role="status">{t("正在处理…", "Working…")}</span>}
        {suggestion.canUndo && <button type="button" className="compact" disabled={busy || Boolean(editing)}
          onClick={() => void decide({ kind: "undo" })}>{t("撤销上次审批修改", "Undo last approved edit")}</button>}
        {(reviewable || conflicted) && <button type="button" className="compact" disabled={busy || Boolean(editing)}
          onClick={() => void decide({ kind: "reject" })}>{t("拒绝剩余段落", "Reject remaining")}</button>}
        {reviewable && <button type="button" className="primary compact" disabled={!canApprove}
          onClick={() => void decide({ kind: "approve" })}>{t("全部确认", "Confirm all")}</button>}
        {suggestion.status === "unconfirmed" && <button type="button" className="compact" disabled={busy}
          onClick={() => void decide({ kind: "verify" })}>{t("核对线上结果", "Verify online result")}</button>}
      </footer>
    </section>
  </Dialog>;
}
