import os
import json
from pathlib import Path
import subprocess
import sys
import uuid

session, event = sys.argv[1:]
payload = {}
try:
    prefix, _, suffix = session.partition("-")
    if prefix != "codex" or str(uuid.UUID(suffix)) != suffix:
        raise ValueError("Invalid Happiest session")
    payload = json.load(sys.stdin)
    if not isinstance(payload, dict):
        payload = {}
    if event == "SessionStart":
        native_id = str(uuid.UUID(payload["session_id"]))
        subprocess.run(
            [os.environ.get("HAPPIEST_TMUX", "tmux"), "-L", "happiest-prototype", "set-option", "-t", session,
             "@happiest-agent-session-id", native_id, ";", "set-option", "-t", session,
             "@happiest-codex-hook-session-id", native_id],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=0.7,
        )
    if event in ("SessionStart", "Stop") and os.environ.get("HAPPIEST_VH") == "1":
        updates = ["set-option", "-t", session, "@happiest-agent-activity", "idle"]
        if event == "Stop":
            updates += [";", "set-option", "-t", session, "@happiest-agent-completion", uuid.uuid4().hex]
        subprocess.run([os.environ.get("HAPPIEST_TMUX", "tmux"), "-L", "happiest-prototype", *updates], capture_output=True, timeout=0.7)
    elif event == "UserPromptSubmit":
        subprocess.run(
            [os.environ.get("HAPPIEST_TMUX", "tmux"), "-L", "happiest-prototype", "set-option", "-t", session,
             "@happiest-agent-activity", "running"],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=0.7,
        )
except (OSError, ValueError, AttributeError, KeyError, TypeError, subprocess.TimeoutExpired):
    pass

helper = Path.home() / ".local/share/happiest/tied/context.approval.py"
if helper.is_file():
    try:
        keys = ("prompt", "transcript_path", "transcriptPath", "last_assistant_message", "lastAssistantMessage")
        data = {key: payload[key][:8000] for key in keys if isinstance(payload.get(key), str)}
        result = subprocess.run([sys.executable, str(helper), "codex", session, event], input=json.dumps(data).encode(),
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=0.7)
        if result.returncode == 0 and result.stdout:
            sys.stdout.buffer.write(result.stdout)
            sys.exit(0)
    except (OSError, subprocess.TimeoutExpired):
        pass
print("{}")
