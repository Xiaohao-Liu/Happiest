import { mobileClient } from "./native";

export const terminalFontKey = mobileClient ? "happiest.mobileTerminalFontSize" : "happiest.terminalFontSize";
export const defaultTerminalFont = 12;
export const minTerminalFont = 11;
export const maxTerminalFont = 26;

export function readTerminalFont() {
  try {
    const size = Number(localStorage.getItem(terminalFontKey));
    const oldDefault = mobileClient ? 13 : 15;
    if (Number.isInteger(size) && size >= minTerminalFont && size <= maxTerminalFont &&
      (size !== oldDefault || localStorage.getItem(terminalFontKey + ".migrated"))) return size;
  } catch {
    // Use the default when local storage is unavailable.
  }
  return defaultTerminalFont;
}
