import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("prune-build-cache.mjs", import.meta.url));
const profiles = ["src-tauri/target/debug", "src-tauri/target/aarch64-linux-android/debug"];
const releases = "dist-mobile/releases";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "happiest-build-prune-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function directory(path, timestamp = 100) {
    const entry = join(root, path);
    mkdirSync(entry, { recursive: true });
    utimesSync(entry, timestamp, timestamp);
  }

  for (const profile of profiles) {
    for (let i = 1; i <= 5; i++) {
      const hash = String(i).padStart(16, "0");
      directory(`${profile}/build/happiest/${hash}/out`, i);
      directory(`${profile}/build/happiest/${hash}`, i);
      directory(`${profile}/build/happiest-${hash}`, i);
      directory(`${profile}/incremental/happiest_lib-${i}`, i);
      directory(`${profile}/incremental/happiest-${i}`, i);
      directory(`${profile}/incremental/serde-${i}`, i);
      directory(`${profile}/incremental/build_script_build-${i}`, i);
      directory(`${profile}/build/serde-${hash}`, i);
    }
  }
  for (const version of ["0.2.8", "0.2.10", "0.2.11", "0.2.12", "0.2.13", "0.2.14"]) {
    directory(`${releases}/${version}`, 1);
  }
  directory(`${releases}/notes`);
  directory("outside/keep");
  symlinkSync(join(root, "outside"), join(root, releases, "0.2.1"));
  function prune() {
    const result = spawnSync(process.execPath, [script, root], { encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  }
  return { root, prune };
}

test("retains the newest Happiest caches and five versions, leaves other files alone", (t) => {
  const { root, prune } = fixture(t);
  assert.match(prune(), /Removed 17/);
  for (const profile of profiles) {
    const entries = (path) => readdirSync(join(root, profile, path)).sort();
    assert.deepEqual(entries("build/happiest"), ["0000000000000003", "0000000000000004", "0000000000000005"]);
    assert.equal(entries("build").filter((name) => name.startsWith("happiest-")).length, 3);
    assert.equal(entries("build").filter((name) => name.startsWith("serde-")).length, 5);
    assert.deepEqual(entries("incremental").filter((name) => name.startsWith("happiest")), [
      "happiest-3", "happiest-4", "happiest-5", "happiest_lib-3", "happiest_lib-4", "happiest_lib-5",
    ]);
    assert.equal(entries("incremental").filter((name) => name.startsWith("serde-")).length, 5);
    assert.equal(entries("incremental").filter((name) => name.startsWith("build_script_build-")).length, 5);
  }
  assert.deepEqual(readdirSync(join(root, releases)).sort(), [
    "0.2.1", "0.2.10", "0.2.11", "0.2.12", "0.2.13", "0.2.14", "notes",
  ]);
  assert.equal(existsSync(join(root, "outside/keep")), true);
});

test("skips the entire cleanup while another process holds either profile's Cargo lock", async (t) => {
  const { root, prune } = fixture(t);
  const lock = join(root, profiles[1], ".cargo-build-lock");
  const processHoldingLock = spawn("python3", ["-c", [
    "import fcntl, sys",
    "with open(sys.argv[1], 'a') as lock:",
    "    fcntl.flock(lock, fcntl.LOCK_EX)",
    "    print('ready', flush=True)",
    "    sys.stdin.read()",
  ].join("\n"), lock], { stdio: ["pipe", "pipe", "inherit"] });
  const exited = once(processHoldingLock, "exit");
  t.after(() => processHoldingLock.stdin.end());
  const [line] = await once(processHoldingLock.stdout, "data");
  assert.equal(line.toString().trim(), "ready");
  assert.match(prune(), /Skipped.*Cargo/);
  assert.equal(existsSync(join(root, profiles[0], "build/happiest/0000000000000001")), true);
  assert.equal(existsSync(join(root, profiles[1], "build/happiest/0000000000000001")), true);
  assert.equal(existsSync(join(root, releases, "0.2.8")), true);
  processHoldingLock.stdin.end();
  await exited;
  assert.match(prune(), /Removed 17/);
});
