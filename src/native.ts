export { invoke } from "@tauri-apps/api/core";
import { invoke } from "@tauri-apps/api/core";

export function macTerminal<T>(kind: string, args: Record<string, unknown> = {}) {
  return invoke<T>("lan_phone_call", { request: { op: "mac_terminal", args: { action: { kind, ...args } } } });
}

export const androidClient = /Android/i.test(navigator.userAgent);
export const mobileClient = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
