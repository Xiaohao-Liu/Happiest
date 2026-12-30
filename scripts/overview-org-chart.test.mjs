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
  const runs = edges.filter(edge => ["bridge", "coordination"].includes(edge.kind)).flatMap(edge =>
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

test("a bridge between neighbouring sub-columns keeps its own lane", () => {
  const s = fixture(3, 4), [a, b] = s.ties, [m0, m1, m2] = a.members.map(member => member.key);
  for (const session of s.sessions()) session.space = "s0";
  b.external.targets = [a.id];
  // a's liaison m2 has m1 on its left, so the bridge from b comes in along the lane right of a's sub-column.
  a.routes = [{ from: m0, to: m1 }, { from: m0, to: m2 }];
  a.external.liaison = m2;
  const layout = orgLayout(roomsData(s, 1001), everything, 100);
  assert.equal(layout.columns.length, 1, "one space, wrapped into a sub-column per group");
  const bridge = layout.edges.find(edge => edge.kind === "bridge"), target = layout.nodes.find(node => node.id === bridge.to);
  assert.equal(ends(bridge.path).end[0], target.x + target.width, "the bridge enters from the right");
  assertOwnLanes(layout.edges);
});

/** Path length of an orthogonal path. */
const pathLength = path => segments(path).reduce((sum, seg) => sum + Math.abs(seg.x2 - seg.x1) + Math.abs(seg.y2 - seg.y1), 0);
/** Signs of the vertical runs, in order: [1, -1] climbs once then drops. */
const climbs = path => segments(path).filter(seg => seg.x1 === seg.x2 && seg.y1 !== seg.y2).map(seg => Math.sign(seg.y2 - seg.y1));
/** No two straight pieces of bridges (or a bridge and a coordination line) lie on one line with overlapping spans, a piece
 * never doubles back over the previous one, and no bridge passes through a card other than its own two ends. */
function assertClean(layout) {
  const lines = layout.edges.filter(edge => ["bridge", "coordination"].includes(edge.kind));
  const pieces = lines.flatMap(edge => segments(edge.path).map((seg, index) => ({ ...seg, index, edge })));
  const span = (a, b) => [Math.min(a, b), Math.max(a, b)];
  for (const p of pieces) for (const q of pieces) {
    if (p === q || p.edge.kind === "coordination" && q.edge.kind === "coordination") continue;
    if (p.edge === q.edge && Math.abs(p.index - q.index) === 1) continue;
    const vertical = p.x1 === p.x2 && q.x1 === q.x2, horizontal = p.y1 === p.y2 && q.y1 === q.y2;
    if (!vertical && !horizontal) continue;
    if (vertical ? Math.abs(p.x1 - q.x1) > 0.5 : Math.abs(p.y1 - q.y1) > 0.5) continue;
    const [a1, a2] = vertical ? span(p.y1, p.y2) : span(p.x1, p.x2), [b1, b2] = vertical ? span(q.y1, q.y2) : span(q.x1, q.x2);
    if (a1 < b2 - 1 && b1 < a2 - 1) assert.fail(`${p.edge.id} and ${q.edge.id} share a piece at ${vertical ? "x" : "y"}=${vertical ? p.x1 : p.y1}`);
  }
  for (const edge of lines.filter(edge => edge.kind === "bridge")) {
    const parts = segments(edge.path);
    for (let i = 1; i < parts.length; i++) {
      const [p, q] = [parts[i - 1], parts[i]];
      assert.ok(!(p.x1 === p.x2 && q.x1 === q.x2 && Math.sign(p.y2 - p.y1) === -Math.sign(q.y2 - q.y1)) &&
        !(p.y1 === p.y2 && q.y1 === q.y2 && Math.sign(p.x2 - p.x1) === -Math.sign(q.x2 - q.x1)), edge.id + " doubles back");
    }
    for (const node of layout.nodes) {
      if (node.id === edge.from || node.id === edge.to) continue;
      for (const seg of parts) {
        const [x1, x2] = span(seg.x1, seg.x2), [y1, y2] = span(seg.y1, seg.y2);
        assert.ok(!(x1 < node.x + node.width - 0.5 && x2 > node.x + 0.5 && y1 < node.y + node.height - 0.5 && y2 > node.y + 0.5),
          `${edge.id} passes through ${node.id}`);
      }
    }
  }
}
/** All `count` groups in space s0. A tall aspect stacks them in one sub-column; a wide one gives each its own. */
function oneSpace(count, size, links) {
  const s = fixture(count, size);
  for (const session of s.sessions()) session.space = "s0";
  for (const [from, to] of links) s.ties[from].external.targets.push(s.ties[to].id);
  return roomsData(s, 1001);
}

test("groups in one sub-column are joined beside it, without climbing to the rail", () => {
  for (const [from, to] of [[0, 2], [2, 0]]) {
    const layout = orgLayout(oneSpace(3, 2, [[from, to]]), () => false, 0.01);
    assert.equal(new Set(layout.nodes.filter(node => node.kind === "group").map(node => node.x)).size, 1, "one sub-column");
    const edge = layout.edges.find(item => item.kind === "bridge"), box = id => layout.nodes.find(node => node.id === id);
    const { start, end } = ends(edge.path);
    assert.ok(touches(start, box(edge.from)) && touches(end, box(edge.to)));
    assert.deepEqual(climbs(edge.path), [Math.sign(end[1] - start[1])], `g${from}→g${to} runs straight ${from < to ? "down" : "up"}: ${edge.path}`);
    // Out to a lane beside the column (at most 4 lanes away) and back in: no detour over the top of the chart.
    assert.ok(pathLength(edge.path) <= Math.abs(end[1] - start[1]) + 2 * 4 * 7 + 1, `g${from}→g${to} is ${pathLength(edge.path)} long`);
    assertClean(layout);
  }
});

test("neighbouring sub-columns of one space are joined through the gap between them", () => {
  for (const [from, to] of [[0, 1], [1, 0]]) {
    const layout = orgLayout(oneSpace(2, 3, [[from, to]]), () => true, 100);
    assert.equal(layout.columns.length, 1);
    const edge = layout.edges.find(item => item.kind === "bridge"), box = id => layout.nodes.find(node => node.id === id);
    const { start, end } = ends(edge.path);
    assert.equal(box(edge.to).kind, "member", "the line reaches the liaison");
    assert.ok(climbs(edge.path).length <= 1, `one vertical run: ${edge.path}`);
    assert.ok(pathLength(edge.path) <= Math.abs(end[0] - start[0]) + Math.abs(end[1] - start[1]) + 1, `the shortest staircase: ${edge.path}`);
    assert.ok(Math.min(...segments(edge.path).map(seg => Math.min(seg.y1, seg.y2))) >= layout.columns[0].y, "stays inside the space");
    assertClean(layout);
  }
});

test("groups in different spaces meet over a rail: one climb, one drop, no doubled line", () => {
  const s = fixture(3, 2), [a, , c] = s.ties;
  a.external.targets = [c.id];
  const layout = orgLayout(roomsData(s, 1001), () => false);
  const edge = layout.edges.find(item => item.kind === "bridge");
  assert.deepEqual(climbs(edge.path), [-1, 1], edge.path);
  const { start, end } = ends(edge.path), top = Math.min(...segments(edge.path).map(seg => seg.y1));
  assert.ok(top < layout.columns[0].y, "the rail runs above the space frames");
  assert.ok(pathLength(edge.path) <= (start[1] - top) + (end[1] - top) + Math.abs(end[0] - start[0]) + 2 * 4 * 7 + 1, edge.path);
  // The climb and the drop are not two lines side by side, which is what an up-and-back detour looks like.
  const runs = segments(edge.path).filter(seg => seg.x1 === seg.x2);
  assert.ok(Math.abs(runs[0].x1 - runs[1].x1) > 30, "climb and drop sit apart");
  assertClean(layout);
});

test("parallel bridges in one sub-column take their own lanes and ports", () => {
  const layout = orgLayout(oneSpace(4, 2, [[0, 3], [1, 3], [0, 2], [3, 1], [2, 0]]), () => false, 0.01);
  const bridges = layout.edges.filter(edge => edge.kind === "bridge");
  assert.equal(bridges.length, 5);
  for (const edge of bridges) assert.equal(climbs(edge.path).length, 1, `${edge.id} is one straight run: ${edge.path}`);
  assertClean(layout);
  // The busy 50-group chart, with bridges inside and across spaces.
  const model = roomsData(fixture(50, 6), 1001);
  for (const i of [0, 5, 10, 20, 30]) model.links.push({ kind: "bridge", from: "g" + i, to: "g" + (i + 5) }, { kind: "bridge", from: "g" + (i + 1), to: "g" + i });
  assertClean(orgLayout(model, group => group.expanded));
});

test("lead meetings are the coordinator's own room: the chart has no meeting nodes or lines", () => {
  const s = fixture(3, 2);
  s.ties[0].council = { scope: { mode: "groups", ids: ["g1", "g2"] } };
  const layout = orgLayout(roomsData(s, 1001), () => false);
  assert.equal(layout.nodes.filter(node => node.kind === "coordinator").length, 1);
  assert.deepEqual([...new Set(layout.nodes.map(node => node.kind))].sort(), ["coordinator", "group", "user"]);
  assert.deepEqual([...new Set(layout.edges.map(edge => edge.kind))].sort(), ["coordination", "space", "tree"]);
  assertSeparate(layout.nodes);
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
  // Bridges keep their own lanes, even between sub-columns of one space.
  for (const i of [0, 10, 20, 30]) model.links.push({ kind: "bridge", from: "g" + i, to: "g" + (i + 5) });
  const busy = orgLayout(model, byDefault);
  assert.ok(busy.columns.some(column => column.width > 400), "some space wraps into sub-columns");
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

const { activeOrg, projectOrg } = await load("src/overview-org-idle.ts");
test("idle projection preserves active groups and restores original routes", () => {
  const row = (id, fields={}) => ({id,key:id,members:[],state:"none",activity:"online",...fields});
  for (const active of [{state:"open"},{state:"paused"},{blocked:2},{pending:1},{activity:"running"},{coordinator:true}])
    assert.equal(activeOrg(row("a",active)),true);
  for (const idle of [{},{state:"closed",blocked:1},{activity:"offline"}])
    assert.equal(activeOrg(row("i",idle)),false);
  const model={coordinator:row("c",{coordinator:true}),spaces:[
    {id:"s",name:"S",groups:[row("a",{activity:"running"}),row("i")]},
    {id:"t",name:"T",groups:[row("j",{offline:true})]}],
    links:[{kind:"coordination",from:"c",to:"a"},{kind:"bridge",from:"i",to:"a"},{kind:"bridge",from:"j",to:"i"}]};
  const folded=projectOrg(model,false,[]);
  assert.deepEqual(folded.idle.map(s=>[s.summary,s.offline,s.bridges]),[[false,0,1],[true,1,0]]);
  const layout = m => orgLayout(m,()=>false);
  assert.deepEqual(layout(folded.model).nodes.map(n=>n.id),["you","c","a"]);
  assert.deepEqual(layout(folded.model).edges.filter(e=>e.kind==="bridge"),[]);
  assert.equal(layout(projectOrg(model,false,["s"]).model).edges.filter(e=>e.kind==="bridge").length,1);
  assert.deepEqual(layout(projectOrg(model,false,["s","t"]).model),layout(model));
  assert.deepEqual(layout(projectOrg(model,true,[]).model),layout(model));
});
