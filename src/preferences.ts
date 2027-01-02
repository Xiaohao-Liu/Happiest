import { workspaceStorage as localStorage } from "./workspace-storage";
export type Theme = "dark" | "light";
export type SessionDetails = { name: string; tags: string[] };

export function readPreference<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    if (value !== null) return (JSON.parse(value) as T | null) ?? fallback;
  } catch {
    // A damaged preference can be set again from the interface.
  }
  return fallback;
}

export const terminalThemes = {
  dark: {
    background: "#19191b", foreground: "#efedf6", cursor: "#d7c6ff",
    selectionBackground: "#51466a",
    black: "#827e93", red: "#ed919c", green: "#8cd4ab", yellow: "#e5c07e",
    blue: "#89aee8", magenta: "#ce9de7", cyan: "#80cfd7", white: "#d8d6e6",
    brightBlack: "#a9a6b8", brightRed: "#ffb3b9", brightGreen: "#abedc5", brightYellow: "#f5d99e",
    brightBlue: "#a9c9fc", brightMagenta: "#ebbbfa", brightCyan: "#aae8ef", brightWhite: "#faf8ff",
  },
  light: {
    background: "#fafaf9", foreground: "#272735", cursor: "#5941aa", cursorAccent: "#ffffff",
    selectionBackground: "#ddd2f6",
    black: "#202b37", red: "#9d2f35", green: "#23634b", yellow: "#755112",
    blue: "#25568e", magenta: "#793b7c", cyan: "#1f5e6a", white: "#455464",
    brightBlack: "#566676", brightRed: "#a43e3f", brightGreen: "#287356", brightYellow: "#80611c",
    brightBlue: "#315f93", brightMagenta: "#7d4a83", brightCyan: "#216977", brightWhite: "#2b3946",
  },
};

export function parseTags(input: string) {
  const tags = new Map<string, string>();
  for (const part of input.split(/[,，\n]/)) {
    const tag = part.trim().slice(0, 36);
    if (tag && !tags.has(tag.toLocaleLowerCase())) tags.set(tag.toLocaleLowerCase(), tag);
  }
  return Array.from(tags.values()).slice(0, 12);
}
