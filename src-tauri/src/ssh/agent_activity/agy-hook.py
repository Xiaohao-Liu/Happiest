import json
import os
from pathlib import Path
import subprocess
import sys
import uuid

result = "{}"
try:
    session = os.environ.get("HAPPIEST_AGY_SESSION_ID", "")
    suffix = session[4:] if session.startswith("agy-") else ""
    if session != "agy-" + str(uuid.UUID(suffix)):
        raise ValueError("Not a Happiest Antigravity session")
    event = sys.argv[1]
    payload = json.load(sys.stdin)
    background = event == "Stop" and payload.get("fullyIdle") is False
    running = event == "PreInvocation"
    activity = "running" if running else "background" if background else "idle"
    command = [os.environ.get("HAPPIEST_TMUX", "tmux"), "-L", "happiest-prototype", "set-option", "-t", session,
               "@happiest-agent-activity", activity]
    prompt = payload.get("lastUserInput")
    if event == "SessionStart" or (event == "PreInvocation" and isinstance(prompt, str)):
        preview = " ".join(prompt.split())[:180] if event == "PreInvocation" else ""
        command += [";", "set-option", "-t", session, "@happiest-agent-instruction",
                    json.dumps(preview, ensure_ascii=False)]
    conversation = payload.get("conversationId")
    try:
        conversation = str(uuid.UUID(conversation))
    except (ValueError, AttributeError, TypeError):
        conversation = None
    if conversation:
        command += [";", "set-option", "-t", session, "@happiest-agent-session-id", conversation]
    if event == "SessionStart":
        command += [";", "set-option", "-t", session, "@happiest-agent-completion", "pending"]
    elif event == "Stop" and not background and payload.get("terminationReason") == "model_stop":
        command += [";", "set-option", "-t", session, "@happiest-agent-completion", uuid.uuid4().hex]
    subprocess.run(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=1)
    if event in ("SessionStart", "PreInvocation") or (event == "Stop" and not background):
        helper = Path.home() / ".local/share/happiest/tied/context.approval.py"
        if helper.is_file():
            keys = ("lastUserInput", "transcript_path", "transcriptPath", "last_assistant_message")
            data = {key: payload[key][:8000] for key in keys if isinstance(payload.get(key), str)}
            call = subprocess.run([sys.executable, str(helper), "agy", session, event], input=json.dumps(data),
                                  stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=0.7, text=True)
            result = call.stdout.strip() or "{}"
except (OSError, ValueError, AttributeError, TypeError, subprocess.SubprocessError):
    pass
print(result)
