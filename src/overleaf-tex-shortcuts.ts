export const texIndentKeys = { key: "Tab", shift: "Shift-Tab" } as const;

export const texFormatKeys = [
  { key: "Mod-b", macro: "textbf", zh: "加粗", en: "Bold" },
  { key: "Mod-i", macro: "emph", zh: "斜体强调", en: "Italic emphasis" },
  { key: "Mod-u", macro: "underline", zh: "下划线", en: "Underline" },
] as const;

export const texShortcutLabels = [
  { key: texIndentKeys.key, zh: "增加缩进", en: "Indent" },
  { key: texIndentKeys.shift, zh: "减少缩进", en: "Outdent" },
  ...texFormatKeys,
  { key: "Mod-/", zh: "切换行注释", en: "Toggle line comment" },
] as const;

export function texShortcutLabel(key: string, mac: boolean) {
  if (key === texIndentKeys.shift) return mac ? "⇧Tab" : "Shift+Tab";
  return key.startsWith("Mod-") ? (mac ? "⌘" : "Ctrl+") + key.slice(4).toUpperCase() : key;
}
