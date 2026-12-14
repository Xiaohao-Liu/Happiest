import { diffArrays, diffWordsWithSpace } from "diff";

const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "word" }) : undefined;

export function wordChanges(before: string, after: string) {
  if (before === after) return [{ value: before, added: false, removed: false }];
  const limits = { maxEditLength: 1800, timeout: 30 };
  // Segment CJK text without losing whitespace or UTF-16 offsets.
  const segment = (text: string) => Array.from(segmenter!.segment(text), ({ segment }) => segment);
  const changes = segmenter && /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(before + after) &&
      before.length + after.length <= 24000
    ? diffArrays(segment(before), segment(after), limits)?.map((change) => ({ ...change, value: change.value.join("") }))
    : diffWordsWithSpace(before, after, limits);
  return changes ?? [{ value: before, added: false, removed: true }, { value: after, added: true, removed: false }];
}

export type WordMark = { from: number; to: number; kind: "added" | "removed" };

export function wordMarks(before: string, after: string) {
  const original: WordMark[] = [];
  const proposed: WordMark[] = [];
  let left = 0;
  let right = 0;
  // CodeMirror stores line breaks as a single character.
  for (const { value, added, removed } of wordChanges(before.replace(/\r\n?/g, "\n"), after.replace(/\r\n?/g, "\n"))) {
    if (!value) continue;
    if (added) proposed.push({ from: right, to: right + value.length, kind: "added" });
    if (removed) original.push({ from: left, to: left + value.length, kind: "removed" });
    if (!added) left += value.length;
    if (!removed) right += value.length;
  }
  return { original, proposed };
}
