const languages = new Map(Object.entries({
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  ts: "typescript", tsx: "typescript", mts: "typescript", cts: "typescript",
  py: "python", pyi: "python", sh: "shell", bash: "shell", zsh: "shell",
  rs: "rust", go: "go", c: "c", h: "c", cpp: "cpp", cc: "cpp", cxx: "cpp", hpp: "cpp",
  java: "java", kt: "kotlin", kts: "kotlin", cs: "csharp", swift: "swift", rb: "ruby",
  json: "json", jsonc: "javascript", yaml: "yaml", yml: "yaml", toml: "toml",
  xml: "xml", css: "css", scss: "scss", sql: "sql", tex: "tex", bib: "tex", cmake: "cmake",
}));

export function codeFileLanguage(filename: string) {
  const name = filename.toLowerCase();
  if (name === "dockerfile" || name.startsWith("dockerfile.")) return "docker";
  if (name === "cmakelists.txt") return "cmake";
  const extension = /\.([^.]+)$/.exec(name)?.[1];
  return extension ? languages.get(extension) : undefined;
}
