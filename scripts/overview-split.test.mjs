import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

// T-5: which Tied groups and single sessions count as active on the overview, and in what order.
const bundle = await build({ entryPoints: ["src/overview-split.ts"], format: "esm", write: false, bundle: true });
const { groupActive, sessionActive, splitOverview } = await import("data:text/javascript;base64," +
  Buffer.from(bundle.outputFiles[0].text).toString("base64"));

const member = (key, extra = {}) => ({ session: { key }, running: false, issue: "", since: 0, todo: [], done: [], ...extra });
const group = (id, extra = {}) => ({ id, running: [], issues: [], pending: 0, members: [], board: undefined, ...extra });

test("a group is active while a member runs or waits, a request is pending or its room is not closed", () => {
  assert.equal(groupActive(group("idle"), {}), false);
  assert.equal(groupActive(group("run", { running: [member("a")] }), {}), true);
  assert.equal(groupActive(group("wait", { issues: [member("a")] }), {}), true);
  assert.equal(groupActive(group("inbox", { pending: 2 }), {}), true);
  assert.equal(groupActive(group("open"), { open: { room: { state: "open" } } }), true);
  assert.equal(groupActive(group("paused"), { paused: { room: { state: "paused" } } }), true);
  assert.equal(groupActive(group("closed"), { closed: { room: { state: "closed" } } }), false, "a closed room is history");
});

test("a single session is active while it runs, runs in the background or waits for the user", () => {
  assert.equal(sessionActive(member("idle")), false);
  assert.equal(sessionActive(member("run", { running: true })), true);
  assert.equal(sessionActive(member("wait", { issue: "Approval" })), true);
});

test("active groups and sessions share one list by latest activity; members of a group never show as single sessions", () => {
  const inGroup = member("g1-a", { group: { id: "g1" }, running: true, since: 500 });
  const busy = group("g1", { running: [inGroup], members: [inGroup] });
  const quiet = group("g2", { members: [member("g2-a", { since: 0, done: [{ last: 900 }] })] });
  const older = group("g3", { members: [member("g3-a", { todo: [{ last: 50 }] })] });
  const solo = member("solo", { running: true, since: 700 });
  const resting = member("resting", { done: [{ last: 300 }] });
  const fresh = member("fresh", { done: [{ last: 800 }] });
  const { active, idleGroups, idleSessions } = splitOverview([busy, quiet, older], [inGroup, solo, resting, fresh], {});
  assert.deepEqual(active.map(item => item.kind === "group" ? item.group.id : item.member.session.key), ["solo", "g1"]);
  assert.deepEqual(idleGroups.map(g => g.id), ["g2", "g3"], "idle groups by latest activity");
  assert.deepEqual(idleSessions.map(m => m.session.key), ["fresh", "resting"]);
});

test("at the same moment a group comes before a single session", () => {
  const a = member("a", { group: { id: "g" }, running: true, since: 100 });
  const { active } = splitOverview([group("g", { running: [a], members: [a] })], [a, member("s", { running: true, since: 100 })], {});
  assert.deepEqual(active.map(item => item.kind), ["group", "session"]);
});
