import { VeryHappySocket } from "./very-happy-socket";
import nacl from "tweetnacl";
import { io, type Socket } from "socket.io-client";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
export function encode(bytes: Uint8Array) {
  let text = "";
  for (let i = 0; i < bytes.length; i += 16384) text += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(text);
}
const decode = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const rateLimitMessages = ["RPC rate limit reached", "RPC account rate limit reached"];
// One account shares a token bucket across all machines: on average one RPC
// per 250 ms, with a short burst. Foreground calls (opening or closing a
// terminal) take the next token before queued background polling.
const rpcSpacingMs = 250;
const rpcBurst = 3;
export type Priority = "foreground" | "background";
type Waiter = { priority: Priority; deadline: number; grant: (ok: boolean) => void };

export function isVeryHappyRateLimit(error: unknown) {
  const message = error && typeof error === "object" && "message" in error ? String(error.message) : String(error);
  return rateLimitMessages.some(value => message.includes(value));
}
async function hmac(key: Uint8Array, data: Uint8Array) {
  const material = await crypto.subtle.importKey("raw", key.slice(), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", material, data.slice()));
}

// Very Happy uses a legacy secretbox or a machine-specific AES key, sealed to
// the account content key. A malformed envelope must never fall back to legacy.
export async function machineCipher(secret: string, envelope?: string | null) {
  const seed = decode(secret);
  if (seed.length !== 32) throw Error("Invalid account key");
  let aes: CryptoKey | undefined;
  if (envelope != null) {
    const root = await hmac(encoder.encode("Happy EnCoder Master Seed"), seed);
    const child = await hmac(root.slice(32), encoder.encode("\0content"));
    const privateKey = nacl.hash(child.slice(0, 32)).slice(0, 32);
    const box = decode(envelope);
    const key = box[0] === 0 && box.length === 105 && nacl.box.open(box.slice(57), box.slice(33, 57), box.slice(1, 33), privateKey);
    if (!key) throw Error("Invalid machine key");
    aes = await crypto.subtle.importKey("raw", key.slice(), "AES-GCM", false, ["encrypt", "decrypt"]);
  }
  return {
    async seal(value: unknown) {
      const plain = encoder.encode(JSON.stringify(value));
      if (!aes) {
        const nonce = nacl.randomBytes(24);
        return encode(new Uint8Array([...nonce, ...nacl.secretbox(plain, nonce, seed)]));
      }
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const body = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, aes, plain);
      return encode(new Uint8Array([0, ...iv, ...new Uint8Array(body)]));
    },
    async open(value: string) {
      const bytes = decode(value);
      const plain = aes ? bytes[0] === 0 && await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(1, 13) }, aes, bytes.slice(13))
        : nacl.secretbox.open(bytes.slice(24), bytes.slice(0, 24), seed);
      if (!plain) throw Error("Invalid encrypted response");
      return JSON.parse(decoder.decode(plain));
    },
  };
}

export type SessionIndex = { secret: string; sessions: Array<{
  id: string; active: boolean; metadata: string; dataEncryptionKey?: string | null;
}> };
export async function agentSessions(index: SessionIndex, machine: string) {
  const rows = await Promise.all(index.sessions.map(async row => {
    if (!/^[a-zA-Z0-9_-]+$/.test(row.id)) return;
    try {
      const cipher = await machineCipher(index.secret, row.dataEncryptionKey);
      const meta = await cipher.open(row.metadata);
      if (meta?.machineId !== machine || meta.flavor === "terminal-mirror") return;
      const label = String(meta.summary?.text || meta.name || meta.path || row.id);
      return { id: row.id, label, active: row.active, flavor: String(meta.flavor || "Agent") };
    } catch { return null; }
  }));
  return {
    sessions: rows.filter(row => row != null).sort((a, b) => Number(b.active) - Number(a.active)),
    unreadable: rows.filter(row => row === null).length,
  };
}

type Cipher = Awaited<ReturnType<typeof machineCipher>>;
type Frame = { machineId: string; terminalId: string; data: string; seq: number; enc?: boolean };
type Stream = { machine: string; cols: number; rows: number; binary: boolean; sequence: number; early: Frame[]; writes: Promise<void>; owned: boolean };
export type Account = { nativeSocket?: boolean; token: string; secret: string; machines: {
  id: string; metadata: string; active: boolean; dataEncryptionKey?: string;
}[] };
export type Request = { op: string; terminalId: string; command?: string; input?: string; timeout: number;
  cols: number; rows: number; data: string; binary?: boolean; existing?: boolean; attachTmux?: {id: string; name: string};
  priority?: Priority };

export class VeryHappy {
  private socket: Socket;
  private streams = new Map<string, Stream>();
  private keys = new Map<string, Cipher>();
  private tokens = rpcBurst;
  private refilledAt = Date.now();
  private waiting: Waiter[] = [];
  private pumpTimer?: ReturnType<typeof setTimeout>;
  private rateLimitUntil = 0;
  constructor(token: string, private output: (id: string, data?: string) => Promise<void>, nativeSocket = false, hostCookie?: string) {
    this.socket = io("https://veryhappy.dev", {
      ...(hostCookie ? { extraHeaders: { Cookie: hostCookie } } : {}),
      path: "/v1/updates", forceNew: true, transports: nativeSocket ? [VeryHappySocket] : ["websocket"], autoConnect: false,
      auth: { token, clientType: "user-scoped", happyClient: "desktop/0.4.4", appState: "active" },
    });
    this.socket.on("terminal-output", (frame: Frame) => this.frame(frame));
    this.socket.on("terminal-exit", ({ machineId, terminalId }) => {
      const stream = this.streams.get(terminalId);
      if (stream && stream.machine === machineId) void stream.writes.then(() => {
        if (this.streams.get(terminalId) === stream) this.end(terminalId);
      });
    });
    this.socket.on("disconnect", () => { for (const id of this.streams.keys()) this.end(id); });
  }

  async connect(account: Account) {
    const machines = await Promise.all(account.machines.map(async row => {
      try {
        const key = await machineCipher(account.secret, row.dataEncryptionKey);
        const metadata = row.metadata && await key.open(row.metadata);
        this.keys.set(row.id, key);
        return { id: row.id, active: row.active, name: String(metadata?.displayName || metadata?.host || row.id) };
      } catch { return { id: row.id, active: false, name: row.id, locked: true }; }
    }));
    await new Promise<void>((resolve, reject) => {
      const ready = () => { this.socket.off("connect_error", failed); resolve(); };
      const failed = (error: Error) => { this.socket.off("connect", ready); reject(error); };
      this.socket.once("connect", ready).once("connect_error", failed).connect();
    });
    return machines;
  }
  onAccessDenied(notify: () => void) {
    this.socket.on("connect_error", error => {
      if (error.message !== "VH_NETWORK_RESTRICTED") return;
      this.socket.disconnect();
      notify();
    });
  }
  dispose() {
    this.socket.disconnect();
    this.keys.clear();
    clearTimeout(this.pumpTimer);
    for (const waiter of this.waiting.splice(0)) waiter.grant(false);
  }
  private end(id: string) {
    const stream = this.streams.get(id);
    this.streams.delete(id);
    if (stream) void stream.writes.then(() => this.output(id)).catch(() => {});
  }
  private frame(frame: Frame) {
    const stream = this.streams.get(frame.terminalId);
    if (!stream || stream.machine !== frame.machineId) return;
    if (stream.sequence < 0) { stream.early.push(frame); return; }
    const id = frame.terminalId;
    // The daemon can emit output before open-terminal has enabled encryption.
    // Recover those bytes from its encrypted ring. Serialize live frames behind
    // the replay so an overlap is discarded against the updated sequence.
    stream.writes = stream.writes.then(async () => {
      if (this.streams.get(id) !== stream || frame.seq <= stream.sequence) return;
      if (!frame.enc || frame.seq !== stream.sequence + 1) {
        await this.catchUp(id, stream, frame.seq);
        return;
      }
      await this.writeFrame(id, stream, frame);
    }).catch(() => {
      if (this.streams.get(id) === stream) this.end(id);
    });
  }

  private async writeFrame(id: string, stream: Stream, chunk: { seq: number; data: string }) {
    if (chunk.seq !== stream.sequence + 1) throw Error("Incomplete terminal replay");
    const data = await this.keys.get(stream.machine)!.open(chunk.data);
    if (this.streams.get(id) !== stream) return;
    await this.output(id, data);
    stream.sequence = chunk.seq;
  }

  private async catchUp(id: string, stream: Stream, missing: number) {
    const reply = await this.rpc(stream.machine, "open-terminal", {
      terminalId: id, cols: stream.cols, rows: stream.rows, fromSeq: stream.sequence,
      streamMode: "lines", resub: true, attachOnly: true, encStream: true,
    }, 20000, "foreground");
    if (this.streams.get(id) !== stream) return;
    if (reply.terminalId !== id || !reply.encStream || !Number.isSafeInteger(reply.seq)) {
      throw Error("Invalid terminal recovery response");
    }
    if (reply.mode === "snapshot" && !stream.binary) {
      // A screen can be rebuilt after ring eviction. Binary services require
      // every byte and must never receive a terminal screen as file data.
      const snapshot = await this.keys.get(stream.machine)!.open(reply.data);
      if (this.streams.get(id) !== stream) return;
      await this.output(id, btoa("\x1bc" + atob(snapshot)));
      stream.sequence = reply.seq;
      return;
    }
    if (reply.mode !== "replay" || !Array.isArray(reply.chunks) || reply.seq < missing) {
      throw Error("Terminal replay unavailable");
    }
    for (const chunk of reply.chunks) {
      if (this.streams.get(id) !== stream) return;
      await this.writeFrame(id, stream, chunk);
    }
    if (stream.sequence !== reply.seq) throw Error("Incomplete terminal replay");
  }

  // Tokens accrue only outside a server cooldown, so the average rate never
  // rises and a burst cannot follow a rate limit.
  private refill(now: number) {
    const from = Math.max(this.refilledAt, this.rateLimitUntil);
    if (now <= from) return;
    this.tokens = Math.min(rpcBurst, this.tokens + (now - from) / rpcSpacingMs);
    this.refilledAt = now;
  }

  private pump() {
    clearTimeout(this.pumpTimer);
    this.pumpTimer = undefined;
    const now = Date.now();
    this.refill(now);
    // Fail a call that cannot start a second before its deadline, as before.
    const start = Math.max(now, this.rateLimitUntil);
    for (const waiter of this.waiting.filter(item => start + 1000 >= item.deadline)) {
      this.waiting.splice(this.waiting.indexOf(waiter), 1);
      waiter.grant(false);
    }
    while (this.waiting.length && this.tokens >= 1 && now >= this.rateLimitUntil) {
      const first = this.waiting.findIndex(item => item.priority === "foreground");
      this.tokens -= 1;
      this.waiting.splice(Math.max(first, 0), 1)[0].grant(true);
    }
    if (!this.waiting.length) return;
    const ready = Math.max(now, this.rateLimitUntil) + Math.max(0, 1 - this.tokens) * rpcSpacingMs;
    const expires = Math.min(...this.waiting.map(item => item.deadline - 1000));
    this.pumpTimer = setTimeout(() => this.pump(), Math.max(0, Math.min(ready, expires) - now));
  }

  private slot(priority: Priority, deadline: number) {
    return new Promise<boolean>(grant => {
      this.waiting.push({ priority, deadline, grant });
      this.pump();
    });
  }

  async rpc(machine: string, method: string, payload: object, timeout = 20000, priority: Priority = "background") {
    const key = this.keys.get(machine);
    if (!key || !this.socket.connected) throw Error("Very Happy disconnected");
    const params = await key.seal(payload);
    const deadline = Date.now() + timeout;
    let attempts = 0;
    for (;;) {
      if (!await this.slot(priority, deadline)) {
        if (this.rateLimitUntil > Date.now()) {
          throw Error(`RPC rate limit reached. Retry in ${Math.ceil((this.rateLimitUntil - Date.now()) / 1000)} seconds.`);
        }
        throw Error("Very Happy RPC timed out");
      }
      if (!this.socket.connected) throw Error("Very Happy disconnected");
      const reply = await this.socket.timeout(deadline - Date.now()).emitWithAck("rpc-call", { method: machine + ":" + method, params });
      if (!reply.ok) {
        const limited = reply.code === "rpc_rate_limited" || reply.code === "rpc_account_rate_limited" ||
          isVeryHappyRateLimit(reply.error);
        if (limited) {
          attempts++;
          const serverDelay = Number(reply.retryAfterMs);
          const delay = Number.isFinite(serverDelay) && serverDelay > 0
            ? Math.min(600_000, Math.ceil(serverDelay * 1.2)) : Math.min(60_000, 2_000 * 2 ** (attempts - 1));
          this.rateLimitUntil = Math.max(this.rateLimitUntil, Date.now() + delay);
          // Resume after the cooldown with one call, then the normal pace.
          this.tokens = Math.min(this.tokens, 1);
          if (attempts <= 2 && this.rateLimitUntil + 1000 < deadline) continue;
          throw Error(`${reply.error || rateLimitMessages[0]}. Retry in ${Math.ceil(delay / 1000)} seconds.`);
        }
        throw Error(reply.error || "Very Happy RPC failed");
      }
      const result = await key.open(reply.result);
      if (result?.type === "error") throw Error(result.errorMessage || result.reason || result.error || "Very Happy RPC failed");
      // The daemon wraps thrown handler errors as an encrypted { error } object.
      if (typeof result?.error === "string" && Object.keys(result).length === 1) throw Error(result.error);
      return result;
    }
  }

  private async bash(machine: string, command: string, timeout: number, priority?: Priority) {
    const reply = await this.rpc(machine, "bash", { cwd: "/", command, timeout }, timeout + 1500, priority);
    if (!reply.success) throw Error(reply.stderr?.trim().slice(0, 1000) || reply.error || "Daemon command failed");
    return reply.stdout as string;
  }

  // bash RPC has no stdin. Keep large Tied setup payloads below the OS argv
  // limit and preserve stdin bytes, including NUL, newlines and UTF-8.
  private async execute(machine: string, request: Request) {
    const script = request.command!;
    if (request.input == null && encoder.encode(script).length < 100000) return this.bash(machine, script, request.timeout, request.priority);
    const bytes = encoder.encode(JSON.stringify([script, request.input ?? ""]));
    const compress = bytes.length > 60000 && typeof CompressionStream !== "undefined";
    const packed = compress ? encode(new Uint8Array(await new Response(
      new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"))
    ).arrayBuffer())) : encode(bytes);
    const decodeInput = compress ? "gzip.decompress(data)" : "data";
    const run = "python3 -c 'import json,base64,sys,subprocess,gzip;data=base64.b64decode(sys.stdin.buffer.read());cmd,data=json.loads(" + decodeInput + ");sys.exit(subprocess.run([\"/bin/sh\",\"-c\",cmd],input=base64.b64decode(data)).returncode)'";
    if (packed.length < 100000) return this.bash(machine, "printf %s " + packed + " | " + run, request.timeout, request.priority);
    const path = '"$HOME/.happiest-' + crypto.randomUUID() + '"';
    try {
      for (let i = 0; i < packed.length; i += 90000) {
        await this.bash(machine, "umask 077; printf %s " + packed.slice(i, i + 90000) + " >> " + path, request.timeout, request.priority);
      }
      return await this.bash(machine, run + " < " + path, request.timeout, request.priority);
    } finally { await this.bash(machine, "rm -f " + path, 5000).catch(() => {}); }
  }

  async handle(machine: string, request: Request) {
    const { op, terminalId, cols, rows } = request;
    const target = { machineId: machine, terminalId };
    if (op === "bash") return this.execute(machine, request);
    if (op === "open") {
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(terminalId)) throw Error("Invalid terminal ID");
      if (this.streams.has(terminalId)) throw Error("Terminal already open");
      const stream: Stream = { machine, cols, rows, binary: !!request.binary, sequence: -1, early: [], writes: Promise.resolve(), owned: !request.existing && !!request.command };
      this.streams.set(terminalId, stream);
      let stagedPath: string | undefined;
      try {
        let startupCommand = request.command ?? undefined;
        // A fresh direct PTY may still be in canonical mode. Darwin truncates
        // a long input line at 1024 bytes before the shell can execute it.
        const longCommand = startupCommand && (stream.binary
          ? encoder.encode(startupCommand).length > 512 : startupCommand.length > 2000);
        if (startupCommand && (longCommand || /[\r\n]/.test(startupCommand))) {
          const path = '"$HOME/.happiest-launch-' + terminalId + '"';
          await this.execute(machine, { ...request, command: "umask 077; set -C; cat > " + path,
            input: encode(encoder.encode(startupCommand)), timeout: 9000 });
          stagedPath = path;
          startupCommand = "exec sh -c 'script=$(cat \"$1\") || exit 1; rm -f \"$1\"; exec sh -c \"$script\"' sh " + path;
        }
        const reply = await this.rpc(machine, "open-terminal", { terminalId, cols, rows,
          streamMode: "lines", startupCommand: stream.binary ? undefined : startupCommand, attachOnly: request.existing, attachTmux: request.attachTmux, encStream: true },
          20000, request.priority);
        if (reply.terminalId !== terminalId || !reply.encStream || reply.mode !== "snapshot") {
          throw Error(`Very Happy terminal returned ${reply.mode || "an invalid response"}. Update the daemon and reconnect.`);
        }
        const snapshot = await this.keys.get(machine)!.open(reply.data);
        if (this.streams.get(terminalId) !== stream) throw Error("Terminal closed");
        if (!stream.binary) await this.output(terminalId, snapshot);
        stream.sequence = reply.seq;
        for (const frame of stream.early.splice(0)) this.frame(frame);
        // A newly opened tmux pane is restored from a rendered screen. Launch
        // binary services only after the encrypted live stream has a baseline.
        if (stream.binary && startupCommand) {
          await this.handle(machine, { ...request, op: "input", data: encode(encoder.encode(startupCommand + "\r")) });
        }
      } catch (error) {
        this.end(terminalId);
        if (stagedPath) await this.bash(machine, "rm -f " + stagedPath, 5000).catch(() => {});
        throw error;
      }
    } else {
      const stream = this.streams.get(terminalId);
      if (!stream || stream.machine !== machine || !this.socket.connected) throw Error("Terminal closed");
      if (op === "input") {
        const data = await this.keys.get(machine)!.seal(request.data);
        if (!this.socket.connected || this.streams.get(terminalId) !== stream) throw Error("Terminal closed");
        this.socket.emit("terminal-input", { ...target, data, enc: true });
      } else if (op === "resize") {
        stream.cols = cols;
        stream.rows = rows;
        this.socket.emit("terminal-resize", { ...target, cols, rows });
      } else if (op === "close") {
        this.end(terminalId);
        this.socket.emit("terminal-close", target);
        if (stream.owned) await this.rpc(machine, "kill-terminal", { terminalId }, 20000, request.priority);
      }
    }
    return null;
  }
}
