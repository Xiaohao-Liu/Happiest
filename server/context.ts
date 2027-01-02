import { AsyncLocalStorage } from "node:async_hooks";
import type { Args, Engine } from "./engine";
import { join } from "node:path";
import { check, read, write } from "./storage";

/** Only used by the server build of the shared Tied and coordinator algorithms. */
export class SchedulerContext {
  private path: string;
  private state: Record<string, string>;
  constructor(readonly engine: Engine) {
    this.path = join(engine.workspace.dir, "scheduler.json");
    this.state = read(this.path, {});
  }
  getItem(key: string) { return this.state[key] ?? null; }
  setItem(key: string, value: string) {
    const next = { ...this.state, [key]: value };
    write(this.path, next);
    this.state = next;
  }
}
export const schedulerContext = new AsyncLocalStorage<SchedulerContext>();
function context() {
  const current = schedulerContext.getStore();
  check(current, "缺少主机调度上下文。");
  return current;
}
export const workspaceStorage = {
  getItem: (key: string) => context().getItem(key),
  setItem: (key: string, value: string) => context().setItem(key, value),
};
export function invoke<T>(name: string, args: Args = {}) {
  return context().engine.call<T>(name, args);
}
export const androidClient = false;
export const mobileClient = false;
export function macTerminal(): never { throw Error("主机无法使用客户端执行指令。"); }
export const uiText = (zh: string) => zh;
export const getUiLanguage = () => "zh";
