import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import uuid


HELPERS = Path(__file__).resolve().parents[1] / "src-tauri/src/ssh"
EXCHANGE = HELPERS / "tied-exchange.py"


class TiedJoin(unittest.TestCase):
    def test_join_and_rollback_keep_the_existing_group(self):
        group = str(uuid.uuid4())
        members = {f"claude-{uuid.uuid4()}": "Audit", f"codex-{uuid.uuid4()}": "Dev"}
        first, second = members
        newcomer = f"agy-{uuid.uuid4()}"
        routes = [{"from": first, "to": second}]
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory) / ".local/share/happiest/tied"
            root = base / group
            helpers = {
                "source": EXCHANGE.read_text(),
                "context": (HELPERS / "tied-context.py").read_text(),
                "board": (HELPERS / "tied-monitor.py").read_text(),
                "room": (HELPERS / "tied-room.py").read_text(),
            }

            def run(action, payload, check=True):
                return subprocess.run(
                    [sys.executable, EXCHANGE, "app", action, group],
                    input=json.dumps({**helpers, **payload}), encoding="utf8", capture_output=True,
                    env={**os.environ, "HOME": directory}, check=check, timeout=5,
                )

            def saved(name):
                return json.loads((root / name).read_text())

            run("setup", {"members": members, "routes": routes,
                "monitor": {"enabled": False, "provider": "codex", "model": "gpt-6-luna", "goal": "Keep this goal"}})
            monitor_files = {path.name: path.read_bytes() for path in root.glob("*monitor*.json")}
            payload = {"peer": first, "member": newcomer, "role": "实验"}
            self.assertNotEqual(run("join", {**payload, "peer": newcomer}, check=False).returncode, 0)
            self.assertEqual(saved("members.json"), members)

            run("join", payload)
            self.assertEqual(saved("members.json"), {**members, newcomer: "实验"})
            self.assertEqual(saved("routes.json"), routes)
            self.assertEqual(json.loads((base / "sessions" / (newcomer + ".json")).read_text()), group)

            run("remove_session", {"session": newcomer})
            self.assertEqual(saved("members.json"), members)
            self.assertEqual(saved("routes.json"), routes)
            self.assertFalse((base / "sessions" / (newcomer + ".json")).exists())
            self.assertFalse((root / "disabled").exists())
            for name, contents in monitor_files.items():
                self.assertEqual((root / name).read_bytes(), contents)


if __name__ == "__main__":
    unittest.main()
