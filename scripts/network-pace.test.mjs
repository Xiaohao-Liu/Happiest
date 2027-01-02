import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

// T-10: the weak-network pace. Slow or dropped remote calls stretch polling; a waiting user request defers it.
const bundle = await build({ entryPoints: ["src/network-pace.ts"], format: "esm", write: false, bundle: true });
const { NetworkPace, networkFailure, paced, remoteCommand } = await import("data:text/javascript;base64," +
  Buffer.from(bundle.outputFiles[0].text).toString("base64"));

test("slow calls stretch polling only past 1.5 s on average, and it recovers below 0.7 s", () => {
  const pace = new NetworkPace();
  pace.record(300, "ok");
  pace.record(1200, "ok");
  assert.equal(pace.state().factor, 1, "one slowish call is not a slow network");
  for (let i = 0; i < 4; i++) pace.record(2500, "ok");
  assert.deepEqual(pace.state(), { slow: true, factor: 3, waiting: 0 });
  pace.record(900, "ok");
  assert.equal(pace.state().slow, true, "hysteresis keeps the pace between the thresholds");
  for (let i = 0; i < 6; i++) pace.record(200, "ok");
  assert.equal(pace.state().factor, 1);
});

test("two dropped calls in a row mean a slow network; a refused request does not", () => {
  const pace = new NetworkPace();
  pace.record(100, "error");
  pace.record(100, "error");
  assert.equal(pace.state().slow, false, "permission errors say nothing about the link");
  pace.record(100, "network");
  pace.record(100, "network");
  assert.equal(pace.state().slow, true);
});

test("a waiting request is counted until it ends, once", () => {
  const pace = new NetworkPace();
  const end = pace.begin();
  const other = pace.begin();
  assert.equal(pace.state().waiting, 2);
  end(); end();
  assert.equal(pace.state().waiting, 1);
  other();
  assert.equal(pace.state().waiting, 0);
});

test("only remote commands are timed, and network failures are told apart", async () => {
  assert.ok(remoteCommand("remote_preview") && remoteCommand("lan_phone_call") && remoteCommand("list_sessions"));
  assert.ok(!remoteCommand("machine_store_load") && !remoteCommand("open_web_link"));
  assert.ok(networkFailure({ kind: "syncUnavailable", message: "Mac 同步连接已断开。" }));
  assert.ok(networkFailure("连接远端文件系统超时。"));
  assert.ok(!networkFailure({ kind: "message", message: "只能打开普通文件。" }));
  const pace = new NetworkPace();
  globalThis.performance ??= { now: () => Date.now() };
  await assert.rejects(paced("remote_preview", () => Promise.reject("等待 Mac 响应超时。"), pace));
  await assert.rejects(paced("remote_preview", () => Promise.reject("等待 Mac 响应超时。"), pace));
  assert.equal(pace.state().slow, true);
  await paced("machine_store_load", () => Promise.reject("x"), pace).catch(() => {});
});
