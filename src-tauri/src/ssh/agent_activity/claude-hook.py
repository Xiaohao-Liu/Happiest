import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
import uuid

session, event = sys.argv[1:]
payload = {}
background_finished = False
finished = False
state = ""
try:
    payload = json.load(sys.stdin)
    if not isinstance(payload, dict):
        payload = {}
    tasks = payload.get("background_tasks")
    has_background = isinstance(tasks, list) and any(
        isinstance(task, dict) and task.get("status") in ("running", "pending", "in_progress")
        for task in tasks
    )
    if event in ("Stop", "SubagentStop"):
        if event == "SubagentStop" and not isinstance(tasks, list):
            sys.exit(0)
        state = "background" if has_background else "idle"
    elif event == "Notification":
        kind = payload.get("notification_type")
        state = "running" if kind == "quota_auto_resume_fired" else \
            "waiting" if kind in ("permission_prompt", "elicitation_dialog") else \
            "background" if has_background else "idle"
    elif event in ("PermissionRequest", "Elicitation"):
        state = "waiting"
    elif event in ("UserPromptSubmit", "PreToolUse", "PostToolUse", "PostToolUseFailure", "ElicitationResult"):
        state = "waiting" if event == "PreToolUse" and payload.get("tool_name") == "AskUserQuestion" else "running"
    else:
        state = "idle"
    command = [os.environ.get("HAPPIEST_TMUX", "tmux"), "-L", "happiest-prototype", "set-option", "-t", session, "@happiest-agent-activity", state]
    reason = ""
    if state == "waiting":
        reason = "approval" if event == "PermissionRequest" or (
            event == "Notification" and payload.get("notification_type") == "permission_prompt"
        ) else "answer"
    command += [";", "set-option", "-t", session, "@happiest-agent-wait-reason", reason]
    if event in ("SessionStart", "UserPromptSubmit"):
        prompt = payload.get("prompt") if event == "UserPromptSubmit" else None
        preview = " ".join(prompt.split())[:180] if isinstance(prompt, str) else ""
        command += [";", "set-option", "-t", session, "@happiest-agent-instruction",
                    json.dumps(preview, ensure_ascii=False)]
    try:
        conversation = str(uuid.UUID(payload.get("session_id", "")))
    except (ValueError, AttributeError, TypeError):
        conversation = None
    if conversation:
        command += [";", "set-option", "-t", session, "@happiest-agent-session-id", conversation]
    background_finished = event == "Notification" and state == "idle" and isinstance(tasks, list)
    finished = state == "idle" and (event in ("Stop", "SubagentStop") or background_finished)
    if event == "SessionStart" or finished:
        token = uuid.uuid4().hex if finished else "pending"
        command += [";", "set-option", "-t", session, "@happiest-agent-completion", token]
    if event == "SubagentStop" or background_finished:
        updates = " ".join(value if value == ";" else shlex.quote(value) for value in command[3:])
        command = command[:3] + ["if-shell", "-F", "-t", session, "#{==:#{@happiest-agent-activity},background}", updates]
    elif event == "Notification" and state == "idle":
        updates = " ".join(value if value == ";" else shlex.quote(value) for value in command[3:])
        command = command[:3] + ["if-shell", "-F", "-t", session, "#{!=:#{@happiest-agent-activity},background}", updates]
    subprocess.run(
        command,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        timeout=1,
    )
except (ValueError, AttributeError, TypeError, OSError, subprocess.TimeoutExpired):
    pass


monitor_event = "BackgroundDone" if background_finished or (event == "SubagentStop" and finished) else \
    "Waiting" if event in ("PermissionRequest", "Elicitation") or (event == "Notification" and state == "waiting") else event
if monitor_event in ("SessionStart", "UserPromptSubmit", "Stop", "StopFailure", "BackgroundDone", "Waiting", "SessionEnd"):
    helper = Path.home() / ".local/share/happiest/tied/context.approval.py"
    if helper.is_file():
        try:
            keys = ("prompt", "transcript_path", "last_assistant_message")
            data = {key: payload[key][:8000] for key in keys if isinstance(payload.get(key), str)}
            subprocess.run([sys.executable, str(helper), "claude", session, monitor_event], input=json.dumps(data),
                           text=True, stdout=sys.stdout, stderr=subprocess.DEVNULL, timeout=0.7)
        except (OSError, subprocess.TimeoutExpired):
            pass
