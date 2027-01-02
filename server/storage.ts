import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, X509Certificate } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync,
  statSync, writeFileSync, chmodSync, lstatSync, readdirSync } from "node:fs";
import { isIP } from "node:net";
import { dirname, join } from "node:path";
import { execFileSync } from "node:child_process";
import { checkKey, checkPrefix, sharedKey, type SharedValues } from "../src/workspace-keys";

export const sha = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");
export const secret = () => randomBytes(32).toString("base64url");
export const uuid = (id: unknown): id is string => typeof id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
export function check(valid: unknown, reason: string): asserts valid { if (!valid) throw Error(reason); }

export function privateDir(dir: string) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const st = lstatSync(dir);
  check(st.isDirectory() && st.uid === process.getuid?.() && !(st.mode & 0o077), "Use a private, user-owned workspace directory (0700).");
  return dir;
}
export function read<T>(path: string, fallback?: T): T {
  try { return JSON.parse(readFileSync(path, "utf8")); }
  catch (e: any) {
    if (e.code === "ENOENT" && fallback !== undefined) return fallback;
    throw Error("无法读取工作区文件 " + path);
  }
}
export function write(path: string, data: unknown) {
  const temp = path + "." + randomUUID() + ".tmp";
  try {
    const fd = openSync(temp, "wx", 0o600);
    try { writeFileSync(fd, JSON.stringify(data)); fsyncSync(fd); }
    finally { closeSync(fd); }
    renameSync(temp, path);
    const directory = openSync(dirname(path), "r");
    try { fsyncSync(directory); } finally { closeSync(directory); }
  } finally { rmSync(temp, { force: true }); }
}
export function lock(dir: string) {
  const path = join(dir, "running.pid");
  const previous = read<number>(path, -1);
  if (previous > 0) {
    try { process.kill(previous, 0); throw Error("此工作区已有主机在运行。"); }
    catch (e: any) { if (e.code !== "ESRCH") throw e; }
    rmSync(path, { force: true });
  }
  writeFileSync(path, String(process.pid), { flag: "wx", mode: 0o600 });
  process.once("exit", () => { if (read(path, 0) === process.pid) rmSync(path, { force: true }); });
}

export type Role = "owner" | "control" | "view";
export type Device = { id: string; name: string; role: Role; created: number; tokenHash: string };
export type Identity = { id: string; name: string; cert: string; key: string };
export function identity(dir: string, binary: string, name: string) {
  const path = join(dir, "identity.json");
  if (!existsSync(path)) {
    const keys = JSON.parse(execFileSync(binary, ["--identity"], { encoding: "utf8" }));
    const record: Identity = { ...keys, id: randomUUID(), name: name.slice(0, 80) };
    writeFileSync(path, JSON.stringify(record), { mode: 0o600, flag: "wx" });
  }
  const host = read<Identity>(path);
  const der = Buffer.from(host.cert, "base64");
  return { ...host, pem: new X509Certificate(der).toString(), fingerprint: sha(der) };
}
function invitationAddress(value: string) {
  const parts = value.match(/^(\[[\da-f:]+\]|[a-z\d.-]+):(\d{1,5})$/i);
  if (!parts || +parts[2] < 1 || +parts[2] > 65535) return false;
  const host = parts[1];
  if (host.startsWith("[")) {
    const ip = host.slice(1,-1);
    return isIP(ip) === 6 && /[1-9a-f]/i.test(ip) && !/^ff/i.test(ip);
  }
  if (isIP(host) === 4) {
    const first = Number(host.split(".")[0]);
    return host !== "0.0.0.0" && (first < 224 || first > 239);
  }
  return host.length <= 253 && /[a-z]/i.test(host) && host.replace(/\.$/,"").split(".").every(
    label => label.length > 0 && label.length <= 63 && !label.startsWith("-") && !label.endsWith("-"));
}
export class Devices {
  private readonly grants: string;
  private readonly devices: string;
  constructor(dir: string) {
    this.grants = privateDir(join(dir, "invitations"));
    this.devices = privateDir(join(dir, "devices"));
  }
  offer(host: Identity, address: string, role: Role) {
    check(["owner", "control", "view"].includes(role), "Expected --role owner, control or view.");
    check(invitationAddress(address), "请填写客户端可以访问的 IP 或主机名和端口，例如 --address my-pc:46987。");
    for (const file of readdirSync(this.grants)) {
      if (!/^[\da-f]{64}$/.test(file)) continue;
      const path = join(this.grants,file);
      const previous = read<{expires:number} | null>(path,null);
      if (previous && previous.expires <= Date.now()) rmSync(path,{force:true});
    }
    const key = secret();
    const expires = Date.now() + 10 * 60_000;
    write(join(this.grants, sha(key)), { role, expires });
    return "happiest-ws1." + Buffer.from(JSON.stringify({ id: host.id, name: host.name, cert: host.cert, key, address, role, expires })).toString("base64url");
  }
  pair(key: unknown, name: unknown) {
    check(typeof key === "string" && key.length === 43, "无效的配对邀请。");
    const path = join(this.grants, sha(key));
    const grant = read<{ expires: number; role: Role } | null>(path, null);
    check(grant && grant.expires > Date.now(), "配对邀请无效、已使用或已过期。");
    check(typeof name === "string" && name.trim() && name.length <= 80 && !/[\x00-\x1f\x7f]/.test(name), "请输入设备名称。");
    rmSync(path);
    const token = secret();
    const device: Device = { name: name.trim(), id: randomUUID(), tokenHash: sha(token), role: grant.role, created: Date.now() };
    write(join(this.devices, device.id), device);
    return { id: device.id, token, role: device.role };
  }
  verify(id: unknown, token: unknown) {
    check(uuid(id) && typeof token === "string" && token.length === 43, "设备未配对。");
    const device = read<Device | null>(join(this.devices, id), null);
    check(device && device.tokenHash === sha(token), "此设备的授权已撤销。请重新配对。");
    return device;
  }
  revoked(device: Device) { return !existsSync(join(this.devices, device.id)); }
  revoke(id: string) { check(uuid(id), "Invalid device ID."); rmSync(join(this.devices, id)); }
  list() {
    const { readdirSync } = require("node:fs") as typeof import("node:fs");
    return readdirSync(this.devices).filter(uuid).map(id => {
      const { name, role, created } = read<Device>(join(this.devices, id));
      return { id, name, role, created };
    });
  }
}

/** The master key may be provisioned separately by a service manager. A
 * missing or replaced key must never silently reset the host's credentials. */
export class Vault {
  private readonly key: Buffer;
  private readonly path: string;
  private readonly records: Map<string, unknown>;
  constructor(dir: string, keyFile: string, create: boolean) {
    this.path = join(dir, "vault.json");
    check(create ? !existsSync(this.path) : existsSync(this.path), "主机凭据库缺失或已存在，请检查工作区目录。");
    if (create && !existsSync(keyFile) && !process.env.HAPPIEST_KEY_FILE) {
      writeFileSync(keyFile, randomBytes(32), { flag: "wx", mode: 0o600 });
    }
    const info = lstatSync(keyFile);
    check(info.isFile() && info.uid === process.getuid?.() && !(info.mode & 0o077) && info.size === 32, "主机密钥需为当前用户的 32 字节私有文件。");
    this.key = readFileSync(keyFile);
    if (create) { this.records = new Map(); this.persist(this.records); return; }
    const record = read<{ iv: string; tag: string; ciphertext: string }>(this.path);
    const decipher = createDecipheriv("aes-256-gcm", this.key, Buffer.from(record.iv, "base64"));
    decipher.setAuthTag(Buffer.from(record.tag, "base64"));
    const data = Buffer.concat([decipher.update(Buffer.from(record.ciphertext, "base64")), decipher.final()]);
    try { this.records = new Map(JSON.parse(data.toString())); } finally { data.fill(0); }
  }
  get size() { return this.records.size; }
  get(account: string) { return this.records.get(account); }
  set(account: string, credential?: unknown) {
    const next = new Map(this.records);
    if (credential === undefined) next.delete(account);
    else next.set(account, credential);
    this.persist(next);
  }
  private persist(next: Map<string, unknown>) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    const data = Buffer.concat([cipher.update(JSON.stringify([...next])), cipher.final()]);
    write(this.path, { iv: iv.toString("base64"), ciphertext: data.toString("base64"), tag: cipher.getAuthTag().toString("base64") });
    this.records.clear();
    for (const row of next) this.records.set(...row);
  }
}

export type Snapshot = { revision: number; values: SharedValues; updated: number };
export function validate(key: string, value: string | null) {
  check(sharedKey(key), "不支持同步此设置。");
  if (value == null) return;
  check(typeof value === "string" && Buffer.byteLength(value) <= 6 * 1024 * 1024, "工作区设置过大。");
  const parsed = JSON.parse(value);
  if (checkKey(key)) {
    check(key === checkPrefix + parsed.id && typeof parsed.source === "string" && Buffer.byteLength(parsed.source) <= 32768
      && parsed.source.trim() && Number.isFinite(parsed.at) && Number.isFinite(parsed.next)
      && [0,1,5,15,60,360,1440].includes(parsed.interval) && ["always","idle","attention"].includes(parsed.condition)
      && Number.isInteger(parsed.failures) && Array.isArray(parsed.history) && parsed.history.length <= 20, "Autopilot 检查格式无效。");
  }
  if (key === "happiest.spaces") {
    check(Array.isArray(parsed.items) && parsed.items.length <= 1024 && parsed.items.some((s: any) => s.id === "default")
      && parsed.assignments && typeof parsed.assignments === "object" && Array.isArray(parsed.ties) && !("active" in parsed), "Space 数据无效。");
  }
  if (key === "happiest.profiles") {
    check(Array.isArray(parsed) && parsed.length <= 256 && parsed.every(p =>
      !p.local && !p.veryHappy && !p.syncMac && typeof p.host === "string" && typeof p.username === "string" &&
      Number.isInteger(Number(p.port)) && +p.port > 0 && +p.port <= 65535 && !("password" in p || "privateKey" in p || "login" in p)),
    "机器配置无效。");
  }
}
export class Workspace {
  readonly vault: Vault;
  private readonly file: string;
  snapshot: Snapshot;
  constructor(readonly dir: string, readonly keyFile: string, create = false) {
    this.file = join(dir, "workspace.json");
    check(create ? !existsSync(this.file) : existsSync(this.file), "工作区快照缺失或已存在，请检查主机数据目录。");
    this.vault = new Vault(dir, keyFile, create);
    if (create) write(this.file, { revision: 0, values: {}, updated: 0 });
    this.snapshot = read<Snapshot>(this.file);
    check(Number.isSafeInteger(this.snapshot.revision) && this.snapshot.revision >= 0 &&
      Number.isFinite(this.snapshot.updated) && this.snapshot.values && typeof this.snapshot.values === "object" &&
      !Array.isArray(this.snapshot.values), "工作区快照无效。");
    for (const [key, raw] of Object.entries(this.snapshot.values)) validate(key, raw);
  }
  save(values: SharedValues) {
    const next = { revision: this.snapshot.revision + 1, values, updated: Date.now() };
    check(Buffer.byteLength(JSON.stringify(next)) <= 12 * 1024 * 1024, "工作区设置超出容量。");
    write(this.file, next);
    this.snapshot = next;
  }
  get<T>(key: string, initial: T): T {
    const raw = this.snapshot.values["happiest." + key];
    return raw == null ? initial : JSON.parse(raw);
  }
}
