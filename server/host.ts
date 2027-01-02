import { isDeepStrictEqual as same } from "node:util";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { isIP } from "node:net";
import { checkKey } from "../src/workspace-keys";
import { workspaceCommands } from "../src/workspace-commands";
import type { Profile, SessionListing } from "../src/machines";
import { check, read, uuid, validate, write, type Device, type Workspace } from "./storage";
import { Engine, type Args, type Context } from "./engine";
import { AccountHost } from "./very-happy";
import { Terminals, terminalCommands } from "./terminal";
import { changed } from "./changes";
import { readHandoff, receipt } from "./migration";
import { Scheduler } from "./scheduler";

export const account = (p: Args) => p.local ? "local" : p.veryHappy ? "vh:" + p.veryHappy
  : JSON.stringify([p.host.trim().toLowerCase(), Number(p.port), p.username.trim()]);
export type Client = Context & { window: string; device: Device; alive: () => boolean };
const viewCommands = new Set(["machine_store_load", "session_removals", "can_remember_credentials", "local_machine",
  "list_sessions", "machine_status", "session_terminal_state", "terminal_resize", "detach", "tied_read_bridges", "workspace_snapshot"]);
const adminKeys = new Set(["happiest.profiles", "happiest.noAutoReconnect", "happiest.machineRemovals"]);
const requiredKeys = new Set(["happiest.profiles", "happiest.spaces", "happiest.sessionDetails"]);
const admin = new Set(["workspace_schedule", "verify_ssh_host", "forget_credential", "install_missing_agents", "autopilot_check", "ssh_config_aliases"]);
const transfers = new Set(["add_session_file", "drop_session_files", "remote_download", "remote_open_external", "room_artifact_action"]);
export function authorize(device: Device, command: string, args: Args) {
  check(workspaceCommands.has(command), "此版本不支持该工作区操作。");
  if (device.role === "owner") return;
  if (device.role === "control") {
    check(!admin.has(command) && (command !== "workspace_patch" || (!checkKey(args.key) && !adminKeys.has(args.key))) && (command !== "overleaf_ui" || !["connect","disconnect"].includes(args.operation?.kind)) && (command !== "workspace_vh" || args.action === "status") &&
      (command !== "connect" || (!args.trusted && !args.login && !args.interactive && !args.remember)), "此操作需要工作区管理员权限。");
    return;
  }
  check(viewCommands.has(command) || (command === "attach" && args.readOnly === true)
    || (command === "workspace_vh" && args.action === "status") ||
    (command === "tied_exchange" && args.operation === "read" && !args.payload?.observed), "当前设备仅有查看权限。");
}
function forwardName(name: unknown) {
  const value = String(name ?? "").trim();
  check([...value].length <= 60 && !/[\x00-\x1f\x7f]/.test(value), "转发名称无效。");
  return value || null;
}
const member = (p: Args) => typeof p.gatewayId === "string" && p.gatewayId.length > 0;
export class Host {
  readonly engine: Engine;
  readonly terminals: Terminals;
  readonly vh: AccountHost;
  readonly scheduler: Scheduler;
  readonly reviews = new Map<string, { ids: string[]; expires: number }>();
  private readonly challenges = new Map<string, string>();
  private readonly connects = new Map<string, Promise<any>>();
  private readonly active = new Set<string>();
  private readonly refreshes = new Map<string, Promise<any>>();
  private readonly localFile: string;
  private readonly scheduleFile: string;
  private pause: boolean | "pending" | "local";
  private localForwards: Args[];
  private writeQueue: Promise<unknown> = Promise.resolve();
  private stopTimer?: ReturnType<typeof setInterval>;
  private stopped = false;
  private restoring = false;
  private readonly automaticFailure = new Map<string, number>();
  private version?: string;
  constructor(readonly data: Workspace, binary: string, failed: () => void) {
    this.scheduleFile = join(data.dir, "paused.json");
    this.pause = readHandoff(data);
    this.localFile = join(data.dir, "local-forwards.json");
    this.localForwards = read(this.localFile, []);
    this.engine = new Engine(binary, data, failed);
    this.terminals = new Terminals(this.engine);
    this.vh = new AccountHost(this.engine);
    this.scheduler = new Scheduler(this);
  }
  async init() {
    const health = await this.engine.call("health");
    check(health.protocol === 1, "请同时更新主机和执行程序。");
    this.version = health.version;
    const machines = await this.engine.call("machine_store_load");
    const desired = this.profiles;
    if (!same(machines.profiles, desired)) {
      await this.engine.call("machine_store_save", { profiles: desired });
    }
  }
  start() {
    if (this.stopped || this.pause === "pending") return;
    if (!this.pause && !this.scheduler.status().running) this.scheduler.start();
    // Pausing automatic work must not break SSH or Very Happy reconnects.
    if (this.stopTimer) return;
    const reconnect = () => {
      void this.vh.restore();
      void this.restore().catch(() => {});
    };
    reconnect();
    this.stopTimer = setInterval(reconnect, 30_000);
  }
  stop() {
    this.stopped = true;
    clearInterval(this.stopTimer);
    this.scheduler.stop();
    this.vh.stop();
    this.engine.close();
  }
  get profiles() { return this.data.get<Profile[]>("profiles", []); }
  get machines(): Profile[] {
    return [
      { host: "localhost", port: "", username: "", local: true, remembered: false },
      ...this.profiles.filter(p => this.active.has(account(p))),
      ...this.vh.status().machines.filter(p => !p.locked).map(p =>
        ({ host: p.name, name: p.name, port: "", username: "Very Happy", veryHappy: p.id, remembered: false })),
    ];
  }

  private async restore() {
    if (this.restoring || this.stopped || this.pause === "pending") return;
    this.restoring = true;
    try {
      const paused = new Set(this.data.get<string[]>("noAutoReconnect", []));
      const profiles = this.profiles.filter(p => !paused.has(account(p)) && !this.active.has(account(p))
        && (this.automaticFailure.get(account(p)) ?? 0) < Date.now()).sort((a,b) => Number(member(a)) - Number(member(b)));
      for (let start = 0; start < profiles.length && !this.stopped; start += 4) {
        await Promise.allSettled(profiles.slice(start, start + 4).map(async profile => {
          try { await this.connect({ ...profile, port: +profile.port, remember: false, interactive: false }, {}, new Set()); }
          catch { this.automaticFailure.set(account(profile), Date.now() + 50_000); }
        }));
      }
    } finally { this.restoring = false; }
  }

  private async connect(args: Args, context: Context, chain: Set<string>): Promise<any> {
    const id = account(args);
    check(!chain.has(id) && chain.size < 8, "入口机器配置循环。");
    chain.add(id);
    const reuse = !args.login && !args.trusted && !args.interactive;
    const saved = this.profiles.find(p => account(p) === id);
    if (reuse && this.active.has(id) && saved && (saved.gatewayId || "") === (args.gatewayId || "") && (saved.proxyJump || "") === (args.proxyJump || "")) {
      try {
        return { ...await this.list(id), remembered: !!this.data.vault.get(id), warning: null };
      } catch { this.active.delete(id); }
    }
    if (args.gatewayId && !this.active.has(args.gatewayId)) {
      const gateway = this.profiles.find(p => account(p) === args.gatewayId);
      check(gateway, "未找到入口机器。");
      await this.connect({ ...gateway, port: +gateway.port, remember: false, interactive: false }, context, chain);
    }
    if (reuse && this.connects.has(id)) return this.connects.get(id);
    check(!this.connects.has(id), "该机器正在连接，请稍后再试。");
    const p = this.engine.call("connect", args, { ...context, event: challenge => {
      if (context.window) this.challenges.set(challenge.id, context.window);
      context.event?.(challenge);
    } });
    this.connects.set(id, p);
    try {
      const listing = await p;
      this.active.add(id);
      this.automaticFailure.delete(id);
      return listing;
    } finally { this.connects.delete(id); }
  }
  private once<T>(key: string, run: () => Promise<T>) {
    const current = this.refreshes.get(key);
    if (current) return current;
    const job = run().finally(() => this.refreshes.delete(key));
    this.refreshes.set(key, job);
    return job;
  }
  async list(machineId: string): Promise<SessionListing> {
    return this.once("list:" + machineId, async () => {
      try {
        const listing = await this.engine.call("list_sessions", { machineId });
        if (this.profiles.some(p => account(p) === machineId)) this.active.add(machineId);
        return listing;
      } catch (error) {
        this.active.delete(machineId);
        throw error;
      }
    });
  }
  async patch(key: string, before: string | null, input: string | null) {
    const task = this.writeQueue.then(async () => {
      check(!this.stopped, "工作区已切换。");
      validate(key, input);
      check(input !== null || !requiredKeys.has(key), "请提交完整的工作区状态。");
      const values = { ...this.data.snapshot.values };
      const saved = values[key] ?? null;
      check(!checkKey(key) || before === saved, "监督脚本已更新，请重新核对。");
      const value = changed(key, before, input, saved);
      validate(key, value);
      if (saved !== value) {
        if (value == null) delete values[key];
        else values[key] = value;
        if (key === "happiest.profiles") {
          const profiles = JSON.parse(value ?? "[]");
          await this.engine.call("machine_store_save", { profiles });
          for (const id of this.active) if (!profiles.some((p: Profile) => account(p) === id)) this.active.delete(id);
        }
        // A coordinator may have updated Spaces during the async profile save.
        if (key === "happiest.profiles") {
          const current = { ...this.data.snapshot.values };
          if (value == null) delete current[key];
          else current[key] = value;
          this.data.save(current);
        } else this.data.save(values);
        if (key === "happiest.profiles" || key === "happiest.noAutoReconnect") void this.restore().catch(() => {});
        if (key === "happiest.spaces" || key === "happiest.experiments.settings") this.scheduler.kick();
      }
      return { value, revision: this.data.snapshot.revision };
    });
    this.writeQueue = task.catch(() => {});
    return task;
  }
  private scheduleStatus() {
    return { ...this.scheduler.status(), pending: this.pause === "pending", local: this.pause === "local" };
  }
  private schedule(args: Args) {
    const copy = receipt(this.data);
    check((args.digest ?? null) === (copy?.digest ?? null) && typeof args.enabled === "boolean", "工作区已变化，请重新校验副本。");
    // A reload or delayed activation is never a reason to undo a manual pause.
    if (args.activate && this.pause !== "pending") return this.scheduleStatus();
    if (this.pause === "pending" || this.pause === "local" || args.local) {
      check(copy && args.source === copy.attempt, "请在原 Mac 的远程工作区中交接调度。");
    }
    if (args.local) check(this.pause === true && !args.enabled && !this.scheduler.busy, "请先暂停主机调度，等待当前任务完成。");
    const next = args.local ? "local" : !args.enabled;
    write(this.scheduleFile, next);
    this.pause = next;
    if (this.pause) this.scheduler.stop();
    this.start();
    return this.scheduleStatus();
  }
  status(since?: number, owner = true) {
    const s = this.data.snapshot;
    const copy = receipt(this.data);
    const values = s.revision === since ? undefined : owner ? s.values :
      Object.fromEntries(Object.entries(s.values).filter(([k]) => !checkKey(k)));
    return { revision: s.revision, updated: s.updated, values,
      version: this.version, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      vh: this.vh.status(), receipt: copy ? { digest: copy.digest } : undefined, scheduler: this.scheduleStatus() };
  }
  reviewing(id: string, except?: string) {
    for (const [window, review] of this.reviews) {
      if (review.expires <= Date.now()) this.reviews.delete(window);
      else if (window !== except && (review.ids.includes(id) || review.ids.includes("*"))) return true;
    }
    return false;
  }
  closed(window: string) {
    this.terminals.close(window);
    this.vh.closed(window);
    this.reviews.delete(window);
    for (const [id, owner] of this.challenges) {
      if (owner === window) {
        this.challenges.delete(id);
        void this.engine.call("answer_ssh_challenge", { id, answers: null }).catch(() => {});
      }
    }
  }

  async tunnel(machineId: string, id: string) {
    const rows = await this.forwards(machineId);
    const forward = rows.find((item: Args) => item.id === id && item.active);
    check(forward, "此转发未启用。");
    const port = machineId === "local" ? forward.remotePort : forward.upstream;
    check(Number.isInteger(port) && port > 0 && port <= 65535, "端口转发暂不可用。");
    return { host:machineId === "local" ? forward.remoteHost : "127.0.0.1", port };
  }
  private async forwards(machineId: string): Promise<Args[]> {
    return machineId === "local" ? this.localForwards : this.engine.call("list_port_forwards", { machineId });
  }
  private async manageForward(command: string, args: Args) {
    if (command === "workspace_forwards") {
      return (await Promise.all(this.machines.map(p => this.forwards(account(p))))).flat().filter(p => p.active);
    }
    if (command === "list_port_forwards") return this.forwards(args.machineId);
    const existing = this.localForwards.find(p => p.id === args.id);
    if (command === "start_port_forward" && args.machineId === "local") {
      const remoteHost = args.remoteHost ?? "127.0.0.1";
      const requested = args.localPort ?? 0;
      check((remoteHost === "localhost" || remoteHost === "::1" || (isIP(remoteHost) === 4 && remoteHost.startsWith("127.")))
        && Number.isInteger(requested) && requested >= 0 && requested <= 65535
        && Number.isInteger(args.remotePort) && args.remotePort > 0 && args.remotePort <= 65535 && this.localForwards.length < 16, "无效的主机端口。");
      check(!requested || !this.localForwards.some(p => p.localPort === requested), "此端口已用于其他转发。");
      const row = { id: randomUUID(), remoteHost, automatic: !requested, localPort: requested || args.remotePort, remotePort: args.remotePort,
        machineId: "local", name: forwardName(args.name), active: true, error: null };
      const next = [...this.localForwards,row];
      write(this.localFile, next);
      this.localForwards = next;
      return row;
    }
    if (!existing) return this.engine.call(command, args);
    if (command === "retry_port_forward") return existing;
    const updated = command === "rename_port_forward" ? { ...existing, name:forwardName(args.name) } : undefined;
    const next = this.localForwards.flatMap(p => p !== existing ? [p] : updated ? [updated] : []);
    write(this.localFile, next);
    this.localForwards = next;
    return updated ?? null;
  }

  async requestTodos(window: string, machineId: string, action: Args, current = () => true) {
    const writer = JSON.stringify([machineId, action.sessionId]);
    const settings = this.data.snapshot.values["happiest.todos.settings"];
    const configured = this.data.get<Args>("todos.settings", {});
    check(configured.enabled && writer === configured.writer, "Todos 写入会话已变化。");
    const saved = this.data.get<Args>("spaces", {}).assignments?.[writer];
    return this.terminals.reserve(writer, window, async () => {
      const listed = await this.list(machineId);
      const live = listed.sessions.find(item => item.id === action.sessionId);
      check(current() && settings === this.data.snapshot.values["happiest.todos.settings"] &&
        !saved?.archive && live && !live.exited && live.activitySource === "cli" && ["idle","background"].includes(live.activity ?? "") &&
        (saved?.session?.createdAt == null || saved.session.createdAt === live.createdAt) &&
        (!saved?.session || (saved.session.machineId === machineId && saved.session.id === action.sessionId && saved.session.agent === live.agent)) &&
        (!saved?.session?.agentSessionId || saved.session.agentSessionId === live.agentSessionId), "请核对 Todos 写入会话。");
      return this.engine.call("todos_action", { machineId, action });
    });
  }

  async request(client: Client, id: string, command: string, args: Args) {
    const { device, window, alive, event } = client;
    authorize(device, command, args);
    check(!this.stopped && alive() && uuid(id) && args && typeof args === "object", "工作区连接已关闭。");
    check(!transfers.has(command), "请使用文件传输通道。");
    if (terminalCommands.has(command)) return this.terminals.call(device.id, id, command, args, client, alive);
    if (command.includes("port_forward") || command === "workspace_forwards") return this.manageForward(command, args);
    switch (command) {
      case "workspace_snapshot": return this.status(args.since, device.role === "owner");
      case "autopilot_check": return this.scheduler.checks.execute(args.id,args.at,args.context);
      case "workspace_patch": return this.patch(args.key, args.before, args.value);
      case "workspace_delivery": return this.terminals.lookup(device.id, args.id);
      case "workspace_schedule": return this.schedule(args);
      case "workspace_review":
        check(Array.isArray(args.ids) && args.ids.length <= 128 && args.ids.every((id: unknown) => id === "*" || uuid(id)), "无效的审批标识。");
        this.reviews.set(window, { ids: args.ids, expires: Date.now() + 12_000 });
        return;
      case "workspace_vh": return this.vh.authorize(window, args, event!);
      case "workspace_vh_list": return this.vh.list(args);
      case "workspace_vh_preview": return this.vh.preview(window, args, event!);
      case "connect": {
        if (device.role !== "owner") {
          const saved = this.profiles.find(p => account(p) === account(args));
          check(saved && (saved.gatewayId || "") === (args.gatewayId || "") && (saved.proxyJump || "") === (args.proxyJump || ""),
            "只可重连已保存的机器和入口，添加登录需要工作区管理员。");
        }
        return this.connect(args, client, new Set());
      }
      case "answer_ssh_challenge":
        check(this.challenges.get(args.id) === window, "请在发起登录的设备上验证。");
        this.challenges.delete(args.id);
        break;
      case "list_sessions": return this.list(args.machineId);
      case "machine_status":
      case "machine_agent_usage": return this.once(command + JSON.stringify(args), () => this.engine.call(command, args));
      case "tied_read_bridges": return this.scheduler.bridges;
      case "tied_exchange":
        if (["ack", "bridge_ack", "reject", "bridge_reject"].includes(args.operation)) {
          check(!this.reviewing(args.payload?.id, window), "另一台设备正在编辑此审批。");
        }
        check(!["room_wake_begin", "room_wake_finish", "room_wake_release", "bridge_sync", "coord_execute", "coord_result"].includes(args.operation), "此操作由主机调度。");
        if (["room_open","room_state","room_answer","room_user","room_import"].includes(args.operation)) this.scheduler.kick();
        break;
      case "todos_action":
        if (args.action?.kind === "requestUpdate") return this.requestTodos(window, args.machineId, args.action, alive);
        if (args.action?.kind === "draft") {
          const writer = this.data.get<Args>("todos.settings", {}).writer;
          check(writer && writer === args.action.writerKey && JSON.parse(writer)[0] === args.machineId, "Todos 写入会话已变化。");
        }
        break;
      case "todos_watch": return this.engine.call(command, args, { ...client, stream: "todos/" + args.id });
      case "todos_unwatch": this.engine.release(window + "/todos/" + args.id); break;
    }
    return this.engine.call(command, args, { ...client, event: undefined });
  }
}
