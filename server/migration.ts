import { isDeepStrictEqual as same } from "node:util";
import { basename, join } from "node:path";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { check, privateDir, read, sha, uuid, validate, Workspace, write } from "./storage";
import { checkKey, schedulerKey, type SharedValues } from "../src/workspace-keys";
import type { Args } from "./engine";

export type Receipt = { id: string; attempt: string; digest: string; created: number; profiles: number; credentials: number; localSessions: number };
export function activeWorkspace(root: string) {
  const path = join(root, "active.json");
  const id = read<string>(path, "");
  const current = id || randomUUID();
  check(uuid(current), "主机工作区索引无效。");
  const workspaces = privateDir(join(root, "workspaces"));
  if (!id) check(!existsSync(path) && !readdirSync(workspaces).length, "主机工作区索引缺失，请恢复 active.json 后再试。");
  const dir = join(workspaces, current);
  if (id) check(existsSync(dir), "找不到当前工作区，请检查数据目录。");
  const result = new Workspace(privateDir(dir), process.env.HAPPIEST_KEY_FILE || join(root, "master.key"), !id);
  if (!id) write(path, current);
  if (existsSync(join(dir,"source.json")) || existsSync(join(dir,"copied-accounts.json")) || receipt(result)) {
    check(receipt(result)?.id === current && existsSync(join(dir,"source.json")), "工作区迁移记录不完整，请恢复备份。");
    readHandoff(result);
  }
  return result;
}
export function readHandoff(workspace: Workspace) {
  const path = join(workspace.dir,"paused.json");
  const pause = receipt(workspace) ? read<unknown>(path) : read<unknown>(path,false);
  check(typeof pause === "boolean" || pause === "pending" || pause === "local", "后台调度状态无效。");
  return pause;
}
export function receipt(workspace: Workspace): Receipt | undefined {
  return read<Receipt | null>(join(workspace.dir, "receipt.json"), null) ?? undefined;
}
export function verify(workspace: Workspace, expected: string, staging = false) {
  const saved = receipt(workspace);
  check(saved && saved.digest === expected, "找不到对应的工作区副本。");
  const snapshot = read<string>(join(workspace.dir, "source.json"));
  check(sha(snapshot) === saved.digest, "远程副本校验失败。本地工作区保持不变。");
  // Reload from disk as well as checking the immutable source. An unreadable
  // live workspace or vault must never authorize a cleanup on a client.
  check(basename(workspace.dir) === saved.id && uuid(saved.attempt) &&
    (staging || read(join(workspace.dir, "..", "..", "active.json")) === saved.id), "已切换工作区，请重新选择主机。");
  readHandoff(workspace);
  const live = new Workspace(workspace.dir, workspace.keyFile);
  const original = JSON.parse(snapshot);
  const accounts = read<string[]>(join(workspace.dir, "copied-accounts.json"));
  check(accounts.length === saved.credentials && accounts.every(key => live.vault.get(key)), "部分登录已移除。请核对主机凭据，本地原件已保留。");
  check(live.snapshot.revision > 0 && Object.hasOwn(live.snapshot.values, "happiest.profiles")
    && Object.keys(original.values).every(key => Object.hasOwn(live.snapshot.values, key)), "远程工作区缺少已复制的数据。");
  const machines = read<Args>(join(workspace.dir, "machines.json"));
  check(Array.isArray(machines.profiles) && same(machines.profiles, live.get("profiles", []))
    && Array.isArray(read(join(workspace.dir, "port-forwards.json")))
    && read(join(workspace.dir, "session-removals.json")) && read(join(workspace.dir, "scheduler.json")),
    "主机配置不完整，请保留本地工作区。");
  return saved;
}
export function empty(workspace: Workspace) {
  if (receipt(workspace) || workspace.vault.size) return false;
  const blank = (value: any) => !!value && typeof value === "object" && !Object.keys(value).length;
  for (const [key, text] of Object.entries(workspace.snapshot.values)) {
    const data = JSON.parse(text);
    if (blank(data)) continue;
    if (key === "happiest.spaces") {
      const { items, views, updatedAt, ...rest } = data;
      const standard = same(items, [{ id:"default", name:"默认空间" }]) && !updatedAt
        && (blank(views) || same(views, { default:{ group:"all", tag:"" } }));
      if (standard && Object.values(rest).every(blank)) continue;
    }
    if (key === "happiest.todos.settings" && same(data,
      { enabled:false, writer:"", model:"off", scheduled:false, time:"09:00" })) continue;
    if (key === "happiest.experiments.settings" && same(data, { enabled:false, provider:"claude" })) continue;
    return false;
  }
  const machines = read<Args>(join(workspace.dir, "machines.json"), {});
  if (machines.profiles?.length || !blank(machines.hostKeys ?? {})) return false;
  return ["port-forwards", "local-forwards", "session-removals", "overleaf-accounts", "scheduler"].every(
    name => blank(read(join(workspace.dir, name + ".json"), {})));
}

function remap(key: string, mac: string) {
  if (!key.startsWith('["local",')) return key;
  try {
    const parsed = JSON.parse(key);
    if (Array.isArray(parsed) && parsed.length === 2 && parsed[0] === "local") return JSON.stringify([mac, parsed[1]]);
  } catch { /* ordinary text */ }
  return key;
}
function fromMac(value: any, mac: string, field = ""): any {
  if (typeof value === "string") {
    if (["machineId", "machine", "experiments.machines", "noAutoReconnect"].includes(field) && value === "local") return mac;
    return ["key", "writer", "from", "to", "liaison", "sessionKey", "session", "sessionRemovals", "pinnedSessions", "targetKey"].includes(field)
      ? remap(value, mac) : value;
  }
  if (Array.isArray(value)) return value.map(item => fromMac(item, mac, field));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [remap(key, mac), fromMac(item, mac, key)]));
}

export function prepare(root: string, original: Workspace, args: Args) {
  const { snapshot, digest, credentials, attempt } = args;
  check(uuid(attempt) && credentials && !Array.isArray(credentials) && typeof credentials === "object", "请重新预览迁移。");
  check(typeof snapshot === "string" && Buffer.byteLength(snapshot) < 15 * 1024 * 1024 && sha(snapshot) === digest, "本地副本校验失败。");
  const { version, values, machines, forwards, removals, scheduler } = JSON.parse(snapshot);
  check(version === 1 && machines && Array.isArray(machines.profiles) && Array.isArray(forwards) && values && removals, "不兼容的工作区副本。");
  check(empty(original), "远程工作区已有内容。为保护两边数据，请在主机创建空工作区后再迁移。");
  const id = randomUUID();
  const mac = "source-mac:" + id;
  const next: SharedValues = {};
  for (const [key, value] of Object.entries(values)) {
    check(typeof value === "string", "配置格式无效。");
    const data = JSON.parse(value);
    if (key === "happiest.spaces") delete data.active;
    // Permission to run a local script on the Mac does not transfer to Linux.
    if (checkKey(key)) data.requiresApproval = true;
    next[key] = JSON.stringify(fromMac(data, mac, key.slice(9)));
    validate(key, next[key]);
  }
  const history: SharedValues = {};
  for (const [key, value] of Object.entries(scheduler ?? {})) {
    check(schedulerKey(key) && typeof value === "string" && value.length <= 1024 * 1024, "无法迁移调度历史。");
    if (key === "happiest.todos.schedules") {
      for (const [writer, date] of Object.entries(JSON.parse(value))) {
        check(typeof date === "string" && /^\d{4}-\d{1,2}-\d{1,2}$/.test(date), "Todos 调度记录无效。");
        history["scheduled:" + remap(writer, mac)] = date.split("-").map(part => part.padStart(2,"0")).join("-");
      }
    } else history[key] = value;
  }
  const accounts = new Set<string>(machines.profiles.map((p: Args) => JSON.stringify([p.host.trim().toLowerCase(), +p.port, p.username.trim()])));
  const profiles = machines.profiles.map((p: Args) => ({
    ...p, remembered: Object.hasOwn(credentials, JSON.stringify([p.host.trim().toLowerCase(), +p.port, p.username.trim()])),
  }));
  next["happiest.profiles"] = JSON.stringify(profiles);
  validate("happiest.profiles", next["happiest.profiles"]);
  check(Object.entries(removals).every(([, pending]) => pending === false), "有尚未处理完的旧会话移除请求，请先完成本地处理。");
  const removed = Object.fromEntries(Object.keys(removals).map(key => [remap(key, mac), false]));
  const dir = privateDir(join(root, "workspaces", id));
  try {
    check(existsSync(original.keyFile), "主机密钥已丢失，无法复制。");
    const workspace = new Workspace(dir, original.keyFile, true);
    write(join(dir, "source.json"), snapshot);
    const overleaf: Args[] = [];
    const copied = new Map<string, unknown>();
    for (const [key, data] of Object.entries<Args>(credentials)) {
      if (key.startsWith("overleaf:")) {
        const { account, login } = data;
        const url = new URL(account.server);
        check(key === "overleaf:" + account.id && url.protocol === "https:" && account.server === url.origin + "/"
          && account.id.startsWith(account.server + "#") && typeof account.label === "string"
          && typeof login.cookie === "string" && login.cookie.trim().length && login.cookie.length <= 8192,
          "Overleaf 账户与服务器不匹配。");
        overleaf.push({ id: account.id, server: account.server, label: account.label });
        copied.set(key, { cookie: login.cookie });
      } else {
        check((accounts.has(key) || key === "very-happy.web.v1") &&
          ((data.method === "password" && typeof data.password === "string")
           || (key !== "very-happy.web.v1" && data.method === "key" && typeof data.privateKey === "string" && typeof data.passphrase === "string")),
          "凭据与工作区不匹配。");
        copied.set(key, data);
      }
    }
    const files = { "copied-accounts.json": [...copied.keys()], "overleaf-accounts.json": overleaf, "machines.json": { version: 1, profiles, hostKeys: machines.hostKeys ?? {} },
      "port-forwards.json": forwards, "session-removals.json": removed, "scheduler.json": history, "paused.json": "pending" };
    for (const [file, content] of Object.entries(files)) {
      write(join(dir, file), content);
      check(JSON.stringify(read(join(dir, file))) === JSON.stringify(content), "远程机器列表校验失败。");
    }
    for (const [account, login] of copied) workspace.vault.set(account, login);
    workspace.save(next);
    const checked = new Workspace(dir, original.keyFile);
    check(JSON.stringify(checked.snapshot.values) === JSON.stringify(next), "远程配置校验失败。");
    for (const [account, login] of copied) {
      check(JSON.stringify(checked.vault.get(account)) === JSON.stringify(login), "远程凭据校验失败。");
    }
    const restored = checked.get<Args>("spaces", {});
    const localSessions = Object.values<Args>(restored.assignments ?? {}).filter(item => item.session?.machineId === mac).length;
    write(join(dir, "receipt.json"), { id, attempt, digest, created: Date.now(), profiles: profiles.length,
      credentials: Object.keys(credentials).length, localSessions } satisfies Receipt);
    const saved = verify(checked, digest, true);
    return {
      workspace: checked, saved,
      commit: () => write(join(root, "active.json"), id),
      rollback: () => rmSync(dir, { recursive: true, force: true }),
    };
  } catch (e) { rmSync(dir, { recursive: true, force: true }); throw e; }
}
