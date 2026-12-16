/** Unified diff parsing, annotation anchoring and the review message sent back to an agent. */
export type DiffLine = { kind: "context" | "add" | "del"; old?: number; new?: number; text: string };
export type DiffHunk = { header: string; lines: DiffLine[] };
export type ParsedDiff = { hunks: DiffHunk[]; binary: boolean };
export type Side = "old" | "new";
export type AnnotationState = "open" | "sent" | "resolved";
export type Annotation = {
  id: string; file: string; side: Side; start: number; end: number; anchor: string[]; comment: string;
  state: AnnotationState; stale?: boolean; createdAt: number;
};
export type ReviewChange = { path: string; oldPath?: string | null; added: number; removed: number; binary: boolean; status: string; untracked: boolean; image: boolean };

export function parseUnifiedDiff(text: string): ParsedDiff {
  const hunks: DiffHunk[] = [];
  let binary = false;
  let hunk: DiffHunk | null = null;
  let oldLine = 0;
  let newLine = 0;
  const rows = text.split("\n");
  if (rows.at(-1) === "") rows.pop();
  for (const row of rows) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(row);
    if (header) {
      hunk = { header: row, lines: [] };
      hunks.push(hunk);
      oldLine = Number(header[1]);
      newLine = Number(header[2]);
      continue;
    }
    if (!hunk) {
      if (/^Binary files .* differ$/.test(row) || row.startsWith("GIT binary patch")) binary = true;
      continue;
    }
    const mark = row[0];
    if (mark === " " || row === "") hunk.lines.push({ kind: "context", old: oldLine++, new: newLine++, text: row.slice(1) });
    else if (mark === "+") hunk.lines.push({ kind: "add", new: newLine++, text: row.slice(1) });
    else if (mark === "-") hunk.lines.push({ kind: "del", old: oldLine++, text: row.slice(1) });
    // "\ No newline at end of file" and unknown rows carry no line.
  }
  return { hunks, binary };
}

/** Lines of one side, for anchoring annotations. */
export function sideLines(diff: ParsedDiff, side: Side) {
  const map = new Map<number, string>();
  for (const hunk of diff.hunks) for (const line of hunk.lines) {
    const number = side === "old" ? line.old : line.new;
    if (number !== undefined) map.set(number, line.text);
  }
  return map;
}

export function anchorFor(diff: ParsedDiff, side: Side, start: number, end: number) {
  const lines = sideLines(diff, side);
  const anchor: string[] = [];
  for (let line = start; line <= end; line++) anchor.push(lines.get(line) ?? "");
  return anchor;
}

/** Keep annotations on their code after the diff changes: same position if the text still matches,
 * otherwise the nearest place with the same lines; marked stale when the code is gone. */
export function relocate(annotation: Annotation, diff: ParsedDiff): Annotation {
  const lines = sideLines(diff, annotation.side);
  const span = annotation.end - annotation.start;
  const matches = (start: number) => annotation.anchor.every((text, offset) => lines.get(start + offset) === text);
  if (matches(annotation.start)) return { ...annotation, stale: false };
  let best: number | undefined;
  for (const start of lines.keys()) {
    if (matches(start) && (best === undefined || Math.abs(start - annotation.start) < Math.abs(best - annotation.start))) best = start;
  }
  if (best === undefined) return { ...annotation, stale: true };
  return { ...annotation, start: best, end: best + span, stale: false };
}

/** Collapse unchanged runs longer than `keep * 2 + gap` lines; expanded runs are keyed by their first line index. */
export type DiffRow = { type: "line"; line: DiffLine; index: number } | { type: "fold"; from: number; to: number; count: number } | { type: "hunk"; header: string };
export function foldRows(diff: ParsedDiff, expanded: ReadonlySet<number>, keep = 3, gap = 4): DiffRow[] {
  const rows: DiffRow[] = [];
  let index = 0;
  for (const hunk of diff.hunks) {
    if (diff.hunks.length > 1 || !hunk.header.startsWith("@@ -1,")) rows.push({ type: "hunk", header: hunk.header });
    let run: { line: DiffLine; index: number }[] = [];
    const flush = (atStart: boolean, atEnd: boolean) => {
      const head = atStart ? 0 : keep;
      const tail = atEnd ? 0 : keep;
      if (run.length > head + tail + gap && !expanded.has(run[0].index)) {
        for (const item of run.slice(0, head)) rows.push({ type: "line", ...item });
        rows.push({ type: "fold", from: run[0].index, to: run[run.length - 1 - tail].index, count: run.length - head - tail });
        for (const item of run.slice(run.length - tail)) rows.push({ type: "line", ...item });
      } else for (const item of run) rows.push({ type: "line", ...item });
      run = [];
    };
    let seenChange = false;
    for (const line of hunk.lines) {
      if (line.kind === "context") run.push({ line, index: index++ });
      else {
        flush(!seenChange, false);
        seenChange = true;
        rows.push({ type: "line", line, index: index++ });
      }
    }
    flush(!seenChange, true);
  }
  return rows;
}

const location = (annotation: Annotation) => annotation.file + ":" + (annotation.start === annotation.end
  ? annotation.start : annotation.start + "-" + annotation.end) + (annotation.side === "old" ? " (removed lines)" : "");

/** One message with every open annotation: location, the annotated code and the comment. */
export function composeReview(annotations: Annotation[], base: string, language: "zh" | "en") {
  const open = annotations.filter((item) => item.state === "open");
  const intro = language === "zh"
    ? `请根据下列代码审阅批注修改（对比基准 ${base.slice(0, 12)}）。改完后简要说明每条的处理。`
    : `Please address these code review comments (compared with ${base.slice(0, 12)}). Briefly report how you handled each.`;
  const blocks = open.map((item, index) => {
    const fence = item.anchor.some((line) => line.includes("```")) ? "````" : "```";
    return `${index + 1}. ${location(item)}\n${fence}\n${item.anchor.join("\n")}\n${fence}\n${item.comment.trim()}`;
  });
  return [intro, ...blocks].join("\n\n");
}

export const reviewInlineLimit = 4096;

/** Short terminal text that points at the full review written on the session's machine. */
export function reviewPointer(path: string, count: number, language: "zh" | "en") {
  return language === "zh"
    ? `请阅读 ${path} 中的 ${count} 条代码审阅批注，并按要求修改。改完后简要说明每条的处理。`
    : `Read the ${count} code review comments in ${path} and address them. Briefly report how you handled each.`;
}

export function byteLength(text: string) {
  return new TextEncoder().encode(text).length;
}

export function changeTotals(files: ReviewChange[]) {
  return files.reduce((total, file) => ({ files: total.files + 1, added: total.added + file.added, removed: total.removed + file.removed }),
    { files: 0, added: 0, removed: 0 });
}
