import { once } from "node:events";
import type { TLSSocket } from "node:tls";
import { createServer } from "node:tls";
import { connect } from "node:net";
import { createReadStream, mkdtempSync, rmSync } from "node:fs";
import { open } from "node:fs/promises";
import { join, basename } from "node:path";
import { createHash, createPrivateKey, randomUUID } from "node:crypto";
import { Host, authorize, type Client } from "./host";
import { check, Devices, type Device, type Identity, privateDir, uuid, type Workspace } from "./storage";
import { empty, prepare, readHandoff, receipt, verify } from "./migration";
import type { Args } from "./engine";

const limit = 48 * 1024 * 1024;
const failure = (error: any) => error?.kind === "hostKey" ? error :
  { kind: "message", message: String(error?.message ?? "无法完成主机操作。").slice(0, 4096) };
const validId = (id: unknown) => { check(uuid(id), "请求标识无效。"); return id; };

class Wire {
  constructor(readonly socket: TLSSocket) {}
  private async bytes(size: number): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let pending = size;
    while (pending) {
      check(!this.socket.destroyed && !this.socket.readableEnded, "连接已关闭。");
      const block: Buffer | null = this.socket.read(Math.min(pending, this.socket.readableLength || 1));
      if (block) { chunks.push(block); pending -= block.length; }
      else await new Promise<void>((resolve, reject) => {
        const next = () => { cleanup(); resolve(); };
        const fail = () => { cleanup(); reject(Error("连接中断。")); };
        const cleanup = () => {
          this.socket.off("readable", next).off("close", fail).off("end", fail);
        };
        this.socket.once("readable", next).once("close", fail).once("end", fail);
      });
    }
    return chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, size);
  }
  async frame(max = limit) {
    const size = (await this.bytes(4)).readUInt32BE();
    check(size > 0 && size <= max, "无效的数据长度。");
    return this.bytes(size);
  }
  async receive(max = limit): Promise<Args> { return JSON.parse((await this.frame(max)).toString()); }
  send(value: unknown) { this.sendFrame(Buffer.from(JSON.stringify(value))); }
  sendFrame(body: Buffer) {
    check(body.length <= limit, "响应过大。");
    if (this.socket.destroyed) return;
    if (this.socket.writableLength > 64 * 1024 * 1024) { this.socket.destroy(); return; }
    const size = Buffer.allocUnsafe(4);
    size.writeUInt32BE(body.length);
    this.socket.write(Buffer.concat([size, body]));
  }
}

type Session = {
  device: Device; host: Host; window: string; wire: Wire; active: boolean;
};
export class Service {
  private readonly sockets = new Set<TLSSocket>();
  private readonly sessions = new Set<Session>();
  private readonly devices: Devices;
  private readonly server;
  private readonly reaper;
  private migrating = false;
  private busy = 0;
  private readonly staging: string;
  private host: Host;
  constructor(private readonly root: string, private readonly binary: string, private readonly identity: Identity & { pem: string },
    workspace: Workspace, private failed: () => void) {
    this.devices = new Devices(root);
    this.host = new Host(workspace, binary, failed);
    this.staging = privateDir(join(root, "transfers"));
    const key = createPrivateKey({ key: Buffer.from(identity.key, "base64"), format: "der", type: "pkcs8" });
    this.server = createServer({
      key: key.export({ format: "pem", type: "pkcs8" }), cert: identity.pem,
      minVersion: "TLSv1.3", handshakeTimeout: 8000,
    }, socket => {
      this.sockets.add(socket);
      socket.setNoDelay(true);
      socket.setTimeout(12000, () => socket.destroy());
      socket.once("close", () => { this.sockets.delete(socket); });
      socket.on("error", () => socket.destroy());
      const wire = new Wire(socket);
      void this.serve(wire).catch(error => {
        if (socket.writable && !socket.destroyed) {
          try { wire.send({ error: failure(error) }); socket.end(); } catch { socket.destroy(); }
        }
      });
    });
    this.server.maxConnections = 192;
    this.reaper = setInterval(() => {
      for (const session of this.sessions) if (this.devices.revoked(session.device)) session.wire.socket.destroy();
    }, 1000);
  }
  async start(address: string, port: number) {
    await this.host.init();
    this.server.listen({ port, host: address });
    await once(this.server, "listening");
    this.host.start();
    return this.server.address();
  }
  stop() {
    clearInterval(this.reaper);
    this.server.close();
    for (const socket of this.sockets) socket.destroy();
    this.host.stop();
  }
  private async serve(wire: Wire) {
    const hello = await wire.receive(8192);
    check(hello.v === 1 && hello.host === this.identity.id, "工作区身份或协议版本不匹配。");
    if (hello.type === "pair") {
      const paired = this.devices.pair(hello.key, hello.name);
      wire.send({ value: paired });
      wire.socket.end();
      return;
    }
    const device = this.devices.verify(hello.device, hello.token);
    check(!this.migrating, "正在校验工作区，请稍后连接。");
    const session: Session = { device, wire, host: this.host, window: randomUUID(), active: true };
    this.sessions.add(session);
    wire.socket.once("close", () => {
      session.active = false;
      this.sessions.delete(session);
      if (hello.type === "control") session.host.closed(session.window);
    });
    const alive = () => session.active && !wire.socket.destroyed && session.host === this.host && !this.devices.revoked(device);
    const value = { v: 1, name: this.identity.name, role: device.role, workspace: basename(this.host.data.dir) };
    wire.send({ value });
    wire.socket.setTimeout(35_000);
    switch (hello.type) {
      case "control": return this.control(session, alive);
      case "transfer": {
        check(device.role !== "view", "当前设备仅有查看权限。");
        wire.socket.setTimeout(600_000);
        this.busy++;
        try { await this.transfer(session, alive); } finally { this.busy--; }
        break;
      }
      case "migration": {
        check(device.role === "owner", "只有工作区管理员可以迁移。");
        wire.socket.setTimeout(180_000);
        await this.migrate(wire, alive);
        break;
      }
      case "tunnel": {
        check(device.role !== "view", "当前设备仅有查看权限。");
        const route = await this.host.tunnel(hello.machineId, validId(hello.id));
        check(alive(), "此设备授权已失效。");
        const upstream = connect({ ...route, allowHalfOpen: true });
        upstream.setNoDelay(true);
        upstream.on("error", () => wire.socket.destroy());
        wire.socket.once("close", () => upstream.destroy());
        upstream.once("close", () => wire.socket.end());
        await once(upstream, "connect");
        wire.send({ value: true });
        wire.socket.setTimeout(0);
        wire.socket.pipe(upstream).pipe(wire.socket);
        return;
      }
      default: throw Error("未知的主机通道。");
    }
    wire.socket.end();
  }
  private async control(session: Session, alive: () => boolean) {
    const { wire, device, window, host } = session;
    const prompts = new Map<string, (yes: boolean) => void>();
    const running = new Set<string>();
    wire.socket.once("close", () => { for (const resolve of prompts.values()) resolve(false); });
    const confirm = (message: string, action: string) => new Promise<boolean>(resolve => {
      if (!alive()) return resolve(false);
      const prompt = randomUUID();
      const timer = setTimeout(() => { prompts.delete(prompt); resolve(false); }, 110_000);
      prompts.set(prompt, yes => { clearTimeout(timer); prompts.delete(prompt); resolve(yes && alive()); });
      wire.send({ prompt, message, action });
    });
    while (alive()) {
      const frame = await wire.receive();
      if (frame.ping === true) { wire.send({ pong: true }); continue; }
      if (frame.prompt) { prompts.get(frame.prompt)?.(frame.accept === true); continue; }
      const id = validId(frame.id);
      check(!running.has(id) && running.size < 256 && !this.migrating, "工作区正忙，请稍后重试。");
      this.busy++;
      running.add(id);
      const client: Client = { window, device, alive, confirm,
        event: data => { if (alive()) wire.send({ event: id, data }); } };
      void host.request(client, id, frame.command, frame.args).then(value => {
        if (alive()) wire.send({ id, value: value ?? null });
      }).catch(error => { if (alive()) wire.send({ id, error: failure(error) }); }).finally(() => { running.delete(id); this.busy--; });
    }
  }

  private async transfer(session: Session, alive: () => boolean) {
    const { wire, host, window } = session;
    const { command, args, size } = await wire.receive(128 * 1024);
    const directory = mkdtempSync(join(this.staging, "file-"));
    const file = join(directory, "data");
    const confirm = async (message: string, action: string) => {
      const prompt = randomUUID();
      wire.send({ prompt, message, action });
      const answer = await wire.receive(1024);
      return alive() && answer.prompt === prompt && answer.accept === true;
    };
    try {
      if (command === "upload") {
        check(Number.isSafeInteger(size) && size >= 0 && size <= 32 * 1024 ** 3, "文件过大。");
        const digest = createHash("sha256");
        const target = await open(file, "wx", 0o600);
        try {
          let left = size;
          while (left) {
            const chunk = await wire.frame(Math.min(left, 256 * 1024));
            digest.update(chunk);
            await target.writeFile(chunk);
            left -= chunk.length;
          }
        } finally { await target.close(); }
        // Even when the last bytes arrived, do not publish before the sender
        // has checked its source file and explicitly committed the transfer.
        const commit = await wire.receive(256);
        check(alive() && commit.sha256 === digest.digest("hex"), "文件传输校验失败，未写入目标。");
        const value = await host.engine.call("upload", args, { file, window, confirm });
        wire.send({ value });
      } else if (command === "download") {
        const length = await host.engine.call("download", args, { file, window });
        check(alive(), "下载已中断。");
        const digest = createHash("sha256");
        wire.send({ value: length });
        for await (const chunk of createReadStream(file, { highWaterMark: 128 * 1024 })) {
          if (!alive()) break;
          digest.update(chunk as Buffer);
          wire.sendFrame(chunk as Buffer);
          if (wire.socket.writableNeedDrain) await new Promise<void>(resolve => {
            const resume = () => {
              wire.socket.off("drain", resume).off("close", resume);
              resolve();
            };
            wire.socket.once("drain", resume).once("close", resume);
          });
        }
        if (alive()) wire.sendFrame(digest.digest());
      } else throw Error("不支持的文件操作。");
    } finally { rmSync(directory, { recursive: true, force: true }); }
  }

  private async migrate(wire: Wire, alive: () => boolean) {
    const args = await wire.receive();
    check(alive() && !this.migrating, "主机工作区正在切换。");
    const original = this.host;
    if (args.action === "verifyCleanup") {
      const saved = verify(original.data, args.digest);
      check(saved.attempt === args.attempt, "迁移批次已变化，已保留本地副本。");
      // Only a host which has actually assumed scheduling can authorize
      // cleanup. A manual pause is fine, an unfinished or returned handoff isn't.
      check(typeof readHandoff(original.data) === "boolean", "请先在原 Mac 上将调度交给主机，再清除本地副本。");
      wire.send({ value: saved });
      return;
    }
    if (args.action === "verify" || (args.action === "copy" && receipt(original.data)?.digest === args.digest && args.digest)) {
      if (args.action === "copy") {
        const existing = verify(original.data, args.digest);
        check(existing.attempt === args.attempt && existing.credentials === Object.keys(args.credentials ?? {}).length, "已有副本的凭据选择不同。请在远程工作区登录。");
      }
      wire.send({ value: verify(original.data, args.digest) });
      return;
    }
    if (args.action === "preview") {
      wire.send({ value: { empty: empty(original.data), receipt: receipt(original.data) } });
      return;
    }
    check(args.action === "copy" && !this.migrating && alive(), "迁移任务已过期。");
    const revision = original.data.snapshot.revision;
    const idle = () => this.busy === 0 && !original.engine.busy && original.data.snapshot.revision === revision;
    check(idle(), "主机正在操作工作区，请关闭其他窗口后重试。");
    this.migrating = true;
    try {
      const staged = prepare(this.root, original.data, args);
      let next: Host | undefined;
      try {
        next = new Host(staged.workspace, this.binary, this.failed);
        await next.init();
        check(alive() && idle() && empty(original.data), "迁移时主机状态已变化，请重新核对。");
        staged.commit();
      } catch (error) { next?.stop(); staged.rollback(); throw error; }
      for (const other of this.sessions) if (other.wire !== wire) other.wire.socket.destroy();
      original.stop();
      this.host = next;
      next.start();
      wire.send({ value: staged.saved });
    } finally { this.migrating = false; }
  }
}
