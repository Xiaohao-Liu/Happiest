// POSIX word quoting keeps shell metacharacters literal. ANSI-C quoting is used
// only for control characters, which must never reach the terminal as key bytes.
export function formatDroppedPath(path: string): string {
  if (/^[\w./-]+$/u.test(path)) return path;
  if (!/[\u0000-\u001f\u007f-\u009f]/u.test(path)) return "'" + path.replaceAll("'", "'\\''") + "'";
  const escaped = Array.from(path, (character) => {
    const code = character.charCodeAt(0);
    if (code < 32 || code === 127) return "\\x" + code.toString(16).padStart(2, "0");
    if (code >= 128 && code <= 159) return "\\u" + code.toString(16).padStart(4, "0");
    return character === "'" || character === "\\" ? "\\" + character : character;
  }).join("");
  return "$'" + escaped + "'";
}
