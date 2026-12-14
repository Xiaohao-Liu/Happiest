export type Index = { labels: string[]; cites: string[]; macros: string[] };
export function texIndex(source: string): Index {
  return {
    labels: Array.from(source.matchAll(/\\label\{([^}]+)\}/g), (match) => match[1]!),
    cites: Array.from(source.matchAll(/@[a-zA-Z]+\s*\{\s*([^,\s]+)\s*,/g), (match) => match[1]!),
    macros: Array.from(source.matchAll(/\\(?:newcommand|renewcommand|providecommand)\*?\s*\{?\\([a-zA-Z]+)\}?/g), (match) => match[1]!),
  };
}

