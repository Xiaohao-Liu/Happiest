import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({entryPoints:["src/todos-data.ts"], bundle:true, write:false, format:"esm"});
const { timeRange, todoPosition, validateMatches, todoIndexDigest, actionCacheKey, todoTargets, matchActions,
  todosLocalDate, todosDayOn, todosFortnight } =
  await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));

test("time ranges accept local clock labels, including end of day", () => {
  assert.deepEqual(timeRange("09:05–10:00"), [545, 600]);
  assert.deepEqual(timeRange("23:00-24:00"), [1380, 1440]);
  for (const value of ["上午","09:70-10:00","24:00-24:05","23:00-02:00","12:00-12:00"]) assert.equal(timeRange(value), undefined);
  const items = [{ id: "later", time: "14:00-15:00" }, { id: "now", time:"09:00–11:00" }];
  assert.equal(todoPosition(items, new Set(), 590).current.id, "now");
  assert.equal(todoPosition(items, new Set(), 660).display.id, "later");
  assert.equal(todoPosition(items, new Set(), 660).state, "overdue");
  assert.equal(todoPosition(items, new Set(["now","later"]), 660).state, "complete");
  assert.equal(todoPosition(items, new Set(["now"]), 590).current.id, "now");
});

test("the two-week view starts today, skips no calendar dates, and leaves missing plans empty", () => {
  const start = new Date(2026, 11, 26, 23, 58);
  const tomorrow = {date:"2026-12-27", summary:"Review"};
  const later = {date:"2027-01-08", summary:"Publish"};
  const plan = {version:2, date:"2026-12-26", items:[], plans:[later, tomorrow]};
  assert.equal(todosLocalDate(start, 6), "2027-01-01");
  assert.equal(todosDayOn(plan, "2026-12-26"), plan);
  assert.equal(todosDayOn(plan, "2026-12-27"), tomorrow);
  assert.equal(todosDayOn(plan, "2026-12-25"), undefined);
  const days = todosFortnight(plan, start);
  assert.equal(days.length, 14);
  assert.deepEqual(days[1], {date:"2026-12-27", plan:tomorrow});
  assert.deepEqual(days[2], {date:"2026-12-28", plan:undefined});
  assert.deepEqual(days.at(-1), {date:"2027-01-08", plan:later});
  assert.equal(todosDayOn({version:1, date:"2026-12-25", items:[]}, "2026-12-26"), undefined);
});

test("model results accept known action keys and known target IDs only", () => {
  const actions = new Set(["one"]);
  const targetIds = new Set(["known"]);
  assert.deepEqual(validateMatches('{"one":{"targets":["unknown","known","known"],"reason":"exact"},"other":{"targets":["known"],"reason":"no"}}',actions,targetIds),
    {one:{targets:["known"],reason:"exact"}});
  assert.deepEqual(validateMatches('{"one":{"targets":"known","reason":"wrong"}}',actions,targetIds),{});
  assert.equal(validateMatches("not JSON",actions,targetIds),undefined);
});

function writer(overrides = {}) {
  return { key:'["secret-machine","session-1"]', id:"session-1", nativeId:"native-1", title:"Build", tags:["Release"], online:true, exited:false, ...overrides };
}

test("cache reuses same text and index and invalidates on meaningful changes", () => {
  const cacheKey = (sessions, text="Build it") => actionCacheKey("codex", todoIndexDigest(todoTargets(sessions, [])), text);
  const baseline = cacheKey([writer()]);
  const cache = new Map([[baseline, "result"]]);
  assert.equal(cache.get(cacheKey([writer({ online: false })])), "result");
  assert.equal(cache.get(cacheKey([writer({ exited: true })])), undefined);
  assert.equal(cache.get(cacheKey([writer({ title: "Changed" })])), undefined);
  assert.equal(cache.get(cacheKey([writer(), writer({ key:"new", id:"session-2" })])), undefined);
  assert.equal(cache.get(cacheKey([writer()], "New action")), undefined);
  assert.ok(!JSON.stringify(todoTargets([writer()],[])[0].index).includes("secret-machine"));
});

test("exact session IDs and Tied roles resolve without model input", () => {
  const index = todoTargets([writer()], [{id:"release-group", tags:["Release"], members:[{key:writer().key, role:"Audit"}]}]);
  const items = [{id:"x",actions:[{text:"Read",refs:["native-1","tied:Release/Audit","tied:release-group"]},{text:"Build"},{text:"Unknown",refs:["missing"]}]}];
  const matches = matchActions(items,index);
  assert.deepEqual(matches[0].exact.map(target => Boolean(target.group)), [false,true]);
  assert.equal(matches[1].exact[0].key,writer().key);
  assert.deepEqual(matches[2].uncertain,["missing"]);
});
