import { invoke } from "./native";
import { overleaf, type OverleafBinding } from "./overleaf-controller";
import { gitTools } from "./worktrees";
import { getUiLanguage, uiText as t } from "./ui-language";
import { pdfInstructions, type PdfNote } from "./overleaf-pdf-notes";

export type NoteDelivery = (notes: PdfNote[], revision: string | undefined, copy: boolean) => Promise<void>;
export type StageNotes = (key: string, text: string, tip: undefined, verify: () => Promise<void>, receipt: string) => Promise<void>;
export type CurrentTerminal = () => { sessionKey?: string; readOnly: boolean; ready: boolean; id: string } | null | undefined;

async function agentRequest(text: string, notes: PdfNote[]) {
  const files: Record<string, { text: string } | { base64: string }> = { "request.md": { text } };
  notes.forEach(({ crop, attach }, index) => {
    if (attach && crop) files["area-" + (index + 1) + ".jpg"] = { base64: crop };
  });
  if (Object.keys(files).length === 1 && text.length <= 2400 && !/[\u007f-\u009f]/.test(text)) return text;
  // Match the git-tools staging limits before writing any part of the batch.
  const size = new TextEncoder().encode(text).length + notes.reduce((total, item) =>
    total + (item.attach && item.crop ? Math.floor(item.crop.length * 3 / 4) : 0), 0);
  if (Object.keys(files).length > 40 || size > 16 * 1024 * 1024) {
    throw Error(t("批注附件过多或超过 16 MiB。请分条发送或取消部分截图。", "Too many attachments or over 16 MiB. Send individual notes or deselect images."));
  }
  const result = await gitTools<{ files: Record<string, string> }>("local", "stage", {
    kind: "design", id: crypto.randomUUID(), files,
  });
  if (!Object.keys(files).every(name => result.files?.[name])) {
    throw Error(t("未能准备全部批注或截图，请重试。", "Some notes or images could not be prepared. Retry."));
  }
  const path = JSON.stringify(result.files["request.md"]);
  const read = t("请阅读 " + path + " 和同目录中批注引用的图片，核对 Overleaf 项目。",
    "Read " + path + " and any referenced images alongside it. Verify the Overleaf project.");
  return read + (notes.some(item => !item.review)
    ? t(" 按条目区分评阅与修改，仅修改项用 propose 提交，等我审批。", " Use propose only for edit items. Wait for approval.")
    : t(" 仅评阅，逐条回复，不改稿。", " Review and reply to each item without making changes."));
}

// Capture before any disk or network work. Revalidate on each explicit refusal
// through stageAttachedDraft. Never reselect a replacement CLI to complete a send.
export async function deliverNotes(
  notes: PdfNote[], revision: string | undefined, copy: boolean,
  { session, key, binding, terminal, current, stage }: {
    session: string; key: string; binding: OverleafBinding; terminal: CurrentTerminal;
    current: () => boolean; stage: StageNotes;
  },
) {
  const attachment = terminal();
  const original = attachment?.id;
  const { grantId, project, account } = binding;
  const changed = t("终端、项目、版本或权限已改变，请重新确认。", "Check the terminal, project, revision and permissions.");
  function check(requireReady = false) {
    if (!current() || (!copy && (!binding.live || !binding.writable || !attachment || (requireReady && !attachment.ready) ||
      attachment.readOnly || attachment.sessionKey !== key || attachment.id !== original || terminal() !== attachment))) {
      throw Error(changed);
    }
  }
  check();
  const questions: string[] = [];
  for (const note of notes) {
    note.ticket ??= crypto.randomUUID();
    if (note.review) questions.push(note.ticket);
  }
  const verify = async () => {
    // stageAttachedDraft gives this exact attachment a short connection window.
    check(true);
    if (grantId) {
      if (await overleaf({ kind: "preparePdfNotes", session, grantId, questions, fill: !copy }) !== true) throw Error(changed);
    } else if (!copy) {
      // Older workspace hosts support terminal answers, without an inline inbox.
      const status = (await overleaf<Record<string, { binding: OverleafBinding }>>({ kind: "bindings" }))[session]?.binding;
      if (!status?.live || !status.writable || status.project !== project || status.account !== account || status.grantId) throw Error(changed);
    }
    check(true);
  };
  const request = pdfInstructions(project, binding.name, revision, notes, getUiLanguage() === "zh", Boolean(grantId));
  const text = await agentRequest(request, notes);
  check();
  if (copy) {
    if (grantId && questions.length) await verify();
    await invoke("terminal_clipboard_write", { text }).catch(() => navigator.clipboard.writeText(text));
  } else {
    // Receipts can be synchronized separately from the terminal. Keep passages and
    // the reviewer's answer out of the log. Preserve a staged file reference.
    const receipt = text === request ? t("Overleaf · PDF 批注 × " + notes.length, "Overleaf · PDF notes × " + notes.length) : text;
    await stage(key, text, undefined, verify, receipt);
  }
}
