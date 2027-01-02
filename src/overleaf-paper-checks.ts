// A bounded lexical comparison of the changed paragraph, not a TeX interpreter.
// These are cues for the human reviewer. They never decide whether an edit is safe.
const maxLength = 64_000;
type Facts = { numbers: string[]; citations: string[]; references: string[]; math: string[] };
type Category = keyof Facts;
type Change = { kind: Category; before: string[]; after: string[] };

function facts(source: string): Facts {
  const values: Facts = { numbers: [], citations: [], references: [], math: [] };
  const text = source.replace(/\\(?:verb\*?([^\sa-zA-Z])([^\r\n]*?)\1|begin\{(verbatim\*?|lstlisting|minted)\}[\s\S]*?\\end\{\3\}|[\\%$])|%[^\r\n]*/g,
    token => token === "\\%" ? "%" : " ");
  const prose = text.replace(/\\([a-zA-Z]{0,24}cite[a-zA-Z]{0,24}|(?:auto|eq|[cv]|page|name)?ref|label)\*?\s*(?:\[[^\]]{0,500}\]\s*){0,2}\{([^{}]{1,2048})\}/gi,
    (_, command: string, keys: string) => {
      const category = /cite/i.test(command) ? "citations" : "references";
      for (const key of keys.split(",")) values[category].push((category === "references" ? command + ":" : "") + key.trim());
      return " ";
    });
  for (const match of prose.matchAll(/\$\$[^$]+\$\$|\$[^$]+\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\\begin\{((?:equation|align|gather|multline|alignat)\*?)\}[\s\S]*?\\end\{\1\}/g)) {
    values.math.push(match[0].replace(/\s+/g, " ").trim());
  }
  values.numbers = prose.match(/[+−-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?(?:\s*%)?/g) ?? [];
  return values;
}

export function paperChecks(before: string, after: string): Change[] | undefined {
  if (before.length + after.length > maxLength) return;
  // A malformed block with many unclosed delimiters would repeatedly scan
  // the rest of the paragraph. Leave pathological input for manual review.
  for (const text of [before, after]) {
    let starts = 0;
    for (const _ of text.matchAll(/\\(?:\(|\[|begin\{|verb)/g)) if (++starts > 128) return;
  }
  const left = facts(before);
  const right = facts(after);
  const changes: Change[] = [];
  for (const kind of ["numbers", "citations", "references", "math"] as const) {
    if (left[kind].length === right[kind].length && left[kind].every((value, i) => value === right[kind][i])) continue;
    changes.push({ kind, before: left[kind], after: right[kind] });
  }
  return changes;
}

// Only consult the project's existing autocomplete indexes. A partial index
// cannot tell us that an entry is absent from the whole project.
export function unindexedCitations(changes: Change[], indexes: ReadonlyMap<string, { cites: string[] }>) {
  const citations = changes.find(change => change.kind === "citations");
  if (!citations) return [];
  const added = new Set(citations.after);
  for (const key of citations.before) added.delete(key);
  added.delete("*");
  if (!added.size) return [];
  let loaded = false;
  for (const [path, index] of indexes) {
    if (!/\.bib$/i.test(path)) continue;
    loaded = true;
    for (const key of index.cites) added.delete(key);
    if (!added.size) return [];
  }
  return loaded ? [...added] : undefined;
}
