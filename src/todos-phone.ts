import { useActivity } from "./activity-state";
import { Channel } from "@tauri-apps/api/core";
import { invoke } from "./native";
import { useEffect, useState } from "react";
import { uiText } from "./ui-language";
import type { TodosSnapshot } from "./todos-data";

export type TodosPhoneLink = { paired: boolean; online: boolean; revision: number };
export type SharedTodos = { enabled: boolean; writerKey: string | null; snapshot: TodosSnapshot | null; acceptsInstructions?: boolean };
type Event = { kind: "snapshot"; snapshot: SharedTodos } | { kind: "error"; error: unknown };
type SyncState = { revision: number; board: SharedTodos | null; live: boolean; error?: string };

export function usePhoneTodos(link?: TodosPhoneLink) {
  const [state, setState] = useState<SyncState>();
  const visible = useActivity() !== "hidden";
  const paired = link?.paired ?? false;
  const online = link?.online ?? false;
  const revision = link?.revision ?? 0;
  useEffect(() => {
    if (!paired) {
      setState(undefined);
      return;
    }
    if (!visible) {
      setState(previous => previous?.live ? { ...previous, live: false } : previous);
      return;
    }
    let active = true;
    let received = false;
    let id: string | undefined;
    let retry: number | undefined;
    let delay = 3000;

    void invoke<SharedTodos | null>("todos_phone_cache").then((board) => {
      if (active && !received) setState((previous) => ({ revision, board, live: false,
        error: previous?.revision === revision ? previous.error : undefined }));
    }).catch(() => {});

    function stop() {
      if (id) void invoke("todos_unwatch", { id }).catch(() => {});
      id = undefined;
    }
    function connect() {
      const subscription = crypto.randomUUID();
      id = subscription;
      const fail = (error: unknown) => {
        if (!active || id !== subscription) return;
        const detail = typeof error === "string" ? error
          : error && typeof error === "object" && "message" in error ? String(error.message) : "";
        const unsupported = /不支持|只支持|unsupported|only supports/i.test(detail);
        const message = unsupported ? uiText("请更新 Mac 上的 Happiest。", "Update Happiest on the Mac.")
          : uiText("暂时无法同步 Todos。", "Todos sync is temporarily unavailable.");
        setState((previous) => ({ revision, board: previous?.revision === revision ? previous.board : null, live: false, error: message }));
        stop();
        if (!unsupported) {
          retry = window.setTimeout(connect, delay);
          delay = Math.min(delay * 2, 30_000);
        }
      };
      const events = new Channel<Event>((event) => {
        if (!active || id !== subscription) return;
        if (event.kind === "error") { fail(event.error); return; }
        received = true;
        delay = 3000;
        setState({ revision, board: event.snapshot, live: true });
      });
      void invoke("todos_phone_watch", { id: subscription, events }).catch(fail).finally(() => {
        if (!active || id !== subscription) void invoke("todos_unwatch", { id: subscription }).catch(() => {});
      });
    }
    if (online) connect();
    return () => { active = false; window.clearTimeout(retry); stop(); };
  }, [paired, online, revision, visible]);

  const current = paired && state?.revision === revision ? state : undefined;
  return { board: current?.board, paired, online, live: online && (current?.live ?? false), error: current?.error };
}
