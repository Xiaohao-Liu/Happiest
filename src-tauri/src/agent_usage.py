"""Read quota or usage summaries on the selected machine. Print only aggregates."""
import json
import math
import os
import selectors
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

MIB = 1024 * 1024


def query_cli(args, query):
    """Run a bounded control-only exchange over stdin/stdout."""
    process = subprocess.Popen(
        args, cwd=os.path.expanduser("~"), stdin=subprocess.PIPE,
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
    )
    deadline = time.monotonic() + 7
    buffer = bytearray()
    try:
        with selectors.DefaultSelector() as selector:
            selector.register(process.stdout, selectors.EVENT_READ)

            def send(message):
                process.stdin.write(json.dumps(message).encode() + b"\n")
                process.stdin.flush()

            def receive(match):
                while time.monotonic() < deadline:
                    while b"\n" in buffer:
                        newline = buffer.index(b"\n")
                        line = bytes(buffer[:newline])
                        del buffer[:newline + 1]
                        try:
                            value = json.loads(line)
                        except (ValueError, RecursionError):
                            continue
                        if isinstance(value, dict) and match(value):
                            return value
                    if not selector.select(max(0, deadline - time.monotonic())):
                        break
                    data = os.read(process.stdout.fileno(), 65536)
                    if not data or len(buffer) + len(data) > MIB:
                        break
                    buffer.extend(data)
                return {}

            return query(send, receive)
    finally:
        if process.poll() is None:
            process.kill()
        process.wait()
        process.stdin.close()
        process.stdout.close()


def quota_window(used, minutes, resets):
    if type(used) not in (int, float) or not math.isfinite(used) or not 0 <= used <= 100:
        return None
    if isinstance(resets, str):
        try:
            resets = int(datetime.fromisoformat(resets.replace("Z", "+00:00")).timestamp())
        except (ValueError, OverflowError, OSError):
            resets = None
    return {
        "usedPercent": used,
        "minutes": minutes if type(minutes) is int and minutes > 0 else None,
        "resetsAt": resets if type(resets) is int and 0 < resets < 253402300800 else None,
    }


def credit_amount(value):
    if type(value) not in (int, float) and not (isinstance(value, str) and 0 < len(value) <= 40):
        return None
    try:
        amount = float(value)
        return amount if math.isfinite(amount) and 0 <= amount <= 2**53 - 1 else None
    except (ValueError, OverflowError):
        return None


def codex_limits(result):
    buckets = result.get("rateLimitsByLimitId") or {}
    canonical = next((value for key, value in buckets.items()
                      if key.lower() == "codex" and isinstance(value, dict)), {})
    legacy = result.get("rateLimits") or {}
    if legacy.get("limitId") and legacy["limitId"].lower() != "codex":
        legacy = {}
    windows = {}
    for snapshot in (canonical, legacy):
        for slot, default_minutes in (("primary", 300), ("secondary", 10080)):
            window = snapshot.get(slot)
            if not isinstance(window, dict):
                continue
            minutes = window.get("windowDurationMins")
            parsed = quota_window(window.get("usedPercent"),
                                  default_minutes if minutes is None else minutes, window.get("resetsAt"))
            if parsed:
                windows.setdefault(parsed["minutes"], parsed)

    credits = None
    monthly = None
    for snapshot in (canonical, legacy):
        value = snapshot.get("credits")
        if credits is None and isinstance(value, dict) and type(value.get("hasCredits")) is bool and type(value.get("unlimited")) is bool:
            balance = value.get("balance")
            credits = {"hasCredits": value["hasCredits"], "unlimited": value["unlimited"],
                       "balance": str(balance) if credit_amount(balance) is not None else None}
        value = snapshot.get("individualLimit")
        if monthly is None and isinstance(value, dict):
            used, limit = (credit_amount(value.get(field)) for field in ("used", "limit"))
            remaining = value.get("remainingPercent")
            if used is not None and limit and remaining is None:
                remaining = max(0, 100 - used / limit * 100)
            if used is not None and limit is not None and type(remaining) in (int, float) and 0 <= remaining <= 100:
                resets = quota_window(0, None, value.get("resetsAt"))["resetsAt"]
                monthly = {"used": used, "limit": limit, "remainingPercent": remaining, "resetsAt": resets}
    return {"state": "available" if windows or credits or monthly else "unavailable",
            "windows": sorted(windows.values(), key=lambda window: window["minutes"] or 0),
            "credits": credits, "monthlyCreditLimit": monthly}


def codex_quota():
    executable = shutil.which("codex")
    if not executable:
        return {"state": "missing", "windows": []}

    def query(send, receive):
        send({"id": 1, "method": "initialize", "params": {
            "clientInfo": {"name": "happiest", "title": "Happiest", "version": "1"},
        }})
        if receive(lambda row: row.get("id") == 1).get("result") is None:
            return {}
        send({"method": "initialized"})
        method = "account/rateLimits/read"
        send({"id": 2, "method": method, "params": {
            "supportsLunaReserve": True, "excludeResetCreditDetails": True,
        }})
        response = receive(lambda row: row.get("id") == 2)
        if (response.get("error") or {}).get("code") in (-32600, -32602):
            send({"id": 3, "method": method, "params": None})
            response = receive(lambda row: row.get("id") == 3)
        return response.get("result") or {}

    try:
        return codex_limits(query_cli([executable, "app-server"], query))
    except (OSError, ValueError, TypeError, AttributeError, RecursionError):
        return {"state": "unavailable", "windows": []}


def claude_windows(limits):
    if not isinstance(limits, dict):
        return []
    rows = limits.get("limits")
    rows = rows if isinstance(rows, list) else []
    windows = []
    for key, kind, minutes in (("five_hour", "session", 300), ("seven_day", "weekly_all", 10080)):
        window = limits.get(key)
        if not isinstance(window, dict):
            window = next((row for row in rows if isinstance(row, dict) and row.get("kind") == kind), {})
        used = window.get("utilization", window.get("used_percentage", window.get("percent")))
        parsed = quota_window(used, minutes, window.get("resets_at"))
        if parsed and (parsed["resetsAt"] is None or parsed["resetsAt"] > time.time()):
            windows.append(parsed)
    return windows


def claude_reading(limits, source, observed):
    windows = claude_windows(limits)
    result = {"source": source, "observedAt": observed, "windows": windows}
    extra = limits.get("extra_usage") if isinstance(limits, dict) else None
    if isinstance(extra, dict) and extra.get("is_enabled") is True:
        used, limit = (credit_amount(extra.get(field)) for field in ("used_credits", "monthly_limit"))
        if used is not None and limit:
            result["creditUsedPercent"] = min(100, used / limit * 100)
    return result if windows or "creditUsedPercent" in result else None


def cached_claude_quota():
    override = os.environ.get("CLAUDE_CONFIG_DIR")
    config = os.path.expanduser(os.path.join(override, ".claude.json") if override else "~/.claude.json")
    try:
        with open(config, "rb") as file:
            raw = file.read(4 * MIB + 1)
        if len(raw) > 4 * MIB:
            return None
        usage = json.loads(raw).get("cachedUsageUtilization") or {}
        fetched = usage.get("fetchedAtMs")
        if type(fetched) not in (int, float) or not 0 <= time.time() - fetched / 1000 < 3600:
            return None
        return claude_reading(usage.get("utilization"), "cache", int(fetched / 1000))
    except (OSError, ValueError, AttributeError, RecursionError):
        pass
    return None


def claude_quota(refresh):
    executable = shutil.which("claude")
    if not executable or not refresh:
        return cached_claude_quota()

    def query(send, receive):
        def control(request_id, request):
            send({"type": "control_request", "request_id": request_id, "request": request})
            row = receive(lambda row: row.get("type") == "control_response"
                          and isinstance(row.get("response"), dict)
                          and row["response"].get("request_id") == request_id)
            response = row.get("response") or {}
            return response.get("response") if response.get("subtype") == "success" else None

        if control("happiest-init", {"subtype": "initialize"}) is None:
            return []
        report = control("happiest-usage", {"subtype": "get_usage", "skip_behaviors": True}) or {}
        return claude_reading(report.get("rate_limits"), "cli", int(time.time()))

    try:
        reading = query_cli([
            executable, "--print", "--input-format", "stream-json", "--output-format", "stream-json",
            "--verbose", "--no-session-persistence", "--safe-mode", "--tools", "",
        ], query)
        if reading:
            return reading
    except (OSError, ValueError, AttributeError, RecursionError):
        pass
    return cached_claude_quota()


def claude_tokens():
    override = os.environ.get("CLAUDE_CONFIG_DIR")
    home = os.path.expanduser("~")
    configs = [os.path.expanduser(override)] if override else [
        os.path.join(home, ".claude"), os.path.join(home, ".config", "claude"),
    ]
    roots = {os.path.realpath(os.path.join(path, "projects")) for path in configs}
    deadline = time.monotonic() + 4
    cutoff = time.time() - 7 * 86400
    files = []
    partial = False
    for root in sorted(roots):
        for directory, _, names in os.walk(root):
            for name in names:
                if time.monotonic() >= deadline or len(files) >= 2000:
                    partial = True
                    break
                if not name.endswith(".jsonl"):
                    continue
                path = os.path.join(directory, name)
                try:
                    if not os.path.islink(path) and os.path.isfile(path):
                        stat = os.stat(path)
                        if stat.st_mtime >= cutoff:
                            files.append((stat.st_mtime, path))
                except OSError:
                    partial = True
            if time.monotonic() >= deadline or len(files) >= 2000:
                break

    fields = ("input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens")
    messages = {}
    remaining = 32 * MIB
    for _, path in sorted(files, reverse=True):
        if not remaining or time.monotonic() >= deadline:
            partial = True
            break
        try:
            with open(path, "rb") as file:
                size = os.fstat(file.fileno()).st_size
                limit = min(remaining, 8 * MIB)
                file.seek(max(0, size - limit))
                remaining -= min(size, limit)
                if size > limit:
                    partial = True
                lines = file.read(limit).splitlines()
        except OSError:
            partial = True
            continue
        for index, line in enumerate(lines):
            if index % 128 == 0 and time.monotonic() >= deadline:
                partial = True
                break
            if b'"usage"' not in line:
                continue
            try:
                event = json.loads(line)
                if event.get("type") != "assistant":
                    continue
                timestamp = datetime.fromisoformat(event["timestamp"].replace("Z", "+00:00"))
                if timestamp.timestamp() < cutoff:
                    continue
                message = event.get("message") or {}
                usage = message.get("usage")
                if not isinstance(usage, dict) or message.get("model") == "<synthetic>":
                    continue
                counts = tuple(usage.get(field) for field in fields)
                counts = tuple(value if type(value) is int and 0 <= value <= 10**12 else 0 for value in counts)
                if not any(counts):
                    continue
                message_id = message.get("id")
                key = (event.get("requestId") or event.get("request_id") or event.get("sessionId") or path,
                       message_id) if isinstance(message_id, str) and message_id else (path, index)
                prior = messages.get(key)
                messages[key] = tuple(max(a, b) for a, b in zip(prior, counts)) if prior else counts
            except (ValueError, TypeError, KeyError, AttributeError, OverflowError, OSError, RecursionError):
                continue
    input_tokens, output_tokens, cache_read, cache_created = (sum(values) for values in zip(*messages.values())) if messages else (0, 0, 0, 0)
    return {
        "state": "available" if messages else "noData",
        "inputTokens": input_tokens,
        "outputTokens": output_tokens,
        "cacheTokens": cache_read + cache_created,
        "partial": partial,
    }


def antigravity_window_minutes(bucket):
    kind = bucket.get("window").strip().lower() if isinstance(bucket.get("window"), str) else ""
    if kind == "5h":
        return 300
    if kind == "weekly":
        return 10080
    if kind == "daily":
        return 1440
    if kind == "monthly":
        return 43200
    if len(kind) > 1 and kind[:-1].isdigit():
        amount = int(kind[:-1])
        if kind[-1] == "h":
            return amount * 60
        if kind[-1] == "m":
            return amount
        if kind[-1] == "d":
            return amount * 1440
    label = " ".join(
        part.lower() for part in (bucket.get("id"), bucket.get("name")) if isinstance(part, str)
    )
    if "5h" in label or "five hour" in label or "5-hour" in label or "5 hour" in label:
        return 300
    if "weekly" in label or "seven day" in label or "7-day" in label or "7 day" in label:
        return 10080
    return None


def antigravity_used_percent(bucket):
    fraction = bucket.get("remaining_fraction", bucket.get("remainingFraction"))
    if type(fraction) in (int, float) and math.isfinite(fraction) and -0.01 <= fraction <= 1.01:
        return round((1.0 - min(1.0, max(0.0, float(fraction)))) * 100, 4)
    remaining = bucket.get("remaining_percent", bucket.get("remainingPercent"))
    if type(remaining) in (int, float) and math.isfinite(remaining) and 0 <= remaining <= 100:
        return round(100.0 - float(remaining), 4)
    return bucket.get("used_percent", bucket.get("usedPercent"))


def antigravity_limits(result, now=None):
    if not isinstance(result, dict) or result.get("status") not in (None, "SUCCESS"):
        return {"state": "unavailable", "windows": [], "groups": []}
    now = time.time() if now is None else now
    command = result.get("command")
    data = command.get("data") if isinstance(command, dict) else None
    raw_groups = data.get("groups") if isinstance(data, dict) else None
    groups = []
    if isinstance(raw_groups, list):
        for entry in raw_groups:
            if not isinstance(entry, dict):
                continue
            name = entry.get("name").strip()[:80] if isinstance(entry.get("name"), str) else ""
            buckets = entry.get("buckets")
            if not name or not isinstance(buckets, list):
                continue
            by_minutes = {}
            unnamed = []
            for bucket in buckets:
                if not isinstance(bucket, dict):
                    continue
                parsed = quota_window(
                    antigravity_used_percent(bucket),
                    antigravity_window_minutes(bucket),
                    bucket.get("reset_time", bucket.get("resets_at", bucket.get("resetsAt"))),
                )
                if not parsed:
                    continue
                if parsed["resetsAt"] is not None and parsed["resetsAt"] <= now:
                    parsed["resetsAt"] = None
                if parsed["minutes"] is None:
                    unnamed.append(parsed)
                else:
                    prior = by_minutes.get(parsed["minutes"])
                    if not prior or parsed["usedPercent"] > prior["usedPercent"]:
                        by_minutes[parsed["minutes"]] = parsed
            group_windows = sorted(by_minutes.values(), key=lambda window: window["minutes"]) + unnamed
            if group_windows:
                groups.append({"name": name, "windows": group_windows})

    if not groups and isinstance(result.get("response"), str):
        grouped = {}
        order = []
        for line in result["response"].splitlines():
            parts = [part.strip() for part in line.split("\t")]
            if len(parts) < 3 or not parts[0] or not parts[2].endswith("%"):
                continue
            try:
                remaining = float(parts[2][:-1])
            except ValueError:
                continue
            parsed = quota_window(
                round(100.0 - remaining, 4),
                antigravity_window_minutes({"name": parts[1]}),
                parts[3] if len(parts) > 3 else None,
            )
            if not parsed:
                continue
            if parsed["resetsAt"] is not None and parsed["resetsAt"] <= now:
                parsed["resetsAt"] = None
            name = parts[0][:80]
            if name not in grouped:
                grouped[name] = []
                order.append(name)
            grouped[name].append(parsed)
        for name in order:
            groups.append({
                "name": name,
                "windows": sorted(grouped[name], key=lambda window: window["minutes"] or 0),
            })

    summary = {}
    extra = []
    for group in groups:
        for window in group["windows"]:
            minutes = window["minutes"]
            candidate = dict(window)
            if minutes is None:
                extra.append(candidate)
                continue
            prior = summary.get(minutes)
            if prior is None or (
                candidate["usedPercent"],
                candidate["resetsAt"] is not None,
                -(candidate["resetsAt"] or 0),
            ) > (
                prior["usedPercent"],
                prior["resetsAt"] is not None,
                -(prior["resetsAt"] or 0),
            ):
                summary[minutes] = candidate
    windows = sorted(summary.values(), key=lambda window: window["minutes"]) + extra
    return {"state": "available" if windows else "unavailable", "windows": windows, "groups": groups}


def antigravity_quota():
    executable = shutil.which("agy")
    if not executable:
        return {"state": "missing", "windows": [], "groups": []}
    env = {key: value for key, value in os.environ.items() if key != "HAPPIEST_AGY_SESSION_ID"}
    cwd = tempfile.gettempdir()
    for args in (
        [executable, "--log-file", os.devnull, "usage", "--json"],
        [executable, "--log-file", os.devnull, "--print", "/usage", "--output-format", "json", "--print-timeout", "6s"],
    ):
        process = None
        try:
            process = subprocess.Popen(
                args, cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            )
            stdout, _ = process.communicate(timeout=7)
        except subprocess.TimeoutExpired:
            if process is not None:
                process.kill()
                process.communicate()
            return {"state": "unavailable", "windows": [], "groups": []}
        except OSError:
            return {"state": "unavailable", "windows": [], "groups": []}
        if process.returncode == 0 and stdout and len(stdout) <= MIB:
            try:
                return antigravity_limits(json.loads(stdout))
            except (ValueError, TypeError, AttributeError, RecursionError):
                return {"state": "unavailable", "windows": [], "groups": []}
        if args[3] != "usage" or process.returncode != 2:
            break
    return {"state": "unavailable", "windows": [], "groups": []}


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=3) as pool:
        selective = "--select-quota" in sys.argv
        codex = pool.submit(codex_quota) if not selective or "--codex-quota" in sys.argv else None
        claude_limit = (pool.submit(claude_quota, "--refresh-claude" in sys.argv)
                        if not selective or "--claude-quota" in sys.argv else None)
        antigravity = (pool.submit(antigravity_quota)
                       if not selective or "--antigravity-quota" in sys.argv else None)
        claude = ({"state": "noData", "inputTokens": 0, "outputTokens": 0, "cacheTokens": 0, "partial": False}
                  if "--quota-only" in sys.argv else claude_tokens())
        claude["quota"] = claude_limit.result() if claude_limit else None
        print(json.dumps({
            "codex": codex.result() if codex else {"state": "unavailable", "windows": []},
            "claude": claude,
            "antigravity": antigravity.result() if antigravity else {"state": "unavailable", "windows": [], "groups": []},
            "antigravityInstalled": shutil.which("agy") is not None,
        }))
