import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "darwin") throw new Error("Local signing requires macOS.");

const home = homedir();
const identityFile = join(home, ".config", "happiest", "macos-signing-identity");
const identity = readFileSync(identityFile, "utf8").trim();
if (!/^[a-f0-9]{40}$/i.test(identity)) {
  throw new Error(`Expected the certificate fingerprint in ${identityFile}.`);
}
const source = fileURLToPath(new URL("../src-tauri/target/debug/bundle/macos/Happiest.app", import.meta.url));
const builds = join(home, "Library", "Application Support", "Happiest Local Builds");
const version = execFileSync("/usr/libexec/PlistBuddy", ["-c", "Print CFBundleShortVersionString",
  join(source, "Contents", "Info.plist")], { encoding: "utf8" }).trim();
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Unexpected Happiest version.");

const destination = join(builds, version);
mkdirSync(builds, { recursive: true, mode: 0o700 });
const staged = mkdtempSync(join(builds, ".staging-"));
const app = join(staged, "Happiest.app");
try {
  execFileSync("/usr/bin/ditto", [source, app], { stdio: "inherit" });
  execFileSync("/usr/bin/codesign", ["--force", "--timestamp=none", "--sign", identity, app], { stdio: "inherit" });
  execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict",
    "-R", `=identifier "dev.happiest.prototype" and certificate leaf = H"${identity}"`, app], { stdio: "inherit" });
  try {
    renameSync(staged, destination);
  } catch (error) {
    if (!["EEXIST", "ENOTEMPTY"].includes(error.code)) throw error;
    throw new Error(`A local build of ${version} already exists at ${destination}.`);
  }
  console.log(join(destination, "Happiest.app"));
} finally {
  rmSync(staged, { recursive: true, force: true });
}
