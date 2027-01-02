import type { InvokeArgs, InvokeOptions } from "@tauri-apps/api/core";
import { paced } from "./network-pace";
import { invoke as workspaceInvoke } from "./workspace-client";

/** Workspace-aware invoke that reports how long remote calls take, so polling can slow down on a weak network (T-10). */
export function invoke<T>(command: string, args?: InvokeArgs, options?: InvokeOptions): Promise<T> {
  return paced(command, () => workspaceInvoke<T>(command, args, options));
}

export function macTerminal<T>(kind: string, args: Record<string, unknown> = {}) {
  return invoke<T>("lan_phone_call", { request: { op: "mac_terminal", args: { action: { kind, ...args } } } });
}

export const androidClient = /Android/i.test(navigator.userAgent);
export const mobileClient = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
