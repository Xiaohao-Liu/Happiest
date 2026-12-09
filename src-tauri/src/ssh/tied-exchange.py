# Happiest Tied helper version: 10
import argparse
import concurrent.futures
import fcntl
import glob
from functools import lru_cache
import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
import unicodedata
import uuid

VERSION = 10
BOARD_REVISION = 15
MAX_PAGE_BYTES = 128 * 1024  # Transport page, every pending request remains reachable.


def atomic_text(path, content):
    with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", encoding="utf8", delete=False) as file:
        temp = Path(file.name)
        try:
            file.write(content)
            file.close()
            os.replace(temp, path)
        finally:
            temp.unlink(missing_ok=True)


def atomic_json(path, value):
    atomic_text(path, json.dumps(value, ensure_ascii=False))


def read_json(path):
    with path.open(encoding="utf8") as file:
        return json.loads(file.read(65536))


def valid_text(text):
    return 0 < len(text) <= 2400 and not any(
        unicodedata.category(character) == "Cc" and character not in "\n\t" for character in text)


def delivery(members, sender, text):
    role = " ".join(members[sender].split())
    author = f"{role} {sender}" if role else sender
    return f"[Tied from {author} · 任务，无需回复]\n{text}"


def version(path):
    try:
        with path.open(encoding="utf8") as file:
            match = re.fullmatch(r"# Happiest Tied helper version: (\d+)\n?", file.readline(128))
            return int(match[1]) if match else 1
    except FileNotFoundError:
        return 0


def read_routes(root):
    try:
        return read_json(root / "routes.json")
    except FileNotFoundError:
        return None


def permits(members, routes, sender, target):
    return sender != target and sender in members and target in members and (
        routes is None or any(route["from"] == sender and route["to"] == target for route in routes))


# Remote hosts: agents stay on this machine and reach these servers with its own ssh setup.
# Happiest never stores or forwards passwords or keys; it only resolves, tests and records aliases.
HOST_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{0,39}")
HOST_TARGET = re.compile(r"[A-Za-z0-9_\[][A-Za-z0-9._%+@:\[\],-]{0,254}")
FINGERPRINT = re.compile(r"SHA256:[A-Za-z0-9+/]{43}")
MAX_HOSTS = 16


def host_command(host):
    command = ["ssh"]
    if host.get("port"):
        command += ["-p", str(host["port"])]
    if host.get("jump"):
        command += ["-J", host["jump"]]
    return command + [host["destination"]]


def clean_host(raw):
    if not isinstance(raw, dict):
        raise ValueError("Invalid Tied host.")
    name, destination = raw.get("name"), raw.get("destination")
    port, jump = raw.get("port"), raw.get("jump") or None
    note = " ".join(str(raw.get("note") or "").split())
    if not isinstance(name, str) or not HOST_NAME.fullmatch(name):
        raise ValueError("Invalid Tied host name.")
    if not isinstance(destination, str) or not HOST_TARGET.fullmatch(destination):
        raise ValueError("Invalid Tied host destination.")
    if port is not None and (not isinstance(port, int) or isinstance(port, bool) or not 0 < port < 65536):
        raise ValueError("Invalid Tied host port.")
    if jump is not None and (not isinstance(jump, str) or not HOST_TARGET.fullmatch(jump)):
        raise ValueError("Invalid Tied jump host.")
    if len(note) > 200 or not (valid_text(note) or not note):
        raise ValueError("Invalid Tied host note.")
    return {"name": name, "destination": destination, "port": port, "jump": jump, "note": note}


def read_hosts(root):
    try:
        hosts = read_json(root / "hosts.json")
    except (FileNotFoundError, ValueError):
        return []
    result = []
    for host in hosts if isinstance(hosts, list) else []:
        try:
            result.append({**host, **clean_host(host)})
        except ValueError:
            continue
    return result[:MAX_HOSTS]


def run(args, timeout, data=None):
    try:
        return subprocess.run(args, input=data, capture_output=True, text=True, encoding="utf-8",
                              errors="replace", timeout=timeout, stdin=None if data is not None else subprocess.DEVNULL)
    except (OSError, subprocess.TimeoutExpired):
        return None


def resolve_host(host):
    result = run(host_command(host)[:1] + ["-G"] + host_command(host)[1:], 4)
    resolved = {}
    for line in (result.stdout if result and result.returncode == 0 else "").splitlines():
        key, _, value = line.partition(" ")
        if key in ("hostname", "port", "user", "proxyjump", "proxycommand"):
            resolved[key] = value.strip()
    return resolved


def scan_keys(resolved):
    """Public keys offered by the server, with their SHA256 fingerprints."""
    if resolved.get("proxyjump", "none") != "none" or resolved.get("proxycommand", "none") != "none":
        return []
    hostname, port = resolved.get("hostname"), resolved.get("port", "22")
    if not hostname or not port.isdigit():
        return []
    result = run(["ssh-keyscan", "-T", "5", "-p", port, hostname], 8)
    keys = []
    for line in (result.stdout if result else "").splitlines():
        if not line or line.startswith("#"):
            continue
        printed = run(["ssh-keygen", "-lf", "-"], 4, line + "\n")
        fields = (printed.stdout if printed and printed.returncode == 0 else "").split()
        if len(fields) >= 2 and FINGERPRINT.fullmatch(fields[1]):
            kind = fields[-1].strip("()") if fields[-1].startswith("(") else ""
            keys.append({"line": line, "fingerprint": fields[1], "type": kind})
    return keys


def probe_host(host):
    resolved = resolve_host(host)
    target = (resolved.get("user", "") + "@" if resolved.get("user") else "") + resolved.get("hostname", host["destination"])
    if resolved.get("port", "22") != "22":
        target += ":" + resolved["port"]
    state = {"status": "unreachable", "detail": "", "fingerprints": [], "resolved": target, "checkedAt": int(time.time())}
    test = host_command(host)
    test = test[:1] + ["-o", "BatchMode=yes", "-o", "ConnectTimeout=6", "-o", "StrictHostKeyChecking=yes"] + test[1:] + ["true"]
    result = run(test, 9)
    if result is None:
        state["detail"] = "连接超时"
        return state
    error = (result.stderr or "").strip()
    lowered = error.lower()
    if result.returncode == 0:
        state["status"] = "ok"
    elif "remote host identification has changed" in lowered or "host key for" in lowered and "has changed" in lowered:
        state["status"] = "changed"
    elif "host key verification failed" in lowered or "no " in lowered and "host key is known" in lowered:
        state["status"] = "hostkey"
        state["fingerprints"] = [{"fingerprint": key["fingerprint"], "type": key["type"]} for key in scan_keys(resolved)]
    elif "permission denied" in lowered or "too many authentication failures" in lowered:
        state["status"] = "auth"
    lines = [line for line in error.splitlines() if line.strip() and not line.startswith("Warning: Permanently")]
    state["detail"] = lines[-1][:200] if lines else state["detail"]
    return state


def probe_hosts(hosts):
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        states = list(pool.map(probe_host, hosts))
    return [{**host, **state, "command": host_command(host)} for host, state in zip(hosts, states)]


def public_hosts(root):
    fields = ("name", "destination", "port", "jump", "note", "status", "detail", "resolved", "checkedAt", "fingerprints")
    return [dict({key: host.get(key) for key in fields}, command=shlex.join(host_command(host))) for host in read_hosts(root)]


def config_hosts():
    """Concrete Host aliases from ~/.ssh/config and its Include files."""
    home = Path.home() / ".ssh"
    pending, seen, aliases = [home / "config"], set(), []
    while pending and len(seen) < 32:
        path = pending.pop(0)
        if path in seen or not path.is_file():
            continue
        seen.add(path)
        try:
            lines = path.read_text(encoding="utf8", errors="replace").splitlines()
        except OSError:
            continue
        for line in lines:
            words = line.split("#", 1)[0].replace("=", " ").split()
            if len(words) < 2:
                continue
            keyword = words[0].lower()
            if keyword == "include":
                for pattern in words[1:]:
                    pattern = os.path.expanduser(pattern)
                    base = Path(pattern) if os.path.isabs(pattern) else home / pattern
                    pending += sorted(Path(match) for match in glob.glob(str(base)))
            elif keyword == "host":
                aliases += [alias for alias in words[1:]
                            if HOST_NAME.fullmatch(alias) and alias not in aliases and not re.search(r"[*?!]", alias)]
    candidates = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for alias, resolved in zip(aliases[:40], pool.map(lambda alias: resolve_host({"destination": alias}), aliases[:40])):
            target = (resolved.get("user", "") + "@" if resolved.get("user") else "") + resolved.get("hostname", alias)
            if resolved.get("port", "22") != "22":
                target += ":" + resolved["port"]
            jump = resolved.get("proxyjump", "none")
            candidates.append({"name": alias, "destination": alias, "resolved": target,
                               "jump": None if jump == "none" else jump})
    return candidates


def trust_host(host, fingerprints):
    """Add only the server keys whose fingerprints the user confirmed to known_hosts."""
    confirmed = set(fingerprints)
    keys = [key for key in scan_keys(resolve_host(host)) if key["fingerprint"] in confirmed]
    if not keys:
        raise ValueError("The server keys changed. Test the host again and compare the fingerprint.")
    folder = Path.home() / ".ssh"
    folder.mkdir(mode=0o700, exist_ok=True)
    known = folder / "known_hosts"
    with known.open("a", encoding="utf8") as file:
        os.chmod(known, 0o600)
        file.write("".join(key["line"] + "\n" for key in keys))


def identity_key(host):
    """The public key ssh offers for this host; generate ~/.ssh/id_ed25519 when the machine has none."""
    result = run(host_command(host)[:1] + ["-G"] + host_command(host)[1:], 4)
    files = [os.path.expanduser(line.partition(" ")[2].strip())
             for line in (result.stdout if result and result.returncode == 0 else "").splitlines()
             if line.startswith("identityfile ")]
    for path in files:
        public = Path(path + ".pub")
        if public.is_file():
            key = public.read_text(encoding="utf8", errors="replace").strip().splitlines()
            if key and re.match(r"(ssh-|ecdsa-|sk-)", key[0]):
                return key[0]
    default = Path.home() / ".ssh" / "id_ed25519"
    if str(default) not in files or default.exists():
        raise ValueError("No usable SSH key on the development machine. Create one with ssh-keygen, then try again.")
    default.parent.mkdir(mode=0o700, exist_ok=True)
    made = run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "happiest-tied", "-f", str(default)], 20)
    if not made or made.returncode != 0:
        raise ValueError("Could not create an SSH key on the development machine.")
    return Path(str(default) + ".pub").read_text(encoding="utf8").strip()


def install_key(host, password):
    """Log in once with the password to append this machine's public key; the password is never stored."""
    key = identity_key(host)
    remote = ("sh -c 'umask 077; read -r key; mkdir -p ~/.ssh && touch ~/.ssh/authorized_keys"
              " && chmod 700 ~/.ssh && chmod 600 ~/.ssh/authorized_keys"
              " && { grep -qxF \"$key\" ~/.ssh/authorized_keys || printf \"%s\\n\" \"$key\" >> ~/.ssh/authorized_keys; }'")
    command = host_command(host)
    command = command[:1] + ["-o", "BatchMode=no", "-o", "StrictHostKeyChecking=yes", "-o", "ConnectTimeout=8",
                             "-o", "NumberOfPasswordPrompts=1", "-o", "PubkeyAuthentication=no",
                             "-o", "PreferredAuthentications=keyboard-interactive,password"] + command[1:] + [remote]
    handle, askpass = tempfile.mkstemp(prefix="happiest-askpass-")
    try:
        with os.fdopen(handle, "w", encoding="utf8") as file:
            file.write('#!/bin/sh\nprintf \'%s\\n\' "$HAPPIEST_TIED_SECRET"\n')
        os.chmod(askpass, 0o700)
        env = dict(os.environ, SSH_ASKPASS=askpass, SSH_ASKPASS_REQUIRE="force",
                   DISPLAY=os.environ.get("DISPLAY") or ":0", HAPPIEST_TIED_SECRET=password)
        try:
            result = subprocess.run(command, input=key + "\n", env=env, capture_output=True, text=True, encoding="utf-8",
                                    errors="replace", timeout=15, start_new_session=True)
        except (OSError, subprocess.TimeoutExpired):
            raise ValueError("Timed out while logging in with the password.")
    finally:
        os.unlink(askpass)
    if result.returncode != 0:
        lines = [line for line in (result.stderr or "").splitlines() if line.strip()]
        reason = lines[-1][:200] if lines else "ssh exited with " + str(result.returncode)
        raise ValueError("Password login failed: " + reason)


def host_action(root, action, payload):
    if action == "hosts_discover":
        return {"candidates": config_hosts()}
    hosts = read_hosts(root)
    if action == "hosts_save":
        incoming = [clean_host(host) for host in payload["hosts"][:MAX_HOSTS]]
        if len({host["name"] for host in incoming}) != len(incoming):
            raise ValueError("Tied host names must be unique.")
        hosts = incoming
    elif action == "hosts_trust":
        host = next((host for host in hosts if host["name"] == payload["name"]), None)
        if host is None or not all(isinstance(value, str) and FINGERPRINT.fullmatch(value) for value in payload["fingerprints"]):
            raise ValueError("Invalid Tied host.")
        trust_host(host, payload["fingerprints"])
    elif action == "hosts_password":
        host = next((host for host in hosts if host["name"] == payload["name"]), None)
        password = payload.get("password")
        if host is None or not isinstance(password, str) or not 0 < len(password) <= 1024 or any(c in password for c in "\r\n\0"):
            raise ValueError("Invalid Tied host.")
        install_key(clean_host(host), password)
        refreshed = probe_hosts([clean_host(host)])[0]
        hosts = [refreshed if item["name"] == host["name"] else item for item in hosts]
        atomic_json(root / "hosts.json", hosts)
        return {"hosts": public_hosts(root)}
    elif action != "hosts_probe":
        raise ValueError("Invalid Tied host action.")
    probed = probe_hosts([clean_host(host) for host in hosts])
    atomic_json(root / "hosts.json", probed)
    return {"hosts": public_hosts(root)}


def remove_message(root, name):
    (root / "messages" / name).unlink(missing_ok=True)
    (root / "decisions" / name).unlink(missing_ok=True)


def message_at(root, name):
    message = read_json(root / "messages" / name)
    if (not isinstance(message, dict) or message.get("id") != Path(name).stem
            or message.get("kind") not in (None, "intervention")
            or not all(isinstance(message.get(field), str) for field in ("sender", "target", "text"))
            or not isinstance(message.get("createdAt"), int) or not valid_text(message["text"])):
        raise ValueError("Invalid Tied request.")
    return {key: message[key] for key in ("id", "sender", "target", "text", "createdAt")}


def decision_at(root, name):
    try:
        return read_json(root / "decisions" / name)
    except FileNotFoundError:
        return None


def prune(root, members, routes):
    for path in (root / "messages").glob("*.json"):
        try:
            message = message_at(root, path.name)
            decision = decision_at(root, path.name)
            if permits(members, routes, message["sender"], message["target"]) and (
                    decision is None or decision.get("status") == "staged"):
                continue
        except (OSError, ValueError, TypeError, AttributeError):
            pass
        remove_message(root, path.name)
    for path in (root / "decisions").glob("*.json"):
        if not (root / "messages" / path.name).exists():
            path.unlink(missing_ok=True)


def install_helpers(root, base, payload):
    board_upgrade = version(root / "board.py") < BOARD_REVISION
    for path, source in [
        (root / "exchange.approval.py", payload["source"]),
        (base / "context.approval.py", payload["context"]),
        (root / "exchange.py", payload["source"]),
        (base / "context.py", payload["context"]),
    ]:
        installed = version(path)
        # The new board needs turn hooks even with model monitoring off. The exchange protocol is unchanged.
        if installed < VERSION or (board_upgrade and path.parent == base and installed == VERSION
                                   and path.read_text(encoding="utf8") != source):
            atomic_text(path, source)
    if board_upgrade:
        atomic_text(root / "board.py", payload["board"])
    hooks = payload.get("hooks", {})
    for provider, filename in (("claude", "status.py"), ("codex", "session-hook.py")):
        source = hooks.get(provider)
        if not source:
            continue
        default_data = Path.home() / ".local/share"
        default_cache = Path.home() / ".cache"
        data = Path(os.environ.get("XDG_DATA_HOME") or default_data)
        cache = Path(os.environ.get("XDG_CACHE_HOME") or default_cache)
        folder = (data if data.is_absolute() else default_data) / "happiest/hooks"
        folder.mkdir(parents=True, exist_ok=True, mode=0o700)
        stable = folder / f"{provider}-hook.py"
        if not stable.is_file() or stable.read_text(encoding="utf8") != source:
            atomic_text(stable, source)
        for directory in {default_cache, cache if cache.is_absolute() else default_cache}:
            for path in (directory / "happiest" / provider).glob(f"*/{filename}"):
                if re.fullmatch(r"\d+\.\d+\.\d+", path.parent.name) and path.is_file() and not path.parent.is_symlink():
                    if path.read_text(encoding="utf8") != source:
                        atomic_text(path, source)

@lru_cache(maxsize=4)
def monitor_module(script):
    return runpy.run_path(str(script))


def monitor(root, action, *args):
    script = root / "board.py"
    if not script.is_file():
        return None
    try:
        return monitor_module(script)[action](root, *args)
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        if action in ("configure", "clear", "memory_action"):
            raise
        return None


def tmux_fields(line):
    fields = [[]]
    for token in re.findall(r"""\\[|&;<>()$`\\"'*?\[# =%]|.""", line):
        if token == "|":
            fields.append([])
        else:
            fields[-1].append(token[-1])
    return ["".join(field) for field in fields]


def briefing_states(base, members):
    states = {session: "unloaded" for session in members}
    probes = {}
    try:
        context = runpy.run_path(str(base / "context.approval.py"))["context"]
        fields = "#{q:session_name}|#{q:pane_dead}|#{q:@happiest-tied-launch}|#{q:@happiest-tied-codex-hook}|#{q:@happiest-codex-socket}|#{q:pane_current_path}"
        panes = subprocess.check_output(
            ["tmux", "-L", "happiest-prototype", "list-panes", "-a", "-F", fields],
            encoding="utf-8", stderr=subprocess.DEVNULL, timeout=1,
        )
    except (OSError, KeyError, subprocess.SubprocessError):
        return states, probes
    for line in panes.split("\n"):
        fields = tmux_fields(line)
        if len(fields) != 6:
            continue
        session, dead, launch, configured, socket, cwd = fields
        if session not in states or dead != "0":
            continue
        provider = session.partition("-")[0]
        if provider == "codex" and launch and launch == configured:
            states[session] = "codexTrust"
            if socket and cwd:
                probes[session] = [socket, cwd]
        content = context(session)
        if not content:
            continue
        digest = hashlib.sha256(content.encode()).hexdigest()
        expected = f"{launch} {digest}" if launch else digest
        try:
            marker = (base / "sessions" / f"{session}.{provider}.seen").read_text(encoding="utf8")
        except (OSError, ValueError):
            continue
        if marker == expected:
            states[session] = "loaded"
        elif launch and marker.startswith(f"{launch} "):
            states[session] = "unloaded"
    return states, probes


def view(root, base, group_id, members, routes, after, briefings=False):
    messages = []
    size = 0
    cursor = None
    for path in sorted((root / "messages").glob("*.json")):
        if path.stem <= after:
            continue
        try:
            message = message_at(root, path.name)
            if not permits(members, routes, message["sender"], message["target"]):
                continue
            decision = decision_at(root, path.name)
            if decision is not None:
                if decision.get("status") != "staged" or not decision.get("receipt"):
                    continue
                message["receipt"] = decision["receipt"]
                message["delivery"] = decision.get("delivery") or delivery(members, message["sender"], message["text"])
            message_size = len(json.dumps(message, ensure_ascii=False).encode("utf8"))
            if messages and size + message_size > (104 * 1024 if briefings else MAX_PAGE_BYTES):
                cursor = messages[-1]["id"]
                break
            size += message_size + 2
            messages.append(message)
        except (OSError, ValueError, TypeError, AttributeError):
            continue
    discovery = (base / "context.approval.py").is_file()
    if discovery:
        for session in members:
            try:
                if read_json(base / "sessions" / (session + ".json")) != group_id:
                    discovery = False
                    break
            except (OSError, ValueError):
                discovery = False
                break
    result = {"path": str(root / "exchange.approval.py"), "messages": messages, "cursor": cursor, "discoveryEnabled": discovery}
    if not after:
        result["hosts"] = public_hosts(root)
        result["monitor"] = monitor(root, "settings")
        result["board"] = monitor(root, "public_board", members)
    if briefings:
        result["projectMemory"] = monitor(root, "public_memory", members)
        result["briefings"], result["hookProbes"] = briefing_states(base, members)
    return result


def disable_group(root):
    if root.is_dir():
        atomic_text(root / "disabled", "")
    monitor(root, "clear")
    (root / "board.py").unlink(missing_ok=True)
    (root / "members.json").unlink(missing_ok=True)
    (root / "routes.json").unlink(missing_ok=True)
    (root / "hosts.json").unlink(missing_ok=True)
    for name in ("messages", "decisions"):
        folder = root / name
        if folder.is_dir():
            shutil.rmtree(folder)


def remove_session(base, session):
    session_pattern = r"(?:claude|codex|agy)-[0-9a-f-]{36}"
    if not re.fullmatch(session_pattern, session):
        raise ValueError("Invalid Tied session.")
    index = base / "sessions"
    for manifest in base.glob("*/members.json"):
        group = manifest.parent
        try:
            group_id = str(uuid.UUID(group.name))
            members = read_json(manifest)
        except (FileNotFoundError, ValueError):
            continue
        if not isinstance(members, dict) or session not in members:
            continue
        previous = members.copy()
        del members[session]
        if len(members) < 2:
            disable_group(group)
            members = {}
        else:
            routes = read_routes(group)
            if routes is not None:
                routes = [route for route in routes if session not in (route["from"], route["to"])]
                atomic_json(group / "routes.json", routes)
            atomic_json(manifest, members)
            prune(group, members, routes)
            monitor(group, "membership_changed", members)
        for removed in previous.keys() - members.keys():
            if not re.fullmatch(session_pattern, removed):
                continue
            reference = index / (removed + ".json")
            try:
                if read_json(reference) == group_id:
                    reference.unlink(missing_ok=True)
            except (FileNotFoundError, ValueError):
                pass


def app(action, group_id, payload):
    base = Path.home() / ".local/share/happiest/tied"
    group_id = str(uuid.UUID(group_id))
    root = base / group_id
    index = base / "sessions"
    manifest = root / "members.json"
    base.mkdir(mode=0o700, parents=True, exist_ok=True)
    if action.startswith("hosts_"):
        if not manifest.exists() or (root / "disabled").exists():
            raise ValueError("Open the Tied group again before adding hosts.")
        print(json.dumps(host_action(root, action, payload), ensure_ascii=False))
        return
    with (base / ".membership.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if action == "remove_session":
            remove_session(base, payload["session"])
            print("{}")
            return
        installed = version(root / "exchange.approval.py")
        context_version = version(base / "context.approval.py")
        if installed > VERSION or context_version > VERSION:
            raise ValueError("Update Happiest to use the newer Tied helper.")
        if action == "read" and not manifest.exists():
            print(json.dumps({"initialized": False, "version": installed}))
            return
        board_revision = version(root / "board.py")
        needs_upgrade = min(installed, context_version) < VERSION or board_revision < BOARD_REVISION
        if action == "read" and needs_upgrade:
            print(json.dumps({"initialized": True, "version": min(installed, context_version), "boardRevision": board_revision}))
            return
        disabled = root / "disabled"
        if action == "ensure" and disabled.exists():
            print(json.dumps({"initialized": False, "version": VERSION}))
            return
        if action in ("setup", "ensure", "disable") and not (action == "ensure" and manifest.exists()):
            previous = read_json(manifest) if manifest.exists() else {}
            if action in ("setup", "ensure"):
                members = payload["members"]
                for session in members:
                    reference = index / (session + ".json")
                    try:
                        other = str(uuid.UUID(read_json(reference)))
                        other_members = read_json(base / other / "members.json")
                    except (OSError, ValueError, TypeError):
                        continue
                    if other != group_id and session in other_members:
                        raise ValueError("A session already belongs to another active Tied group.")
                root.mkdir(mode=0o700, parents=True, exist_ok=True)
                for name in ("messages", "decisions"):
                    (root / name).mkdir(mode=0o700, exist_ok=True)
                index.mkdir(mode=0o700, parents=True, exist_ok=True)
                install_helpers(root, base, payload)
                if "routes" in payload:
                    atomic_json(root / "routes.json", payload["routes"])
                atomic_json(manifest, members)
                disabled.unlink(missing_ok=True)
                for session in members:
                    atomic_json(index / (session + ".json"), group_id)
                prune(root, members, read_routes(root))
                config = payload.get("monitor")
                if config is not None:
                    config["goal"] = " ".join(config["goal"].split())
                    monitor(root, "configure", members, config)
                    if not previous and payload.get("seed") in members:
                        monitor(root, "seed", members, payload["seed"])
                if previous != members:
                    monitor(root, "membership_changed", members)
            else:
                members = {}
                disable_group(root)
            for session in previous.keys() - members.keys():
                reference = index / (session + ".json")
                try:
                    if read_json(reference) == group_id:
                        reference.unlink(missing_ok=True)
                except (OSError, ValueError):
                    continue
            if action == "disable":
                print("{}")
                return
        if action == "finish" and not (root / "messages" / (str(uuid.UUID(payload["id"])) + ".json")).exists():
            print("{}")
            return
        members = read_json(manifest)
        routes = read_routes(root)
        if action in ("memory_refresh", "memory_save", "memory_undo"):
            if needs_upgrade:
                raise ValueError("Open Tied settings again to update Monitor.")
            monitor(root, "memory_action", members, action, payload)
            print(json.dumps({"projectMemory": monitor(root, "public_memory", members)}, ensure_ascii=False))
            return
        if action == "upgrade":
            if needs_upgrade:
                prune(root, members, routes)
                install_helpers(root, base, payload)
                monitor(root, "refresh", members)
        elif action in ("ack", "release", "finish", "reject"):
            name = str(uuid.UUID(payload["id"])) + ".json"
            decision_path = root / "decisions" / name
            message = message_at(root, name)
            decision = decision_at(root, name)
            if action in ("release", "finish"):
                if not decision or decision.get("status") != "staged" or decision.get("receipt") != payload["receipt"]:
                    raise ValueError("The approval no longer belongs to this request.")
                if action == "release":
                    decision_path.unlink()
                else:
                    monitor(root, "delivered", members, message, decision.get("text", message["text"]))
                    remove_message(root, name)
                    monitor(root, "request_changed", members)
            else:
                if not permits(members, routes, message["sender"], message["target"]):
                    raise ValueError("The sender can no longer message this recipient.")
                if any(message[field] != payload[field] for field in ("sender", "target", "text")):
                    raise ValueError("The request has changed. Review the latest version.")
                if decision is not None:
                    raise ValueError("This request has already been reviewed.")
                if action == "reject":
                    remove_message(root, name)
                    monitor(root, "request_changed", members)
                else:
                    body = payload.get("editedText", message["text"])
                    if not isinstance(body, str) or not body.strip():
                        raise ValueError("The approved instruction must not be empty.")
                    text = delivery(members, message["sender"], body)
                    if not valid_text(text):
                        raise ValueError("The instruction and sender line exceed 2400 characters or contain unsupported characters.")
                    atomic_json(decision_path, {"status": "staged", "receipt": payload["receipt"], "delivery": text, "text": body})
                    print(json.dumps({"delivery": text}, ensure_ascii=False))
                    return
            print("{}")
            return
        if action in ("read", "upgrade") and payload.get("observed"):
            monitor(root, "observe", members, payload["observed"])
        result = view(root, base, group_id, members, routes, payload.get("after", ""), payload.get("briefings", False))
        print(json.dumps({**result, "version": VERSION, "initialized": True}, ensure_ascii=False))


def member_status(member):
    agent, _, identity = member.partition("-")
    if agent not in ("claude", "codex", "agy") or str(uuid.UUID(identity)) != identity:
        raise ValueError("Invalid Tied session.")
    fields = "#{q:pane_dead}|#{q:@happiest-agent-activity}|#{q:@happiest-agent-instruction}|#{q:pane_current_path}"
    try:
        result = subprocess.run(
            ["tmux", "-L", "happiest-prototype", "display-message", "-p", "-t", "=" + member + ":", fields],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=2,
        )
    except (OSError, subprocess.TimeoutExpired):
        result = None
    response = {"activity": "unknown", "instruction": None, "cwd": None}
    if result is None or result.returncode != 0:
        return response
    parts = tmux_fields(result.stdout.rstrip("\n"))
    if len(parts) != 4 or parts[0] == "1":
        return response
    _, activity, instruction, cwd = parts
    if activity in ("running", "busy", "working"):
        activity = "running"
    response["activity"] = activity if activity in ("running", "background", "waiting", "idle") else "unknown"
    try:
        value = json.loads(instruction)
        if isinstance(value, str) and value:
            response["instruction"] = value
    except ValueError:
        pass
    response["cwd"] = cwd or None
    return response


class AgentError(Exception):
    def __init__(self, code, message, next_step):
        self.code = code
        self.message = message
        self.next_step = next_step


class AgentParser(argparse.ArgumentParser):
    def error(self, message):
        raise AgentError("usage", message, "Run the command with --help and correct its arguments.")


def output(ok, value, *, as_json, lines=()):
    if as_json:
        print(json.dumps({"ok": ok, "result" if ok else "error": value}, ensure_ascii=False, separators=(",", ":")))
    else:
        print("\n".join([*lines, "Next: " + value["next"]]))


def agent(root=None, argv=None):
    root = root or Path(__file__).parent
    argv = sys.argv[1:] if argv is None else argv
    parser = AgentParser(description="Propose a Tied task for human approval.")
    parser.add_argument("--as", dest="sender", required=True)
    parser.add_argument("--json", action="store_true")
    actions = parser.add_subparsers(dest="action", required=True)
    team = actions.add_parser("team")
    status = actions.add_parser("status")
    status.add_argument("--of", required=True)
    send = actions.add_parser("send")
    send.add_argument("--to", required=True)
    send.add_argument("--text", required=True)
    for action in (team, status, send):
        action.add_argument("--json", action="store_true", default=argparse.SUPPRESS)
    try:
        args = parser.parse_args(argv)
        result, lines = agent_action(root, args)
        output(True, result, as_json=args.json, lines=lines)
        return 0
    except AgentError as error:
        output(False, {"code": error.code, "message": error.message, "next": error.next_step},
               as_json="--json" in argv, lines=(error.message,))
    except (OSError, ValueError, KeyError, TypeError):
        message = "Could not read or update this Tied group."
        output(False, {"code": "unavailable", "message": message, "next": "Open the Tied group in Happiest and retry."},
               as_json="--json" in argv, lines=(message,))
    return 2


def agent_action(root, args):
    with (root.parent / ".membership.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        members = read_json(root / "members.json")
        if args.sender not in members:
            raise AgentError("not_member", "The session is no longer a member.", "Check the Tied group in Happiest.")
        routes = read_routes(root)
        if args.action == "team":
            recipients = {key: role for key, role in members.items()
                          if key != args.sender and permits(members, routes, args.sender, key)}
            hosts = [{"name": host["name"], "ssh": shlex.join(host_command(host)), "note": host["note"]}
                     for host in read_hosts(root) if host.get("status") == "ok"]
            next_step = "Use a recipient ID with status --of or send --to." if recipients else "Ask the user to review this group's allowed routes."
            result = {"members": members, "recipients": list(recipients), "routes": routes, "hosts": hosts, "next": next_step}
            return result, [key + (" · " + " ".join(role.split()) if role else "") for key, role in recipients.items()]
        target = args.of if args.action == "status" else args.to
        if target not in members or target == args.sender or not permits(members, routes, args.sender, target):
            raise AgentError("invalid_recipient", "This recipient is unavailable from your session.", "Run team and select an allowed recipient ID.")
        if args.action == "send":
            if not valid_text(args.text) or not args.text.strip() or not valid_text(delivery(members, args.sender, args.text)):
                raise AgentError("invalid_task", "The task and sender line must fit in 2400 characters.",
                                 "Shorten the task and remove control characters, then resend.")
            message_id = str(uuid.uuid4())
            atomic_json(root / "messages" / (message_id + ".json"), {
                "id": message_id, "sender": args.sender, "target": target, "text": args.text,
                "createdAt": int(time.time()),
            })
            monitor(root, "request_changed", members)
            return {"id": message_id, "status": "pending", "next": "Waiting for user approval. Continue your work without waiting for a reply."}, [message_id + " · pending"]
    state = member_status(target)
    guidance = "Inspect the shared files or artifacts." if state["activity"] in ("idle", "background") else "Continue your work and check again if needed."
    return {**state, "id": target, "next": guidance}, [target + " · " + state["activity"]]


if __name__ == "__main__":
    os.umask(0o077)
    try:
        if len(sys.argv) in (4, 5) and sys.argv[1] == "app":
            payload = json.loads(sys.argv[4]) if len(sys.argv) == 5 else json.load(sys.stdin)
            app(sys.argv[2], sys.argv[3], payload)
        else:
            sys.exit(agent())
    except (OSError, ValueError, KeyError, TypeError) as error:
        sys.exit(str(error))
