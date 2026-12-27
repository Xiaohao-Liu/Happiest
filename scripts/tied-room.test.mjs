import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";

async function load(entry) {
  const { outputFiles } = await build({ entryPoints: [entry], platform: "node", bundle: true, packages: "external", format: "cjs", write: false });
  const bundled = { exports: {} };
  new Function("module", "exports", "require", outputFiles[0].text)(bundled, bundled.exports, createRequire(import.meta.url));
  return bundled.exports;
}
const room = await load("src/tied-room.ts");
const templates = await load("src/tied-room-templates.ts");
const chart = await load("src/tied-room-chart.ts");

test("Antigravity running metadata still reaches the native empty-composer guard", () => {
  const queue = { agy: { waking: true, staged: false }, codex: { waking: true, staged: false }, dead: { waking: true, staged: false } };
  const sessions = new Map([["agy", {agent:"agy",activity:"running"}], ["codex",{agent:"codex",activity:"running"}], ["dead",{agent:"agy",activity:"running",exited:true}]]);
  assert.deepEqual(room.wakeCandidates(queue,sessions,new Map(),1000),["agy"]);
  assert.deepEqual(room.wakeCandidates(queue,sessions,new Map([["agy",2000]]),1000),[]);
});

test("queued events are not reported as an active wake lease", () => {
  const summary = {members:{a:{waking:true,staged:false,flag:null}},tasks:[],asks:[]};
  assert.equal(chart.nodeStatus(summary,"a",{activity:"idle"}),"queued");
  summary.members.a.staged=true;
  assert.equal(chart.nodeStatus(summary,"a",{activity:"idle"}),"waking");
});

test("the scheduler wakes only queued members that are not known to be busy", () => {
  const queue = { b: { waking: true, staged: false }, a: { waking: true, staged: false }, c: { waking: false, staged: false },
    d: { waking: true, staged: true }, e: { waking: true, staged: false }, f: { waking: true, staged: false }, g: { waking: true, staged: false } };
  const sessions = new Map([["e", { activity: "running" }], ["f", { activity: "idle", exited: true }], ["g", { activity: "waiting" }], ["a", { activity: "idle" }]]);
  // Unknown sessions are tried: the terminal confirms idleness before any write.
  assert.deepEqual(room.wakeCandidates(queue, sessions, new Map(), 1000), ["a", "b"]);
  assert.deepEqual(room.wakeCandidates(queue, sessions, new Map([["a", 2000]]), 1000), ["b"]);
  assert.deepEqual(room.wakeCandidates(queue, sessions, new Map([["a", 500]]), 1000), ["a", "b"]);
});

test("refused wakes back off, explicit refusals sooner than unknown errors", () => {
  assert.equal(room.wakeBackoff("busy", 0), 5_000);
  assert.equal(room.wakeBackoff("busy", 1), 10_000);
  assert.ok(room.wakeBackoff("attached", 0) > room.wakeBackoff("busy", 0));
  assert.ok(room.wakeBackoff("error", 0) > room.wakeBackoff("attached", 0));
  assert.equal(room.wakeBackoff("readonly", 10), 600_000);
});

test("the quota floor pauses wakes only with a known reading", () => {
  assert.equal(room.belowQuotaFloor(95, 10), true);
  assert.equal(room.belowQuotaFloor(85, 10), false);
  assert.equal(room.belowQuotaFloor(undefined, 10), false);
  assert.equal(room.belowQuotaFloor(99, 0), false);
});

test("workflow steps become tasks with order as blockers and gates kept", () => {
  const tasks = room.workflowTasks([{ member: "x", text: "跑实验\n细节" }, { member: "y", text: "审阅", gate: true }], true);
  assert.deepEqual(tasks.map(task => [task.title, task.to, task.after, task.gate]), [["跑实验", "x", [], false], ["审阅", "y", [0], true]]);
  assert.match(tasks[1].accept, /需要用户验收/);
  assert.deepEqual(room.workflowTasks([{ member: "x", text: "a" }, { member: "y", text: "b" }], false).map(task => task.after), [[], []]);
});

test("the task tree walks from the goal and keeps orphans", () => {
  const task = (id, parent) => ({ id, parent, title: id, status: "todo" });
  const rows = room.taskTree([task("T-1", null), task("T-3", "T-2"), task("T-2", "T-1"), task("T-4", "T-9")]);
  assert.deepEqual(rows.map(row => [row.task.id, row.depth]), [["T-1", 0], ["T-2", 1], ["T-3", 2], ["T-4", 0]]);
});

test("recent discussion and assignments light their route; old traffic does not", () => {
  const active = room.activeRoutes([{ t: 950, by: "a", kind: "message", to: "b", text: "" }, { t: 100, by: "b", kind: "message", to: "c", text: "" },
    { t: 990, by: "a", kind: "note", text: "" }, { t: 995, by: "c", kind: "task", member: "a", text: "" }, { t: 996, by: "a", kind: "task", member: "a", text: "" }], 1000);
  assert.deepEqual([...active], ["a>b", "c>a"]);
});

test("the phone feed carries pending cards of open rooms only", () => {
  const card = (id, state) => ({ id, state, title: "选择方向", kind: "choose" });
  const summary = (state, asks) => ({ version: 1, state, tasks: [], members: {}, asks });
  const feed = room.phoneAsks([{ group: "g1", project: "Paper", room: summary("open", [card("A-1", "pending"), card("A-2", "answered")]) },
    { group: "g2", project: "Closed", room: summary("closed", [card("A-1", "pending")]) }, { group: "g3", project: "None" }]);
  assert.deepEqual(feed, [{ group: "g1", id: "A-1", title: "选择方向", project: "Paper", kind: "choose" }]);
});

test("templates map roles to distinct members and order tasks", () => {
  const [paper] = templates.roomTemplates;
  const members = [{ id: "m1", role: "实验" }, { id: "m2", role: "Audit" }, { id: "m3", role: "Lead" }, { id: "m4", role: "论文写作" }];
  const mapping = templates.mapRoles(paper, members);
  assert.deepEqual(mapping, { lead: "m3", writer: "m4", experiments: "m1", review: "m2" });
  const tasks = templates.templateTasks(paper, mapping);
  assert.deepEqual(tasks.map(task => [task.to, task.after]), [["m4", []], ["m1", []], ["m2", [0, 1]]]);
  // With fewer members than roles every role still gets someone.
  const small = templates.mapRoles(paper, members.slice(0, 2));
  assert.equal(Object.keys(small).length, 4);
});

const center = (node) => node.x + node.width / 2;
const byId = (layout) => new Map(layout.nodes.map((node) => [node.id, node]));
const overlaps = (layout) => layout.nodes.some((a, i) => layout.nodes.slice(i + 1).some((b) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height));

test("the org chart hangs each member under its deepest sender, below the user, without overlaps", () => {
  const layout = chart.chartLayout(["a", "lead", "b", "c"], [["lead", "a"], ["a", "b"], ["lead", "b"], ["lead", "c"]], "lead");
  const at = byId(layout);
  assert.equal(at.get("user").y, 0);
  assert.ok(at.get("lead").y > at.get("user").y && at.get("a").y > at.get("lead").y && at.get("b").y > at.get("a").y);
  assert.equal(at.get("c").y, at.get("a").y);
  assert.equal(center(at.get("b")), center(at.get("a")));
  // lead → b is a real route outside the tree: drawn, but as a light curve.
  assert.deepEqual(layout.edges.filter((edge) => !edge.tree).map((edge) => edge.from + ">" + edge.to), ["lead>b"]);
  assert.deepEqual(layout.edges.filter((edge) => edge.tree).map((edge) => edge.from + ">" + edge.to).sort(), ["a>b", "lead>a", "lead>c", "user>lead"]);
  assert.ok(!overlaps(layout) && !layout.free);
  // The lead's two reports sit symmetrically under it.
  assert.ok(Math.abs((center(at.get("a")) + center(at.get("c"))) / 2 - center(at.get("lead"))) < 0.01);
});

test("large flat teams fold into two columns around a spine; free groups become the lead's team", () => {
  const layout = chart.chartLayout(["a", "b", "lead", "c", "d", "e"], undefined, "lead");
  const at = byId(layout);
  assert.ok(layout.free && !overlaps(layout));
  assert.ok(layout.width < 2 * 168 + 3 * 20 + 1, "two columns wide, not five");
  const spine = center(at.get("lead"));
  const reports = ["a", "b", "c", "d", "e"].map((id) => at.get(id));
  assert.ok(reports.slice(0, 4).every((node, index) => index % 2 ? node.x > spine : node.x + node.width < spine));
  assert.equal(center(reports[4]), spine, "the odd one out ends the spine");
  assert.ok(layout.edges.every((edge) => edge.tree));
  // Without a lead, everyone reports to the user.
  const flat = chart.chartLayout(["a", "b"], undefined, null);
  assert.deepEqual(flat.edges.map((edge) => edge.from + ">" + edge.to), ["user>a", "user>b"]);
});

test("the layout survives looping or foreign routes and fits the viewport without enlarging", () => {
  const layout = chart.chartLayout(["a", "b", "c"], [["a", "b"], ["b", "c"], ["c", "a"], ["a", "zz"], ["b", "b"]], "a");
  assert.equal(layout.nodes.length, 4);
  assert.ok(!overlaps(layout));
  const small = chart.fitChart({ width: 400, height: 300 }, { width: 1000, height: 800 });
  assert.equal(small.scale, 1);
  const large = chart.fitChart({ width: 1200, height: 300 }, { width: 400, height: 300 }, 20);
  assert.ok(Math.abs(large.scale - 0.3) < 1e-9 && large.x >= 0);
  assert.equal(chart.elbow(10, 0, 10, 50, 25), "M10,0V50");
  assert.match(chart.elbow(0, 0, 100, 60, 30), /^M0,0V22Q0,30 8,30H92Q100,30 100,38V60$/);
});

test("member cards show the most urgent state first", () => {
  const roomState = (members, extra = {}) => ({ members, asks: [], tasks: [], ...extra });
  assert.equal(chart.nodeStatus(roomState({}), "a", undefined), "offline");
  assert.equal(chart.nodeStatus(roomState({}), "a", { activity: "running", exited: true }), "offline");
  assert.equal(chart.nodeStatus(roomState({ a: { flag: "stalled" } }), "a", { activity: "running" }), "attention");
  assert.equal(chart.nodeStatus(roomState({ a: { flag: "attached" } }), "a", { activity: "idle" }), "idle");
  assert.equal(chart.nodeStatus(roomState({}), "a", { activity: "waiting" }), "input");
  assert.equal(chart.nodeStatus(roomState({}), "a", { activity: "background" }), "running");
  const asked = roomState({ a: { waking: true } }, { asks: [{ state: "pending", createdBy: "a" }] });
  assert.equal(chart.nodeStatus(asked, "a", { activity: "idle" }), "decision");
  const guessed = roomState({}, { asks: [{ state: "pending", createdBy: "a", source: "monitor" }] });
  assert.equal(chart.nodeStatus(guessed, "a", { activity: "idle" }), "idle", "a Monitor card does not make the member wait");
  assert.equal(chart.nodeStatus(roomState({ a: { waking: true } }), "a", { activity: "idle" }), "queued");
  assert.equal(chart.nodeStatus(roomState({ a: { task: "T-2" } }, { tasks: [{ id: "T-2", status: "blocked" }] }), "a", { activity: "idle" }), "blocked");
  assert.equal(chart.nodeStatus(undefined, "a", { activity: "idle" }), "idle");
});
