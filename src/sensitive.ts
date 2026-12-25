export function sensitive(value: string) {
  return /-----BEGIN .*PRIVATE KEY|(?:password|api[_ -]?key|authorization|access[_ -]?token|secret|密码|口令)\s*[:=：]|\bBearer\s+\S+|\b(?:sk-|gh[pousr]_|github_pat_)[\w-]{12,}|:\/\/[^/\s]+:[^/\s]+@/i.test(value);
}
