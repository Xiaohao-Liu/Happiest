import json
import os
import shlex
import subprocess
import sys
import tempfile
import unittest
import uuid
from pathlib import Path

FILES = Path(__file__).resolve().parents[1] / "src-tauri/src/ssh"
EXCHANGE = Path(os.environ.get("HAPPIEST_BRIDGE_TEST_HELPER", FILES / "tied-exchange.py"))
SOURCE = {name: (FILES / filename).read_text() for name, filename in [
    ("source", "tied-exchange.py"), ("context", "tied-context.py"), ("board", "tied-monitor.py")
]}
if EXCHANGE != FILES / "tied-exchange.py":
    SOURCE["source"] = EXCHANGE.read_text()
    SOURCE["context"] = SOURCE["context"].replace("helper version: 14", "helper version: 10", 1)


class BridgeTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix="happiest-bridge-")
        self.addCleanup(folder.cleanup)
        self.base = Path(folder.name)
        self.groups = {}
        for name in "ABCDE":
            home = self.base / name
            home.mkdir()
            group = str(uuid.uuid4())
            member, other = f"codex-{uuid.uuid4()}", f"claude-{uuid.uuid4()}"
            self.groups[name] = (home, group, member, other)
            self.app(name, "setup", {**SOURCE, "members": {member: "Liaison" + name, other: "Private scientist"}, "routes": []})

    def call(self, name, args, body=None, succeeds=True, json_output=True):
        home = self.groups[name][0]
        # Optional same integration using a separate HOME over loopback SSH.
        command = [sys.executable, *map(str, args)]
        ssh = os.environ.get("HAPPIEST_BRIDGE_TEST_SSH")
        if ssh and name != "A":
            command = [*json.loads(ssh), shlex.join(["env", f"HOME={home}", *command])]
        run = subprocess.run(command, env={**os.environ, "HOME": str(home)}, input=json.dumps(body),
                             capture_output=True, text=True, timeout=8)
        self.assertEqual(run.returncode == 0, succeeds, run.stderr or run.stdout)
        return json.loads(run.stdout) if json_output else run.stderr

    def app(self, name, action, body, succeeds=True):
        return self.call(name, [EXCHANGE, "app", action, self.groups[name][1]], body, succeeds, succeeds)

    def folder(self, name):
        home, group, *_ = self.groups[name]
        return home / ".local/share/happiest/tied" / group

    def agent(self, name, *args, succeeds=True, index=2):
        member = self.groups[name][index]
        return self.call(name, [self.folder(name) / "exchange.approval.py", "--as", member, "--json", *args], succeeds=succeeds)

    def sync(self, source, *destinations):
        return self.app(source, "bridge_sync", {"name": source, "liaison": self.groups[source][2], "targets": {
            name.lower(): {"name": name, "description": f"Public {name}", "role": f"Liaison{name}", "activity": "idle", "grant": source + name}
            for name in destinations
        }})

    def stage(self, name, task, text):
        receipt = str(uuid.uuid4())
        approved = self.app(name, "bridge_ack", {"id": task, "receipt": receipt, "text": text})
        self.assertNotIn(self.groups[name][2], approved["delivery"])
        self.assertIn(task, approved["header"])
        return approved, receipt

    def deliver(self, source, destination, text="Validate the quoted artifact.", forward=None):
        options = ["--forward", forward] if forward else []
        task = self.agent(source, "send", "--to", "@" + destination, "--text", text, *options)["result"]["id"]
        request = self.sync(source, destination)["pending"][0]
        self.assertEqual(request["id"], task)
        self.assertFalse(self.agent(source, "status", "--of", "@" + destination)["result"]["tasks"][-1:] and
                         self.agent(source, "status", "--of", "@" + destination)["result"]["tasks"][-1]["id"] == task)
        approved, receipt = self.stage(source, task, text)
        self.app(source, "bridge_finish", {"id": task, "receipt": receipt, "token": "original"})
        self.app(destination, "bridge_receive", {"id": task, "liaison": self.groups[destination][2], "chain": request["chain"]})
        self.assertNotIn(task, str(self.sync(source, destination)["pending"]))
        self.assertEqual(self.agent(source, "status", "--of", "@" + destination)["result"]["tasks"][-1]["status"], "delivered")
        self.app(source, "bridge_progress", {"id": task, "completed": True, "sawBusy": True})
        complete = self.agent(source, "status", "--of", "@" + destination)["result"]
        self.assertEqual(complete["tasks"][-1]["status"], "completed")
        self.assertEqual(set(complete), {"name", "description", "role", "activity", "tasks", "next"})
        self.assertNotIn(str(self.base), str(complete))
        self.assertNotIn(self.groups[destination][2], str(complete))
        self.assertIn(task, (self.folder(source) / "timeline.jsonl").read_text())
        self.assertIn(task, (self.folder(destination) / "timeline.jsonl").read_text())
        return task, approved["delivery"]

    def test_direction_privacy_delivery_and_completion(self):
        self.sync("A", "B")
        self.sync("B")
        self.assertEqual(self.agent("A", "team")["result"]["bridges"], [
            {"name": "B", "description": "Public B", "role": "LiaisonB"}
        ])
        self.agent("A", "send", "--to", "@C", "--text", "Blocked", succeeds=False)
        self.agent("B", "send", "--to", "@A", "--text", "Blocked", succeeds=False)
        self.agent("A", "send", "--to", "@B", "--text", "x" * 1201, succeeds=False)
        self.agent("A", "send", "--to", "@B", "--text", "bad\x01text", succeeds=False)
        self.deliver("A", "B", text="x" * 1200)

    def test_forward_limit_revocation_cleanup_and_upgrade(self):
        for source, dest in zip("ABCD", "BCDE"):
            self.sync(source, dest)
        self.sync("E")
        first, _ = self.deliver("A", "B")
        self.agent("B", "send", "--to", "@C", "--text", "Blocked", "--forward", first, index=3, succeeds=False)
        second, _ = self.deliver("B", "C", forward=first)
        third, delivery = self.deliver("C", "D", forward=second)
        self.assertIn("A → B → C → D", delivery)
        error = self.agent("D", "send", "--to", "@E", "--text", "Blocked", "--forward", third, succeeds=False)
        self.assertEqual(error["error"]["code"], "forward_limit")
        task = self.agent("A", "send", "--to", "@B", "--text", "Then revoke")["result"]["id"]
        self.app("B", "remove_session", {"session": self.groups["B"][2]})
        self.assertTrue((self.folder("B") / "disabled").is_file())
        self.assertFalse((self.folder("B") / "bridges.json").exists())
        self.assertFalse(self.sync("A")["pending"])
        self.assertFalse((self.folder("A") / "bridge-pending" / (task + ".json")).exists())
        self.agent("A", "send", "--to", "@B", "--text", "No liaison", succeeds=False)
        old = self.folder("A") / "exchange.approval.py"
        old.write_text("# Happiest Tied helper version: 10\n")
        self.assertEqual(self.app("A", "read", {})["version"], 10)
        self.assertEqual(self.app("A", "upgrade", SOURCE)["version"], 14)
        self.assertIn("helper version: 14", old.read_text())


if __name__ == "__main__":
    unittest.main()
