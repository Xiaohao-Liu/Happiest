import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: ["src/tied-queue.ts"], platform: "node", bundle: true, packages: "external", format: "cjs", write: false,
});
const bundled = { exports: {} };
new Function("module", "exports", "require", outputFiles[0].text)(bundled, bundled.exports, createRequire(import.meta.url));
const { tiedApprovalQueue, otherTiedQueues } = bundled.exports;

const group = (id) => ({ id, members: [], tags: [], pinned: false });
const onlyMembers = group("members-only");
const withMessages = group("messages");
const messages = { [withMessages.id]: [
  { id: "staged", sender: "a", target: "b", text: "", createdAt: 1, receipt: "r" },
  { id: "late", sender: "a", target: "b", text: "", createdAt: 300 },
] };
const memberRequests = { [onlyMembers.id]: [
  { id: "spawn", kind: "spawn", sender: "a", createdAt: 200, text: "" },
  { id: "retire", kind: "retire", sender: "a", member: "b", createdAt: 100, text: "" },
] };
const queue = (open = null) => {
  const items = tiedApprovalQueue([withMessages, onlyMembers], (item) => messages[item.id] ?? [], (item) => memberRequests[item.id] ?? []);
  return { items, others: otherTiedQueues(items, open) };
};

test("a group with only member requests shows the inbox entry and is where it opens", () => {
  const { items, others } = queue();
  assert.equal(items.length, 4);
  assert.equal(items[0].group.id, "members-only");
  assert.deepEqual(items.map(({ id }) => id), ["retire", "spawn", "late", "staged"]);
  assert.deepEqual(others.map(({ group, count }) => [group.id, count]), [["members-only", 2], ["messages", 1]]);
});

test("other inboxes leave out the open group and staged messages", () => {
  assert.deepEqual(queue("members-only").others.map(({ group, count }) => [group.id, count]), [["messages", 1]]);
  messages[withMessages.id] = messages[withMessages.id].filter(({ id }) => id === "staged");
  assert.deepEqual(queue().others.map(({ group }) => group.id), ["members-only"]);
});

test("uncertain initial tasks stay accessible after new approvals without counting as fresh approvals", () => {
  const items = tiedApprovalQueue([onlyMembers], () => [], () => [
    {kind:"spawn", id:"created", createdAt:1, createdMember:"codex-child", receipt:"reserved"},
    {kind:"spawn", id:"new", createdAt:2},
  ]);
  assert.deepEqual(items.map(item => [item.id, item.staged]), [["new", false], ["created", true]]);
  assert.equal(otherTiedQueues(items, null)[0].count, 1);
});
