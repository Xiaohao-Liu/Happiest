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
const { liveLeadState, groupActivity } = await load("src/meeting-state.ts");

test("T-13: a lead whose session is mid-turn reads as running even when the coordinator's snapshot says idle", () => {
  assert.equal(liveLeadState("idle", { activity: "running" }), "running");
  assert.equal(liveLeadState("idle", { activity: "background" }), "running");
  assert.equal(liveLeadState("restored", { activity: "running" }), "running");
  assert.equal(liveLeadState("running", { activity: "idle" }), "idle", "a finished turn reads as online again");
  assert.equal(liveLeadState("idle", { activity: "idle" }), "idle");
  assert.equal(liveLeadState("restored", { activity: "idle" }), "restored");
});

test("T-13: recovery, offline and failure states are not overridden by the session list", () => {
  for (const state of ["recovering", "offline", "unrecoverable"]) assert.equal(liveLeadState(state, { activity: "running" }), state);
  assert.equal(liveLeadState("idle", undefined), "idle", "no session in the list keeps the snapshot");
  assert.equal(liveLeadState("idle", { activity: "running", exited: true }), "idle");
  assert.equal(liveLeadState("idle", { activity: "running", offline: true }), "idle");
});

test("T-13: a group is running when any live member works, online only when every live member is idle", () => {
  assert.equal(groupActivity([{ activity: "idle" }, { activity: "running" }]), "running");
  assert.equal(groupActivity([{ activity: "background" }]), "running");
  assert.equal(groupActivity([{ activity: "idle" }, { activity: "waiting" }]), "input");
  assert.equal(groupActivity([{ activity: "idle" }, { activity: "idle" }]), "online");
  assert.equal(groupActivity([{ activity: "running", exited: true }, { activity: "idle" }]), "online", "an exited session does not count as running");
  assert.equal(groupActivity([{ activity: "running", offline: true }, undefined]), "offline");
  assert.equal(groupActivity([]), "offline");
});
