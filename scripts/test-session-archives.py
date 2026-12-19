"""Exercise the archive helper with real tmux and a local summary CLI fixture."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
import uuid

ROOT = Path(__file__).resolve().parents[1]
SOURCE = (ROOT / "src-tauri/src/ssh/archives.py").read_text()
MONITOR = (ROOT / "src-tauri/src/ssh/tied-monitor.py").read_text()
TIED = ROOT / "src-tauri/src/ssh/tied-exchange.py"


@unittest.skipUnless(shutil.which("tmux"), "requires tmux")
class ArchivesTest(unittest.TestCase):
    def test_snapshot_stops_tmux_suspends_tied_and_restores_membership(self):
        with tempfile.TemporaryDirectory(prefix="hap-arc-", dir="/tmp") as working:
            home = Path(working)
            env = {**os.environ, "HOME": working, "TMUX_TMPDIR": working, "PATH": working + ":" + os.environ["PATH"]}
            env.pop("TMUX", None)
            env["CODEX_HOME"] = str(home / ".codex")
            env["CLAUDE_CONFIG_DIR"] = str(home / ".claude")
            fake = home / "claude"
            fake.write_text("#!/bin/sh\nprintf '%s\\n' '{\"summary\":\"Resume the fixture work.\"}'\n")
            fake.chmod(0o700)
            tmux = [shutil.which("tmux"), "-L", "happiest-prototype", "-f", "/dev/null"]
            session = "claude-" + str(uuid.uuid4())
            native = str(uuid.uuid4())
            peer = "codex-" + str(uuid.uuid4())
            group, job = str(uuid.uuid4()), str(uuid.uuid4())
            tied = home / ".local/share/happiest/tied" / group
            tied.mkdir(parents=True)
            manifest = tied / "members.json"
            manifest.write_text(json.dumps({session: "dev", peer: "review"}))
            (tied / "board.pending").touch()
            (tied / "monitor.json").write_text(json.dumps({"enabled": True, "provider": "claude"}))
            (tied / "project-memory.json").write_text(json.dumps({"data": {"project": "Prepare review",
                "members": [{"id": peer, "responsibility": "Review tests", "activity": "Read changes"}]}}))
            (tied / "board.json").write_text(json.dumps({"mainline": {"line": "Review underway"}}))
            (tied / "hosts.json").write_text(json.dumps([{"name": "fixture-host", "destination": "fixture.test",
                                                       "note": "Review machine", "password": "excluded"}]))
            helper = tied / "exchange.approval.py"
            helper.write_text(TIED.read_text())
            team = [sys.executable, str(helper), "--as", session, "team"]
            self.assertEqual(subprocess.run(team, env=env, capture_output=True).returncode, 0)

            def call(action, packet):
                result = subprocess.run([sys.executable, "-c", SOURCE, action], input=json.dumps(packet),
                                        env=env, text=True, capture_output=True, timeout=25)
                self.assertEqual(result.returncode, 0, result.stderr)
                return json.loads(result.stdout)

            try:
                for member in (session, peer):
                    subprocess.run([*tmux, "new-session", "-d", "-s", member, "sleep 90"], env=env, check=True)
                subprocess.run([*tmux, "set-option", "-t", session, "@happiest-agent-session-id", native], env=env, check=True)
                history = home / ".claude/projects/test" / (native + ".jsonl")
                history.parent.mkdir(parents=True)
                history.write_text("\n".join(json.dumps(line) for line in [
                    {"type": "user", "message": {"content": "Fix the layout"}},
                    {"type": "user", "message": {"content": [{"type": "tool_result", "content": "hidden"}]}},
                    {"type": "assistant", "message": {"content": [{"type": "text", "text": "Updated CSS"}]}},
                ]))
                self.assertEqual(call("rotation", {"model": MONITOR, "id": session}), [
                    {"speaker": "user", "text": "Fix the layout"},
                    {"speaker": "assistant", "text": "Updated CSS"},
                ])
                codex = str(uuid.uuid4())
                subprocess.run([*tmux, "set-option", "-t", peer, "@happiest-agent-session-id", codex], env=env, check=True)
                log = home / ".codex/sessions/2026/12/19" / ("rollout-" + codex + ".jsonl")
                log.parent.mkdir(parents=True)
                log.write_text("\n".join(json.dumps({"type": "response_item", "payload": {
                    "type": "message", "role": role, "content": [{"type": "text", "text": text}]}})
                    for role, text in [("user", "Goal " * 240), ("assistant", "Earlier " * 170),
                                       ("user", "Next " * 240), ("assistant", "Last " * 240)]))
                turns = call("rotation", {"model": MONITOR, "id": peer})
                self.assertEqual([turn["text"].split()[0] for turn in turns], ["Goal", "Next", "Last"])
                self.assertFalse((home / ".local/share/happiest/archives").exists())
                self.assertTrue(manifest.is_file())
                packet = {"job": job, "group": group, "worker": SOURCE, "model": MONITOR, "provider": "claude",
                          "members": [{"id": member, "title": member} for member in (session, peer)]}
                incomplete = {**packet, "job": str(uuid.uuid4()), "members": packet["members"][:1]}
                result = subprocess.run([sys.executable, "-c", SOURCE, "archive"], input=json.dumps(incomplete),
                                        env=env, text=True, capture_output=True, timeout=25)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("The Tied membership changed", result.stderr)
                self.assertTrue(manifest.is_file())
                self.assertFalse((tied / "disabled").exists())
                for member in (session, peer):
                    self.assertEqual(subprocess.run([*tmux, "has-session", "-t", "=" + member], env=env).returncode, 0)
                record = call("archive", packet)
                self.assertEqual(record["members"][0]["nativeId"], native)
                self.assertEqual(call("archive", packet), record)
                self.assertFalse(manifest.exists())
                self.assertFalse((tied / "board.pending").exists())
                self.assertTrue((tied / "disabled").exists())
                for member in (session, peer):
                    found = subprocess.run([*tmux, "has-session", "-t", "=" + member], env=env, capture_output=True)
                    self.assertNotEqual(found.returncode, 0)
                denial = subprocess.run(team, cwd=tied, env=env, text=True, capture_output=True)
                self.assertNotEqual(denial.returncode, 0)
                deadline = time.monotonic() + 5
                while time.monotonic() < deadline:
                    outcome = call("summary", {"job": job})
                    if outcome["status"] != "pending":
                        break
                    time.sleep(.1)
                self.assertEqual((outcome["status"], outcome["text"]), ("ready", "Resume the fixture work."))
                snapshot = outcome["collaboration"]
                self.assertTrue(snapshot["monitor"]["enabled"])
                self.assertEqual(snapshot["project"], "Prepare review")
                self.assertEqual(snapshot["mainline"], "Review underway")
                self.assertEqual(snapshot["duties"][0]["responsibility"], "Review tests")
                self.assertEqual(snapshot["hosts"], [{"name": "fixture-host", "destination": "fixture.test", "note": "Review machine"}])
                (tied / "monitor.json").write_text(json.dumps({"enabled": False}))
                self.assertTrue(call("summary", {"job": job})["collaboration"]["monitor"]["enabled"])
                (tied.parent.parent / "archives" / job / "collaboration.json").unlink()
                self.assertFalse(call("summary", {"job": job})["collaboration"]["monitor"]["enabled"])
                call("restore", {"job": job, "group": group})
                self.assertTrue(manifest.exists())
                self.assertFalse((tied / "disabled").exists())
                self.assertFalse((tied.parent.parent / "archives" / ("active-" + session)).exists())
            finally:
                subprocess.run([*tmux, "kill-server"], env=env, capture_output=True)


if __name__ == "__main__":
    unittest.main()
