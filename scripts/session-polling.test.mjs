import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { build } from "esbuild";
import test from "node:test";

const { outputFiles } = await build({
  entryPoints: ["src/session-polling.ts"], platform: "node", bundle: true,
  packages: "external", format: "cjs", write: false,
  plugins: [{ name: "hook clock", setup(builder) {
    builder.onResolve({ filter: /^react$/ }, () => ({ path: "react", namespace: "fixture" }));
    builder.onResolve({ filter: /activity-state$/ }, () => ({ path: "activity", namespace: "fixture" }));
    builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({ contents: path === "react"
      ? "exports.useRef = value => ({ current: value }); exports.useEffect = effect => { globalThis.pollEffect = effect; };"
      : "exports.pollWhileVisible = (refresh, period) => { globalThis.pollRefresh = refresh; globalThis.pollPeriod = period; return () => {}; };" }));
  } }],
});
const module = { exports: {} };
new Function("module", "exports", "require", outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
const { useSessionPolling } = module.exports;

function settle() { return new Promise(resolve => setImmediate(resolve)); }

test("Very Happy polling is slower and rate limiting preserves the last known connection", async () => {
  const originalNow = Date.now;
  const originalDocument = globalThis.document;
  const originalWindow = globalThis.window;
  let now = 1_000_000;
  let limited = false;
  const calls = [];
  const unreachable = [];
  Date.now = () => now;
  globalThis.document = { visibilityState: "visible" };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  try {
    useSessionPolling(JSON.stringify([
      { id: "local", interval: 5_000 }, { id: "vh:remote", interval: 30_000 },
    ]), {
      list: async id => {
        calls.push([id, now]);
        if (limited && id === "vh:remote") throw { message: "RPC rate limit reached" };
        return { sessions: [] };
      },
      onListing() {}, onUnreachable: id => unreachable.push(id),
      controlBusy: { current: false }, controlRevision: { current: 0 },
    });
    const stop = globalThis.pollEffect();
    assert.equal(globalThis.pollPeriod, 5_000);
    now += 5_000;
    globalThis.pollRefresh();
    await settle();
    assert.deepEqual(calls.map(([id]) => id), ["local"]);
    now += 25_000;
    globalThis.pollRefresh();
    await settle();
    assert.deepEqual(calls.map(([id]) => id), ["local", "local", "vh:remote"]);
    limited = true;
    now += 30_000;
    globalThis.pollRefresh();
    await settle();
    assert.deepEqual(unreachable, []);
    const count = calls.filter(([id]) => id === "vh:remote").length;
    now += 30_000;
    globalThis.pollRefresh();
    await settle();
    assert.equal(calls.filter(([id]) => id === "vh:remote").length, count);
    limited = false;
    now += 30_000;
    globalThis.pollRefresh();
    await settle();
    assert.equal(calls.filter(([id]) => id === "vh:remote").length, count + 1);
    stop();
  } finally {
    Date.now = originalNow;
    globalThis.document = originalDocument;
    globalThis.window = originalWindow;
    delete globalThis.pollEffect;
    delete globalThis.pollRefresh;
    delete globalThis.pollPeriod;
  }
});
