export type UiLanguage = "zh" | "en";
const storageKey = "happiest.language";
let language: UiLanguage = localStorage.getItem(storageKey) === "en" ? "en" : "zh";

export function getUiLanguage() { return language; }

export function setUiLanguage(next: UiLanguage) {
  language = next;
  localStorage.setItem(storageKey, next);
  document.documentElement.lang = next === "zh" ? "zh-CN" : "en";
}

document.documentElement.lang = language === "zh" ? "zh-CN" : "en";

export function uiText(chinese: string, english: string) {
  return language === "en" ? english : chinese;
}
