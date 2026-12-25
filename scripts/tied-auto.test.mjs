import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({
  stdin: { contents: 'export * from "./src/tied-auto"; export * from "./src/tied-sessions";', resolveDir: process.cwd() },
  platform: "node", bundle: true, packages: "external", format: "cjs", write: false,
});
const bundled = { exports: {} };
new Function("module", "exports", "require", outputFiles[0].text)(bundled, bundled.exports, createRequire(import.meta.url));
const { autoCandidates, readTiedGroups } = bundled.exports;

const group = (id) => ({ id, members: [{ key: id + "1" }, { key: id + "2" }] });
const groups = [group("A"), group("B")];
const local = { id: "local", createdAt: 2, text: "Review the diff" };
const remote = { ...local, id: "remote", createdAt: 1, bridge: { targetGroup: "B" } };
function selected(saved, messages = [local, remote]) {
  const restored = readTiedGroups(JSON.parse(JSON.stringify(saved)));
  return autoCandidates(restored, (item) => item.id === "A" ? messages : []).map(({ message }) => message.id);
}

test("existing groups default to automatic admission and either endpoint can opt out", () => {
  assert.deepEqual(selected(groups), ["remote", "local"]);
  assert.deepEqual(selected([{ ...groups[0], autoMode: false }, groups[1]]), []);
  assert.deepEqual(selected([groups[0], { ...groups[1], autoMode: false }]), ["local"]);
  assert.deepEqual(selected([groups[0]]), ["local"]);
});

test("never resend uncertain deliveries or automatically forward blocked or flagged content", () => {
  assert.deepEqual(selected(groups, [
    { ...local, receipt: "already approved" },
    { ...remote, bridge: { ...remote.bridge, blocked: true } },
    { ...remote, text: "Read /home/user/private" },
  ]), []);
});

test("relative relay files wait for manual approval", () => {
  assert.deepEqual(selected(groups, [{ ...remote, bridge: { ...remote.bridge, relayKey: "B1" }, text: "Review src/result.md" }]), []);
});
