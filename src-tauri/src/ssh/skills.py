"""One-shot Skills file operations. No skill content is executed."""
import base64
import contextlib
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import stat
import sys
import tempfile
import time
import zipfile

LIMIT = 20 * 1024 * 1024
FILES = 2048
MARKER = ".happiest-skill.json"
AGENTS = {
    "claude": ".claude/skills",
    "codex": ".agents/skills",
    "antigravity": ".gemini/config/skills",
}
BINARIES = {"claude": "claude", "codex": "codex", "antigravity": "agy"}
NAME = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*\Z")
PRIVATE_NAME = re.compile(r"(^\.env(?:\.|$)|^id_|^\.git$|^\.ssh$|credentials?|secrets?|(?:^|[-_.])tokens?(?:[._-]|$)|auth\.json|\.(?:pem|key|p12|pfx|kdbx)$)", re.I)
PRIVATE_DATA = re.compile(rb"-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:sk-(?:proj-|ant-)?|gh[pousr]_)[A-Za-z0-9_\-]{24,}|(?:AKIA|ASIA)[A-Z0-9]{16}")


def name(value):
    if not isinstance(value, str) or len(value) > 64 or not NAME.fullmatch(value):
        raise ValueError("Skill 名称须为 1–64 个小写字母、数字或单连字符。")
    return value


def path_in_archive(value):
    parts = value.split("/")
    if (len(value.encode()) > 1024 or len(parts) > 24 or any(p in ("", ".", "..") for p in parts)
            or "\\" in value or any(ord(ch) < 32 or ord(ch) == 127 for ch in value)):
        raise ValueError("Skill 文件路径无效。")
    return parts


def excluded(parts):
    return any(part == MARKER or PRIVATE_NAME.search(part) for part in parts)


def under_home(relative, create=False):
    current = Path.home().resolve()
    for component in relative.split("/"):
        current /= component
        if current.is_symlink():
            raise ValueError(f"Skill 目录包含符号链接：{current}")
        if create:
            current.mkdir(exist_ok=True, mode=0o700)
    return current


def location(agent, create=False):
    relative = ".local/share/happiest/skills" if agent == "library" else AGENTS[agent]
    return under_home(relative, create)


def frontmatter(data):
    text = data.decode("utf-8-sig")
    match = re.match(r"---\r?\n(.*?)\r?\n---(?:\r?\n|$)", text, re.S)
    return match[1].replace("\r\n", "\n") if match else ""


def summary(header):
    result = re.search(r"^description[ \t]*:[ \t]*(.*)$", header, re.M)
    if not result:
        return ""
    value = result[1].strip()
    if value.startswith((">", "|")):
        rest = header[result.end():].splitlines()
        lines = []
        for line in rest:
            if line and not line[0].isspace():
                break
            lines.append(line.strip())
        value = " ".join(line for line in lines if line)
    return " ".join(value.strip("'\"").split())[:240]


def skill_version(header):
    value_pattern = r"""[ \t]*(?:"([^"\r\n]*)"|'([^'\r\n]*)'|([^\s#]+))[ \t]*(?:#.*)?$"""
    top = re.search(r"^version[ \t]*:" + value_pattern, header, re.M)
    if not top:
        block = re.search(r"^metadata[ \t]*:[ \t]*(?:#[^\n]*)?\r?\n((?:[ \t]+[^\n]*(?:\n|$))*)", header, re.M)
        if block:
            levels = [len(line) - len(line.lstrip(" ")) for line in block[1].splitlines() if line.strip() and not line.lstrip().startswith("#")]
            if levels:
                top = re.search(r"^" + " " * min(levels) + r"version[ \t]*:" + value_pattern, block[1], re.M)
    if top:
        value = next(value for value in top.groups() if value is not None)
        if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.+_-]{0,63}", value):
            return value
    return None


def manifest_metadata(data):
    header = frontmatter(data)
    return {"description": summary(header), "version": skill_version(header)}


def canonical_files(folder, skip_private=True):
    if folder.is_symlink() or not folder.is_dir():
        raise ValueError("Skill 必须是普通目录。")
    files, total, skipped = [], 0, 0
    for directory, dirs, names, dir_fd in os.fwalk(folder, follow_symlinks=False):
        at = Path(directory)
        for item in [*dirs, *names]:
            entry = at / item
            relative = entry.relative_to(folder).as_posix()
            parts = path_in_archive(relative)
            if item == MARKER and at == folder:
                continue
            if skip_private and excluded(parts):
                skipped += 1
                if item in dirs:
                    dirs.remove(item)
                continue
            attrs = os.stat(item, dir_fd=dir_fd, follow_symlinks=False)
            mode = attrs.st_mode
            if stat.S_ISLNK(mode) or not (stat.S_ISDIR(mode) or stat.S_ISREG(mode)):
                raise ValueError(f"Skill 含有符号链接或特殊文件：{relative}")
            if stat.S_ISDIR(mode):
                continue
            if len(files) >= FILES or attrs.st_size + total > LIMIT:
                raise ValueError("Skill 超过 20 MiB 或 2048 个文件。")
            with os.fdopen(os.open(item, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=dir_fd), "rb") as file:
                if not stat.S_ISREG(os.fstat(file.fileno()).st_mode):
                    raise ValueError(f"Skill 含有特殊文件：{relative}")
                data = file.read(LIMIT - total + 1)
            if len(data) + total > LIMIT:
                raise ValueError("Skill 超过 20 MiB。")
            if skip_private and PRIVATE_DATA.search(data):
                skipped += 1
                continue
            files.append((relative, bool(mode & 0o111), data))
            total += len(data)
    return checked(files), skipped


def checked(files):
    files.sort()
    if not any(path == "SKILL.md" for path, _, _ in files):
        raise ValueError("Skill 缺少可读取的 SKILL.md。")
    return files


def metadata(files):
    digest = hashlib.sha256()
    for path, executable, data in files:
        digest.update(path.encode() + b"\0" + bytes([executable]))
        digest.update(len(data).to_bytes(8, "big"))
        digest.update(data)
    return {"hash": digest.hexdigest(), **manifest_metadata(next(data for path, _, data in files if path == "SKILL.md")),
            "files": [path for path, _, _ in files]}


def owner_at(folder):
    if not folder.is_dir() or folder.is_symlink():
        return {}
    marker = folder / MARKER
    try:
        if marker.is_symlink() or not marker.is_file() or marker.stat().st_size > 4096:
            return {}
        result = json.loads(marker.read_bytes())
        return result if isinstance(result, dict) else {}
    except (OSError, ValueError):
        return {}


def check_state(folder, owner, source_hash):
    if not folder.exists() and not folder.is_symlink():
        return "missing", None
    marker = owner_at(folder)
    if marker.get("source") != owner:
        return "conflict", None
    try:
        current = metadata(canonical_files(folder, skip_private=False)[0])["hash"]
    except (OSError, ValueError):
        return "modified", None
    if current != marker.get("hash"):
        return "modified", current
    installed = marker.get("libraryHash", marker.get("hash"))
    return ("synced" if installed == source_hash else "pending"), current


def scan(payload):
    library = payload.get("library", False)
    rows, supported = [], {}
    for agent in (["library"] if library else AGENTS):
        supported[agent] = library or shutil.which(BINARIES[agent]) is not None
        try:
            folder = location(agent)
        except ValueError:
            supported[agent] = False
            continue
        if not folder.is_dir():
            continue
        for entry in sorted(folder.iterdir()):
            if not NAME.fullmatch(entry.name) or len(entry.name) > 64:
                continue
            manifest = entry / "SKILL.md"
            if not entry.is_symlink() and not manifest.is_file() and not owner_at(entry):
                continue
            row = {"agent": agent, "name": entry.name, "description": "", "files": []}
            try:
                if library:
                    files, skipped = canonical_files(entry)
                    row.update(metadata(files), skipped=skipped)
                else:
                    state, current = check_state(entry, payload["owner"], payload["hashes"].get(entry.name))
                    row.update(state=state, hash=current)
                    if not entry.is_symlink() and not manifest.is_symlink() and manifest.is_file():
                        with manifest.open("rb") as file:
                            row.update(manifest_metadata(file.read(256 * 1024)))
            except (OSError, ValueError) as error:
                row["error"] = str(error)
            rows.append(row)
            if len(rows) >= 2000:
                raise ValueError("Skill 数量超过 2000，请整理目录后重试。")
    return {"rows": rows, "supported": supported}


def pack(files):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as archive:
        for path, executable, data in files:
            info = zipfile.ZipInfo(path)
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | (0o700 if executable else 0o600)) << 16
            archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED)
    return base64.b64encode(stream.getvalue()).decode("ascii")


def unpack(payload):
    blob = base64.b64decode(payload, validate=True)
    if len(blob) > LIMIT + 4 * 1024 * 1024:
        raise ValueError("Skill 压缩包超过上限。")
    files, seen = [], set()
    with zipfile.ZipFile(io.BytesIO(blob)) as archive:
        entries = archive.infolist()
        if len(entries) > FILES or sum(item.file_size for item in entries) > LIMIT:
            raise ValueError("Skill 超过 20 MiB 或 2048 个文件。")
        for item in entries:
            parts = path_in_archive(item.filename)
            mode = item.external_attr >> 16
            if not stat.S_ISREG(mode) or item.filename in seen or excluded(parts):
                raise ValueError("Skill 压缩包含无效文件。")
            seen.add(item.filename)
            data = archive.read(item)
            if PRIVATE_DATA.search(data):
                raise ValueError("Skill 压缩包含疑似凭据。")
            files.append((item.filename, bool(mode & 0o111), data))
    return checked(files)


def replace(folder, files, marker=None):
    # Both names are on the destination filesystem. Preserve the backup if rollback itself fails.
    with tempfile.TemporaryDirectory(prefix=".happiest-stage-", dir=folder.parent) as temp:
        staged = Path(temp)
        for path, executable, data in files:
            target = staged.joinpath(*path_in_archive(path))
            target.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            target.write_bytes(data)
            target.chmod(0o700 if executable else 0o600)
        if marker:
            (staged / MARKER).write_text(json.dumps(marker), encoding="utf-8")
        backup = None
        if folder.exists():
            backup = Path(tempfile.mkdtemp(prefix=".happiest-backup-", dir=folder.parent)) / "old"
            folder.rename(backup)
        try:
            staged.rename(folder)
        except OSError:
            if backup:
                backup.rename(folder)
                backup.parent.rmdir()
            raise
        if backup:
            shutil.rmtree(backup.parent)


@contextlib.contextmanager
def locked():
    path = under_home(".local/share/happiest", True) / ".skills-sync.lock"
    with os.fdopen(os.open(path, os.O_NOFOLLOW | os.O_CREAT | os.O_RDWR, 0o600), "r+") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def run(payload):
    action = payload["action"]
    if action == "scan":
        return scan(payload)
    agent = payload["agent"]
    folder = location(agent, action == "write") / name(payload["name"])
    if action == "read":
        if payload.get("managed") and owner_at(folder).get("source") != payload["owner"]:
            raise ValueError("该 Skill 并非由这份库安装。")
        if payload.get("expected") and check_state(folder, payload["owner"], None)[1] != payload["expected"]:
            raise ValueError("目标 Skill 已变更，请刷新后再确认。")
        if agent != "library" and folder.is_symlink() and not payload.get("managed"):
            resolved = folder.resolve(strict=True)
            roots = [location(candidate) for candidate in AGENTS]
            if not any(resolved.parent == root for root in roots):
                raise ValueError("Skill 符号链接指向用户级 Skills 目录之外。")
            folder = resolved
        files, skipped = canonical_files(folder)
        return {**metadata(files), "archive": pack(files), "skipped": skipped}
    with locked():
        state, current = check_state(folder, payload["owner"], payload.get("hash"))
        if action == "remove":
            if state not in ("missing", "conflict"):
                with tempfile.TemporaryDirectory(prefix=".happiest-remove-", dir=folder.parent) as temp:
                    folder.rename(Path(temp) / "old")
            return {}
        if action == "acknowledge":
            if not current or current != payload.get("expected"):
                raise ValueError("目标 Skill 已变更，请刷新后再确认。")
            marker = {"source": payload["owner"], "hash": current, "libraryHash": payload["hash"],
                      "installedAt": int(time.time())}
            with tempfile.NamedTemporaryFile(dir=folder, delete=False) as file:
                file.write(json.dumps(marker).encode())
                path = Path(file.name)
            try:
                path.replace(folder / MARKER)
            finally:
                path.unlink(missing_ok=True)
            return {}
        if action != "write":
            raise ValueError("无效的 Skills 操作。")
        if folder.is_symlink() or (folder.exists() and not folder.is_dir()):
            raise ValueError("Skill 目标不是普通目录。")
        if agent == "library":
            if folder.exists() and not payload.get("overwrite"):
                raise ValueError("库中已存在同名 Skill。")
        elif not shutil.which(BINARIES[agent]) or state == "conflict":
            raise ValueError("目标 Agent 不可用或已存在同名 Skill。")
        elif state == "modified" and (not payload.get("overwrite") or current != payload.get("expected")):
            raise ValueError("目标 Skill 已变更，请刷新后再确认覆盖。")
        if payload.get("automatic") and folder.exists():
            saved, skipped = canonical_files(folder)
            if skipped or metadata(saved)["hash"] != payload.get("expected"):
                raise ValueError("Skill 已变更或包含排除文件，请检查后手动处理。")
        files = unpack(payload["archive"])
        if agent == "library" and payload.get("rename"):
            new_name = name(payload["name"])
            files = [(path, executable,
                      re.sub(rb"(?m)^name[ \t]*:[^\r\n]*", b"name: " + new_name.encode(), data, count=1)
                      if path == "SKILL.md" and data.lstrip(b"\xef\xbb\xbf").startswith(b"---") else data)
                     for path, executable, data in files]
        content = metadata(files)
        marker = None if agent == "library" else {
            "source": payload["owner"], "hash": content["hash"], "installedAt": int(time.time()),
        }
        replace(folder, files, marker)
    return content


if __name__ == "__main__":
    os.umask(0o077)
    try:
        payload = json.loads(sys.stdin.buffer.read(34 * 1024 * 1024))
        print(json.dumps(run(payload), ensure_ascii=False))
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as error:
        sys.exit(str(error))
