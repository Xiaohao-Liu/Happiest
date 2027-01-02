import { once } from "node:events";
import { randomUUID, X509Certificate } from "node:crypto";
import { connect } from "node:tls";
import { strict as assert } from "node:assert";

export function invite(text) {
  assert(text.startsWith("happiest-ws1."));
  return JSON.parse(Buffer.from(text.trim().split(".")[1],"base64url"));
}
export class Peer {
  pending = new Map();
  events = [];
  prompts = [];
  ended = false;
  accept = false;
  static async open(code, auth, type = "control", extra = {}) {
    const split = code.address.lastIndexOf(":");
    const host = code.address.slice(0, split).replace(/^\[|\]$/g, "");
    const port = code.address.slice(split + 1);
    const socket = connect({ host, port: +port, servername: "happiest.workspace", minVersion: "TLSv1.3",
      ca: new X509Certificate(Buffer.from(code.cert, "base64")).toString() });
    socket.setNoDelay(true);
    await once(socket, "secureConnect");
    assert.equal(socket.getPeerCertificate().raw.toString("base64"), code.cert);
    const peer = new Peer(socket);
    peer.type = type;
    const ready = peer.awaitReply("hello");
    peer.send({ host: code.id, v: 1, type, ...auth, ...extra });
    peer.hello = await ready;
    if (type === "tunnel") await peer.connected;
    return peer;
  }
  static async pair(code, name = "Test workbench") {
    const peer = await Peer.open(code, undefined, "pair", { name, key: code.key });
    peer.close();
    const { id: device, token } = peer.hello;
    return { device, token };
  }
  constructor(socket) {
    this.socket = socket;
    this.connected = new Promise((yes, no) => { this.started = yes; this.failed = no; });
    this.connected.catch(() => {});
    this.bytes = [];
    let data = Buffer.alloc(0);
    socket.on("data", chunk => {
      if (this.raw) { this.bytes.push(chunk); return; }
      data = Buffer.concat([data, chunk]);
      while (data.length >= 4) {
        const n = data.readUInt32BE();
        if (data.length < 4 + n) return;
        const body = data.subarray(4, n + 4);
        data = data.subarray(n + 4);
        if (this.binary) { this.bytes.push(body); continue; }
        const frame = JSON.parse(body);
        if (frame.prompt) { this.prompts.push(frame); this.send({ prompt: frame.prompt, accept: this.accept }); continue; }
        if (frame.event) { this.events.push(frame); continue; }
        const key = frame.id || "hello";
        const p = this.pending.get(key);
        if (!p && this.type === "tunnel") {
          if (frame.value !== true) { this.failed(Error("Tunnel refused")); return; }
          this.raw = true;
          if (data.length) this.bytes.push(data);
          this.started();
          return;
        }
        if (!p) { this.events.push(frame); continue; }
        if (this.download && typeof frame.value === "number") this.binary = true;
        this.pending.delete(key);
        clearTimeout(p.timer);
        if (frame.error) p.reject(Object.assign(Error(frame.error.message || "Workspace request failed"), { detail: frame.error }));
        else p.resolve(frame.value);
      }
    });
    socket.on("error", () => {});
    socket.on("close", () => {
      this.ended = true;
      this.failed(Error("Session closed"));
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(Error("Session closed"));
      }
      this.pending.clear();
    });
  }
  awaitReply(id) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("No reply for " + id)), 25_000);
      this.pending.set(id, { resolve, reject, timer });
    });
  }
  send(value) {
    const frame = Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value));
    const len = Buffer.alloc(4);
    len.writeUInt32BE(frame.length);
    this.socket.write(Buffer.concat([len, frame]));
  }
  call(command, args = {}, id = randomUUID()) {
    const reply = this.awaitReply(id);
    this.send({ id, command, args });
    return reply;
  }
  once(value) {
    if (value.command === "download") this.download = true;
    const reply = this.awaitReply("hello");
    this.send(value);
    return reply;
  }
  close() { this.socket.destroy(); }
}
