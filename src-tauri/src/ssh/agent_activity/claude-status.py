import json
import os
from pathlib import Path
import sys

directory = Path(os.environ.get("CLAUDE_CONFIG_DIR") or "~/.claude").expanduser() / "sessions"
for line in sys.stdin:
    fields = line.split("\x1f", 4)
    if len(fields) < 4 or not fields[0].startswith("claude-") or fields[2] == "1":
        continue
    pid = fields[3]
    if not pid.isdecimal() or len(pid) > 10:
        continue
    try:
        with (directory / (pid + ".json")).open("rb") as file:
            entry = json.loads(file.read(65536))
        if entry.get("pid") != int(pid):
            continue
        status = entry.get("status")
        if status in ("working", "running", "busy", "background", "idle", "waiting"):
            print("happiest:claude-status", pid, status)
    except (OSError, ValueError, AttributeError, TypeError):
        pass
