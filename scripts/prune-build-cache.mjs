import { spawnSync } from "node:child_process";
import { lstatSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const project = fileURLToPath(new URL("..", import.meta.url));
const profiles = ["debug", "aarch64-linux-android/debug"];

// Hold Cargo's profile locks for the entire cleanup, including against a build
// that starts just after the process check. Also check for stand-alone rustc.
const guard = String.raw`
import contextlib, fcntl, os, stat, subprocess, sys

root, node, module, *profiles = sys.argv[1:]
target = os.path.join(root, "src-tauri", "target")

def cargo_or_rustc_active():
    processes = subprocess.check_output(["ps", "-axo", "pid=,comm="], text=True)
    pids = []
    for line in processes.splitlines():
        fields = line.split(None, 1)
        if len(fields) == 2 and os.path.basename(fields[1]) in ("cargo", "rustc"):
            pids.append(fields[0])
    if not pids:
        return False
    files = subprocess.run(["lsof", "-a", "-p", ",".join(pids), "-Fn"],
                           capture_output=True, text=True)
    if files.returncode not in (0, 1) or files.stderr:
        raise OSError("could not inspect Cargo and rustc")
    for line in files.stdout.splitlines():
        if line.startswith("n"):
            name = line[1:]
            if name == target or name.startswith(target + os.sep):
                return True
    return False

with contextlib.ExitStack() as locks:
    try:
        for suffix in profiles:
            profile = os.path.join(target, suffix)
            if not os.path.isdir(profile):
                continue
            if os.path.realpath(profile) != profile:
                raise OSError("Cargo profile is a symbolic link")
            for name in (".cargo-lock", ".cargo-artifact-lock", ".cargo-build-lock"):
                fd = os.open(os.path.join(profile, name),
                             os.O_RDONLY | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK, 0o666)
                locks.callback(os.close, fd)
                if not stat.S_ISREG(os.fstat(fd).st_mode):
                    raise OSError("Cargo lock is not a regular file")
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if cargo_or_rustc_active():
            print("Skipped build-cache cleanup: Cargo or rustc is using this target.")
            sys.exit(0)
    except BlockingIOError:
        print("Skipped build-cache cleanup: a Cargo profile is locked.")
        sys.exit(0)
    except (OSError, subprocess.SubprocessError) as error:
        print(f"Skipped build-cache cleanup: {error}.")
        sys.exit(0)

    code = "const { pruneLocked } = await import(process.argv[1]); pruneLocked(process.argv[2]);"
    sys.exit(subprocess.call([node, "--input-type=module", "-e", code, module, root]))
`;

export function pruneBuildCache(root = project) {
  const result = spawnSync("python3", [
    "-c", guard, realpathSync(root), process.execPath, import.meta.url, ...profiles,
  ], { stdio: "inherit" });
  if (result.status !== 0) {
    console.warn("Build-cache cleanup did not run to completion.", result.error?.message ?? "");
    return false;
  }
  return true;
}

function candidates(root, directory, pattern) {
  const path = join(root, directory);
  try {
    if (realpathSync(path) !== path) return [];
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  return readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && pattern.test(entry.name))
    .map(({ name }) => {
      const location = join(path, name);
      return { name, location, modified: lstatSync(location).mtimeMs };
    });
}

const newest = (a, b) => b.modified - a.modified || b.name.localeCompare(a.name);
const latestVersion = (a, b) => b.name.localeCompare(a.name, "en", { numeric: true });

export function pruneLocked(root) {
  const expired = [];
  for (const profile of profiles) {
    const base = join("src-tauri", "target", profile);
    for (const [directory, pattern] of [
      ["build/happiest", /^[a-f0-9]{16}$/],
      ["build", /^happiest-[a-f0-9]{16}$/],
      ["incremental", /^happiest-[a-z0-9]+$/],
      ["incremental", /^happiest_lib-[a-z0-9]+$/],
    ]) {
      expired.push(...candidates(root, join(base, directory), pattern).sort(newest).slice(3));
    }
  }
  expired.push(...candidates(root, "dist-mobile/releases", /^\d+\.\d+\.\d+$/).sort(latestVersion).slice(5));

  for (const { location } of expired) {
    rmSync(location, { recursive: true, force: true });
  }
  console.log(`Removed ${expired.length} old build cache or release directories.`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  if (!pruneBuildCache(process.argv[2])) process.exitCode = 1;
}
