import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { createRequire } from "node:module";

const { outputFiles } = await build({
  stdin: { contents: 'export * from "./src/check-history"; export * from "./src/work-log"; export * from "./src/coordination"; export * from "./src/tied-auto"; export * from "./src/tied-delivery"; export * from "./src/composer-model";', resolveDir: process.cwd() },
  platform: "node", bundle: true, packages: "external", format: "cjs", write: false,
});
const local = {};
const storage = Object.assign(Object.create({
  getItem(key) { return local[key] ?? null; },
  setItem(key, value) { local[key] = value; this[key] = value; },
  removeItem(key) { delete local[key]; delete this[key]; },
}));
const mod = { exports: {} };
let paste;
const require = createRequire(import.meta.url);
new Function("module", "exports", "require", "localStorage", "document", "window", outputFiles[0].text)(
  mod, mod.exports, name => name === "@tauri-apps/api/core" ? { invoke: (...args) => paste(...args) } : require(name),
  storage, { documentElement: {} }, new EventTarget());
const { stageAttachedDraft, stageApproval, deliveries, enqueue, drain, corrections, autoCandidates, snooze } = mod.exports;
const target = { createdAt: 1, machineId: "local", id: "a", paired: false, idle: true };

test("queue refuses duplicates, busy input and changed session identities", async () => {
  const r = enqueue("a","hello",1);
  assert.throws(() => enqueue("a","hello",1));
  let calls = 0;
  paste = async () => { calls++; return true; };
  await drain(() => ({ ...target, idle: false }));
  assert.equal(deliveries.read(r.id).state, "queued");
  await drain(() => ({ ...target, createdAt: 2 }));
  assert.equal(deliveries.read(r.id).state, "uncertain");
  assert.equal(calls, 0);
});

test("a definite refusal can retry, lost acknowledgements never replay", async () => {
  let calls = 0;
  const r = enqueue("b","paste",1);
  paste = async cmd => {
    assert.equal(cmd, "terminal_auto_tied");
    assert.equal(deliveries.read(r.id).state, "uncertain");
    if (++calls === 1) return false;
    throw Error("lost acknowledgement");
  };
  await drain(() => target);
  assert.equal(deliveries.read(r.id).state, "queued");
  await drain(() => target);
  await drain(() => target);
  assert.equal(deliveries.read(r.id).state, "uncertain");
  assert.equal(calls, 2);
});

test("receipt means filled, never submitted", async () => {
  const r = enqueue("c","draft",1);
  paste = async () => true;
  await drain(() => target);
  assert.equal(deliveries.read(r.id).state, "filled");
});

test("manual gates and off-step recipients pause auto fill", () => {
  const group = { id: "g" };
  const messages = () => [{ id: "x", target: "a" }, { id: "y", target: "b" }];
  const workflow = { mode: "sequence", steps: [{member: "b"}, {member: "a", gate: true}], index: 0 };
  const candidates = () => autoCandidates([group], messages, { g: { coordination: { workflow } } });
  assert.deepEqual(candidates().map(row => row.message.id), ["y"]);
  workflow.index++;
  assert.deepEqual(candidates(), []);
});

test("only returned annotations and the original reference are resent", () => {
  const text = corrections({ page: "page", instruction: "Read /tmp/ref/request.md and apply", items: [
    { result: "accept", label: "one", note: "done" }, { label: "two", note: "pending" },
    { result: "return", label: "three", note: "align", reason: "baseline" },
  ] });
  assert.match(text, /#3 three · align\nbaseline/);
  assert.match(text, /\/tmp\/ref\/request.md/);
  assert.doesNotMatch(text, /done|pending/);
});

test("snooze uses local wall time and never targets a past evening", () => {
  const now = new Date(2026, 11, 25, 20).getTime() / 1000;
  assert.equal(snooze("hour", now), now + 3600);
  assert.equal(snooze("evening", now), new Date(2026, 11, 26, 19).getTime() / 1000);
  assert.equal(snooze("tomorrow", now), new Date(2026, 11, 26, 9).getTime() / 1000);
});

test("check history pauses only on consecutive failures and keeps twenty runs", () => {
  const step = (c, status) => mod.exports.afterCheck(c, {at:1000, status, summary:status});
  let check = {failures:0, interval:5, history:[]};
  for (let i=0; i<21; i++) check = step(check, "ok");
  check = step(step(step(check, "fail"), "fail"), "warn");
  assert.equal(check.failures, 0);
  assert.equal(check.interval, 5);
  assert.equal(check.next, 301000);
  check = step(step(step(check, "fail"), "fail"), "fail");
  assert.equal(check.interval, 0);
  assert.equal(check.history.length, 20);
});

const recipient = { id: "b", createdAt: 2, activitySource: "cli", activity: "idle", agent: "codex" };
const approval = {
  automatic: false, expected: recipient, paired: false, current: () => true,
  refresh: async () => ({ sessions: [recipient] }),
};

test("manual approval revalidates the recipient after an explicit refusal", async () => {
  let attempts = 0;
  await assert.rejects(stageApproval({ ...approval,
    refresh: async () => ({ sessions: [{ ...recipient, createdAt: attempts ? 3 : 2 }] }),
    paste: async () => { attempts++; return false; },
  }));
  assert.equal(attempts, 1);
  for (const patch of [{exited:true},{activity:"waiting"},{activity:"running"},{activitySource:"terminal"}]) {
    await assert.rejects(stageApproval({ ...approval,
      refresh: async () => ({ sessions: [{ ...recipient, ...patch }] }),
      paste: async () => { attempts++; return true; },
    }));
  }
  assert.equal(attempts, 1);
});

test("automatic approval defers retry to its scheduler and unknown paste results never replay", async () => {
  let attempts = 0;
  const attempt = async (automatic, value) => (await stageApproval({ ...approval, automatic,
    paste: async () => { attempts++; return value; },
  })).status;
  assert.equal(await attempt(true, false), "blocked");
  assert.equal(await attempt(false, undefined), "uncertain");
  assert.equal(await attempt(false, null), "uncertain");
  assert.equal(attempts, 3);
});

test("a design request retries a transient refusal on the same CLI and never adds Enter", async () => {
  const attachment = { id: "attachment-a", ready: true, readOnly: false };
  const text = "请阅读 /tmp/fixture/request.md";
  const calls = [];
  paste = async (cmd, args) => { calls.push([cmd, args]); return calls.length === 2; };
  assert.equal(await stageAttachedDraft(() => attachment, "session-a", text), attachment.id);
  const expected = ["terminal_stage_tied", { attachmentId: attachment.id, sessionId: "session-a", text }];
  assert.deepEqual(calls, [expected, expected]);
});

test("an attached draft never follows a replacement terminal or replays an unknown result", async () => {
  for (const outcome of ["replaced", "readOnly", "lost", "invalid"]) {
    let current = { id: "a", ready: true, readOnly: false };
    let attempts = 0;
    paste = async () => {
      attempts++;
      if (outcome === "lost") throw Error("connection lost");
      if (outcome === "invalid") return "true";
      current = outcome === "replaced" ? { ...current, id: "b" } : { ...current, readOnly: true };
      return false;
    };
    await assert.rejects(stageAttachedDraft(() => current, "session-a", "draft"));
    assert.equal(attempts, 1, outcome);
  }
});

test("composer guards the active pane, session creation time and writable attachment", async () => {
  const { stageComposer } = mod.exports;
  const current = { ...target };
  const key = JSON.stringify(["local", "a"]);
  let focused = 0;
  const pane = {
    state: { current: { selected: current } },
    active: { current: { id: "one", sessionKey: key, ready: true, readOnly: false } },
    browsing: { current: false }, inputWait: { current: null },
  };
  const calls = [];
  const send = (submit = false) => stageComposer(pane, target, "任务", submit, () => true, () => focused++);
  paste = async (command, args) => { calls.push({command, args}); return true; };
  await send();
  await send(true);
  assert.equal(focused, 1);
  assert.deepEqual(calls, [false, true].map(submit => ({ command: "terminal_stage_tied",
    args: { attachmentId: "one", sessionId: "a", text: "任务", composer: { submit, createdAt: 1 } } })));
  current.createdAt++;
  await assert.rejects(send());
  current.createdAt--;
  pane.active.current.readOnly = true;
  await assert.rejects(send());
  pane.active.current.readOnly = false;
  pane.browsing.current = true;
  await assert.rejects(send());
  pane.browsing.current = false;
  pane.inputWait.current = Promise.resolve().then(() => { pane.active.current.id = "two"; });
  await assert.rejects(send(true));
  assert.equal(calls.length, 2);
  assert.equal(focused, 1);
});

test("drafts and history cannot cross session incarnations or silently replace a new edit", () => {
  const { draftKey, update, attachPaths, read, complete, body } = mod.exports;
  const key = draftKey(target);
  update(key, { text: "first" });
  attachPaths(target, ["/tmp/one two", "/tmp/one two"]);
  const first = read(key).draft;
  assert.equal(body(first), 'first\n"/tmp/one two"');
  update(key, { text: "new" });
  complete(key, first, "ok");
  assert.equal(read(key).draft.text, "new");
  assert.equal(read(key).history.length, 1);
  for (const change of [{machineId:"other"}, {createdAt:2}, {id:"b"}]) {
    const other = read(draftKey({...target,...change}));
    assert.equal(body(other.draft), "");
    assert.deepEqual(other.history, []);
  }
});

test("composer exposes only allowed recipients, never guesses a replacement liaison", () => {
  const { destinations, trigger } = mod.exports;
  const sessions = [target, {...target,id:"b"}, {...target,id:"c",machineId:"remote"}];
  const [a,b,c] = sessions.map(s => JSON.stringify([s.machineId,s.id]));
  const group = { id:"g", members:[{key:a},{key:b}], external:{ name:"team",targets:["h"],liaison:a }, routes:[] };
  const other = { id:"h", members:[{key:c}], external:{name:"review",liaison:c,targets:[]} };
  const choices = () => destinations(target,group,[group,other],sessions,x=>x);
  const [external] = choices();
  assert.deepEqual(choices().map(r=>r.target), ["@review"]);
  sessions[2].createdAt++;
  assert.notEqual(choices()[0].id,external.id);
  other.external.liaison = b;
  assert.deepEqual(choices(),[]);
  group.routes.push({from:a,to:b});
  assert.deepEqual(choices().map(r=>r.target),["b"]);
  assert.equal(trigger("mail@host",9),undefined);
  assert.equal(trigger("read /tmp",9),undefined);
  assert.equal(trigger("hi @成员",6).query,"成员");
});
