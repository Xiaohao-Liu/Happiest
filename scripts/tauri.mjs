import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { pruneBuildCache } from "./prune-build-cache.mjs";

const args = process.argv.slice(2);
const tauri = fileURLToPath(new URL("../node_modules/@tauri-apps/cli/tauri.js", import.meta.url));
const result = spawnSync(process.execPath, [tauri, ...args], { stdio: "inherit" });
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;

if (result.status === 0 && process.platform === "darwin" && args[0] === "build") {
  pruneBuildCache();
}
