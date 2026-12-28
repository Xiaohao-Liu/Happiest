"""Tied member requests: agents ask for new members (spawn) or ask to end one they started (retire).
Exercises the real agent CLI and the app entry point of the machine helper in a throwaway HOME."""
import json
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import uuid

HELPERS = Path(__file__).resolve().parents[1] / "src-tauri/src/ssh"
EXCHANGE = HELPERS / "tied-exchange.py"
CONTEXT = HELPERS / "tied-context.py"


class TiedSpawn(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.home = self.temp.name
        self.group = str(uuid.uuid4())
        self.lead, self.dev = f"claude-{uuid.uuid4()}", f"codex-{uuid.uuid4()}"
        self.root = Path(self.home) / ".local/share/happiest/tied" / self.group
        self.helpers = {"source": EXCHANGE.read_text(), "context": CONTEXT.read_text(),
                        "board": (HELPERS / "tied-monitor.py").read_text(), "room": (HELPERS / "tied-room.py").read_text()}
        self.app("setup", {"members": {self.lead: "Lead", self.dev: "Dev"}, "routes": [{"from": self.lead, "to": self.dev}]})

    def tearDown(self):
        self.temp.cleanup()

    def app(self, action, payload, check=True):
        result = subprocess.run([sys.executable, EXCHANGE, "app", action, self.group], input=json.dumps({**self.helpers, **payload}),
                                encoding="utf8", capture_output=True, env={**os.environ, "HOME": self.home}, timeout=10)
        if check:
            self.assertEqual(result.returncode, 0, result.stderr)
            return json.loads(result.stdout or "{}")
        return result

    def agent(self, sender, *args):
        result = subprocess.run([sys.executable, self.root / "exchange.approval.py", "--as", sender, "--json", *args],
                                encoding="utf8", capture_output=True, env={**os.environ, "HOME": self.home}, timeout=10)
        return json.loads(result.stdout.splitlines()[-1])

    def spawn(self, sender, *extra):
        return self.agent(sender, "spawn", "--role", "Billing audit", "--agent", "codex", "--text", "Audit billing.", *extra)

    def test_spawn_needs_permission_and_reaches_the_inbox(self):
        denied = self.spawn(self.lead)
        self.assertEqual(denied["error"]["code"], "not_allowed")
        self.assertIn("Tied settings", denied["error"]["next"])
        self.assertNotEqual(self.app("spawn_policy", {"spawners": [f"codex-{uuid.uuid4()}"]}, check=False).returncode, 0)
        self.app("spawn_policy", {"spawners": [self.lead]})
        self.assertEqual(self.spawn(self.dev)["error"]["code"], "not_allowed")
        accepted = self.spawn(self.lead, "--worktree", "new", "--name", "billing")
        self.assertEqual(accepted["result"]["status"], "pending")
        self.assertIn("Waiting for user approval", accepted["result"]["next"])
        view = self.app("read", {})
        self.assertEqual(view["spawnPolicy"], [self.lead])
        [request] = view["memberRequests"]
        self.assertEqual({key: request[key] for key in ("kind", "sender", "role", "agent", "worktree", "name", "text")},
                         {"kind": "spawn", "sender": self.lead, "role": "Billing audit", "agent": "codex",
                          "worktree": "new", "name": "billing", "text": "Audit billing."})
        # The context tells only allowed members about spawn.
        context = subprocess.run([sys.executable, Path(self.home) / ".local/share/happiest/tied/context.approval.py", "claude", self.lead, "SessionStart"],
                                 encoding="utf8", capture_output=True, env={**os.environ, "HOME": self.home}, timeout=10)
        self.assertIn(" spawn --role ROLE", context.stdout)

    def test_member_policy_changes_preserve_other_concurrent_changes(self):
        with ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(lambda member: self.app("spawn_policy", {"member": member, "enabled": True}), (self.lead, self.dev)))
        self.assertCountEqual(self.app("read", {})["spawnPolicy"], [self.lead, self.dev])
        self.assertEqual(self.app("spawn_policy", {"member": self.lead, "enabled": False})["spawnPolicy"], [self.dev])
        for payload in ({"member": self.dev, "enabled": 1}, {"member": f"codex-{uuid.uuid4()}", "enabled": True}):
            self.assertNotEqual(self.app("spawn_policy", payload, check=False).returncode, 0)
        self.assertEqual(self.app("read", {})["spawnPolicy"], [self.dev])

    def test_arguments_are_validated(self):
        self.app("spawn_policy", {"spawners": [self.lead]})
        for args, code in ((["--name", "x"], "invalid_name"), (["--worktree", "new", "--name", "../x"], "invalid_name")):
            self.assertEqual(self.spawn(self.lead, *args)["error"]["code"], code)
        bad_role = self.agent(self.lead, "spawn", "--role", " ", "--agent", "codex", "--text", "t")
        self.assertEqual(bad_role["error"]["code"], "invalid_role")
        self.assertEqual(self.agent(self.lead, "spawn", "--role", "R", "--agent", "bash", "--text", "t")["error"]["code"], "usage")
        self.assertEqual(self.agent(self.lead, "spawn", "--role", "R", "--agent", "codex", "--text", "a" * 2401)["error"]["code"], "invalid_task")
        self.assertEqual(self.app("read", {})["memberRequests"], [])

    def test_member_limit_counts_pending_requests(self):
        self.app("spawn_policy", {"spawners": [self.lead]})
        for _ in range(6):
            self.assertIn("result", self.spawn(self.lead))
        full = self.spawn(self.lead)
        self.assertEqual(full["error"]["code"], "group_full")
        self.assertEqual(len(self.app("read", {})["memberRequests"]), 6)

    def approval(self):
        self.app("spawn_policy", {"spawners": [self.lead]})
        request = self.spawn(self.lead)["result"]["id"]
        return {"id": request, "sender": self.lead, "receipt": str(uuid.uuid4()), "agent": "codex",
                "role": "Billing audit", "worktree": "current", "name": None, "text": "Edited 中文 /tmp/图.png"}

    def test_spawn_single_creation_and_recoverable_stage(self):
        first = self.approval()
        claims = [first, {**first, "receipt": str(uuid.uuid4())}]
        with ThreadPoolExecutor(max_workers=2) as pool:
            attempts = list(pool.map(lambda args: self.app("request_claim", args, check=False), claims))
        self.assertEqual(sum(p.returncode == 0 for p in attempts), 1)
        winner = claims[next(i for i, p in enumerate(attempts) if p.returncode == 0)]
        member = f"codex-{uuid.uuid4()}"
        join = {"peer": self.lead, "role": first["role"], "member": member, "routeFrom": self.lead,
                "spawn": {"id": first["id"], "receipt": winner["receipt"]}}
        self.assertNotEqual(self.app("join", {**join, "role": "Changed"}, check=False).returncode, 0)
        self.app("join", join)
        self.assertNotEqual(self.app("join", {**join, "member": f"codex-{uuid.uuid4()}"}, check=False).returncode, 0)
        self.assertNotEqual(self.app("request_claim", first, check=False).returncode, 0)
        [created] = self.app("read", {})["memberRequests"]
        self.assertEqual((created["createdMember"], created["text"]), (member, first["text"]))
        self.assertNotIn("claim", created)
        stage = {"id": first["id"], "member": member, "receipt": str(uuid.uuid4()), "text": first["text"]}
        for action, args in [("request_finish", stage), ("request_reject", {"id": first["id"]}),
                             ("request_stage", {**stage, "member": self.dev}), ("request_stage", {**stage, "text": "changed"})]:
            self.assertNotEqual(self.app(action, args, check=False).returncode, 0)
        approved = self.app("request_stage", stage)
        self.assertEqual(approved["delivery"], f"[Tied from Lead {self.lead} · 任务，无需回复]\n{first['text']}")
        another = {**stage, "receipt": str(uuid.uuid4())}
        for action in ("request_finish", "request_stage", "request_release", "request_reject"):
            self.assertNotEqual(self.app(action, another, check=False).returncode, 0)
        [uncertain] = self.app("read", {})["memberRequests"]
        self.assertEqual(uncertain["receipt"], stage["receipt"])
        self.assertEqual(uncertain["delivery"], approved["delivery"])
        self.app("request_release", stage)
        [retry] = self.app("read", {})["memberRequests"]
        self.assertEqual(retry, created)
        self.app("request_stage", another)
        self.app("request_finish", another)
        self.assertEqual(self.app("read", {})["memberRequests"], [])
        self.assertNotEqual(self.app("request_claim", first, check=False).returncode, 0)

    def test_claim_rejects_oversized_header_and_revokes_old_join(self):
        args = self.approval()
        self.assertNotEqual(self.app("request_claim", {**args, "text": "中"*2400}, check=False).returncode, 0)
        self.assertTrue(self.app("request_claim", args)["claimed"])
        self.app("request_release", args)
        self.app("request_claim", {**args, "receipt": str(uuid.uuid4())})
        result = self.app("join", {"peer": self.lead, "member": f"codex-{uuid.uuid4()}", "role": args["role"],
                                     "routeFrom": self.lead, "spawn": args}, check=False)
        self.assertNotEqual(result.returncode, 0)

    def test_worktree_reservation_cannot_be_taken_over_until_directory_is_known(self):
        args = {**self.approval(), "worktree": "new", "name": "review"}
        self.app("request_claim", args)
        path = self.root / "requests" / (args["id"] + ".json")
        state = json.loads(path.read_text())
        path.write_text(json.dumps({**state, "claimUntil": 1}))
        other = {**args, "receipt": str(uuid.uuid4())}
        self.assertNotEqual(self.app("request_claim", other, check=False).returncode, 0)
        self.assertNotEqual(self.app("request_release", args, check=False).returncode, 0)
        tree = {"path": "/tmp/project.worktrees/review", "repo": "/tmp/project", "branch": "happiest/review",
                "startRef": "HEAD", "startCommit": "123abc"}
        self.assertTrue(self.app("request_worktree", {**args, "prepared": tree})["saved"])
        self.app("request_release", args)
        self.assertEqual(self.app("request_claim", other)["prepared"], tree)

    def test_failed_launch_requires_explicit_replacement_of_missing_member(self):
        args = self.approval()
        self.app("request_claim", args)
        member = f"codex-{uuid.uuid4()}"
        self.app("join", {"peer": self.lead, "member": member, "role": args["role"], "routeFrom": self.lead, "spawn": args})
        self.assertNotEqual(self.app("request_release", args, check=False).returncode, 0)
        self.app("remove_session", {"session": member})
        [pending] = self.app("read", {})["memberRequests"]
        self.assertTrue(pending["memberMissing"])
        self.assertEqual(pending["text"], args["text"])
        other = {**args, "receipt": str(uuid.uuid4())}
        self.assertNotEqual(self.app("request_claim", other, check=False).returncode, 0)
        self.assertTrue(self.app("request_claim", {**other, "member": member})["claimed"])
        [retry] = self.app("read", {})["memberRequests"]
        self.assertNotIn("createdMember", retry)

    def test_approval_joins_with_a_directed_route_and_enables_retire(self):
        claim = self.approval()
        self.app("request_claim", claim)
        newcomer = f"codex-{uuid.uuid4()}"
        self.assertNotEqual(self.app("join", {"peer": self.lead, "member": newcomer, "role": "Billing audit",
                                              "routeFrom": f"agy-{uuid.uuid4()}"}, check=False).returncode, 0)
        self.app("join", {"peer": self.lead, "member": newcomer, "role": "Billing audit", "routeFrom": self.lead, "spawn": claim})
        routes = json.loads((self.root / "routes.json").read_text())
        self.assertIn({"from": self.lead, "to": newcomer}, routes)
        # The spawner is known even while the initial task is awaiting delivery.
        self.assertEqual(self.app("read", {})["spawned"], {newcomer: self.lead})
        stage = {"id": claim["id"], "member": newcomer, "receipt": str(uuid.uuid4()), "text": claim["text"]}
        self.app("request_stage", stage)
        self.app("request_finish", stage)
        self.assertEqual(self.app("read", {})["spawned"], {newcomer: self.lead})
        self.assertEqual(self.agent(self.dev, "retire", "--member", newcomer, "--text", "x")["error"]["code"], "not_spawner")
        retire = self.agent(self.lead, "retire", "--member", newcomer, "--text", "Billing audit finished")["result"]["id"]
        [pending] = self.app("read", {})["memberRequests"]
        self.assertEqual((pending["id"], pending["kind"], pending["member"]), (retire, "retire", newcomer))
        # Removing the member clears its retire request and spawn record.
        self.app("remove_session", {"session": newcomer})
        view = self.app("read", {})
        self.assertEqual((view["memberRequests"], view["spawned"]), ([], {}))

    def test_reject_removes_the_request(self):
        self.app("spawn_policy", {"spawners": [self.lead]})
        request = self.spawn(self.lead)["result"]["id"]
        self.app("request_reject", {"id": request})
        self.assertEqual(self.app("read", {})["memberRequests"], [])


if __name__ == "__main__":
    unittest.main()
