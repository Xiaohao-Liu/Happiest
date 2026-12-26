import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({ entryPoints: ["src/tied-bridge-risk.ts"], bundle: true, write: false, format: "esm" });
const { bridgeRiskParts, relayPaths } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));

test("relay lists distinct file references, including quoted paths, without treating URLs as files", () => {
  assert.deepEqual(relayPaths('Read "./实验 图.png", src/app.ts:10 /data/paper.md and src/app.ts or https://example.org/a.ts ../other.md'),
    ["./实验 图.png", "src/app.ts", "/data/paper.md"]);
});

test("cross-group approval highlights paths, machine addresses and credential-like values", () => {
  const text = "Review /Users/user/实验/result.txt at 192.0.2.10 or build.internal. token=example_secret_123";
  const ranges = bridgeRiskParts(text);
  assert.deepEqual(ranges.map(({ start, end }) => text.slice(start, end)),
    ["/Users/user/实验/result.txt", "192.0.2.10", "build.internal", "token=example_secret_123"]);
  assert.deepEqual(bridgeRiskParts("Compare branch feature/notes and run the smoke test."), []);
});

test("bridge status follows a submitted task until that turn finishes", async () => {
  const { outputFiles } = await build({ entryPoints: ["src/agent-completions.ts"], bundle: true, write: false, format: "esm" });
  const { tiedProgress } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));
  const source = "[Tied from Research/Dev · cross-group task · test-id]";
  const delivery = { source, deliveredAt: 1, sender: "Dev", target: "Audit", previousToken: "old" };
  const sample = { id: "recipient", exited: false, activitySource: "cli", activity: "idle", completionToken: "old" };
  assert.equal(tiedProgress(delivery, sample), delivery);
  assert.equal(tiedProgress(delivery, { ...sample, completionToken: "next", instruction: "Unrelated instruction" }), delivery);
  const running = tiedProgress(delivery, { ...sample, activity: "running", instruction: source + "\nReview the report" });
  assert.equal(running.sawBusy, true);
  assert.equal(tiedProgress(running, { ...sample, completionToken: "next", instruction: source + "\nReview the report" }).completed, true);
});
