export function compactDirectory(path: string, maxLength = 38) {
  const characters = Array.from(path);
  if (characters.length <= maxLength) return path;

  if (maxLength <= 1) return "…";
  const start = Math.floor((maxLength - 1) / 2);
  const end = maxLength - 1 - start;
  return characters.slice(0, start).join("") + "…" + characters.slice(-end).join("");
}
