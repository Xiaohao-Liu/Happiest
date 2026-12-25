import { context, current, folder, inProject, settings } from "./hindsight";
import { usable, visible } from "./experience";
import { experimentReport, experimentSession, type Experiment } from "./experiments-controller";
import { sessionKey, type Session } from "./machines";
import { reviews } from "./work-log";
import { gitTools } from "./worktrees";
import type { ReviewChange } from "./review-diff";
import type { Reference } from "./composer-model";
import type { Choice } from "./composer-editor";
import { uiText as t } from "./ui-language";

type Source = Session & { machineId: string };
export function memories(session: Source, group?: string) {
  const config = settings();
  if (!config.enabled) return [];
  const ctx = context(config, group, sessionKey(session), folder(session.machineId, session.cwd));
  return inProject(ctx, current(config)).flatMap(({ row }) =>
    visible(row, ctx) && usable(row, Date.now()) && !row.superseded
      ? [{ label: "Hindsight · " + (row.topic || row.text.slice(0, 24)), text: row.text }] : []);
}

export function reports(session: Source, experiments: Experiment[], macId: string) {
  const key = sessionKey(session);
  return experiments.filter(record => !record.mark && experimentSession(record, macId) === key)
    .map(record => ({ label: t("实验", "Experiment") + " · " + record.meta.name, text: experimentReport(record) }));
}

export function notes(session: Source) {
  return reviews.all().filter(row => row.key === sessionKey(session) && ["Web", "Dia"].includes(row.source)
    && row.at >= (session.createdAt ?? 0) * 1000)
    .map(row => ({ label: row.source + " · " + row.page, text: row.instruction,
      design: { page: row.page, items: row.items } }));
}

export async function changes({ machineId, cwd }: Source, load: (run: () => Promise<Reference>) => void): Promise<Choice[]> {
  const summary = await gitTools<{ repo: boolean; base: string; files: ReviewChange[] }>(machineId, "review_summary", { cwd });
  if (!summary.repo) return [];
  return summary.files.filter(file => !file.binary).map(file => ({
    label: file.path, detail: "+" + file.added + " −" + file.removed,
    action: () => load(async () => {
      const result = await gitTools<{ diff: string; truncated: boolean }>(machineId, "review_file", {
        cwd, base: summary.base, path: file.path, oldPath: file.oldPath ?? undefined, untracked: file.untracked, context: 3,
      });
      if (!result.diff) throw Error(t("无文本差异。", "No text diff available."));
      const truncated = result.truncated || result.diff.length > 1500;
      return { label: "Diff · " + file.path + (truncated ? t("（节选）", " (excerpt)") : ""),
        text: "[Git diff · " + file.path + "]\n" + result.diff.slice(0, 1500) + (truncated ? "\n[…]" : "") };
    }),
  }));
}
