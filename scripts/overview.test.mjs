import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const bundle = await build({ entryPoints: ["src/overview-data.ts"], format: "esm", write: false, bundle: true });
globalThis.localStorage = { getItem: () => "en" };
globalThis.window = new EventTarget();
globalThis.document = { addEventListener() {}, documentElement: { toggleAttribute() {} }, hasFocus: () => true };
const { collectOverview, taskKey, instructionLine, planInstruction, projectTime, completionHours, briefRows } = await import("data:text/javascript;base64," +
  Buffer.from(bundle.outputFiles[0].text).toString("base64"));

function source() {
  const groups = ["a", "b"].map(id => ({ id, tags: [id], members: [{ key: id, role: "editor" }] }));
  const board = { monitor: {}, mainline: { line: "Progress" }, members: [], alerts: [
    { member: "same", kind: "blocker", text: "Review!", confirmed: true }
  ], cards: [
    { member: "same", id: "new", col: "done", last: 99000 },
    { member: "same", id: "old", col: "done", last: 10 },
    { member: "gone", id: "removed", col: "todo", last: 99999 },
  ] };
  return {
    sessions: () => groups.map(({ id }) => ({ key: id, id: "same", space: id, activity: "idle" })),
    spaces: groups.map(({ id }) => ({ id, name: "Space " + id })),
    ties: groups, inboxes: { a: { monitor: { enabled: true }, board }, b: { monitor: { enabled: false }, board } },
    queue: [{ group: groups[1], staged: true }, { group: groups[0], staged: false }]
  };
}

test("Overview isolates equal CLI IDs by session key, excludes old cards, removed members and staged requests", () => {
  const { groups } = collectOverview(source(), 100000);
  assert.deepEqual(groups.map(g => [g.spaceName, g.pending, g.issues.length, g.done.map(c => c.id), g.todo.length]),
    [["Space a", 1, 1, ["new"], 0], ["Space b", 0, 0, [], 0]]);
  assert.equal(groups[0].issues[0].detail, "Review!");
  assert.equal(groups[1].line, undefined);
});

test("Only confirmed blockers demand input and live state outranks a cached running state", () => {
  const args = source();
  args.inboxes.a.board.alerts[0].confirmed = false;
  args.inboxes.a.board.members.push({ id: "same", state: "running" });
  const { members } = collectOverview(args, 100000);
  assert.equal(members[0].issue, "");
  assert.equal(members[0].running, false);
});

test("Manual and project instructions respect the Todos one-line Unicode limit", () => {
  assert.equal(instructionLine("A\u2028B\u2029C\r\nD\tE\x7fF"), "A B C D E F");
  const text = planInstruction("My\nproject", "📌".repeat(500));
  assert.match(text, /^Add to today's schedule · My project · 📌+$/u);
  assert.equal(Array.from(text).length, 280);
});

test("rolling hours include both endpoints once and exclude future or old records", () => {
  const hours = completionHours(100000, [100001, 100000, 99999, 96400, 96399, 13600, 13599]);
  assert.equal(hours.length, 24);
  assert.equal(hours[23], 3);
  assert.equal(hours[22], 1);
  assert.equal(hours[0], 1);
  assert.equal(hours.reduce((sum, n) => sum+n), 5);
});

test("project time combines parallel members and keeps the long tail in the total", () => {
  const projects = [4,3,2,1,5].map(n => ({id: String(n), members: [{today:n}, {today:2*n}]}));
  const { total, parts } = projectTime(projects);
  assert.equal(total, 45);
  assert.deepEqual(parts.map(p => p.seconds), [15,12,9,9]);
});

test("brief uses only bounded monitor fields and skips failed, disabled and surplus projects", () => {
  const args = source();
  args.inboxes.a.board.mainline.line = "x".repeat(300);
  args.inboxes.a.board.members.push({id:"same", question:"Approve?", doing:"private command"});
  const { groups } = collectOverview(args, 100000);
  assert.deepEqual(briefRows(groups), [{name:"a", progress:"x".repeat(200), decision:"Approve?", requests:2, running:0, open:0, completed:1}]);
  assert.equal(briefRows(Array(30).fill(groups[0])).length, 24);
  args.inboxes.a.board.monitor.lastError = "offline";
  assert.deepEqual(briefRows(groups), []);
});

test("ignoring a task survives refresh but does not hide a different project, a recurrence or completion", () => {
  const args = source();
  const task = { id:"shared", member:"same", col:"todo", text:"Review", first:88000, last:99000 };
  args.inboxes.a.board.cards = [task];
  args.inboxes.b.monitor.enabled = true;
  const ignored = new Set([taskKey("a", task)]);
  const snapshot = () => collectOverview(args, 100000, ignored).groups;
  task.last++;
  task.title = "Review edits";
  const [a,b] = snapshot();
  assert.deepEqual([a.todo.length, a.hidden.length, b.todo.length, b.hidden.length], [0,1,1,0]);
  assert.deepEqual(briefRows([a,b]).map(p=>p.open), [0,1]);
  assert.equal(a.pending,1);
  assert.equal(a.issues.length,1);
  task.col = "done";
  assert.equal(snapshot()[0].done.length,1);
  assert.equal(snapshot()[0].hidden.length,0);
  task.col = "todo";
  task.first++;
  assert.equal(snapshot()[0].todo.length,1);
});
