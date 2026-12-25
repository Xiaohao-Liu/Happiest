export function bridgeRiskParts(text: string) {
  const sensitive = /\b(?:sk-[\w-]{12,}|gh[pousr]_[\w]{16,}|AKIA[A-Z0-9]{16}|eyJ[\w-]+\.[\w-]+\.[\w-]+|(?:api[_-]?key|token|password|secret)\s*[=:]\s*["']?[\w.+/@=-]{8,}|bearer\s+[\w.+/-]{12,})|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?<![\w/])(?:~?\/(?:[\p{L}\p{N}_.~-]+\/)*[\p{L}\p{N}_.~-]+|[a-z]:\\[^\s<>"']+)|\b(?:\d{1,3}\.){3}\d{1,3}\b|(?<!\w)(?:[0-9a-f]{0,4}:){2,}[\da-f]{0,4}(?!\w)|\b(?:ssh\s+(?:[a-z0-9_.-]+@)?[a-z0-9_.-]+|[a-z][\w.-]*@[a-z][\w.-]*|localhost|(?:[a-z0-9-]+\.)+(?:local|internal|lan|com|org|net|edu|io|dev|cloud))\b/giu;
  return [...text.matchAll(sensitive)].map((match) => ({ start: match.index!, end: match.index! + match[0].length }));
}

// Candidates only. File access needs manual selection and an approved receipt.
export function relayPaths(text: string) {
  const matches = text.matchAll(/(?:^|[\s(<\[（：，])(?:(["'\x60])([^\n"'\x60]+?)\1|((?:~?\/|\.\/)?[\p{L}\p{N}_@%+.-]+(?:\/[\p{L}\p{N}_@%+.-]+)*))/gu);
  const paths = new Set<string>();
  for (const match of matches) {
    const path = (match[2] || match[3]).replace(/[.,]+$/, "");
    if (path.includes("://") || path.startsWith("//") || path.split("/").includes("..")) continue;
    if (/^(?:~?\/|\.\/)/.test(path) || /^[\p{L}\p{N}_-][^:]*\.[a-z][a-z0-9]{0,9}$/iu.test(path)) paths.add(path);
  }
  return [...paths];
}
