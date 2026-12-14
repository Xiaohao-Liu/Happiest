export type OverleafCursor = { id: string; name: string; row: number; column: number };

type Splice = { from: number; to: number; insert: string };

function startsWithLowSurrogate(text: string, at: number) {
  const code = text.charCodeAt(at);
  return code >= 0xdc00 && code <= 0xdfff;
}

export function textChange(before: string, after: string): Splice {
  let from = 0;
  const limit = Math.min(before.length, after.length);
  while (from < limit && before[from] === after[from]) from++;
  if (startsWithLowSurrogate(before, from) || startsWithLowSurrogate(after, from)) from--;
  let end = 0;
  while (end < limit - from && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  if (startsWithLowSurrogate(before, before.length - end) || startsWithLowSurrogate(after, after.length - end)) end--;
  return { from, to: before.length - end, insert: after.slice(from, after.length - end) };
}

export function mergeDisjoint(base: string, local: string, remote: string) {
  if (local === base || remote === local) return remote;
  if (remote === base) return local;
  const ours = textChange(base, local);
  const theirs = textChange(base, remote);
  if (ours.from === theirs.from || ours.to > theirs.from && theirs.to > ours.from) return undefined;
  const offset = theirs.to <= ours.from ? theirs.insert.length - (theirs.to - theirs.from) : 0;
  return remote.slice(0, ours.from + offset) + ours.insert + remote.slice(ours.to + offset);
}
