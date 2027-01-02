import { workspaceStorage as localStorage } from "./workspace-storage";
import { getUiLanguage } from "./ui-language";
import { useMemo, useSyncExternalStore } from "react";
import { invoke } from "./native";
import { councilName, type ContactInfo } from "./council";
import { endpointId, sessionKey, type Profile, type Session, type SessionListing } from "./machines";
import type { SessionRecord } from "./session-pins";
import { tiedExchange, type TiedInbox } from "./tied-exchange";
import type { TiedGroup } from "./tied-sessions";
import type { TodosItem } from "./todos-data";
import type { Agent } from "./agents";

export type CoordinatorState = {
  name?: string; space?: string; machine?: string; waiting?: boolean;
  state: "running" | "idle" | "recovering" | "restored" | "offline" | "unrecoverable";
  lead: string;
  syncedAt: number;
  reason?: string;
};
type States = Record<string, CoordinatorState>;
let states: States = {};
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
const englishReasons: Record<string,string> = {
  "机器离线": "Machine offline",
  "请设置负责人": "Choose a lead",
  "会话已退出，请打开会话检查": "Session exited. Open the session to check it.",
  "缺少原对话 ID，请打开会话选择历史记录": "Missing conversation ID. Open the session to select its history.",
  "请检查 CLI 登录和历史记录": "Check CLI sign-in and conversation history.",
  "请打开会话检查连接和历史记录": "Open the session to check the connection and history.",
};
export function coordinatorReasons(snapshot: States, language: "zh" | "en"): States {
  if (language === "zh") return snapshot;
  return Object.fromEntries(Object.entries(snapshot).map(([id,item])=>[id,
    item.reason && Object.hasOwn(englishReasons,item.reason) ? {...item,reason:englishReasons[item.reason]} : item]));
}
export function useCoordinatorStates() {
  const snapshot=useSyncExternalStore(subscribe, () => states);
  const language=getUiLanguage();
  return useMemo(()=>coordinatorReasons(snapshot,language),[snapshot,language]);
}
export const coordinatorSnapshot = () => states;
export function publishCoordinator(next: States) {
  if (JSON.stringify(next) === JSON.stringify(states)) return;
  states = next;
  listeners.forEach((listener) => listener());
}
export type CoordinatorRuntime = {
  info: (group: TiedGroup) => ContactInfo;
  read: (id: string) => { syncedAt?: number; readFailed?: boolean } | undefined;
  todos: () => TodosItem[];
  refresh: (machine: string) => Promise<SessionListing>;
  inboxes: () => Promise<number>;
  remove: (group: TiedGroup) => void;
  adopt: (group: TiedGroup, sessions: SessionRecord[], space: string) => void;
};
export type CoordinatorContext = {
  groups: TiedGroup[];
  inboxes: Record<string, TiedInbox>;
  connected: Profile[];
  listings: Record<string, SessionListing>;
  assignments: Record<string, { space: string; session: Pick<SessionRecord, "machineId" | "id"> & Partial<SessionRecord> }>;
  latest?: () => CoordinatorContext;
  coord: CoordinatorRuntime;
};
type Job = {
  id: string;
  op: "tail" | "assign" | "open-room" | "propose-end" | "propose-group";
  group: string;
  lead: string;
  grant: string;
  member?: string;
  lines?: number;
  roomId: string;
  status?: string;
  params: { name: string; members: string[] };
};
export type CoordReply = { round: string; jobs: Job[]; missing?: string[] };
type Send = (operation: "coord_result", payload: object) => Promise<unknown>;
export function coordinatorTargets(ctx: Pick<CoordinatorContext, "groups" | "assignments">, host: TiedGroup) {
  const scope = host.council?.scope;
  if (!scope) return [];
  return ctx.groups.filter(
    (g) =>
      g.id !== host.id &&
      ((scope.mode === "all" && !scope.ids.length) ||
        (scope.mode === "trusted" && g.council?.trusted) ||
        (scope.mode === "groups" && scope.ids.includes(g.id)) ||
        (scope.mode === "spaces" && scope.ids.includes(ctx.assignments[g.members[0]?.key]?.space)))
  );
}
function endpoint(ctx: CoordinatorContext, g: TiedGroup) {
  const entry = ctx.assignments[g.members[0]?.key];
  const machineId = entry?.session.machineId;
  const machine = ctx.connected.find((p) => !p.syncMac && endpointId(p) === machineId);
  return { machineId, machine, entry };
}
function leader(ctx: CoordinatorContext, g: TiedGroup) {
  const lead = ctx.inboxes[g.id]?.room?.lead;
  const member =
    g.members.find((m) => ctx.assignments[m.key]?.session.id === lead) ??
    g.members.find((m) => m.key === g.external?.liaison) ??
    g.members[0];
  return ctx.assignments[member?.key]?.session;
}
const encoder = new TextEncoder();
async function digest(value: unknown) {
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(hash).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}
const secret =
  /-----BEGIN [^\n]*PRIVATE KEY-----[\s\S]*?(?:-----END [^\n]*PRIVATE KEY-----|$)|(?:password|passwd|secret|api[_-]?key|token|authorization|credential|private[_-]?key|cookie|bearer)[\w-]*["']?\s*[:= ]+[^\n]+|eyJ[\w-]+\.[\w-]+\.[\w-]+|(?:sk-|gh[pousr]_|github_pat_|AKIA|xox[baprs]-)[\w.-]{8,}|[A-Za-z0-9+/=_-]{64,}|:\/\/[^\s/]+:[^\s/]+@/gi;
function clean<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (key, v) => {
      if (typeof v !== "string") return v;
      if (/password|secret|credential|private[_-]?key|token|api[_-]?key/i.test(key)) return "[redacted]";
      return v.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").replace(secret, "[redacted]");
    })
  );
}
function live(session?: Session): CoordinatorState["state"] {
  if (!session || session.exited) return "unrecoverable";
  return session.activity === "running" || session.activity === "waiting" || session.activity === "background"
    ? "running"
    : "idle";
}
export async function coordRows(ctx: CoordinatorContext, host: TiedGroup) {
  return Promise.all(
    coordinatorTargets(ctx, host).map(async (g) => {
      const { machine, machineId } = endpoint(ctx, g);
      const inbox = ctx.inboxes[g.id],
        read = ctx.coord.read(g.id);
      const online = !!machine && !!inbox && !read?.readFailed && !inbox.readFailed;
      const room = inbox?.room,
        info = ctx.coord.info(g);
      const lead = leader(ctx, g)?.id ?? "";
      const members = g.members.map((m) => {
        const id = ctx.assignments[m.key]?.session.id;
        const session = ctx.listings[machineId]?.sessions.find((item) => item.id === id);
        const state = online ? live(session) : "offline";
        return { id, role: m.role, state, activity: online ? session?.activity : undefined };
      });
      const current = members.find((m) => m.id === lead)?.state ?? "unrecoverable";
      const last = states[g.id];
      const state =
        last?.lead === lead &&
        ((current === "idle" && last.state === "restored") || (current === "unrecoverable" && last.state === "recovering"))
          ? last.state
          : current;
      const terminal = g.council?.terminal !== false;
      const grant = await digest([host.id, host.members, g.id, machineId, g.members, lead, terminal]);
      const aliases = new Set([g.id, g.tags?.[0]].filter(Boolean).map((s) => s.toLowerCase()));
      const todos = ctx.coord.todos().flatMap((t) => {
        if (t.source?.group === g.id) return [t];
        const actions = t.actions?.filter((a) =>
          a.refs?.some(
            (ref) =>
              ref === g.id ||
              ref === "t" + g.id ||
              members.some((m) => m.id === ref) ||
              (ref.toLowerCase().startsWith("tied:") && aliases.has(ref.slice(5).split("/")[0].toLowerCase()))
          )
        );
        return actions?.length ? [{ ...t, actions }] : [];
      });
      const row = clean({
        id: g.id,
        name: councilName(g, info),
        machine: info.machine,
        space: info.spaceName,
        lead,
        members,
        state,
        terminal,
        grant,
        syncedAt: read?.syncedAt ?? inbox?.syncedAt ?? 0,
        roomId: room && room.state !== "closed" ? room.id : "",
        goal: room?.goal,
        roomState: room?.state,
        tasks:
          room?.tasks.map(({ id, title, status, assignee, blockedBy, note }) => ({
            id,
            title,
            status,
            assignee,
            blockedBy,
            reason: status === "blocked" ? note : undefined,
          })) ?? [],
        activity: room?.activity.slice(-20) ?? [],
        monitor: inbox?.board,
        todos: todos.map(({ title, time, actions }) => ({ title, time, actions })),
        truncated: false,
      });
      const tooBig = () => encoder.encode(JSON.stringify(row)).length > 125000;
      if (tooBig()) {
        row.truncated = true;
        if (row.monitor) row.monitor = { ...row.monitor, cards: row.monitor.cards?.slice(-8) ?? [] };
        if (tooBig()) row.monitor = undefined;
        for (const list of [row.activity, row.todos, row.tasks]) {
          while (list.length && tooBig()) list.splice(0, Math.ceil(list.length / 2));
        }
        if (tooBig()) row.goal = row.goal?.slice(0, 500);
      }
      return row;
    })
  );
}

const sent = new Map<string, string>();
export async function coordinationPacket(ctx: CoordinatorContext, host: TiedGroup) {
  const round = ctx.inboxes[host.id]?.room;
  if (round?.state !== "open") return;
  const rows = await coordRows(ctx, host);
  const grants: Record<string, string> = {},
    updates = [],
    marks = new Map<string, string>();
  let size = 0;
  const next: States = {};
  for (const row of rows) {
    const { lead, state, syncedAt, id } = row;
    next[id] = {
      name: row.name, space: row.space, machine: row.machine,
      waiting: row.members.some(m => m.id === lead && m.activity === "waiting"),
      lead,
      state,
      syncedAt,
      reason:
        state === "offline"
          ? "机器离线"
          : state === "unrecoverable"
          ? states[id]?.reason || "会话已退出，请打开会话检查"
          : undefined,
    };
    grants[id] = row.grant;
    const hash = await digest({ ...row, syncedAt: 0, round: round.id });
    const bytes = encoder.encode(JSON.stringify(row)).length;
    if (hash !== sent.get(id) && size + bytes <= 300000) {
      updates.push(row);
      marks.set(id, hash);
      size += bytes;
    }
  }
  return {
    data: { grants, updates },
    accept: (reply: CoordReply) => {
      if (reply.round !== round.id) return;
      publishCoordinator(next);
      for (const [id, hash] of marks) sent.set(id, hash);
      for (const id of reply.missing ?? []) sent.delete(id);
      for (const id of sent.keys()) if (!grants[id]) sent.delete(id);
    },
  };
}

export async function refreshLeaders(ctx: CoordinatorContext, host: TiedGroup, active: () => boolean) {
  const groups = coordinatorTargets(ctx, host);
  const machines = new Set(
    [host, ...groups].flatMap((g) => {
      const { machine, machineId } = endpoint(ctx, g);
      return machine ? [machineId] : [];
    })
  );
  const listings = new Map<string, SessionListing>();
  await Promise.allSettled([...machines].map(async (mid) => listings.set(mid, await ctx.coord.refresh(mid))));
  await ctx.coord.inboxes();
  // React applies the inbox snapshot asynchronously. Re-read the lead before
  // every resume rather than acting on a pre-refresh placeholder.
  if (ctx.latest) await new Promise((resolve) => setTimeout(resolve, 0));
  for (const g of groups) {
    ctx = ctx.latest?.() ?? ctx;
    if (!active()) return;
    const saved = leader(ctx, g),
      lead = saved?.id ?? "";
    const syncedAt = ctx.coord.read(g.id)?.syncedAt ?? 0;
    const update = (state: CoordinatorState["state"], reason?: string) =>
      publishCoordinator({ ...states, [g.id]: { state, lead, syncedAt, reason } });
    if (!saved) {
      update("unrecoverable", "请设置负责人");
      continue;
    }
    const listing = listings.get(saved.machineId);
    if (!listing || ctx.coord.read(g.id)?.readFailed || !ctx.inboxes[g.id] || ctx.inboxes[g.id].readFailed) {
      update("offline", "机器离线");
      continue;
    }
    const current = listing.sessions.find((s) => s.id === lead);
    if (current && !current.exited) {
      update(live(current));
      continue;
    }
    const agentSessionId = current?.agentSessionId || saved.agentSessionId;
    const cwd = current?.cwd || saved.cwd;
    if (!cwd || (!agentSessionId && !lead.startsWith("claude-"))) {
      update("unrecoverable", "缺少原对话 ID，请打开会话选择历史记录");
      continue;
    }
    update("recovering");
    try {
      await invoke("resume_exited_session", { machineId: saved.machineId, sessionId: lead, saved: { agentSessionId, cwd } });
      const after = await ctx.coord.refresh(saved.machineId);
      listings.set(saved.machineId, after);
      if (!active()) return;
      if (after.sessions.some((s) => s.id === lead && !s.exited)) update("restored");
      else update("unrecoverable", "请检查 CLI 登录和历史记录");
    } catch {
      if (active()) update("unrecoverable", "请打开会话检查连接和历史记录");
    }
  }
}

async function createGroup(ctx: CoordinatorContext, host: TiedGroup, job: Job, active: () => boolean) {
  const { machine, machineId, entry } = endpoint(ctx, host);
  const cwd = entry?.session.cwd;
  const { members, name } = job.params;
  if (
    !machine ||
    !cwd ||
    !Array.isArray(members) ||
    members.length < 2 ||
    members.length > 8 ||
    !members.every((item) => /^(codex|claude|agy):[^:\n]{1,60}$/.test(item))
  )
    throw Error("请检查协调组目录和成员");
  if (ctx.groups.some((g) => g.id === job.id)) return {};
  // Never resubmit a spawn whose reply may have been lost.
  const key = "happiest.coord.spawn." + job.id;
  const ids: string[] = JSON.parse(localStorage.getItem(key) ?? "[]");
  const sessions: SessionRecord[] = [];
  const group: TiedGroup = { id: job.id, tags: [name], members: [], pinned: false };
  for (const [i, item] of members.entries()) {
    if (!active()) throw Error("协调范围已改变");
    const [cli, role] = item.split(":");
    const agent = (cli === "agy" ? "antigravity" : cli) as Agent;
    if (ids[i] === "pending") throw Error("启动回执不确定，请检查会话");
    if (!ids[i]) {
      ids[i] = "pending";
      localStorage.setItem(key, JSON.stringify(ids));
      ids[i] = await invoke<string>("create_session", { machineId, agent, cwd });
      if (!ids[i]) throw Error("未收到启动回执");
      localStorage.setItem(key, JSON.stringify(ids));
    }
    const session = { machineId, id: ids[i], agent, cwd, title: null, createdAt: null };
    sessions.push(session);
    group.members.push({ key: sessionKey(session), role });
  }
  if (!active()) throw Error("协调范围已改变");
  await tiedExchange(machine, machineId, group.id, "setup", {
    members: Object.fromEntries(ids.map((id, i) => [id, group.members[i].role])),
    routes: null,
  });
  ctx.coord.adopt(group, sessions, entry.space);
  await ctx.coord.refresh(machineId).catch(() => {});
  return {};
}

const delivering = new Set<string>();
export async function coordinate(
  ctx: CoordinatorContext,
  host: TiedGroup,
  reply: CoordReply,
  send: Send,
  active: () => boolean
) {
  const round = ctx.inboxes[host.id]?.room;
  if (!reply.jobs?.length || round?.id !== reply.round || round.state !== "open") return;
  const rows = await coordRows(ctx, host);
  for (const job of reply.jobs) {
    if (!active()) return;
    const key = "happiest.coord.sent." + host.id + "." + reply.round + "." + job.id;
    if (delivering.has(key)) continue;
    delivering.add(key);
    try {
      const group = ctx.groups.find((g) => g.id === job.group);
      const row = rows.find((r) => r.id === job.group);
      const cached = job.op === "tail" ? null : localStorage.getItem(key);
      let receipt: object = {},
        status = "delivered";
      try {
        if (cached) receipt = JSON.parse(cached);
        else if (job.op === "propose-group" && job.group === job.id) receipt = await createGroup(ctx, host, job, active);
        else {
          if (!group || !row || !job.grant || row.grant !== job.grant) throw Error("授权或成员已变更，请重新提议");
          const { machine, machineId } = endpoint(ctx, group);
          if (job.op === "tail") {
            if (!machine || !row.terminal || row.state === "offline" || !row.members.some((m) => m.id === job.member))
              throw Error("无法读取该终端");
            receipt = await tiedExchange(machine, machineId, group.id, "coord_capture", job);
          } else if (
            !machine ||
            row.state === "offline" ||
            (job.op !== "propose-end" && ["recovering", "unrecoverable"].includes(row.state))
          ) {
            if (job.status === "queued") continue;
            status = "queued";
          } else if (job.lead !== row.lead) throw Error("负责人已变更");
          else if (job.op === "propose-end") {
            if (job.roomId !== row.roomId) throw Error("Room 已变更");
            const saved = await tiedExchange<{archive:string}>(machine, machineId, group.id, "coord_dissolve", {
              host: host.id, round: reply.round, job, memberIds: row.members.map(member=>member.id),
            });
            if (!saved?.archive) throw Error("未收到归档回执");
            receipt = { archive: saved.archive };
            ctx.coord.remove(group);
          } else if (job.op === "assign" || job.op === "open-room") {
            receipt = await tiedExchange(machine, machineId, group.id, "coord_execute", job);
          } else throw Error("不支持的动作");
        }
        if (job.op !== "tail" && status === "delivered" && !cached) localStorage.setItem(key, JSON.stringify(receipt ?? {}));
      } catch (error) {
        status = "failed";
        receipt = { error: clean(String(error).slice(0, 240)) };
      }
      if (active()) await send("coord_result", { id: job.id, status, receipt });
    } finally {
      delivering.delete(key);
    }
  }
}

export function refreshRound(ctx: CoordinatorContext, host: TiedGroup, active: () => boolean) {
  const room = ctx.inboxes[host.id]?.room;
  const key = "happiest.coord.round." + host.id;
  if (room?.state !== "open" || localStorage.getItem(key) === room.id) return;
  localStorage.setItem(key, room.id);
  void refreshLeaders(ctx, host, active).catch(() => {});
}
