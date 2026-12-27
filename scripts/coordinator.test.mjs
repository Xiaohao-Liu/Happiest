import { build } from "esbuild";
import { createRequire } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";

let create, archive;
const mod = { exports: {} },
  calls = [],
  store = new Map();
const code = await build({
  entryPoints: ["src/coordinator.ts"],
  bundle: true,
  platform: "node",
  packages: "external",
  format: "cjs",
  write: false,
});
new Function("module", "exports", "require", "navigator", "document", "localStorage", code.outputFiles[0].text)(
  mod,
  mod.exports,
  (id) =>
    id === "@tauri-apps/api/core"
      ? {
          invoke: async (name, args) => {
            calls.push([name, args]);
            if (name === "create_session") return create(args);
            if (args.operation === "coord_dissolve") return archive;
          },
        }
      : createRequire(import.meta.url)(id),
  { userAgent: "", platform: "" },
  { documentElement: {} },
  { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
);
const { coordinate, coordRows, refreshLeaders } = mod.exports;
const host = { id: "A", members: [{ key: "a" }], council: { scope: { mode: "all", ids: [] } } };
const peer = { id: "B", members: [{ key: "b" }], tags: ["test"] };
const session = { machineId: "local", id: "codex-b", agentSessionId: "history", cwd: "/tmp", activity: "running" };
const ctx = {
  groups: [host, peer],
  assignments: { a: { space: "S", session: { ...session, id: "codex-a" } }, b: { space: "S", session } },
  inboxes: {
    A: { room: { state: "open", id: "r" } },
    B: {
      room: { id: "s", state: "open", goal: "password=SUPERSECRET", activity: [], tasks: [] },
      board: { text: "中".repeat(100000) },
    },
  },
  connected: [{ local: true }],
  listings: { local: { sessions: [session] } },
  coord: {
    info: () => ({}),
    read: () => ({ syncedAt: 10 }),
    todos: () => [],
    refresh: async () => ctx.listings.local,
    inboxes: async () => 0,
  },
};

test("scoped without liaison, offline beats stale listing, redacted and bounded", async () => {
  const rows = await coordRows(ctx, host);
  assert.equal(rows[0].state, "running");
  assert.ok(Buffer.byteLength(JSON.stringify(rows[0])) <= 131072);
  assert.ok(!JSON.stringify(rows).includes("SUPERSECRET"));
  assert.equal((await coordRows({ ...ctx, connected: [] }, host))[0].state, "offline");
  assert.deepEqual(await coordRows(ctx, { ...host, council: { scope: { mode: "groups", ids: [] } } }), []);
});
test("refresh neither attaches nor touches a running CLI, resumes a recoverable exit once", async () => {
  calls.length = 0;
  await refreshLeaders(ctx, host, () => true);
  assert.equal(calls.length, 0);
  session.exited = true;
  await refreshLeaders(ctx, host, () => true);
  assert.deepEqual(
    calls.map((x) => x[0]),
    ["resume_exited_session"]
  );
  session.exited = false;
});
test("offlined lead queues and only one delivery is issued on reconnect", async () => {
  const active = () => true,
    rows = await coordRows(ctx, host),
    log = [];
  const job = { id: "job", group: "B", op: "assign", lead: session.id, grant: rows[0].grant, roomId: "s", params: {} };
  const send = async (op, args) => log.push([op, args]);
  const reply = { round: "r", jobs: [job] };
  calls.length = 0;
  await coordinate({ ...ctx, connected: [] }, host, reply, send, active);
  assert.equal(log[0][1].status, "queued");
  assert.equal(calls.length, 0);
  await coordinate(ctx, host, reply, send, active);
  await coordinate(ctx, host, reply, send, active);
  assert.equal(calls.filter((x) => x[1].operation === "coord_execute").length, 1);
  assert.equal(log.at(-1)[1].status, "delivered");
});

test("changes of scope or member identity prevent execution even after approval", async () => {
  const [row] = await coordRows(ctx, host);
  const job = { id: "changed", group: "B", op: "propose-end", lead: session.id, grant: row.grant, roomId: "s" };
  const results = [];
  calls.length = 0;
  for (const groups of [[host], [host, { ...peer, members: [...peer.members, { key: "c", role: "New" }] }]]) {
    await coordinate(
      { ...ctx, groups },
      host,
      { round: "r", jobs: [job] },
      async (_, args) => results.push(args.status),
      () => true
    );
  }
  assert.deepEqual(results, ["failed", "failed"]);
  assert.equal(calls.length, 0);
});

test("group creation does not spawn twice on lost acknowledgement", async () => {
  calls.length = 0;
  const adopted = [],
    results = [];
  const runtime = { ...ctx, coord: { ...ctx.coord, adopt: (g, s) => adopted.push([g, s]) } };
  const job = {
    id: "new",
    group: "new",
    op: "propose-group",
    params: { name: "Team", members: ["codex:Dev", "claude:Audit"] },
  };
  const run = () =>
    coordinate(
      runtime,
      host,
      { round: "r", jobs: [job] },
      async (_, args) => results.push(args.status),
      () => true
    );
  create = () => {
    throw Error("ack lost");
  };
  await run();
  await run();
  assert.deepEqual(results, ["failed", "failed"]);
  assert.equal(calls.length, 1);
  assert.equal(adopted.length, 0);
  job.id = job.group = "new-approved-again";
  create = ({ agent }) => agent + "-mock";
  await run();
  await run();
  assert.deepEqual(results.slice(-2), ["delivered", "delivered"]);
  assert.equal(adopted.length, 1);
  assert.equal(calls.filter((x) => x[0] === "create_session").length, 3);
  assert.equal(calls.at(-1)[1].operation, "setup");
});

test("stable summaries skip payload; terminal opt-out invalidates previous grant", async () => {
  const { coordinationPacket } = mod.exports;
  const packet = await coordinationPacket(ctx, host);
  packet.accept({ round: "r", jobs: [] });
  assert.deepEqual((await coordinationPacket(ctx, host)).data.updates, []);
  const disabled = { ...ctx, groups: [host, { ...peer, council: { terminal: false } }] };
  const next = await coordinationPacket(disabled, host);
  assert.equal(next.data.updates[0].terminal, false);
  assert.notEqual(next.data.grants.B, packet.data.grants.B);
  assert.equal(await coordinationPacket({ ...ctx, inboxes: {} }, host), undefined);
});

test("dissolution only removes after an archive receipt; retry reuses that receipt", async () => {
  const [row] = await coordRows(ctx, host);
  const job = {id:"archive-job",op:"propose-end",group:"B",lead:row.lead,grant:row.grant,roomId:row.roomId};
  const removed=[],results=[];
  const run = () => coordinate({...ctx,coord:{...ctx.coord, remove:g=>removed.push(g.id)}},host,
    {round:"r",jobs:[job]},async (_,result)=>results.push(result),()=>true);
  calls.length=0;
  await run();
  assert.deepEqual(removed,[]);
  assert.equal(results.at(-1).status,"failed");
  archive={archive:"saved"};
  await run();
  await run();
  assert.deepEqual(removed,["B"]);
  assert.deepEqual(results.at(-1).receipt,archive);
  assert.deepEqual(calls.map(c=>c[1].operation),["coord_dissolve","coord_dissolve"]);
});
