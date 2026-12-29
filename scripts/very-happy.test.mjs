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
const { machineCipher, VeryHappy, isVeryHappyRateLimit } = bundled.exports;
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

test("rate-limited RPC waits for the server interval and retries the same sealed call", async () => {
  const key = await machineCipher(secret);
  const app = new VeryHappy("fixture", async () => {});
  app.keys.set("remote", key);
  app.socket.connected = true;
  const calls = [];
  app.socket.emitWithAck = async (_, request) => {
    calls.push(request);
    return calls.length === 1
      ? { ok: false, code: "rpc_rate_limited", error: "RPC rate limit reached", retryAfterMs: 10 }
      : { ok: true, result: await key.seal({ terminals: [] }) };
  };
  assert.deepEqual(await app.rpc("remote", "list-terminals", {}, 2000), { terminals: [] });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], calls[1]);
  app.socket.connected = false;
  app.dispose();
});

test("account RPC limits stop further calls during the server cooldown", async () => {
  const key = await machineCipher(secret);
  const app = new VeryHappy("fixture", async () => {});
  app.keys.set("remote", key);
  app.socket.connected = true;
  let calls = 0;
  app.socket.emitWithAck = async () => {
    calls++;
    return { ok: false, code: "rpc_account_rate_limited", error: "RPC account rate limit reached", retryAfterMs: 60_000 };
  };
  await assert.rejects(app.rpc("remote", "bash", {}, 2000), isVeryHappyRateLimit);
  await assert.rejects(app.rpc("remote", "bash", {}, 2000), isVeryHappyRateLimit);
  assert.equal(calls, 1);
  app.socket.connected = false;
  app.dispose();
});

function scheduledFixture(key, sent, limitFirst = 0) {
  const app = new VeryHappy("fixture", async () => {});
  app.keys.set("remote", key);
  app.socket.connected = true;
  app.socket.emit = () => {};
  app.socket.emitWithAck = async (_, { method, params }) => {
    const request = await key.open(params);
    const name = method.slice("remote:".length);
    sent.push([name, Date.now()]);
    if (limitFirst-- > 0) return { ok: false, code: "rpc_rate_limited", error: "RPC rate limit reached", retryAfterMs: 100 };
    if (name === "bash") return { ok: true, result: await key.seal({ success: true, stdout: "" }) };
    return { ok: true, result: await key.seal({ terminalId: request.terminalId, encStream: true, mode: "snapshot", seq: 0, data: await key.seal("") }) };
  };
  return app;
}

// Any span of k calls must fit within a burst of 3 plus one call per 250 ms.
function assertPaced(sent, burst) {
  for (let i = 0; i < sent.length; i++) for (let j = i + burst; j < sent.length; j++) {
    assert.ok(sent[j][1] - sent[i][1] >= (j - i - burst + 1) * 250 - 15, `calls ${i}..${j} exceed the account rate`);
  }
}

test("opening a terminal goes ahead of queued background commands without raising the RPC rate", async () => {
  const key = await machineCipher(secret);
  const sent = [];
  const app = scheduledFixture(key, sent);
  const polls = Array.from({ length: 6 }, (_, i) => app.handle("remote", { op: "bash", command: "poll " + i, timeout: 8000, priority: "background" }));
  await new Promise(resolve => setTimeout(resolve, 20));
  const queued = Date.now();
  const open = app.handle("remote", { op: "open", terminalId: "user", command: "top", cols: 80, rows: 24, priority: "foreground" });
  await open;
  const waited = sent.find(([name]) => name === "open-terminal")[1] - queued;
  await Promise.all(polls);
  await app.handle("remote", { op: "close", terminalId: "user", priority: "foreground" });
  const order = sent.map(([name]) => name);
  // Three background calls used the burst; the terminal takes the next token.
  assert.deepEqual(order.slice(0, 4), ["bash", "bash", "bash", "open-terminal"]);
  assert.ok(waited <= 300, `open-terminal waited ${waited} ms`);
  assert.equal(order.at(-1), "kill-terminal");
  assertPaced(sent, 3);
  app.socket.connected = false;
  app.dispose();
});

test("after a server cooldown calls resume one at a time at the normal pace", async () => {
  const key = await machineCipher(secret);
  const sent = [];
  const app = scheduledFixture(key, sent, 1);
  const first = app.handle("remote", { op: "bash", command: "poll", timeout: 8000 });
  while (!sent.length) await new Promise(resolve => setTimeout(resolve, 1));
  await new Promise(resolve => setTimeout(resolve, 10));
  const limited = sent[0][1];
  // The bucket still holds two tokens, but the cooldown holds every call.
  await Promise.all([first, ...Array.from({ length: 3 }, (_, i) => app.handle("remote", { op: "bash", command: "poll " + i, timeout: 8000 }))]);
  assert.equal(sent.length, 5);
  for (const [, at] of sent.slice(1)) assert.ok(at - limited >= 115, "a call ran during the cooldown");
  for (let i = 2; i < sent.length; i++) assert.ok(sent[i][1] - sent[i - 1][1] >= 235, "calls burst after the cooldown");
  app.socket.connected = false;
  app.dispose();
});

test("daemon errors reveal their reason before terminal compatibility checks", async () => {
  const key = await machineCipher(secret);
  const app = new VeryHappy("fixture", async () => {});
  app.keys.set("remote", key);
  app.socket.connected = true;
  app.socket.emitWithAck = async () => ({ ok: true, result: await key.seal({ error: "terminal-gone" }) });
  await assert.rejects(app.handle("remote", { op: "open", terminalId: "missing", existing: true }), /terminal-gone/);
  app.socket.connected = false;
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

test("daemon frames before encryption negotiation and a later gap use encrypted attach-only replay", async () => {
  const key = await machineCipher(secret);
  const output = [];
  const app = new VeryHappy("fixture", async (_, data) => output.push(data));
  app.keys.set("remote", key);
  const target = { machineId: "remote", terminalId: "claude" };
  const frame = async seq => app.frame({ ...target, seq, enc: true, data: await key.seal("frame" + seq) });
  const calls = [];
  app.rpc = async (machine, method, request) => {
    assert.equal(machine, "remote");
    assert.equal(method, "open-terminal");
    calls.push(request);
    const response = { terminalId: "claude", encStream: true };
    if (calls.length === 1) {
      app.frame({ ...target, seq: 1, data: "unverified early frame" });
      await frame(2);
      return { ...response, mode: "snapshot", seq: 0, data: await key.seal("initial") };
    }
    assert.equal(request.resub, true);
    assert.equal(request.attachOnly, true);
    assert.equal(request.encStream, true);
    assert.equal(request.terminalId, target.terminalId);
    assert.equal(request.startupCommand, undefined);
    assert.equal(request.attachTmux, undefined);
    const start = request.fromSeq;
    const chunks = await Promise.all([start + 1, start + 2].map(async seq => ({ seq, data: await key.seal("frame" + seq) })));
    return { ...response, mode: "replay", chunks, seq: start + 2 };
  };
  await app.handle("remote", { op: "open", terminalId: "claude", command: "attach once", cols: 199, rows: 62 });
  const stream = app.streams.get("claude");
  assert.ok(stream, "early terminal output must not detach the client");
  await stream.writes;
  await frame(4);
  await frame(5);
  await stream.writes;
  assert.deepEqual(output, ["initial", "frame1", "frame2", "frame3", "frame4", "frame5"]);
  assert.deepEqual(calls.map(call => call.fromSeq), [undefined, 0, 2]);
  app.dispose();
});

test("ring eviction resets the display but never injects a snapshot into a binary transfer", async () => {
  const key = await machineCipher(secret);
  for (const binary of [false, true]) {
    const output = [];
    const app = new VeryHappy("fixture", async (_, data) => output.push(data));
    app.keys.set("remote", key);
    app.rpc = async (_, method, args) => ({
      terminalId: "test", encStream: true, mode: "snapshot", seq: args.resub ? 12 : 0,
      data: await key.seal(btoa(args.resub ? "restored" : "initial")),
    });
    await app.handle("remote", { op: "open", terminalId: "test", binary });
    const stream = app.streams.get("test");
    app.frame({ machineId: "remote", terminalId: "test", seq: 10, enc: true, data: "gap" });
    await stream.writes;
    if (binary) {
      assert.equal(app.streams.has("test"), false);
      assert.deepEqual(output.filter(Boolean), []);
    } else {
      assert.equal(stream.sequence, 12);
      assert.deepEqual(output.map(atob), ["initial", "\x1bcrestored"]);
    }
    app.dispose();
  }
});

test("binary services start after subscription and drain encrypted frames before terminal exit", async () => {
  const key = await machineCipher(secret);
  const output = [], sent = [];
  const app = new VeryHappy("fixture", async (_, data) => output.push(data));
  app.keys.set("mac", key);
  app.socket.connected = true;
  app.socket.emit = (event, payload) => sent.push([event, payload]);
  app.rpc = async (_, method, args) => {
    assert.equal(method, "open-terminal");
    assert.equal(args.startupCommand, undefined);
    return { terminalId: "service", mode: "snapshot", seq: 1, encStream: true, data: await key.seal(btoa("shell screen")) };
  };
  await app.handle("mac", { op: "open", binary: true, terminalId: "service", command: "exec python3 helper" });
  assert.equal(sent[0][0], "terminal-input");
  assert.equal(atob(await key.open(sent[0][1].data)), "exec python3 helper\r");
  const data = btoa("HAPPIEST-DATA:AP8=\nHAPPIEST-EOF\n");
  app.frame({ terminalId: "service", machineId: "mac", seq: 2, enc: true, data: await key.seal(data) });
  app.socket.emitReserved("terminal-exit", { terminalId: "service", machineId: "mac" });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(output, [data, undefined]);
  app.socket.connected = false;
  app.dispose();
});

test("binary launch preserves a command below the daemon limit but above the direct PTY line limit", async () => {
  const key = await machineCipher(secret);
  const app = new VeryHappy("fixture", async () => {});
  const payload = "测试".repeat(240);
  const command = "printf %s '" + payload + "'";
  const fixture = await import("node:fs/promises");
  const directory = await fixture.mkdtemp("/tmp/happiest-pty-line-");
  const run = script => execFileSync("/bin/sh", ["-c", script], {
    encoding: "utf8", env: { ...process.env, HOME: directory },
  });
  let line;
  app.keys.set("mac", key);
  app.socket.connected = true;
  app.socket.emit = (_, message) => { line = message.data; };
  app.rpc = async (_, method, args) => {
    if (method === "bash") return { success: true, stdout: run(args.command) };
    assert.equal(method, "open-terminal");
    return { terminalId: "helper", mode: "snapshot", seq: 0, encStream: true, data: await key.seal("") };
  };
  try {
    await app.handle("mac", { op: "open", terminalId: "helper", binary: true, command });
    const launch = Buffer.from(await key.open(line), "base64");
    assert.ok(launch.length < 1024);
    assert.equal(run(launch.toString().trimEnd()), payload);
    await assert.rejects(fixture.stat(directory + "/.happiest-launch-helper"), { code: "ENOENT" });
  } finally {
    app.socket.connected = false;
    app.dispose();
    await fixture.rm(directory, { recursive: true, force: true });
  }
});

test("an approved network session uses the native socket for both the initial handshake and reconnect", async () => {
  const messages = [], channels = [];
  const core = {
    Channel: class { constructor() { channels.push(this); } },
    invoke: async (cmd, args) => {
      messages.push([cmd, args.id, args.data]);
      if (cmd === "vh_socket_open") {
        await Promise.resolve();
        const { events } = args;
        events.onmessage({ type: "open" });
        events.onmessage({ type: "text", data: '0{"sid":"fixture","upgrades":[],"pingInterval":20000,"pingTimeout":20000,"maxPayload":1000000}' });
      } else if (cmd === "vh_socket_write" && args.data?.startsWith("40")) {
        channels.at(-1).onmessage({type:"text", data:'40{"sid":"socket"}'});
      }
    },
  };
  const mod = { exports: {} };
  const require = createRequire(import.meta.url);
  new Function("module", "exports", "require", outputFiles[0].text)(mod, mod.exports,
    name => name === "@tauri-apps/api/core" ? core : require(name));
  const app = new mod.exports.VeryHappy("fixture", async () => {}, true);
  try {
    assert.equal(app.socket.io.opts.transports[0].prototype.name, "websocket");
    app.socket.io.reconnectionDelay(1).randomizationFactor(0);
    await app.connect({secret, machines: []});
    const connected = new Promise(resolve => app.socket.once("connect", resolve));
    channels[0].onmessage({type:"close"});
    await connected;
    assert.equal(channels.length, 2);
    assert.notEqual(messages.filter(([n])=>n==="vh_socket_open")[0][1], messages.filter(([n])=>n==="vh_socket_open")[1][1]);
    assert.equal(messages.filter(([n,,data])=>n==="vh_socket_write" && data.startsWith("40")).length, 2);
    assert.equal(JSON.stringify(messages).includes("vh_edge_pass"), false);
  } finally { app.dispose(); }
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(messages.some(([cmd]) => cmd === "vh_socket_close"));
});

test("the pairing link can be opened in a different browser profile without exposing the claim", async () => {
  const controller = new AbortController();
  let displayed, opened, request;
  const pair = browserPairing(async (command, { pairing, url }) => {
    if (command === "open_web_link") { opened = url; controller.abort(); return; }
    request = pairing;
    return requested;
  });
  await assert.rejects(pair(controller.signal, (_fingerprint, url) => displayed = url), {name:"AbortError"});
  assert.equal(displayed, opened);
  assert.equal(displayed, "https://veryhappy.dev/terminal/connect#key=" + Buffer.from(request.publicKey, "base64").toString("base64url"));
  assert.ok(!displayed.includes(request.claimSecret));
});
