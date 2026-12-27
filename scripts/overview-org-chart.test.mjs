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
const { orgLayout, memberNode, shiftPath, orgUser } = await load("src/overview-org-chart.ts");
const { roomsData } = await load("src/rooms-data.ts");

/** `count` groups of `size` members over five spaces; group i routes m0 → m1. Same shape as rooms-data.test.mjs. */
function fixture(count = 4, size = 2) {
  const spaces = Array.from({ length: 5 }, (_, i) => ({ id: "s" + i, name: "Space " + i }));
  const sessions = [], ties = [], inboxes = {};
  for (let i = 0; i < count; i++) {
    const id = "g" + i, members = [], machineId = i % 2 ? "remote" : "local";
    for (let j = 0; j < size; j++) {
      const sid = id + "m" + j, key = JSON.stringify([machineId, sid]);
      members.push({ key, role: j === 0 ? "Lead" : "Member" + j });
      sessions.push({ key, id: sid, title: sid, agent: "codex", machine: machineId, machineId, space: "s" + (i % 5), activity: "idle" });
    }
    ties.push({ id, members, tags: ["Group " + i], pinned: false, routes: [{ from: members[0].key, to: members[1].key }],
      external: { name: "Team" + i, description: "", liaison: members[1].key, targets: [] } });
    inboxes[id] = { syncedAt: 1000, path: "", messages: [], room: { version: 1, id: "r" + i, goal: "Goal " + i, state: "open",
      lead: id + "m0", members: {}, deliverables: [], tasks: [], asks: [], activity: [] } };
  }
  return { ties, spaces, inboxes, sessions: () => sessions, queue: [] };
}
const byDefault = group => group.expanded;
const everything = () => true;
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
function assertSeparate(nodes) {
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++)
    assert.ok(!overlaps(nodes[i], nodes[j]), `${nodes[i].id} overlaps ${nodes[j].id}`);
}
/** First and last points of a path, enough to check that an edge starts and ends on its boxes. */
function ends(path) {
  let start, x = 0, y = 0;
  for (const [, command, args] of path.matchAll(/([MVHQC])([^MVHQC]*)/g)) {
    const values = args.trim().split(/[\s,]+/).map(Number);
    if (command === "V") y = values[0];
    else if (command === "H") x = values[0];
    else [x, y] = values.slice(-2);
    start ??= [x, y];
  }
  return { start, end: [x, y] };
}
const touches = ([x, y], box) => x >= box.x - 0.5 && x <= box.x + box.width + 0.5 && y >= box.y - 0.5 && y <= box.y + box.height + 0.5;
/** Straight pieces of an orthogonal path (M, V and H only). */
function segments(path) {
  const out = [];
  let x = 0, y = 0;
  for (const [, command, args] of path.matchAll(/([MVH])([^MVH]*)/g)) {
    const values = args.trim().split(/[\s,]+/).map(Number);
    if (command === "M") [x, y] = values;
    else if (command === "V") { out.push({ x1: x, y1: y, x2: x, y2: values[0] }); y = values[0]; }
    else { out.push({ x1: x, y1: y, x2: values[0], y2: y }); x = values[0]; }
  }
  return out;
}
/** Two vertical runs of different kinds of line on the same x with overlapping spans would read as one line. */
function assertOwnLanes(edges) {
  const runs = edges.filter(edge => ["bridge", "coordination", "meeting"].includes(edge.kind)).flatMap(edge =>
    segments(edge.path).filter(seg => seg.x1 === seg.x2 && seg.y1 !== seg.y2).map(seg => ({ kind: edge.kind, id: edge.id, x: seg.x1,
      lo: Math.min(seg.y1, seg.y2), hi: Math.max(seg.y1, seg.y2) })));
  for (const a of runs) for (const b of runs)
    if (a.kind !== b.kind && Math.abs(a.x - b.x) < 1.5 && a.lo < b.hi - 1 && b.lo < a.hi - 1) assert.fail(`${a.id} runs along ${b.id} at x=${a.x}`);
}

test("you on top, one framed column per space, members only under expanded groups", () => {
  const s = fixture(4, 3);
  s.inboxes.g2.room.asks = [{ id: "A-1", state: "pending" }];
  const model = roomsData(s, 1001);
  const layout = orgLayout(model, byDefault);
  const kinds = kind => layout.nodes.filter(node => node.kind === kind);
  assert.equal(kinds("user").length, 1);
  assert.deepEqual(kinds("group").map(node => node.key), model.spaces.flatMap(space => space.groups.map(group => group.key)));
  assert.deepEqual(layout.columns.map(column => column.id), ["s0", "s1", "s2", "s3"]);
  // Only g2 waits on you, so only its members are laid out.
  assert.deepEqual([...new Set(kinds("member").map(node => node.key))], [model.rows[2].key]);
  assert.equal(kinds("member").length, 3);
  const user = kinds("user")[0];
  for (const node of layout.nodes) if (node !== user) assert.ok(node.y >= user.y + user.height);
  for (const group of kinds("group")) {
    const column = layout.columns.find(column => column.x <= group.x && group.x + group.width <= column.x + column.width);
    assert.ok(column && group.y >= column.y && group.y + group.height <= column.y + column.height, group.id + " sits in its space column");
  }
  for (const member of kinds("member")) assert.ok(member.y > layout.nodes.find(node => node.id === member.key).y + 104);
  assertSeparate(layout.nodes);
  assertSeparate(layout.columns);
  assert.equal(layout.edges.filter(edge => edge.kind === "space").length, 4);
});

test("a group's own routes keep the Room chart's tree and cross edges; free groups hang under the lead", () => {
  const s = fixture(1, 3);
  const [a] = s.ties, [write, build, check] = a.members.map(member => member.key);
  a.routes = [{ from: write, to: build }, { from: build, to: check }, { from: write, to: check }];
  const model = roomsData(s, 1001);
  assert.equal(model.rows[0].expanded, true, "a single group opens by default");
  const layout = orgLayout(model, byDefault);
  const key = model.rows[0].key, id = m => memberNode(key, "g0m" + m);
  const inner = edges => edges.filter(edge => edge.kind === "tree" || edge.kind === "cross").map(edge => [edge.kind, edge.from, edge.to]).sort();
  assert.deepEqual(inner(layout.edges), [["tree", key, id(0)], ["tree", id(0), id(1)], ["tree", id(1), id(2)], ["cross", id(0), id(2)]].sort());
  const node = m => layout.nodes.find(item => item.id === id(m));
  assert.ok(node(0).y < node(1).y && node(1).y < node(2).y);
  const group = layout.nodes.find(item => item.id === key);
  const first = ends(layout.edges.find(edge => edge.to === id(0)).path);
  assert.ok(touches(first.start, group) && touches(first.end, node(0)), "the group card is the chart's root");
  // Free collaboration invents no directed routes: every member hangs under the lead, all edges are the tree.
  a.routes = undefined;
  const free = orgLayout(roomsData(s, 1001), byDefault);
  assert.deepEqual(inner(free.edges), [["tree", key, id(0)], ["tree", id(0), id(1)], ["tree", id(0), id(2)]].sort());
});

test("bridges join liaisons or collapsed cards; coordination reaches only the granted groups and goes with the grant", () => {
  const s = fixture(4, 2), [a, b, c] = s.ties;
  a.external.targets = [c.id];
  a.council = { scope: { mode: "groups", ids: [b.id, c.id] } };
  const model = roomsData(s, 1001);
  assert.equal(model.coordinator.id, "g0");
  const row = id => model.rows.find(r => r.id === id);
  let layout = orgLayout(model, group => group.id === "g2");
  const bridge = layout.edges.find(edge => edge.kind === "bridge");
  // g0 is the coordinator card, g2 is open: the arrow ends on g2's liaison, not its card.
  assert.deepEqual([bridge.from, bridge.to], [row("g0").key, memberNode(row("g2").key, "g2m1")]);
  const box = id => layout.nodes.find(node => node.id === id);
  assert.ok(touches(ends(bridge.path).start, box(bridge.from)) && touches(ends(bridge.path).end, box(bridge.to)));
  assert.deepEqual(layout.edges.filter(edge => edge.kind === "coordination").map(edge => edge.to), [row("g1").key, row("g2").key]);
  for (const edge of layout.edges.filter(edge => edge.kind === "coordination"))
    assert.ok(touches(ends(edge.path).start, box(edge.from)) && touches(ends(edge.path).end, box(edge.to)));
  layout = orgLayout(model, () => false);
  assert.equal(layout.edges.find(edge => edge.kind === "bridge").to, row("g2").key, "collapsed: the arrow lands on the card");
  assert.equal(layout.nodes.filter(node => node.kind === "member").length, 0);
  // Revoking each permission removes exactly its line on the next layout.
  a.external.targets = [];
  layout = orgLayout(roomsData(s, 1001), () => false);
  assert.equal(layout.edges.filter(edge => edge.kind === "bridge").length, 0);
  assert.equal(layout.edges.filter(edge => edge.kind === "coordination").length, 2);
  a.council.scope.ids = [c.id];
  layout = orgLayout(roomsData(s, 1001), () => false);
  assert.deepEqual(layout.edges.filter(edge => edge.kind === "coordination").map(edge => edge.to), [row("g2").key]);
  delete a.council;
  layout = orgLayout(roomsData(s, 1001), () => false);
  assert.equal(layout.nodes.filter(node => node.kind === "coordinator").length, 0, "without a coordinator the chart still draws");
  assert.equal(layout.nodes.filter(node => node.kind === "group").length, 4);
});

test("a liaison between siblings is reached from its open side, or through the group card", () => {
  const s = fixture(2, 4), [a, b] = s.ties, [m0, m1, m2, m3] = a.members.map(member => member.key);
  b.external.targets = [a.id];
  a.routes = [{ from: m0, to: m1 }, { from: m0, to: m2 }];
  const bridge = liaison => {
    a.external.liaison = liaison;
    const layout = orgLayout(roomsData(s, 1001), everything);
    const edge = layout.edges.find(item => item.kind === "bridge");
    const box = id => layout.nodes.find(node => node.id === id);
    const target = box(edge.to), [x, y] = ends(edge.path).end;
    // No straight run of the route passes through another member of the receiving group.
    for (const other of layout.nodes.filter(node => node.key === target.key && node !== target && node.kind === "member"))
      assert.ok(!(y > other.y && y < other.y + other.height && Math.min(x, target.x) < other.x + other.width && Math.max(x, target.x + target.width) > other.x) || other.y !== target.y,
        "the approach crosses " + other.id);
    return { to: edge.to, side: x === target.x ? "left" : x === target.x + target.width ? "right" : "other", key: target.key };
  };
  const key = roomsData(s, 1001).rows[0].key;
  // m1 (left) and m2 (right) hang side by side under m0; m3 has no sender and sits beside m0.
  assert.deepEqual(bridge(m2), { to: memberNode(key, "g0m2"), side: "right", key });
  assert.deepEqual(bridge(m1), { to: memberNode(key, "g0m1"), side: "left", key });
  a.routes.push({ from: m0, to: m3 });
  assert.deepEqual(bridge(m2), { to: key, side: "left", key }, "a liaison flanked on both sides is reached through its group card");
});

test("a meeting lane never runs along a bridge lane between neighbouring sub-columns", () => {
  const s = fixture(3, 4), [a, b] = s.ties, [m0, m1, m2] = a.members.map(member => member.key);
  for (const session of s.sessions()) session.space = "s0";
  b.external.targets = [a.id];
  // a's liaison m2 has m1 on its left, so the bridge from b comes in along the lane right of a's sub-column.
  a.routes = [{ from: m0, to: m1 }, { from: m0, to: m2 }];
  a.external.liaison = m2;
  const layout = orgLayout(roomsData(s, 1001), everything, [{ id: "Q", groups: [{ id: "g1", state: "joined" }, { id: "g2", state: "invited" }] }], 100);
  assert.equal(layout.columns.length, 1, "one space, wrapped into a sub-column per group");
  const bridge = layout.edges.find(edge => edge.kind === "bridge"), target = layout.nodes.find(node => node.id === bridge.to);
  assert.equal(ends(bridge.path).end[0], target.x + target.width, "the bridge enters from the right");
  assertOwnLanes(layout.edges);
});

test("live meetings sit side by side; each joins its groups on its own bus and lane, keeping reply states", () => {
  const s = fixture(3, 2);
  s.ties[0].council = { scope: { mode: "groups", ids: ["g1", "g2"] } };
  const model = roomsData(s, 1001);
  const layout = orgLayout(model, () => false, [
    { id: "Q1", groups: [{ id: "g1", state: "joined" }, { id: "g2", state: "offline" }, { id: "missing", state: "absent" }] },
    { id: "Q2", groups: [{ id: "g1", state: "declined" }] },
  ]);
  const venues = layout.nodes.filter(node => node.kind === "meeting");
  const coordinator = layout.nodes.find(node => node.kind === "coordinator");
  assert.deepEqual(venues.map(node => node.id), ["meeting:Q1", "meeting:Q2"]);
  assert.ok(venues.every(node => node.y === coordinator.y) && venues[0].x > coordinator.x + coordinator.width && venues[1].x >= venues[0].x + venues[0].width);
  const joins = id => layout.edges.filter(edge => edge.kind === "meeting" && edge.from === "meeting:" + id);
  assert.deepEqual(joins("Q1").map(edge => edge.state), ["joined", "offline"], "a group without a card on the chart gets no line");
  assert.deepEqual(joins("Q2").map(edge => edge.state), ["declined"]);
  for (const edge of [...joins("Q1"), ...joins("Q2")]) assert.ok(touches(ends(edge.path).end, layout.nodes.find(node => node.id === edge.to)));
  // Both meetings reach g1, on different buses and lanes.
  const [a, b] = [joins("Q1")[0], joins("Q2")[0]].map(edge => segments(edge.path));
  assert.notEqual(a.find(seg => seg.y1 === seg.y2).y1, b.find(seg => seg.y1 === seg.y2).y1);
  assert.notEqual(a.filter(seg => seg.x1 === seg.x2)[1].x1, b.filter(seg => seg.x1 === seg.x2)[1].x1);
  assertSeparate(layout.nodes);
  const none = orgLayout(roomsData(fixture(3, 2), 1001), () => false, []);
  assert.equal(none.nodes.filter(node => node.kind === "meeting").length, 0);
});

test("50 groups and 300 members: three open by default, every member reachable, no overlaps", () => {
  const s = fixture(50, 6);
  for (const i of [0, 49]) s.inboxes["g" + i].room.asks = [{ id: "A-1", state: "pending" }];
  Object.assign(s.inboxes.g24.room, { taskCount: 3, blockedCount: 1, blocker: "waiting" });
  const model = roomsData(s, 1001);
  let started = performance.now();
  const layout = orgLayout(model, byDefault);
  const defaultMs = performance.now() - started;
  assert.equal(layout.nodes.filter(node => node.kind === "group").length, 50);
  assert.deepEqual([...new Set(layout.nodes.filter(node => node.kind === "member").map(node => node.key))],
    ["g0", "g24", "g49"].map(id => model.rows.find(row => row.id === id).key));
  started = performance.now();
  const all = orgLayout(model, everything);
  const allMs = performance.now() - started;
  const members = all.nodes.filter(node => node.kind === "member");
  assert.equal(members.length, 300);
  assert.equal(new Set(all.nodes.map(node => node.id)).size, all.nodes.length);
  assertSeparate(all.nodes);
  // A meeting over every seventh group shares no lane with the bridges, even between sub-columns of one space.
  const meeting = { id: "Q", groups: model.rows.filter((_, i) => i % 7 === 3).map(row => ({ id: row.id, state: "invited" })) };
  for (const i of [0, 10, 20, 30]) model.links.push({ kind: "bridge", from: "g" + i, to: "g" + (i + 5) });
  const busy = orgLayout(model, byDefault, [meeting]);
  assert.ok(busy.columns.some(column => column.width > 400), "some space wraps into sub-columns");
  assert.equal(busy.edges.filter(edge => edge.kind === "meeting" && edge.from === "meeting:Q").length, meeting.groups.length);
  assertOwnLanes(busy.edges);
  assertSeparate(busy.nodes);
  for (const node of all.nodes) assert.ok(node.x >= 0 && node.y >= 0 && node.x + node.width <= all.width + 0.5 && node.y + node.height <= all.height + 0.5);
  assert.ok(defaultMs < 50 && allMs < 100, `layout took ${defaultMs.toFixed(1)} / ${allMs.toFixed(1)} ms`);
  console.log(`# 50 groups: default layout ${defaultMs.toFixed(2)} ms, all 300 members ${allMs.toFixed(2)} ms, ${all.width}×${all.height}`);
});

test("shiftPath moves every command of chartLayout's paths", () => {
  assert.equal(shiftPath("M10,20V40Q10,48 18,48H60C1,2 3,4 5,6", 5, -10), "M15,10V30Q15,38 23,38H65C6,-8 8,-6 10,-4");
  assert.equal(orgUser, "you");
});
