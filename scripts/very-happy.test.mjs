import assert from "node:assert/strict";
import { createHash, createHmac, createCipheriv, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { build } from "esbuild";
import test from "node:test";
import nacl from "tweetnacl";

const { outputFiles } = await build({
  entryPoints: ["src/very-happy-client.ts"], platform: "node", bundle: true, packages: "external", format: "cjs", write: false,
});
const bundled = { exports: {} };
new Function("module", "exports", "require", outputFiles[0].text)(bundled, bundled.exports, createRequire(import.meta.url));
const { machineCipher, VeryHappy } = bundled.exports;
const master = randomBytes(32);
const secret = master.toString("base64url");

test("opens sealed machine keys and AES-GCM metadata and rejects a different account", async () => {
  const root = createHmac("sha512", "Happy EnCoder Master Seed").update(master).digest();
  const seed = createHmac("sha512", root.subarray(32)).update("\0content").digest().subarray(0, 32);
  const recipient = nacl.box.keyPair.fromSecretKey(createHash("sha512").update(seed).digest().subarray(0, 32));
  const source = nacl.box.keyPair();
  const nonce = randomBytes(24);
  const dataKey = randomBytes(32);
  const encrypted = nacl.box(dataKey, nonce, recipient.publicKey, source.secretKey);
  const envelope = Buffer.concat([Buffer.of(0), source.publicKey, nonce, encrypted]).toString("base64");
  const key = await machineCipher(secret, envelope);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", dataKey, iv);
  const data = Buffer.concat([Buffer.of(0), iv, cipher.update('{"host":"Mac"}'), cipher.final(), cipher.getAuthTag()]);
  assert.deepEqual(await key.open(data.toString("base64")), { host: "Mac" });
  await assert.rejects(machineCipher(randomBytes(32).toString("base64"), envelope));
});

test("existing terminals use attach-only, sequence early frames, and detach without killing", async () => {
  const data = [];
  const app = new VeryHappy("fixture", async (_id, frame) => data.push(frame));
  const key = await machineCipher(secret);
  const calls = [];
  app.socket.connect = () => { app.socket.connected = true; app.socket.emitReserved("connect"); };
  app.socket.disconnect = () => { app.socket.connected = false; };
  app.socket.emit = (name) => calls.push(name);
  app.socket.emitWithAck = async (_, { method, params }) => {
    calls.push(method);
    const open = await key.open(params);
    assert.equal(open.attachOnly, true);
    assert.equal(open.encStream, true);
    app.frame({ machineId: "remote", terminalId: "test", enc: true, seq: 2, data: await key.seal("next") });
    return { ok: true, result: await key.seal({ terminalId: "test", encStream: true, mode: "snapshot", seq: 1, data: await key.seal("initial") }) };
  };
  await app.connect({ secret, machines: [{ id: "remote", metadata: await key.seal({host:"fixture"}) }] });
  await app.handle("remote", { op: "open", terminalId: "test", existing: true });
  await app.streams.get("test").writes;
  await app.handle("remote", { op: "close", terminalId: "test" });
  assert.deepEqual(data.slice(0, 2), ["initial", "next"]);
  assert.deepEqual(calls, ["remote:open-terminal", "terminal-close"]);
  app.dispose();
});

test("Tied setup can carry large stdin including Unicode through daemon bash", async () => {
  const app = new VeryHappy("fixture", async () => {});
  const input = Buffer.from("测试\n\0".repeat(25000));
  app.rpc = async (machine, method, payload) => {
    assert.equal(machine, "remote");
    assert.equal(method, "bash");
    assert(Buffer.byteLength(payload.command) < 131072);
    return { success: true, stdout: execFileSync("/bin/sh", ["-c", payload.command], { encoding: "utf8" }) };
  };
  const hash = await app.handle("remote", { op: "bash", input: input.toString("base64"),
    command: "python3 -c 'import hashlib,sys; print(hashlib.sha256(sys.stdin.buffer.read()).hexdigest())'" });
  assert.equal(hash.trim(), createHash("sha256").update(input).digest("hex"));
  app.dispose();
});
