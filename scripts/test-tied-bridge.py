import json
import os
import runpy
import shlex
import subprocess
import sys
import tempfile
import time
import unittest
import uuid
from pathlib import Path

FILES = Path(__file__).resolve().parents[1] / "src-tauri/src/ssh"
EXCHANGE = Path(os.environ.get("HAPPIEST_BRIDGE_TEST_HELPER", FILES / "tied-exchange.py"))
SOURCE = {name: (FILES / filename).read_text() for name, filename in [
    ("source", "tied-exchange.py"), ("context", "tied-context.py"), ("board", "tied-monitor.py"), ("room", "tied-room.py"), ("councilSource", "tied-council.py")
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

    def test_council_directory_is_scoped_and_revocable(self):
        config = {"name": "A", "liaison": self.groups["A"][2], "targets": {}}
        card = {"name": "B", "description": "public", "role": "Lead", "activity": "idle",
                "summary": {"text":"shared", "updatedAt":123}}
        self.app("A", "bridge_sync", {**config, "council":[{**card, "tasks":["private"], "session":"hidden"}]})
        directory = self.agent("A","team")["result"]["council"]
        self.assertEqual(directory, [card])
        self.assertNotIn("private", (self.folder("A") / "bridges.json").read_text())
        self.assertFalse(self.agent("A","send","--to","@B","--text","test", succeeds=False)["ok"])
        directory_file = self.folder("A") / "bridges.json"
        expired = {**json.loads(directory_file.read_text()), "expiresAt": 1}
        directory_file.write_text(json.dumps(expired))
        self.assertFalse(self.agent("A","team")["result"].get("council"))
        self.app("A","bridge_sync", {**config, "issuedAt": 12})
        self.app("A","bridge_sync", {**config, "issuedAt": 11, "council":[card]}, succeeds=False)
        self.assertFalse(self.agent("A","team")["result"].get("council"))

    def test_revocation_precedes_first_delayed_grant(self):
        config = {"name": "A", "liaison": self.groups["A"][2], "targets": {}}
        card = {"name": "B", "description": "public", "role": "Lead", "activity": "idle"}
        # Both baseline and revocation have identical empty directories.
        for stamp in [10, 12]:
            self.app("A", "bridge_sync", {**config, "issuedAt": stamp})
        self.app("A", "bridge_sync", {**config, "issuedAt": 11, "council": [card]}, succeeds=False)
        self.assertFalse(self.agent("A","team")["result"].get("council"))

    def test_council_directory_is_not_truncated_by_small_json_reader(self):
        config = {"name": "A", "liaison": self.groups["A"][2], "targets": {}}
        cards = [{"name": "Group" + str(n), "description": "x"*80, "role": "Research"*10, "activity":"idle",
                  "summary":{"text":"测"*360, "updatedAt":123}} for n in range(127)]
        self.app("A","bridge_sync",{**config, "council":cards})
        self.assertEqual(len(self.agent("A","team")["result"]["council"]),127)

    def test_workflow_revision_membership_and_gate(self):
        _, _, member, other = self.groups["A"]
        def edit(kind, revision=0, succeeds=True, **fields):
            return self.app("A", "coordinate", {"kind": kind, "revision": revision, **fields}, succeeds)
        saved = self.folder("A") / "coordination.json"
        saved.write_text(json.dumps({"memory": {"tests": "archived"}}))
        self.assertEqual(self.app("A", "read", {})["coordination"]["revision"], 0)
        edit("generate", succeeds=False)
        edit("memory", succeeds=False, memory={"goal": "removed"})
        edit("workflow", workflow={"mode": "free", "steps": []})
        edit("workflow", succeeds=False, workflow={"mode": "free", "steps": []})
        flow = {"mode": "sequence", "steps": [{"member": member, "text": "Build"},
                                              {"member": "unknown", "text": "Review", "gate": True}]}
        edit("workflow", 1, False, workflow=flow)
        flow["steps"][1]["member"] = other
        edit("workflow", 1, workflow=flow)
        self.assertEqual(edit("mark", key="todo-123", until=-2)["revision"], 2)
        self.assertEqual(edit("advance", 2)["workflow"]["index"], 1)
        edit("advance", 3, False)
        edit("verify", 3, False)
        self.assertEqual(edit("verify", 3, note="checked")["workflow"]["index"], 2)
        self.assertEqual(edit("return", 4)["workflow"]["index"], 1)
        state = self.app("A", "read", {})["coordination"]
        self.assertNotIn("memory", state)
        self.assertEqual(json.loads(saved.read_text())["memory"], {"tests": "archived"})
        self.assertEqual(state["marks"], {"todo-123": -2})
        self.assertEqual(state["history"][-2]["note"], "checked")

    def test_monitor_lesson_evidence(self):
        validate = runpy.run_path(str(FILES / "tied-monitor.py"))["validate"]
        self.assertNotIn("lessons", validate({"lessons": [{"kind": "solution", "line": 1}]}, ["A note."]))

    def test_upgrade_and_manual_monitor_proposal(self):
        home, _, member, _ = self.groups["A"]
        root = self.folder("A")
        for path in (root / "exchange.approval.py", root / "board.py"):
            path.write_text("# Happiest Tied helper version: 16\n")
        self.assertEqual(self.app("A", "read", {})["version"], 16)
        self.app("A", "upgrade", SOURCE)
        self.assertIn("def coordinate(", (root / "board.py").read_text())
        # Stub the model only. Real helper, worker, JSON parser, file locks and poll.
        (root / "monitor.json").write_text(json.dumps({"enabled": True, "provider": "claude"}))
        output = json.dumps({"steps": [{"text": "Review", "member": member, "gate": True}]})
        cli = home / "claude"
        cli.write_text("#!/bin/sh\necho " + shlex.quote(output) + "\n")
        cli.chmod(0o700)
        from unittest.mock import patch
        with patch.dict(os.environ, {"PATH": str(home) + os.pathsep + os.environ["PATH"]}):
            self.assertTrue(self.app("A", "coordinate", {"kind": "generate"})["proposal"]["pending"])
            for _ in range(30):
                time.sleep(.1)
                data = self.app("A", "read", {})["coordination"]
                if not data["proposal"].get("pending"):
                    break
            self.assertEqual(data["proposal"]["draft"]["steps"][0]["member"], member)
            self.assertEqual(data["workflow"]["mode"], "free")
            self.assertEqual(data["revision"], 0)
            time.sleep(.3)

    def test_monitor_route_proposal(self):
        home, _, member, other = self.groups["A"]
        root = self.folder("A")
        self.app("A", "coordinate", {"kind": "routes"}, succeeds=False)
        (root / "monitor.json").write_text(json.dumps({"enabled": True, "provider": "claude"}))
        # Stub the model only: the real worker, validation, file locks and poll run.
        output = json.dumps({"summary": "Liaison leads, scientist executes",
                             "routes": [{"from": member, "to": other, "why": "Hands off experiments"},
                                        {"from": member, "to": other, "why": "duplicate"}],
                             "roles": {other: "Scientist", "unknown": "x"}})
        cli = home / "claude"
        cli.write_text("#!/bin/sh\necho " + shlex.quote(output) + "\n")
        cli.chmod(0o700)
        from unittest.mock import patch
        with patch.dict(os.environ, {"PATH": str(home) + os.pathsep + os.environ["PATH"]}):
            self.assertTrue(self.app("A", "coordinate", {"kind": "routes"})["routesProposal"]["pending"])
            self.app("A", "coordinate", {"kind": "routes"}, succeeds=False)
            for _ in range(40):
                time.sleep(.1)
                data = self.app("A", "read", {})["coordination"]
                if not data["routesProposal"].get("pending"):
                    break
            proposal = data["routesProposal"]
            self.assertEqual(proposal["routes"], [{"from": member, "to": other, "why": "Hands off experiments"}])
            self.assertEqual(proposal["summary"], "Liaison leads, scientist executes")
            # Both members already have roles, so Monitor does not rename them.
            self.assertEqual(proposal["roles"], {})
            self.assertEqual(json.loads((root / "routes.json").read_text()), [])
            self.app("A", "coordinate", {"kind": "workflow", "revision": 0, "workflow": {"mode": "free", "steps": []}})
            self.assertNotIn("routesProposal", json.loads((root / "coordination.json").read_text()))
            self.assertEqual(self.app("A", "coordinate", {"kind": "routes_clear"})["routesProposal"], {})
            time.sleep(.3)
        checked = runpy.run_path(str(FILES / "tied-monitor.py"))["checked_routes"]
        team = {"a": "Lead", "b": "", "c": "Review"}
        self.assertEqual(checked({"routes": [{"from": "a", "to": "b"}, {"from": "b", "to": "c"}], "roles": {"b": "Builder", "c": "QA"}}, team)["roles"], {"b": "Builder"})
        for routes in ([{"from": "a", "to": "b"}, {"from": "b", "to": "c"}, {"from": "c", "to": "a"}],
                       [{"from": "a", "to": "a"}], [{"from": "a", "to": "z"}], []):
            with self.assertRaises(ValueError):
                checked({"routes": routes}, team)

    def sync(self, source, *destinations):
        return self.app(source, "bridge_sync", {"name": source, "liaison": self.groups[source][2], "targets": {
            name.lower(): {"name": name, "description": f"Public {name}", "role": f"Liaison{name}", "activity": "idle", "grant": source + name}
            for name in destinations
        }})

    def test_approved_cross_machine_files(self):
        home, group, sender, _ = self.groups["A"]
        _, target_group, liaison, _ = self.groups["B"]
        key = json.dumps(["other-machine", liaison])
        self.sync("B", "A")
        route = {"name": "A", "liaison": sender, "targets": {"b": {"name": "B", "description": "peer",
                 "role": "recipient", "activity": "idle", "grant": json.dumps([group, target_group, key, "b"])}}}
        self.app("A", "bridge_sync", route)
        cwd = home / "project"
        cwd.mkdir()
        (cwd / "demo 图.png").write_bytes(b"\\x00PNG")
        (cwd / "report.md").write_text("review")
        (cwd / "bad").symlink_to(home / "project" / "report.md")
        (cwd / ".env").write_text("private")
        (cwd / "big").write_bytes(b"x" * (4 * 1024 * 1024 + 1))
        text = 'Review ./report.md and "demo 图.png". Skip ./bad ./.env ./big ../test'
        task = self.agent("A", "send", "--to", "@B", "--text", text)["result"]["id"]
        approved, receipt = self.stage("A", task, text)
        args = dict(id=task, sender=sender, targetGroup=target_group, targetKey=key, delivery=approved["delivery"],
                    receipt=receipt, paths=["./report.md", "demo 图.png"], cwd=str(cwd))
        for invalid in [dict(paths=[p]) for p in ("./bad", "./.env", "../test", "./big", "other.md", "report.md")] + [
                dict(receipt=str(uuid.uuid4())), dict(targetKey="different"), dict(delivery="changed")]:
            self.app("A", "bridge_export", {**args, **invalid}, succeeds=False)
        files = self.app("A", "bridge_export", args)
        transfer = dict(id=task, files=files, paths=args["paths"], liaison=liaison)
        self.app("B", "bridge_import", {**transfer, "liaison": sender}, succeeds=False)
        copies = self.app("B", "bridge_import", transfer)
        directory = Path(copies[0]).parent
        self.assertEqual(directory.parent, Path("/tmp"))
        self.assertTrue(directory.name.startswith("happiest-tied-"))
        self.addCleanup(directory.rmdir)
        for copy, path in zip(copies, args["paths"]):
            self.addCleanup(Path(copy).unlink)
            self.assertEqual(Path(copy).read_bytes(), (cwd / path).read_bytes())
            self.assertEqual(Path(copy).stat().st_mode & 0o777, 0o600)
        self.app("A", "bridge_attach", {**args, "copies": ["bad", "bad"]}, succeeds=False)
        updated = self.app("A", "bridge_attach", {**args, "copies": copies})
        self.assertIn(copies[0], updated["delivery"])
        self.assertIn(copies[1], updated["delivery"])
        self.assertNotIn("./report.md", updated["delivery"])
        self.assertEqual(self.app("A", "bridge_sync", route)["pending"][0]["delivery"], updated["delivery"])
        self.app("A", "bridge_release", dict(id=task, receipt=receipt))
        self.app("A", "bridge_export", args, succeeds=False)
        self.assertEqual(self.app("A", "bridge_sync", route)["pending"][0]["text"], text)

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
        self.assertEqual(self.app("A", "upgrade", SOURCE)["version"], 26)
        self.assertIn("helper version: 26", old.read_text())
        self.assertTrue((self.folder("A") / "council.py").is_file())


if __name__ == "__main__":
    unittest.main()
