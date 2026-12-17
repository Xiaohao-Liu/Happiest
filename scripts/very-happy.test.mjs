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

const pairingCode = (await build({
  entryPoints: ["src/very-happy-pairing.ts"], platform: "node", format: "cjs", bundle: true, packages: "external", write: false,
})).outputFiles[0].text;

function browserPairing(invoke) {
  const module = { exports: {} };
  const require = createRequire(import.meta.url);
  const load = name => name === "@tauri-apps/api/core" ? { invoke } : require(name);
  const run = new Function("module", "exports", "require", "localStorage", "document", "setTimeout", pairingCode);
  run(module, module.exports, load, { getItem: () => "en" }, { documentElement: {} }, callback => queueMicrotask(callback));
  return module.exports.pairInBrowser;
}

const requested = { state: "requested", protocolVersion: 3, claimSecretRequired: true };

test("browser approval exposes only the public key, then opens the account response", async () => {
  let request, fingerprint;
  const calls = [];
  const pair = browserPairing(async (command, { pairing, url }) => {
    calls.push(command);
    if (command === "open_web_link") {
      const key = Buffer.from(request.publicKey, "base64").toString("base64url");
      assert.equal(url, "https://veryhappy.dev/terminal/connect#key=" + key);
      assert.equal(fingerprint, key.slice(0, 12));
      return;
    }
    if (pairing.pairingAction === "create") {
      request = pairing;
      assert.equal(Buffer.from(request.claimSecret, "base64").length, 32);
      return requested;
    }
    assert.deepEqual(pairing, { ...request, pairingAction: "poll" });
    const sender = nacl.box.keyPair();
    const nonce = randomBytes(24);
    const box = nacl.box(master, nonce, Buffer.from(request.publicKey, "base64"), sender.secretKey);
    return { ...requested, state: "authorized", token: "fixture",
      response: Buffer.concat([sender.publicKey, nonce, box]).toString("base64") };
  });
  const result = await pair(new AbortController().signal, value => { fingerprint = value; });
  assert.deepEqual(result, { token: "fixture", secret: master.toString("base64") });
  assert.deepEqual(calls, ["vh_account", "open_web_link", "vh_account"]);
});

test("browser pairing rejects downgrade, corrupted responses and cancellation during a poll", async () => {
  for (const scenario of ["downgrade", "corrupt", "cancel"]) {
    const controller = new AbortController();
    let opened = false;
    const pair = browserPairing(async (command, { pairing }) => {
      if (command === "open_web_link") { opened = true; return; }
      if (scenario === "downgrade") return { ...requested, claimSecretRequired: false };
      if (pairing.pairingAction === "create") return requested;
      if (scenario === "cancel") controller.abort();
      return { ...requested, state: "authorized", token: "fixture", response: randomBytes(104).toString("base64") };
    });
    await assert.rejects(pair(controller.signal, () => {}), scenario === "cancel" ? { name: "AbortError" } : /verify/);
    assert.equal(opened, scenario !== "downgrade");
  }
});

test("Mac agent sessions appear independently of Web terminals and skip other hosts and mirrors", async () => {
  const key = await machineCipher(secret);
  const row = async (id, machineId, flavor, active = false) => ({
    id, active, metadata: await key.seal({ machineId, flavor, summary: { text: "Review " + id } }),
  });
  const index = { secret, sessions: [
    await row("older", "mac", "claude"),
    await row("elsewhere", "linux", "codex"),
    await row("mirror", "mac", "terminal-mirror"),
    { id: "damaged", metadata: "invalid" },
    await row("live", "mac", "codex", true),
  ] };
  const { sessions, unreadable } = await bundled.exports.agentSessions(index, "mac");
  assert.deepEqual(sessions.map(item => item.label), ["Review live", "Review older"]);
  assert.equal(unreadable, 1);
});

test("a user-created Web terminal persists after detaching", async () => {
  const key = await machineCipher(secret);
  const app = new VeryHappy("fixture", async () => {});
  app.keys.set("mac", key);
  const calls = [];
  app.socket.connected = true;
  app.socket.emit = name => calls.push(name);
  app.rpc = async (machine, method, args) => {
    calls.push(method);
    assert.equal(machine, "mac");
    assert.equal(args.attachOnly, false);
    return { terminalId: args.terminalId, mode: "snapshot", encStream: true, seq: 0, data: await key.seal("") };
  };
  await app.handle("mac", { op: "open", terminalId: "new-test", existing: false });
  await app.handle("mac", { op: "close", terminalId: "new-test" });
  assert.deepEqual(calls, ["open-terminal", "terminal-close"]);
  app.socket.connected = false;
  app.dispose();
});
