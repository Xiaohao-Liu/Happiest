import { hosted, viewOnlyWorkspace, canScheduleLocally, workspaceState } from "./workspace-client";
import { workspaceStorage as localStorage } from "./workspace-storage";
import { track } from "./work-log";
import { Channel } from "@tauri-apps/api/core";
import { invoke } from "./native";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePhoneTodos, type TodosPhoneLink, type SharedTodos } from "./todos-phone";
import { readPreference } from "./preferences";
import { uiText } from "./ui-language";
import { actionCacheKey, groupMemberFor, matchActions, todoIndexDigest, todoPosition, todoTargets, todosDayOn, todosLocalDate, todosWallClock, validateMatches,
  type ModelMatch, type TodoTarget, type TodosProvider, type TodosSnapshot, type TodosTie, type TodosWriter } from "./todos-data";

type Preferences = { enabled: boolean; writer: string; model: TodosProvider; scheduled: boolean; time: string };
type Availability = Record<Exclude<TodosProvider, "off">, "ready" | "login" | "missing" | "unavailable">;
type Props = { phone?: TodosPhoneLink; sessions: TodosWriter[]; ties: TodosTie[]; jump: (key: string, tiedId?: string) => void };
type WatchEvent = { kind: "snapshot"; snapshot: TodosSnapshot } | { kind: "error"; error: unknown };
type WriteAction = { kind: "install" } | { kind: "requestUpdate"; sessionId: string; today: string; instruction?: string };
const settingsKey = "happiest.todos.settings";
const historyKey = "happiest.todos.schedules";
const cacheKey = "happiest.todos.associations.v1";
const emptyItems: NonNullable<TodosSnapshot["content"]>["items"] = [];
const interval = 60_000;
const epoch = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].join("-");
const workspaceNow = () => todosWallClock(new Date(), hosted() ? workspaceState().snapshot?.timeZone : undefined);
const clock = (date: Date) => date.getHours() * 60 + date.getMinutes();

function describe(cause: unknown) {
  if (typeof cause === "string") return cause;
  if (cause && typeof cause === "object" && "message" in cause && typeof cause.message === "string") return cause.message;
  return uiText("无法更新 Todos。", "Todos could not update.");
}

function storageSet(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Display still works when storage is unavailable. */ }
}

function isLocalWriter(key: string) {
  if (!key) return false;
  try {
    const pair: unknown = JSON.parse(key);
    return Array.isArray(pair) && pair.length === 2 && pair[0] === "local" && typeof pair[1] === "string" && Boolean(pair[1]);
  } catch { return false; }
}

function useTodosAssociations(model: TodosProvider, ready: boolean, actions: ReturnType<typeof matchActions>, index: TodoTarget[]) {
  const [cache, setCache] = useState(() => new Map(Object.entries(readPreference<Record<string, ModelMatch | null>>(cacheKey, {}) ?? {})));
  const [failure, setFailure] = useState("");
  const pending = useRef<Promise<void> | null>(null);
  const lastCall = useRef(0);
  const digest = todoIndexDigest(index);
  const unresolved = actions.filter((action) => !action.exact.length);
  const request = [...new Map(unresolved.flatMap((action) => {
    const key = actionCacheKey(model, digest, action.text);
    return cache.has(key) ? [] : [[key, action] as const];
  })).values()];
  const revision = JSON.stringify([model, digest, request.map(({ key, text }) => [key, text])]);
  const latest = useRef({ request, index });
  latest.current = { request, index };

  useEffect(() => {
    setFailure("");
    if (model === "off" || !ready || !request.length || !index.length) return;
    let live = true;
    const timer = window.setTimeout(async () => {
      if (pending.current) await pending.current;
      if (!live) return;
      const batch = latest.current.request;
      const targets = latest.current.index.slice(0, 256).map(({ index }) => index);
      if (!batch.length || !targets.length) return;
      lastCall.current = Date.now();
      const work = invoke<string>("todos_associate", { provider: model, targets,
        actions: batch.map(({ key, text }) => ({ key, text })) }).then((raw) => {
        const matches = validateMatches(raw, new Set(batch.map(({ key }) => key)), new Set(targets.map(({ id }) => id)));
        if (!matches) throw new Error(uiText("模型返回的关联格式不正确。", "The model returned invalid associations."));
        setCache((current) => {
          const next = new Map(current);
          for (const { key, text } of batch) next.set(actionCacheKey(model, digest, text), matches[key] ?? null);
          const bounded = new Map([...next].slice(-700));
          storageSet(cacheKey, Object.fromEntries(bounded));
          return bounded;
        });
      }).catch((cause) => { if (live) setFailure(describe(cause)); });
      pending.current = work;
      await work;
      if (pending.current === work) pending.current = null;
    }, Math.max(420, lastCall.current + interval + 350 - Date.now()));
    return () => { live = false; window.clearTimeout(timer); };
  }, [revision, ready]);

  const byId = new Map(index.map((entry) => [entry.index.id, entry]));
  return { failure, matches: new Map(actions.map((item) => {
    const inferred = model === "off" ? null : cache.get(actionCacheKey(model, digest, item.text));
    return [item.key, { ...item, inferred: item.exact.length ? [] : inferred?.targets.flatMap((id) => byId.get(id) ?? []) ?? [],
      reason: inferred?.reason }];
  })) };
}

export function useTodos({ sessions, ties, jump, phone }: Props) {
  const [localSettings, setSettings] = useState(() => readPreference<Preferences>(settingsKey,
    { enabled: false, writer: "", model: "off", scheduled: false, time: "09:00" }));
  const [availability, setAvailability] = useState<Availability>();
  const [data, setData] = useState<{ machine: string; value: TodosSnapshot }>();
  const [notice, setNotice] = useState("");
  const [failure, setFailure] = useState("");
  const [watchFailure, setWatchFailure] = useState("");
  const [reconnect, setReconnect] = useState(0);
  const [working, setWorking] = useState("");
  const work = useRef(false);
  const [now, setNow] = useState(workspaceNow);
  const [previewDate, setPreviewDate] = useState<string | null>();

  useEffect(() => {
    if (!hosted()) return;
    const update = (event: StorageEvent) => {
      if (event.key === settingsKey && event.newValue) setSettings(JSON.parse(event.newValue));
    };
    const resume = () => { setNow(workspaceNow()); setReconnect(n => n + 1); };
    window.addEventListener("storage", update);
    window.addEventListener("workspace-reconnected", resume);
    return () => {
      window.removeEventListener("storage", update);
      window.removeEventListener("workspace-reconnected", resume);
    };
  }, []);
  const synced = usePhoneTodos(phone);
  const settings = phone ? { ...localSettings, enabled: synced.board?.enabled === true,
    writer: synced.board?.writerKey ?? "", model: "off" as const, scheduled: false } : localSettings;
  const writer = sessions.find((entry) => entry.key === settings.writer ||
    Boolean(phone && entry.paired && settings.writer === JSON.stringify(["local", entry.id])));
  const source = writer?.machineId ?? (!phone && isLocalWriter(settings.writer) ? "local" : "");
  const paired = writer?.paired ?? false;
  const online = Boolean(writer && (writer.online || writer.exited && !writer.paired && source === "local"));
  const canRead = source === "local" || online;
  const snapshot = phone ? synced.board?.snapshot : data?.machine === source ? data?.value : undefined;
  const content = snapshot?.content ?? null;

  useEffect(() => {
    if (!phone) storageSet(settingsKey, localSettings);
  }, [Boolean(phone), localSettings]);
  useEffect(() => {
    if (hosted() || phone) return;
    const board: SharedTodos = { enabled: settings.enabled, writerKey: settings.writer || null, snapshot: snapshot ?? null };
    void invoke("todos_publish", { board }).catch(() => {});
  }, [Boolean(phone), settings.enabled, settings.writer, snapshot]);
  useEffect(() => {
    if (!settings.enabled) return;
    const tick = () => setNow(workspaceNow());
    const timer = window.setInterval(tick, 15_000);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [settings.enabled]);

  function refreshModels() {
    void invoke<Availability>("todos_models").then(setAvailability, () => setAvailability({ claude: "unavailable", codex: "unavailable" }));
  }
  useEffect(() => {
    if (!settings.enabled || settings.model === "off") return;
    refreshModels();
    window.addEventListener("focus", refreshModels);
    return () => window.removeEventListener("focus", refreshModels);
  }, [settings.enabled, settings.model]);

  useEffect(() => {
    if (phone || !settings.enabled || !canRead) return;
    let live = true;
    const id = crypto.randomUUID();
    const events = new Channel<WatchEvent>((event) => {
      if (!live) return;
      if (event.kind === "snapshot") {
        setData({ machine: source, value: event.snapshot });
        setWatchFailure("");
      } else setWatchFailure(describe(event.error));
    });
    setWatchFailure("");
    void invoke("todos_watch", { machineId: source, paired, id, events })
      .catch((error) => { if (live) setWatchFailure(describe(error)); })
      .finally(() => { if (!live) void invoke("todos_unwatch", { id }).catch(() => {}); });
    return () => { live = false; void invoke("todos_unwatch", { id }).catch(() => {}); };
  }, [Boolean(phone), settings.enabled, source, paired, canRead, reconnect]);

  async function act(label: "install" | "request", run: () => Promise<unknown>, instruction?: string) {
    if (work.current) return false;
    work.current = true;
    setWorking(label);
    setFailure("");
    setNotice("");
    try {
      if (label === "request") await track(settings.writer, instruction || "Todos · " + todosLocalDate(workspaceNow()), "Todos", run, "confirmed");
      else await run();
      setNotice(label === "request" ? uiText("已发送更新指令。", "Update requested.") : uiText("写入命令已就绪。", "Writer command is ready."));
      return true;
    } catch (cause) {
      setFailure(describe(cause));
      return false;
    } finally {
      setWorking("");
      work.current = false;
    }
  }
  useEffect(() => {
    if (viewOnlyWorkspace() || phone || !settings.enabled || !online || !writer) return;
    void act("install", () => invoke("todos_action", { machineId: writer.machineId, paired, action: { kind: "install" } satisfies WriteAction }));
  }, [settings.enabled, settings.writer, source, online]);

  const updateReason = phone ? !synced.online ? uiText("Mac 离线。", "Mac is offline.")
    : !synced.live ? uiText("正在同步 Mac 的 Todos…", "Syncing Todos from Mac…")
    : !settings.writer ? uiText("请在 Mac 上选择写入会话。", "Select a writer session on the Mac.")
    : !synced.board?.acceptsInstructions ? uiText("请更新 Mac 上的 Happiest。", "Update Happiest on the Mac.") : ""
    : !writer ? uiText("请先在设置中选择写入会话。", "Select a writer session in Settings.")
    : !online ? uiText("写入会话所在的机器离线。", "The writer’s machine is offline.")
    : writer.exited ? uiText("写入会话已退出。", "The writer session has exited.")
    : !writer.ready ? uiText("写入会话暂时无法接收指令。", "The writer session is not ready for a prompt.") : "";
  const requestUpdate = (instruction?: string) => {
    if (updateReason || !settings.enabled) return;
    const today = todosLocalDate(workspaceNow());
    if (phone) {
      return act("request", () => invoke("lan_phone_call", { request: {
        op: "send_shared_todo", args: { writerKey: settings.writer, today, instruction },
      } }), instruction);
    }
    if (!writer) return;
    const action: WriteAction = { kind: "requestUpdate", sessionId: writer.id, today, instruction };
    return act("request", () => invoke("todos_action", { machineId: writer.machineId, paired, action }), instruction);
  };
  const scheduleRef = useRef({ updateReason, writerKey: writer?.key, requestUpdate, working });
  scheduleRef.current = { updateReason, writerKey: writer?.key, requestUpdate, working };
  useEffect(() => {
    const match = /^(\d\d):(\d\d)$/.exec(settings.time);
    if (!canScheduleLocally() || phone || !settings.enabled || !settings.scheduled || !match) return;
    const hour = +match[1], minute = +match[2];
    if (hour > 23 || minute > 59) return;
    let timer: number;
    function schedule() {
      const from = new Date();
      const at = new Date(from.getFullYear(), from.getMonth(), from.getDate(), hour, minute);
      if (at.getTime() < from.getTime()) at.setDate(at.getDate() + 1);
      timer = window.setTimeout(() => {
        const scheduled = scheduleRef.current;
        if (scheduled.writerKey && !scheduled.working && !scheduled.updateReason && Date.now() - at.getTime() < 60_000) {
          const key = scheduled.writerKey;
          const sent = readPreference<Record<string, string>>(historyKey, {});
          const day = epoch(at);
          if (sent[key] !== day) {
            storageSet(historyKey, { ...sent, [key]: day });
            void scheduled.requestUpdate();
          }
        }
        schedule();
      }, Math.max(250, at.getTime() - Date.now()));
    }
    schedule();
    return () => window.clearTimeout(timer);
  }, [settings.enabled, settings.scheduled, settings.time]);

  const index = useMemo(() => settings.enabled ? todoTargets(sessions, ties) : [], [sessions, ties, settings.enabled]);
  const today = todosLocalDate(now);
  const todayPlan = todosDayOn(content, today);
  const inspected = previewDate === null ? undefined : todosDayOn(content, previewDate ?? today);
  const actions = matchActions(inspected?.items ?? emptyItems, index);
  const model = settings.enabled ? settings.model : "off";
  const associations = useTodosAssociations(model, model !== "off" && availability?.[model] === "ready", actions, index);
  const done = new Set(snapshot?.done ?? []);
  const position = todoPosition(todayPlan?.items ?? emptyItems, done, clock(now));

  return {
    shared: phone ? synced : undefined, snapshot,
    timeZone: hosted() ? workspaceState().snapshot?.timeZone : undefined,
    settings, setSettings, availability, refreshModels, sessions, writer, content, done, position, now, today, setPreviewDate, updatedAt: snapshot?.updatedAt ?? 0,
    notice, failure: failure || watchFailure, watchFailure, reconnect: () => setReconnect((value) => value + 1), working,
    modelFailure: associations.failure, matches: associations.matches, updateReason, requestUpdate,
    open: (target: TodoTarget, text: string) => jump(groupMemberFor(target, text), target.group?.id),
    jump,
  };
}

export type TodosController = ReturnType<typeof useTodos>;
