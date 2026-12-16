# Happiest git tools: parallel worktrees, change review and staged context files.
# Reads one JSON object on stdin and prints one JSON object. Git always runs with a fixed
# argument list (never through a shell); user values are validated and passed after "--".
# Compatible with Python 3.6.
import base64
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import uuid

NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}")
FILE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}")
EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"
IMAGE_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp"}
MAX_DIFF = 1024 * 1024
MAX_IMAGE = 2 * 1024 * 1024
MAX_FILES = 3000
MAX_INCLUDES = 100
SAFE = ["-c", "core.fsmonitor=false", "-c", "core.quotepath=false"]


class Refusal(Exception):
    pass


def git(args, cwd, timeout=20, binary=False):
    env = dict(os.environ, GIT_TERMINAL_PROMPT="0", GIT_OPTIONAL_LOCKS="0", LC_ALL="C")
    try:
        result = subprocess.run(["git"] + SAFE + args, cwd=cwd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                stderr=subprocess.PIPE, timeout=timeout, env=env)
    except FileNotFoundError:
        raise Refusal("git is not installed on this machine.")
    except subprocess.TimeoutExpired:
        raise Refusal("git did not finish in time.")
    out = result.stdout if binary else result.stdout.decode("utf-8", "replace")
    return result.returncode, out, result.stderr.decode("utf-8", "replace").strip()


def must(args, cwd, timeout=20):
    code, out, err = git(args, cwd, timeout)
    if code != 0:
        raise Refusal(err.splitlines()[-1] if err else "git " + args[0] + " failed.")
    return out


def directory(value):
    if not isinstance(value, str) or "\0" in value or not value.strip():
        raise Refusal("Invalid directory.")
    value = value.strip()
    if value == "~" or value.startswith("~/"):
        value = os.path.expanduser(value)
    if not os.path.isabs(value):
        raise Refusal("Use an absolute directory.")
    if not os.path.isdir(value):
        raise Refusal("The directory does not exist.")
    return os.path.realpath(value)


def relative_path(value):
    """A repository-relative path. Absolute paths, '..' segments and control characters are refused."""
    if not isinstance(value, str) or not value or len(value) > 4096 or value.startswith("/") or "\\" in value:
        raise Refusal("Invalid file path.")
    if any(ord(c) < 32 for c in value):
        raise Refusal("Invalid file path.")
    parts = [part for part in value.split("/") if part not in ("", ".")]
    if not parts or any(part == ".." for part in parts):
        raise Refusal("Invalid file path.")
    return "/".join(parts)


def inside(root, path):
    root = os.path.realpath(root)
    path = os.path.realpath(path)
    return path == root or path.startswith(root.rstrip("/") + "/")


def commit_of(root, ref):
    if not isinstance(ref, str) or not ref or ref.startswith("-") or len(ref) > 256 or any(ord(c) < 33 for c in ref):
        raise Refusal("Invalid start point.")
    code, out, _ = git(["rev-parse", "--verify", "--quiet", "--end-of-options", ref + "^{commit}"], root)
    if code != 0:
        raise Refusal("The start point does not exist: " + ref)
    return out.strip()


def valid_branch(root, branch):
    if not isinstance(branch, str) or not branch or branch.startswith("-") or len(branch) > 200:
        raise Refusal("Invalid branch name.")
    code, _, _ = git(["check-ref-format", "--branch", branch], root)
    if code != 0:
        raise Refusal("Invalid branch name: " + branch)
    return branch


def branch_exists(root, branch):
    return git(["show-ref", "--verify", "--quiet", "refs/heads/" + branch], root)[0] == 0


def repository(cwd):
    code, top, _ = git(["rev-parse", "--show-toplevel"], cwd)
    if code != 0 or not top.strip():
        return None
    top = os.path.realpath(top.strip())
    common = must(["rev-parse", "--git-common-dir"], top).strip()
    common = os.path.realpath(os.path.join(top, common))
    git_dir = os.path.realpath(os.path.join(top, must(["rev-parse", "--git-dir"], top).strip()))
    main_root = os.path.dirname(common) if os.path.basename(common) == ".git" else common
    code, head, _ = git(["rev-parse", "--verify", "--quiet", "HEAD"], top)
    code_branch, branch, _ = git(["symbolic-ref", "--short", "-q", "HEAD"], top)
    return {"root": top, "mainRoot": main_root, "linked": git_dir != common,
            "head": head.strip() if code == 0 else None, "branch": branch.strip() if code_branch == 0 else None}


def refs(root, limit=200):
    out = must(["for-each-ref", "--format=%(refname)", "--sort=-committerdate", "refs/heads", "refs/remotes"], root)
    local, remote = [], []
    for line in out.splitlines():
        if line.startswith("refs/heads/") and len(local) < limit:
            local.append(line[len("refs/heads/"):])
        elif line.startswith("refs/remotes/") and not line.endswith("/HEAD") and len(remote) < limit:
            remote.append(line[len("refs/remotes/"):])
    return local, remote


def plan_location(main_root, name, taken):
    """Return (name, path) for a new worktree next to the repository: <parent>/<repo>.worktrees/<name>.
    `taken(candidate_name, candidate_path)` reports a collision; collisions get a numeric suffix."""
    parent = os.path.join(os.path.dirname(main_root.rstrip("/")), os.path.basename(main_root.rstrip("/")) + ".worktrees")
    for index in range(1, 1000):
        candidate = name if index == 1 else "{}-{}".format(name, index)
        path = os.path.join(parent, candidate)
        if not taken(candidate, path):
            return candidate, path
    raise Refusal("Too many worktrees with this name.")


def parse_include(text):
    """Parse .worktreeinclude: one literal repository-relative path per line. Returns (paths, skipped)."""
    paths, skipped = [], []
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("!") or any(c in line for c in "*?["):
            skipped.append({"path": line, "reason": "pattern"})
            continue
        if line.startswith("/") or line.startswith("~") or "\\" in line:
            skipped.append({"path": line, "reason": "absolute"})
            continue
        try:
            path = relative_path(line.rstrip("/"))
        except Refusal:
            skipped.append({"path": line, "reason": "outside"})
            continue
        if path == ".git" or path.startswith(".git/"):
            skipped.append({"path": line, "reason": "outside"})
            continue
        if path not in paths:
            paths.append(path)
    if len(paths) > MAX_INCLUDES:
        skipped.extend({"path": path, "reason": "limit"} for path in paths[MAX_INCLUDES:])
        paths = paths[:MAX_INCLUDES]
    return paths, skipped


def copy_includes(source_root, destination):
    include = os.path.join(source_root, ".worktreeinclude")
    if not os.path.isfile(include):
        return [], []
    with open(include, encoding="utf-8", errors="replace") as stream:
        paths, skipped = parse_include(stream.read(65536))
    copied = []
    for path in paths:
        source = os.path.join(source_root, path)
        target = os.path.join(destination, path)
        if not os.path.lexists(source):
            skipped.append({"path": path, "reason": "missing"})
            continue
        if not inside(source_root, os.path.dirname(source)) or (not os.path.islink(source) and not inside(source_root, source)):
            skipped.append({"path": path, "reason": "outside"})
            continue
        if git(["check-ignore", "-q", "--", path], source_root)[0] != 0:
            skipped.append({"path": path, "reason": "tracked"})
            continue
        if os.path.lexists(target):
            skipped.append({"path": path, "reason": "exists"})
            continue
        os.makedirs(os.path.dirname(target), exist_ok=True)
        if os.path.islink(source):
            os.symlink(os.readlink(source), target)
        elif os.path.isdir(source):
            shutil.copytree(source, target, symlinks=True)
        else:
            shutil.copy2(source, target)
        copied.append(path)
    return copied, skipped


def worktrees(main_root):
    entries, current = [], {}
    for line in must(["worktree", "list", "--porcelain"], main_root).splitlines() + [""]:
        if not line:
            if current:
                entries.append(current)
            current = {}
        elif line.startswith("worktree "):
            current["path"] = os.path.realpath(line[len("worktree "):])
        elif line.startswith("branch refs/heads/"):
            current["branch"] = line[len("branch refs/heads/"):]
    return entries


def registered(path):
    """Resolve a linked worktree created from this repository; the main checkout is never accepted."""
    path = directory(path)
    info = repository(path)
    if not info or not info["linked"] or info["root"] != path:
        raise Refusal("This directory is not a linked git worktree.")
    for index, entry in enumerate(worktrees(info["mainRoot"])):
        if entry.get("path") == path:
            if index == 0:
                raise Refusal("The main checkout cannot be removed.")
            return info, entry
    raise Refusal("This directory is not a registered worktree.")


def comparison_base(root, start_ref, start_commit):
    for ref in (start_ref, start_commit):
        if isinstance(ref, str) and ref and not ref.startswith("-"):
            code, out, _ = git(["rev-parse", "--verify", "--quiet", "--end-of-options", ref + "^{commit}"], root)
            if code == 0:
                return ref, out.strip()
    return None, None


def changes(root, limit=50):
    out = must(["status", "--porcelain", "-z", "--untracked-files=normal"], root)
    items, entries, skip = [], out.split("\0"), False
    for entry in entries:
        if skip:
            skip = False
            continue
        if len(entry) < 4:
            continue
        items.append(entry[3:])
        skip = entry[0] in "RC"
    return items[:limit], len(items)


def op_inspect(payload):
    cwd = directory(payload.get("cwd"))
    info = repository(cwd)
    if not info:
        return {"repo": False}
    local, remote = refs(info["root"])
    return dict(info, repo=True, branches=local, remotes=remote)


def op_create(payload):
    cwd = directory(payload.get("cwd"))
    info = repository(cwd)
    if not info:
        raise Refusal("The project directory is not a git repository.")
    name = payload.get("name")
    if not isinstance(name, str) or not NAME.fullmatch(name) or name.endswith(".lock") or ".." in name:
        raise Refusal("Use letters, digits, dots, dashes or underscores for the worktree name.")
    start = payload.get("start") or "HEAD"
    start_commit = commit_of(info["root"], start)
    custom = payload.get("branch")
    if custom:
        valid_branch(info["root"], custom)
        if branch_exists(info["root"], custom):
            raise Refusal("The branch already exists: " + custom)
    main_root = info["mainRoot"]

    def taken(candidate, path):
        if os.path.lexists(path):
            return True
        return not custom and branch_exists(info["root"], "happiest/" + candidate)

    name, path = plan_location(main_root, name, taken)
    branch = custom or valid_branch(info["root"], "happiest/" + name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    must(["worktree", "add", "-b", branch, "--", path, start_commit], main_root, timeout=120)
    copied, skipped = copy_includes(info["root"], path)
    return {"repo": main_root, "path": os.path.realpath(path), "branch": branch, "startRef": start,
            "startCommit": start_commit, "copied": copied, "skipped": skipped}


def op_check(payload):
    try:
        info, entry = registered(payload.get("path"))
    except Refusal as error:
        return {"exists": False, "reason": str(error)}
    root = info["root"]
    items, count = changes(root)
    branch = entry.get("branch")
    ref, base = comparison_base(root, payload.get("startRef"), payload.get("startCommit"))
    unmerged, total = [], 0
    if branch and base:
        total = int(must(["rev-list", "--count", base + "..refs/heads/" + branch], root).strip() or 0)
        log = must(["log", "-n", "20", "--format=%h%x00%s", base + "..refs/heads/" + branch], root)
        unmerged = [dict(zip(("commit", "subject"), line.split("\0", 1))) for line in log.splitlines() if "\0" in line]
    return {"exists": True, "branch": branch, "changes": items, "changeCount": count,
            "unmerged": unmerged, "unmergedCount": total, "base": ref}


def op_remove(payload):
    info, entry = registered(payload.get("path"))
    branch = entry.get("branch")
    if payload.get("deleteBranch") and payload.get("branch") != branch:
        raise Refusal("The worktree is on a different branch now.")
    code, _, err = git(["worktree", "remove", "--", info["root"]], info["mainRoot"], timeout=120)
    if code != 0:
        raise Refusal(err.splitlines()[-1] if err else "git worktree remove failed.")
    deleted = False
    if payload.get("deleteBranch") and branch:
        code, _, err = git(["branch", "-D", branch], info["mainRoot"])
        if code != 0:
            return {"removed": True, "branchDeleted": False, "detail": err}
        deleted = True
    return {"removed": True, "branchDeleted": deleted}


def op_status(payload):
    cwd = directory(payload.get("path"))
    info = repository(cwd)
    if not info:
        return {"repo": False}
    _, count = changes(info["root"], 0)
    ref, base = comparison_base(info["root"], payload.get("startRef"), payload.get("startCommit"))
    ahead = behind = None
    if base and info["head"]:
        left_right = must(["rev-list", "--left-right", "--count", base + "...HEAD"], info["root"]).split()
        behind, ahead = int(left_right[0]), int(left_right[1])
    return {"repo": True, "branch": info["branch"], "head": info["head"], "dirty": count, "ahead": ahead,
            "behind": behind, "base": ref}


def parse_numstat(data):
    """Parse `git diff --numstat -z` output into {path, oldPath, added, removed, binary}."""
    files, fields, index = [], data.split("\0"), 0
    while index < len(fields):
        head = fields[index]
        index += 1
        if not head:
            continue
        parts = head.split("\t", 2)
        if len(parts) != 3:
            continue
        added, removed, path = parts
        old = None
        if path == "":
            if index + 1 >= len(fields):
                break
            old, path = fields[index], fields[index + 1]
            index += 2
        binary = added == "-" and removed == "-"
        files.append({"path": path, "oldPath": old, "added": 0 if binary else int(added),
                      "removed": 0 if binary else int(removed), "binary": binary})
    return files


def parse_name_status(data):
    statuses, fields, index = {}, data.split("\0"), 0
    while index < len(fields):
        code = fields[index]
        index += 1
        if not code:
            continue
        if code[0] in "RC":
            statuses[fields[index + 1]] = code[0]
            index += 2
        else:
            statuses[fields[index]] = code[0]
            index += 1
    return statuses


def resolve_base(root, base):
    if base:
        return commit_of(root, base)
    code, out, _ = git(["rev-parse", "--verify", "--quiet", "HEAD"], root)
    return out.strip() if code == 0 else EMPTY_TREE


def untracked_stats(root, path):
    full = os.path.join(root, path)
    try:
        info = os.lstat(full)
        if not stat.S_ISREG(info.st_mode):
            return 0, True
        if info.st_size > MAX_DIFF:
            return 0, True
        with open(full, "rb") as stream:
            data = stream.read()
    except OSError:
        return 0, True
    if b"\0" in data[:8000]:
        return 0, True
    return data.count(b"\n") + (0 if data.endswith(b"\n") or not data else 1), False


def op_review_summary(payload):
    info = repository(directory(payload.get("cwd")))
    if not info:
        return {"repo": False}
    root = info["root"]
    base = resolve_base(root, payload.get("base"))
    files = parse_numstat(must(["diff", "--numstat", "-z", "-M", "--no-ext-diff", "--no-textconv", base, "--"], root, 60))
    statuses = parse_name_status(must(["diff", "--name-status", "-z", "-M", "--no-ext-diff", base, "--"], root, 60))
    for item in files:
        item["status"] = statuses.get(item["path"], "M")
        item["untracked"] = False
    out = must(["ls-files", "--others", "--exclude-standard", "-z"], root, 60)
    known = set(item["path"] for item in files)
    for path in [p for p in out.split("\0") if p and p not in known][:MAX_FILES]:
        added, binary = untracked_stats(root, path)
        files.append({"path": path, "oldPath": None, "added": added, "removed": 0, "binary": binary,
                      "status": "A", "untracked": True})
    for item in files:
        item["image"] = os.path.splitext(item["path"])[1].lower() in IMAGE_TYPES
    files.sort(key=lambda item: item["path"])
    local, remote = refs(root, 100)
    return {"repo": True, "root": root, "base": base, "head": info["head"], "branch": info["branch"],
            "files": files[:MAX_FILES], "truncated": len(files) > MAX_FILES, "branches": local, "remotes": remote}


def read_limited(path, limit):
    try:
        if os.path.getsize(path) > limit:
            return None
        with open(path, "rb") as stream:
            return stream.read()
    except OSError:
        return None


def op_review_file(payload):
    info = repository(directory(payload.get("cwd")))
    if not info:
        raise Refusal("The project directory is not a git repository.")
    root = info["root"]
    path = relative_path(payload.get("path"))
    old = relative_path(payload["oldPath"]) if payload.get("oldPath") else path
    if not inside(root, os.path.join(root, os.path.dirname(path) or ".")):
        raise Refusal("Invalid file path.")
    base = resolve_base(root, payload.get("base"))
    context = payload.get("context", 3)
    context = context if isinstance(context, int) and 0 <= context <= 100000 else 3
    if payload.get("untracked"):
        code, out, err = git(["diff", "--no-index", "--no-color", "--no-ext-diff", "-U{}".format(context), "--",
                              "/dev/null", path], root, 60, binary=True)
    else:
        code, out, err = git(["diff", "--no-color", "--no-ext-diff", "--no-textconv", "-M", "-U{}".format(context), base,
                              "--", old, path] if old != path else
                             ["diff", "--no-color", "--no-ext-diff", "--no-textconv", "-U{}".format(context), base, "--", path],
                             root, 60, binary=True)
    if code not in (0, 1):
        raise Refusal(err.splitlines()[-1] if err else "git diff failed.")
    result = {"path": path, "truncated": len(out) > MAX_DIFF,
              "diff": out[:MAX_DIFF].decode("utf-8", "replace")}
    kind = IMAGE_TYPES.get(os.path.splitext(path)[1].lower())
    if kind:
        before = None
        if not payload.get("untracked") and base != EMPTY_TREE:
            code, data, _ = git(["show", base + ":" + old], root, 30, binary=True)
            before = data if code == 0 and len(data) <= MAX_IMAGE else None
        after = read_limited(os.path.join(root, path), MAX_IMAGE)
        result["image"] = {"type": kind,
                           "before": base64.b64encode(before).decode() if before else None,
                           "after": base64.b64encode(after).decode() if after else None}
    return result


def op_stage(payload):
    """Write review or design context for an agent under ~/.local/share/happiest/{reviews,design}."""
    kind = payload.get("kind")
    identity = str(uuid.UUID(str(payload.get("id"))))
    files = payload.get("files")
    if kind not in ("review", "design") or not isinstance(files, dict) or not 0 < len(files) <= 40:
        raise Refusal("Invalid staged context.")
    data = os.environ.get("XDG_DATA_HOME") or ""
    data = data if os.path.isabs(data) else os.path.expanduser("~/.local/share")
    base = os.path.join(data, "happiest", "reviews" if kind == "review" else "design")
    folder = base if kind == "review" else os.path.join(base, identity)
    os.makedirs(folder, mode=0o700, exist_ok=True)
    written, total = {}, 0
    for name, content in sorted(files.items()):
        if not isinstance(name, str) or not FILE_NAME.fullmatch(name) or not isinstance(content, dict):
            raise Refusal("Invalid staged file name.")
        if kind == "review" and name != identity + ".md":
            raise Refusal("Invalid review file name.")
        if "text" in content and isinstance(content["text"], str):
            body = content["text"].encode("utf-8")
        elif isinstance(content.get("base64"), str):
            body = base64.b64decode(content["base64"], validate=True)
        else:
            raise Refusal("Invalid staged file.")
        total += len(body)
        if total > 16 * 1024 * 1024:
            raise Refusal("The staged context is too large.")
        target = os.path.join(folder, name)
        handle, temp = tempfile.mkstemp(dir=folder)
        with os.fdopen(handle, "wb") as stream:
            stream.write(body)
        os.replace(temp, target)
        written[name] = target
    return {"folder": folder, "files": written}


OPERATIONS = {"inspect": op_inspect, "create": op_create, "check": op_check, "remove": op_remove, "status": op_status,
              "review_summary": op_review_summary, "review_file": op_review_file, "stage": op_stage}


def main(argv):
    os.umask(0o077)
    if len(argv) != 2 or argv[1] not in OPERATIONS:
        print(json.dumps({"error": "Invalid git tools operation."}))
        return 2
    try:
        payload = json.loads(sys.stdin.read(32 * 1024 * 1024) or "{}")
        if not isinstance(payload, dict):
            raise Refusal("Invalid request.")
        print(json.dumps({"ok": OPERATIONS[argv[1]](payload)}, ensure_ascii=False))
    except Refusal as error:
        print(json.dumps({"error": str(error)}, ensure_ascii=False))
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(json.dumps({"error": "git tools failed: " + type(error).__name__ + ": " + str(error)[:300]}, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
