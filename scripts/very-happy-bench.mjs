// Benchmark, not a check: how long opening a terminal waits behind background
// Very Happy commands. A fixture relay answers each RPC after a fixed round trip.
//   node scripts/very-happy-bench.mjs [client.ts]   (default src/very-happy-client.ts)
//   HAPPIEST_VH_BENCH_RTTS=30,150
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build } from "esbuild";

const entry = resolve(process.argv[2] || "src/very-happy-client.ts");
const { outputFiles } = await build({
  entryPoints: [entry], platform: "node", bundle: true, packages: "external", format: "cjs", write: false,
  nodePaths: [resolve("node_modules")],
});
const loaded = { exports: {} };
new Function("module", "exports", "require", outputFiles[0].text)(loaded, loaded.exports, createRequire(resolve("scripts/bench.mjs")));
const { VeryHappy, machineCipher } = loaded.exports;
const secret = Buffer.alloc(32, 7).toString("base64");
const key = await machineCipher(secret);
const sleep = ms => new Promise(done => setTimeout(done, ms));

function relay(rtt) {
  const app = new VeryHappy("fixture", async () => {});
  app.keys.set("remote", key);
  app.socket.connected = true;
  app.socket.emit = () => {};
  const sent = [];
  app.socket.emitWithAck = async (_, { method, params }) => {
    const request = await key.open(params);
    sent.push([method.slice(7), Date.now()]);
    await sleep(rtt);
    if (method.endsWith(":bash")) return { ok: true, result: await key.seal({ success: true, stdout: "" }) };
    return { ok: true, result: await key.seal({ terminalId: request.terminalId, encStream: true, mode: "snapshot", seq: 0, data: await key.seal("") }) };
  };
  return { app, sent };
}

const poll = (app, i) => app.handle("remote", { op: "bash", command: "poll " + i, timeout: 15000, priority: "background" });
async function openWait(app, sent, id) {
  const asked = Date.now();
  await app.handle("remote", { op: "open", terminalId: id, cols: 80, rows: 24, priority: "foreground" });
  return sent.findLast(([name]) => name === "open-terminal")[1] - asked;
}

for (const rtt of (process.env.HAPPIEST_VH_BENCH_RTTS || "30,150").split(",").map(Number)) {
  // Six background commands are queued at once, then a person opens a terminal.
  let { app, sent } = relay(rtt);
  const queued = Array.from({ length: 6 }, (_, i) => poll(app, i));
  await sleep(5);
  const burst = await openWait(app, sent, "burst");
  await Promise.all(queued);
  app.socket.connected = false;
  app.dispose();

  // Six pollers keep the queue full; a person opens a terminal at random moments.
  ({ app, sent } = relay(rtt));
  let running = true, count = 0;
  const pollers = Array.from({ length: 6 }, async () => { while (running) await poll(app, count++); });
  const waits = [];
  await sleep(3000);
  for (let i = 0; i < 12; i++) {
    await sleep(200 + Math.random() * 600);
    waits.push(await openWait(app, sent, "steady" + i));
  }
  running = false;
  await Promise.all(pollers);
  const elapsed = (sent.at(-1)[1] - sent[0][1]) / 1000;
  // Each call needs a token; the bucket holds three and refills one per 250 ms.
  const bound = Math.floor(3 + elapsed * 4);
  app.socket.connected = false;
  app.dispose();
  waits.sort((a, b) => a - b);
  console.log(`vh-bench rpc rtt=${rtt}ms open-after-6-queued=${burst}ms steady-open median=${waits[6]}ms ` +
    `max=${waits.at(-1)}ms calls=${sent.length} in ${elapsed.toFixed(1)}s (${(sent.length / elapsed).toFixed(2)}/s, token bound ${bound})`);
}
