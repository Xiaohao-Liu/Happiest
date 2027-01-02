"""Tied Room: task-centered collaboration without per-message approval.
Exercises the real agent CLI, the app entry point and the watchdog worker of the machine helpers in a throwaway HOME.
A fake claude CLI on PATH stands in for the Monitor model."""
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import time
import unittest
import uuid

sys.dont_write_bytecode = True  # Loading the helper as a module must not leave a cache in the source tree.
HELPERS = Path(__file__).resolve().parents[1] / "src-tauri/src/ssh"
EXCHANGE = HELPERS / "tied-exchange.py"


def load_room():
    import importlib.util
    spec = importlib.util.spec_from_file_location("tied_room", HELPERS / "tied-room.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class Room(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.home = self.temp.name
        self.bin = Path(self.home) / "bin"
        self.bin.mkdir()
        self.group = str(uuid.uuid4())
        self.lead, self.dev, self.review = (f"claude-{uuid.uuid4()}", f"codex-{uuid.uuid4()}", f"claude-{uuid.uuid4()}")
        self.root = Path(self.home) / ".local/share/happiest/tied" / self.group
        self.helpers = {name: (HELPERS / file).read_text() for name, file in (
            ("source", "tied-exchange.py"), ("context", "tied-context.py"), ("board", "tied-monitor.py"), ("room", "tied-room.py"))}
        # lead → dev, lead → review, dev → review. Nothing flows back to the lead except completion notices.
        self.routes = [{"from": self.lead, "to": self.dev}, {"from": self.lead, "to": self.review}, {"from": self.dev, "to": self.review}]
        self.app("setup", {"members": {self.lead: "Lead", self.dev: "Dev", self.review: "Review"}, "routes": self.routes})
        self.artifact = Path(self.home) / "result.md"
        self.artifact.write_text("result\n")

    def tearDown(self):
        self.temp.cleanup()

    def env(self):
        return {**os.environ, "HOME": self.home, "PATH": f"{self.bin}:{os.environ['PATH']}", "HAPPIEST_ROOM_INLINE_WATCHDOG": "1"}

    def app(self, action, payload=None, check=True, bind=True):
        if bind and (action in ("room_user", "room_answer") or (action == "room_view" and "ask" in (payload or {}))):
            active = json.loads((self.root / "room/room.json").read_text())
            payload = {"roomId": active["id"], **(payload or {})}
        result = subprocess.run([sys.executable, EXCHANGE, "app", action, self.group], input=json.dumps({**self.helpers, **(payload or {})}),
                                encoding="utf8", capture_output=True, env=self.env(), timeout=20)
        if check:
            self.assertEqual(result.returncode, 0, result.stderr)
            return json.loads(result.stdout or "{}")
        return result

    def agent(self, sender, *args):
        result = subprocess.run([sys.executable, self.root / "exchange.approval.py", "--as", sender, "--json", *args],
                                encoding="utf8", capture_output=True, env=self.env(), timeout=20)
        self.assertTrue(result.stdout, result.stderr)
        return json.loads(result.stdout.splitlines()[-1])

    def ok(self, sender, *args):
        reply = self.agent(sender, *args)
        self.assertTrue(reply["ok"], reply)
        return reply["result"]

    def error(self, sender, *args):
        reply = self.agent(sender, *args)
        self.assertFalse(reply["ok"], reply)
        return reply["error"]["code"]

    def open(self, **extra):
        return self.app("room_open", {"goal": "写完论文初稿", "lead": self.lead, **extra})["room"]

    def test_user_attachments(self):
        import base64
        from concurrent.futures import ThreadPoolExecutor
        rid = self.open()["id"]
        file = {"name": "图 片.png", "data": "YWJj"}
        def post(**extra):
            return {**dict(kind="say", task="T-1", text="see files", messageId=str(uuid.uuid4()), attachments=[file]), **extra}
        for bad in ("../outside", "/etc/passwd", "a\\b", "x\n.txt", ".."):
            self.assertNotEqual(self.app("room_user", post(attachments=[dict(file, name=bad)]), check=False).returncode, 0)
        for files in ([file]*5, [dict(file, data="%%%")], [dict(file, data=base64.b64encode(b"x"*4194304).decode()),file]):
            self.assertNotEqual(self.app("room_user", post(attachments=files), check=False).returncode, 0)
        self.assertNotEqual(self.app("room_user", post(messageId="../outside"), check=False).returncode, 0)
        root = self.root / "room/attachments"
        root.mkdir(exist_ok=True)
        seed = post()
        (root/seed["messageId"]).symlink_to(self.home)
        self.assertNotEqual(self.app("room_user", seed, check=False).returncode, 0)
        messages = [post(attachments=[file,file]) for _ in range(2)]
        with ThreadPoolExecutor(2) as pool:
            list(pool.map(lambda msg:self.app("room_user",msg), messages))
        self.app("room_user", messages[0])
        self.assertNotEqual(self.app("room_user", dict(messages[0],text="changed"),check=False).returncode,0)
        rows = self.app("room_view", {"roomId":rid,"task":"T-1"})["thread"]
        paths = [path for row in rows for path in row.get("attachments", [])]
        self.assertEqual(len(set(paths)),4)
        self.assertEqual(len(paths),4)
        wake = self.wake(self.lead)["packet"]
        for path in paths:
            p = Path(path)
            self.assertEqual(p.parent.parent,root)
            self.assertEqual(stat.S_IMODE(p.stat().st_mode),0o600)
            self.assertEqual(p.read_bytes(),b"abc")
            self.assertIn(path,wake)
            self.assertTrue(self.app("room_view", {"roomId":rid,"task":"T-1","artifact":path})["registered"])
        self.assertIn(paths[0], json.dumps(self.ok(self.lead,"task","show","T-1"),ensure_ascii=False))
        bad=Path(paths[0])
        for kind in ("link","fifo"):
            bad.unlink(missing_ok=True)
            if kind=="link": bad.symlink_to(Path(paths[1]))
            else: os.mkfifo(bad)
            self.assertNotEqual(self.app("room_view", {"roomId":rid,"task":"T-1","artifact":str(bad)},check=False).returncode,0)
        for kind in ("note","task"):
            response = self.app("room_user",post(kind=kind,to=self.dev,title="File task"))
            row = response["room"]["activity"][-1]
            path = row["attachments"][0]
            self.assertTrue(self.app("room_view", {"roomId":rid,"task":row.get("task"),"artifact":path})["registered"])
            if kind=="task": self.assertIn(path,self.wake(self.dev)["packet"])
            else: self.assertIn(path,response["room"]["notes"][-1]["attachments"])

        self.app("room_state", {"state": "closed", "roomId": rid})
        self.open()
        archived = self.app("room_view", {"roomId":rid,"task":row["task"]})["thread"][0]["attachments"][0]
        self.assertNotEqual(archived, path)
        self.assertEqual(Path(archived).read_bytes(), b"abc")
        self.assertTrue(self.app("room_view", {"roomId":rid,"task":row["task"],"artifact":archived})["registered"])

    def room(self):
        return self.app("read", {})["room"]

    def queue(self, member):
        return json.loads((self.root / "room/queues.json").read_text()).get(member, {}).get("events", [])

    def wake(self, member, outcome="submitted", token=None):
        begin = self.app("room_wake_begin", {"member": member})
        if begin.get("packet"):
            self.app("room_wake_finish", {"member": member, "receipt": begin["receipt"], "outcome": outcome, "token": token})
        return begin

    def task(self, identifier):
        return next(task for task in self.room()["tasks"] if task["id"] == identifier)

    def new_task(self, sender, to, title="实验", accept="说明完成情况", *extra):
        return self.ok(sender, "task", "new", "--title", title, "--to", to, "--accept", accept, *extra)["id"]

    # Routes -------------------------------------------------------------------------------------------
    def test_routes_constrain_assignment_comments_and_discussion(self):
        self.open()
        work = self.new_task(self.lead, self.dev)
        self.assertEqual(self.error(self.dev, "task", "new", "--title", "x", "--to", self.lead, "--accept", "y"), "invalid_recipient")
        mine = self.new_task(self.dev, self.dev, "自己的子任务")
        self.assertEqual(self.task(mine)["assignee"], self.dev)
        # The dev cannot comment on the lead's task or message the lead; it can talk to the reviewer.
        self.assertEqual(self.error(self.dev, "task", "say", "T-1", "--text", "进展"), "not_allowed")
        self.assertEqual(self.error(self.dev, "send", "--to", self.lead, "--text", "hi"), "invalid_recipient")
        self.ok(self.dev, "send", "--to", self.review, "--text", "请看一下")
        self.ok(self.lead, "task", "say", work, "--text", "注意数据集版本")
        # Reverse information flows only as the completion notice to the creator.
        self.ok(self.dev, "task", "take", work)
        self.ok(self.dev, "task", "set", work, "--status", "done", "--note", "完成，结果见日志")
        kinds = [(event["kind"], event["task"]) for event in self.queue(self.lead)]
        self.assertIn(("done", work), kinds)
        self.assertFalse([event for event in self.queue(self.lead) if event["kind"] in ("message", "comment")])

    def test_free_groups_allow_any_pair_and_closed_rooms_refuse(self):
        self.app("setup", {"members": {self.lead: "Lead", self.dev: "Dev"}, "routes": None})
        self.open()
        self.new_task(self.dev, self.lead)
        self.app("room_state", {"state": "closed"})
        self.assertEqual(self.error(self.dev, "task", "new", "--title", "x", "--to", self.lead, "--accept", "y"), "room_closed")
        # A closed room is kept as a read-only archive.
        self.assertEqual(self.room()["state"], "closed")
        self.assertEqual(len(self.room()["tasks"]), 2)
        self.assertNotEqual(self.app("room_user", {"kind": "note", "text": "x"}, check=False).returncode, 0)

    # Checkout ----------------------------------------------------------------------------------------
    def test_checkout_conflict_is_never_retried(self):
        self.open()
        shared = self.new_task(self.lead, self.lead, "统稿")
        self.app("room_user", {"kind": "assign", "task": shared, "to": self.dev})
        self.ok(self.dev, "task", "take", shared)
        self.app("room_user", {"kind": "assign", "task": shared, "to": self.review})
        # The new assignee takes it fresh; a holder from before is cleared by reassignment.
        self.ok(self.review, "task", "take", shared)
        self.assertEqual(self.error(self.dev, "task", "take", shared), "conflict")
        reply = self.agent(self.dev, "task", "take", shared)
        self.assertIn("Do not retry", reply["error"]["next"])
        self.assertEqual(self.error(self.dev, "task", "set", shared, "--status", "done", "--note", "x"), "not_assignee")

    # Wakes -------------------------------------------------------------------------------------------
    def test_wake_table_and_merging(self):
        self.open()
        self.assertEqual([event["kind"] for event in self.queue(self.lead)], ["assigned"])
        first = self.new_task(self.lead, self.dev, "实验 A")
        second = self.new_task(self.lead, self.dev, "实验 B")
        self.ok(self.lead, "task", "say", first, "--text", "先跑小规模")
        # Notes never wake anyone, @ mentions do not either.
        self.ok(self.lead, "note", "--text", f"@{self.dev} 记得看日志")
        self.ok(self.dev, "note", "--text", "白板：数据在 /data")
        self.assertEqual([event["kind"] for event in self.queue(self.dev)], ["assigned", "assigned", "comment"])
        begin = self.wake(self.dev)
        packet = begin["packet"]
        self.assertTrue(packet.startswith("[Tied Room · 唤醒]"))
        self.assertEqual(begin["events"], 3)
        self.assertLess(packet.index(first), packet.index(second))
        self.assertIn("先跑小规模", packet)
        self.assertIn("task take", packet)
        self.assertLessEqual(len(packet), 2400)
        self.assertEqual(self.queue(self.dev), [])
        # Nothing queued: no wake.
        self.assertIsNone(self.app("room_wake_begin", {"member": self.dev})["packet"])
        # All blockers done wakes the blocked assignee; all children done wakes the parent's assignee.
        later = self.new_task(self.lead, self.review, "审阅", "说明结论")
        self.app("room_user", {"kind": "status", "task": later, "status": "todo"})
        self.wake(self.review)
        child = self.new_task(self.lead, self.dev, "子任务", "说明", "--parent", first, "--blocks", first)
        self.assertEqual(self.task(first)["status"], "blocked")
        self.ok(self.dev, "task", "take", child)
        self.ok(self.dev, "task", "set", child, "--status", "done", "--note", "做完")
        self.assertEqual(self.task(first)["status"], "todo")
        # The dev finished the child itself, so neither the blocker nor the child wake reaches the dev.
        self.assertFalse([event for event in self.queue(self.dev) if event["kind"] in ("blockers", "children")])
        self.app("room_user", {"kind": "assign", "task": first, "to": self.review})
        self.wake(self.review)
        other = self.new_task(self.lead, self.dev, "子任务 2", "说明", "--parent", first, "--blocks", first)
        self.ok(self.dev, "task", "take", other)
        self.ok(self.dev, "task", "set", other, "--status", "done", "--note", "做完")
        self.assertEqual({event["kind"] for event in self.queue(self.review) if event["task"] == first}, {"blockers", "children"})
        # Several events for one member merge into a single packet with one entry per task.
        packet = self.wake(self.review)["packet"]
        self.assertEqual(packet.count(f"\n{first} "), 1)

    # Parents say why a task exists; only blockers hold up completion ----------------------------------------
    def test_open_children_do_not_block_completion(self):
        self.open()
        work = self.new_task(self.lead, self.dev, "实验")
        child = self.new_task(self.dev, self.review, "顺手修的 bug", "说明", "--parent", work)
        self.ok(self.dev, "task", "take", work)
        result = self.agent(self.dev, "task", "set", work, "--status", "done", "--note", "实验完成")
        self.assertTrue(result["ok"], result)
        self.assertEqual(self.task(work)["status"], "done")
        self.assertEqual(result["result"]["openChildren"], [child])
        self.assertIn(child, result["result"]["next"])
        # A task created with --blocks still holds its parent until it finishes.
        held = self.new_task(self.lead, self.dev, "写方法")
        blocker = self.new_task(self.dev, self.review, "先核对数据", "说明", "--parent", held, "--blocks", held)
        self.ok(self.dev, "task", "take", held)
        reply = self.agent(self.dev, "task", "set", held, "--status", "done", "--note", "写完")
        self.assertFalse(reply["ok"])
        self.assertEqual(reply["error"]["code"], "guard_done")
        self.assertIn(blocker, reply["error"]["message"])
        self.assertNotEqual(self.task(held)["status"], "done")
        # The room goal can be submitted with open subtasks; its acceptance card lists them for the user.
        result = self.ok(self.lead, "task", "set", "T-1", "--status", "done", "--note", "初稿写完")
        self.assertEqual(self.task("T-1")["status"], "in_review")
        self.assertEqual(set(result["openChildren"]), {child, held, blocker})
        card = next(card for card in self.room()["asks"] if card.get("gate") == "T-1" and card["state"] == "pending")
        self.assertIn("初稿写完", card["body"])
        for identifier in (child, held, blocker):
            self.assertIn(identifier, card["body"])

    def test_parent_can_be_none_or_changed_without_cycles(self):
        self.open()
        default = self.new_task(self.lead, self.dev, "实验")
        self.assertEqual(self.task(default)["parent"], "T-1")
        alone = self.new_task(self.lead, self.dev, "修 Room 的 bug", "说明", "--parent", "none")
        self.assertIsNone(self.task(alone)["parent"])
        # The creator and the assignee can move a task; nobody else can.
        self.ok(self.lead, "task", "set", alone, "--parent", "T-1")
        self.assertEqual(self.task(alone)["parent"], "T-1")
        self.ok(self.dev, "task", "set", alone, "--parent", "none")
        self.assertIsNone(self.task(alone)["parent"])
        self.assertEqual(self.task(alone)["status"], "todo", "moving a task leaves its status alone")
        self.assertEqual(self.error(self.review, "task", "set", alone, "--parent", "T-1"), "not_allowed")
        # No cycles: not under itself or under one of its own descendants.
        child = self.new_task(self.dev, self.dev, "子任务", "说明", "--parent", default)
        grandchild = self.new_task(self.dev, self.review, "孙任务", "说明", "--parent", child)
        self.assertEqual(self.error(self.lead, "task", "set", default, "--parent", default), "invalid_parent")
        self.assertEqual(self.error(self.lead, "task", "set", default, "--parent", grandchild), "invalid_parent")
        self.assertEqual(self.task(default)["parent"], "T-1")
        self.assertEqual(self.error(self.lead, "task", "set", "T-1", "--parent", default), "not_allowed")
        self.assertEqual(self.error(self.lead, "task", "set", default, "--parent", "T-99"), "invalid_parent")
        # The new parent must be the goal, the sender's own task, or one the sender can assign along its routes.
        mine = self.new_task(self.lead, self.lead, "Lead 自己的任务")
        self.assertEqual(self.error(self.dev, "task", "set", grandchild, "--parent", mine), "not_allowed")
        self.ok(self.dev, "task", "set", grandchild, "--parent", alone)
        self.assertEqual(self.task(grandchild)["parent"], alone)
        self.ok(self.lead, "task", "set", mine, "--parent", grandchild)
        # A status change and a move in one call; neither applies when the other is refused.
        self.assertEqual(self.error(self.dev, "task", "set", child, "--status", "in_review", "--parent", "none"), "guard_review")
        self.assertEqual(self.task(child)["parent"], default)
        self.ok(self.dev, "task", "take", child)
        self.ok(self.dev, "task", "set", child, "--status", "done", "--note", "做完", "--parent", "none")
        self.assertEqual((self.task(child)["status"], self.task(child)["parent"]), ("done", None))
        self.assertEqual(self.error(self.dev, "task", "set", alone), "usage")
        # The collaboration notes and the command help explain the default parent and both options.
        notes = "\n".join(load_room().context_lines(self.root, None, "cmd"))
        self.assertIn("--parent T-n|none", notes)
        self.assertIn("task set T-n --parent", notes)
        self.assertIn("default", notes.lower())
        for step in ("new", "set"):
            help_text = subprocess.run([sys.executable, self.root / "exchange.approval.py", "--as", self.dev, "task", step, "--help"],
                                       encoding="utf8", capture_output=True, env=self.env(), timeout=20).stdout
            self.assertIn("none", help_text, step)

    def test_paused_room_keeps_events_and_resume_drains_them(self):
        self.open()
        self.app("room_state", {"state": "paused"})
        self.new_task(self.lead, self.dev)
        self.assertIsNone(self.app("room_wake_begin", {"member": self.dev})["packet"])
        self.assertEqual(len(self.queue(self.dev)), 1)
        self.app("room_state", {"state": "open"})
        self.assertIsNotNone(self.wake(self.dev)["packet"])

    def test_wake_receipts_survive_lost_replies_and_refusals(self):
        self.open()
        self.new_task(self.lead, self.dev)
        begin = self.app("room_wake_begin", {"member": self.dev})
        # A second scheduler (duplicate click, second window) cannot stage the same events again.
        self.assertTrue(self.app("room_wake_begin", {"member": self.dev}).get("busy"))
        # The terminal refused (draft or attached): events stay queued and the receipt is released.
        self.app("room_wake_release", {"member": self.dev, "receipt": begin["receipt"], "reason": "attached"})
        self.assertEqual(len(self.queue(self.dev)), 1)
        self.assertEqual(self.room()["members"][self.dev]["flag"], "attached")
        self.app("read", {"observed": {self.dev: ["running", "d" * 32]}})
        self.assertIsNone(self.room()["members"][self.dev]["flag"])
        begin = self.app("room_wake_begin", {"member": self.dev})
        self.app("room_wake_finish", {"member": self.dev, "receipt": begin["receipt"], "outcome": "uncertain"})
        self.assertNotEqual(self.app("room_wake_finish", {"member": self.dev, "receipt": begin["receipt"], "outcome": "submitted"},
                                     check=False).returncode, 0)
        self.assertIn({"kind": "uncertain", "member": self.dev}, self.room()["needs"])

    def test_abandoned_wake_lease_becomes_uncertain_without_replaying_events(self):
        self.open()
        self.new_task(self.lead, self.dev)
        begin = self.app("room_wake_begin", {"member": self.dev})
        path = self.root / "room/queues.json"
        queues = json.loads(path.read_text())
        queues[self.dev]["staged"]["at"] = int(time.time()) - 121
        path.write_text(json.dumps(queues))
        poll = self.app("room_queue")
        self.assertFalse(poll["members"][self.dev]["staged"])
        self.assertFalse(poll["members"][self.dev]["waking"])
        state = self.room()["members"][self.dev]
        self.assertEqual(state["flag"], "uncertain")
        stored = json.loads(path.read_text())[self.dev]
        self.assertEqual(stored["uncertainWakes"][-1]["receipt"], begin["receipt"])
        self.assertEqual(len(stored["uncertainWakes"][-1]["events"]), 1)
        self.assertIsNone(self.app("room_wake_begin", {"member": self.dev})["packet"])
        self.assertNotEqual(self.app("room_wake_finish", {"member": self.dev, "receipt": begin["receipt"], "outcome": "submitted"}, check=False).returncode, 0)
        self.new_task(self.lead, self.dev, "new event")
        next_wake = self.app("room_wake_begin", {"member": self.dev})
        self.assertEqual(next_wake["events"], 1)
        self.assertNotEqual(next_wake["receipt"], begin["receipt"])

    # Guards ------------------------------------------------------------------------------------------
    def test_wait_guards(self):
        self.open()
        work = self.new_task(self.lead, self.dev, "写方法", "提交文件路径和验证截图")
        self.ok(self.dev, "task", "take", work)
        self.assertEqual(self.error(self.dev, "task", "set", work, "--status", "in_review"), "guard_review")
        self.assertEqual(self.error(self.dev, "task", "set", work, "--status", "blocked"), "guard_blocked")
        self.assertEqual(self.error(self.dev, "task", "set", work, "--status", "done"), "guard_done")
        self.assertEqual(self.error(self.dev, "task", "set", work, "--status", "done", "--note", "验证截图见附件"), "guard_done")
        self.assertEqual(self.error(self.dev, "task", "set", work, "--status", "done", "--artifact", str(self.artifact)), "guard_done")
        self.assertEqual(self.error(self.dev, "task", "set", work, "--status", "done", "--note", "x", "--artifact", "relative.md"),
                         "invalid_artifact")
        self.assertEqual(self.error(self.dev, "task", "set", work, "--status", "done", "--note", "x", "--artifact", "/nope/file.md"),
                         "missing_artifact")
        # A review task held by someone else is a valid review path.
        review = self.new_task(self.dev, self.review, "审阅方法", "给出结论")
        self.ok(self.dev, "task", "set", work, "--status", "in_review", "--review-by", review)
        self.ok(self.dev, "task", "set", work, "--status", "in_progress")
        # A real blocker is a valid wait.
        self.ok(self.dev, "task", "set", work, "--status", "blocked", "--blocked-by", review)
        self.assertEqual(self.error(self.dev, "task", "set", work, "--status", "blocked", "--blocked-by", work), "invalid_blocker")
        self.ok(self.review, "task", "take", review)
        self.ok(self.review, "task", "set", review, "--status", "done", "--note", "结论：可以")
        self.assertEqual(self.task(work)["status"], "todo")
        self.ok(self.dev, "task", "take", work)
        self.ok(self.dev, "task", "set", work, "--status", "done", "--note", "验证截图在文件旁", "--artifact", str(self.artifact))
        self.assertEqual(self.task(work)["status"], "done")
        # Only the user accepts the room goal: an agent marking it done raises a confirmation instead.
        self.ok(self.lead, "task", "set", "T-1", "--status", "done", "--note", "初稿完成", "--artifact", str(self.artifact))
        room = self.room()
        self.assertEqual(self.task("T-1")["status"], "in_review")
        [card] = [card for card in room["asks"] if card["state"] == "pending"]
        self.assertEqual((card["kind"], card["gate"], card["task"]), ("confirm", "T-1", "T-1"))
        self.app("room_answer", {"ask": card["id"], "action": "accept"})
        self.assertEqual(self.task("T-1")["status"], "done")

    def test_parent_waits_only_on_blockers(self):
        self.open()
        self.new_task(self.lead, self.dev, "实验", "说明", "--blocks", "T-1")
        self.assertEqual(self.error(self.lead, "task", "set", "T-1", "--status", "done", "--note", "x"), "guard_done")
        self.new_task(self.lead, self.dev, "顺手的整理")
        self.assertEqual(self.task("T-1")["status"], "blocked")

    # Liveness ----------------------------------------------------------------------------------------
    # Liveness runs on the exchange's observation of each member; the clock is set per observation.
    def awaiting(self, member):
        return json.loads((self.root / "room/queues.json").read_text()).get(member, {}).get("awaiting")

    def observe_at(self, member, state, token, at):
        module = load_room()
        module.stamp = lambda: at
        module.observe(self.root, json.loads((self.root / "members.json").read_text()), self.routes, {member: [state, token]})

    def quiet_turn(self, member, before, after):
        """A woken member works briefly, its turn ends with a Stop and it stays idle past the settle and recheck delays."""
        start = self.awaiting(member)["at"]
        self.observe_at(member, "running", before, start + 5)
        for offset in (20, 32, 45, 60, 80):
            self.observe_at(member, "idle", after, start + offset)

    def test_liveness_continues_twice_then_flags(self):
        self.open()
        self.new_task(self.lead, self.dev)
        token = "a" * 32
        self.wake(self.dev, token=token)
        for round_ in range(3):
            following = f"{round_ + 1:032x}"
            self.quiet_turn(self.dev, token, following)
            token = following
            events = self.queue(self.dev)
            if round_ < 2:
                self.assertEqual([event["kind"] for event in events], ["continue"], round_)
                self.assertIn("没有更新任务", self.wake(self.dev, token=token)["packet"])
            else:
                self.assertEqual(events, [])
                self.assertEqual(self.room()["members"][self.dev]["flag"], "stalled")
                self.assertIn({"kind": "stalled", "member": self.dev}, self.room()["needs"])
        # Progress clears the flag.
        self.ok(self.dev, "task", "take", "T-2")
        self.app("read", {"observed": {self.dev: ["idle", token]}})
        self.assertIsNone(self.room()["members"][self.dev]["flag"])

    def test_liveness_ignores_short_idle_between_tool_calls(self):
        self.open()
        work = self.new_task(self.lead, self.dev)
        self.wake(self.dev, token="a" * 32)
        start = self.awaiting(self.dev)["at"]
        # Idle samples between tool calls or while thinking, spaced wider than the recheck delay, then more work.
        for offset, state in ((5, "running"), (11, "idle"), (28, "idle"), (33, "running"), (40, "idle"), (58, "idle"), (63, "running")):
            self.observe_at(self.dev, state, "a" * 32, start + offset)
        self.assertEqual(self.queue(self.dev), [])
        self.assertIsNotNone(self.awaiting(self.dev))
        # Its progress lands later in the same round, before the turn ends: no nudge.
        self.ok(self.dev, "task", "take", work)
        for offset in (60, 72, 85, 100):
            self.observe_at(self.dev, "idle", "b" * 32, start + offset)
        self.assertEqual(self.queue(self.dev), [])
        self.assertIsNone(self.awaiting(self.dev))

    def test_liveness_checks_progress_again_before_the_nudge(self):
        self.open()
        work = self.new_task(self.lead, self.dev)
        self.wake(self.dev, token="a" * 32)
        start = self.awaiting(self.dev)["at"]
        self.observe_at(self.dev, "running", "a" * 32, start + 5)
        for offset in (20, 32):
            self.observe_at(self.dev, "idle", "b" * 32, start + offset)
        self.assertEqual(self.queue(self.dev), [], "the nudge waits for one more look")
        # The member's update is written a little after its turn ended.
        self.ok(self.dev, "task", "take", work)
        self.observe_at(self.dev, "idle", "b" * 32, start + 60)
        self.assertEqual(self.queue(self.dev), [])
        self.assertIsNone(self.awaiting(self.dev))
        # A nudge already queued is dropped once the member makes progress after it.
        time.sleep(1.1)
        self.ok(self.lead, "send", "--to", self.dev, "--text", "看一下数据")
        self.wake(self.dev, token="b" * 32)
        self.quiet_turn(self.dev, "b" * 32, "c" * 32)
        self.assertEqual([event["kind"] for event in self.queue(self.dev)], ["continue"])
        self.ok(self.dev, "task", "say", work, "--text", "数据已核对")
        self.observe_at(self.dev, "idle", "c" * 32, int(time.time()) + 200)
        self.assertEqual(self.queue(self.dev), [])

    def test_liveness_leaves_finished_and_waiting_members_alone(self):
        self.open()
        work = self.new_task(self.lead, self.dev, "实验")
        other = self.new_task(self.lead, self.review, "复核")
        self.ok(self.dev, "task", "take", work)
        token = "a" * 32
        def quiet_round(label):
            # The state is set before this wake, so the round itself records no progress.
            time.sleep(1.1)
            self.ok(self.lead, "send", "--to", self.dev, "--text", label)
            nonlocal token
            self.wake(self.dev, token=token)
            following = uuid.uuid4().hex
            self.quiet_turn(self.dev, token, following)
            token = following
            self.assertEqual([event["kind"] for event in self.queue(self.dev)], [], label)
        self.ok(self.dev, "task", "set", work, "--status", "blocked", "--blocked-by", other)
        quiet_round("blocked by another task")
        self.ok(self.dev, "task", "set", work, "--status", "in_progress")
        self.ok(self.dev, "ask", "--task", work, "--kind", "confirm", "--title", "要换数据集吗")
        quiet_round("waiting on the user's card")
        card = next(card["id"] for card in self.room()["asks"] if card["state"] == "pending")
        self.app("room_answer", {"ask": card, "action": "accept"})
        self.ok(self.review, "task", "take", other)
        self.ok(self.review, "task", "set", other, "--status", "done", "--note", "已复核")
        self.ok(self.dev, "task", "set", work, "--status", "done", "--note", "测试通过", "--artifact", str(self.artifact))
        quiet_round("nothing left to do")

    def test_progress_resets_liveness(self):
        self.open()
        work = self.new_task(self.lead, self.dev)
        self.wake(self.dev, token="a" * 32)
        self.app("read", {"observed": {self.dev: ["running", "a" * 32]}})
        self.ok(self.dev, "task", "take", work)
        self.app("read", {"observed": {self.dev: ["idle", "b" * 32]}})
        self.assertEqual(self.queue(self.dev), [])
        self.assertIsNone(self.room()["members"][self.dev]["flag"])

    # Watchdog ----------------------------------------------------------------------------------------
    def fake_claude(self, reply):
        script = self.bin / "claude"
        log = Path(self.home) / "claude-calls"
        script.write_text(f"#!/bin/sh\necho call >> {log}\ncat <<'JSON'\n{json.dumps(reply, ensure_ascii=False)}\nJSON\n")
        script.chmod(script.stat().st_mode | stat.S_IEXEC)
        return log

    def quiet(self, seconds=100):
        # Quiet since a moment ago, as if the room had been still for the watchdog delay.
        path = self.root / "room/watchdog.json"
        record = json.loads(path.read_text()) if path.exists() else {}
        record["quietSince"] = int(time.time()) - seconds
        path.write_text(json.dumps(record))

    def observe_idle(self):
        return self.app("read", {"observed": {member: ["idle", "c" * 32] for member in (self.lead, self.dev, self.review)}})

    def run_watchdog(self):
        subprocess.run([sys.executable, self.root / "room.py", "watchdog", self.root], env=self.env(), timeout=30, check=True)
        return json.loads((self.root / "room/watchdog.json").read_text())

    def test_watchdog_runs_once_per_state_and_stays_within_its_permissions(self):
        self.app("hosts_save", {"hosts": []}, check=False)
        (self.root / "monitor.json").write_text(json.dumps({"enabled": True, "provider": "claude"}))
        self.open()
        work = self.new_task(self.lead, self.dev)
        for member in (self.lead, self.dev):
            self.ok(member, "room")  # reading the room consumes the queued events
        log = self.fake_claude({"checks": [
            {"task": work, "verdict": "reopen", "comment": "没有产出，请先跑小规模实验"},
            {"task": "T-1", "verdict": "answer", "comment": "我替用户回答"},
            {"task": "T-99", "verdict": "reopen", "comment": "不存在的任务"},
        ], "charter": [{"member": self.dev, "text": "自行决定改用新数据集"}]})
        # Someone is running: no watchdog.
        self.app("read", {"observed": {self.lead: ["running", "c" * 32], self.dev: ["idle", "c" * 32], self.review: ["idle", "c" * 32]}})
        self.assertFalse((self.root / "room/watchdog.json").exists() and json.loads((self.root / "room/watchdog.json").read_text()).get("fingerprint"))
        self.observe_idle()
        self.quiet()
        self.observe_idle()
        record = json.loads((self.root / "room/watchdog.json").read_text())
        self.assertEqual(record["status"], "pending")
        record = self.run_watchdog()
        self.assertEqual(record["status"], "done")
        self.assertEqual(log.read_text().count("call"), 1)
        verdicts = {item.get("task"): item["verdict"] for item in record["actions"]}
        # T-1 has an open child, so its lead is waiting; the model's attempt to answer for the user is rejected.
        self.assertEqual((verdicts[work], verdicts["T-1"]), ("reopen", "wait"))
        self.assertNotIn("T-99", verdicts)
        self.assertEqual(sorted(item["reason"] for item in record["rejected"]), ["not allowed", "task closed or unknown"])
        thread = (self.root / "room/tasks" / (work + ".thread.jsonl")).read_text()
        self.assertIn("没有产出，请先跑小规模实验", thread)
        room = self.room()
        self.assertTrue(any(card["source"] == "watchdog" and "未询问" in card["title"] for card in room["asks"]))
        self.assertFalse(any(card["state"] not in ("pending",) and card["source"] == "watchdog" for card in room["asks"]))
        self.assertIn("watchdog", [event["kind"] for event in self.queue(self.dev)])
        # The same state is not checked again.
        self.ok(self.dev, "room")
        before = record["fingerprint"]
        self.observe_idle()
        self.quiet()
        self.observe_idle()
        after = json.loads((self.root / "room/watchdog.json").read_text())
        self.assertEqual(after["fingerprint"], before)
        self.assertEqual(after["status"], "done")
        self.assertEqual(log.read_text().count("call"), 1)

    def test_watchdog_cannot_answer_cards_or_change_the_room(self):
        module = load_room()
        self.open()
        work = self.new_task(self.lead, self.dev)
        self.ok(self.dev, "task", "take", work)
        self.ok(self.dev, "ask", "--task", work, "--kind", "choose", "--title", "方向", "--option", "A", "--option", "B")
        members = json.loads((self.root / "members.json").read_text())
        room = module.Room(self.root, members, self.routes)
        applied, rejected = module.apply_watchdog(room, [
            {"task": work, "verdict": "reopen", "comment": "继续"},
            {"task": work, "verdict": "answer", "choice": 0},
            {"verdict": "budget", "wakes": 9999},
            {"verdict": "close"},
            {"task": "T-1", "verdict": "assign", "to": self.review},
        ])
        room.commit()
        self.assertEqual(applied, [])
        self.assertEqual(len(rejected), 5)
        state = self.room()
        self.assertEqual(state["state"], "open")
        self.assertEqual(state["budget"]["wakes"], 80)
        [card] = [card for card in state["asks"] if card["task"] == work]
        self.assertEqual(card["state"], "pending")
        with self.assertRaises(module.RoomError):
            module.transition(dict(card), "answer", "watchdog", {"choice": 0})

    def test_watchdog_without_monitor_still_applies_rules(self):
        self.open()
        work = self.new_task(self.lead, self.dev)
        self.ok(self.lead, "room")
        self.ok(self.dev, "room")
        self.observe_idle()
        self.quiet()
        self.observe_idle()
        record = self.run_watchdog()
        self.assertIn("Monitor 未启用", record["error"])
        self.assertIn((work, "reopen"), [(item.get("task"), item["verdict"]) for item in record["actions"]])

    # Budget ------------------------------------------------------------------------------------------
    def test_budget_warns_then_pauses_and_resume_needs_room(self):
        self.open(budget={"wakes": 3, "hours": None, "warn": 0.6, "quotaFloor": 10})
        for index in range(3):
            self.new_task(self.lead, self.dev, f"任务 {index}")
            self.wake(self.dev)
        room = self.room()
        self.assertTrue(any(row["kind"] == "budget" and "%" in row["text"] for row in room["activity"]))
        self.assertEqual((room["state"], room["pauseReason"]), ("paused", "budget"))
        self.assertIn({"kind": "budget"}, room["needs"])
        self.new_task(self.lead, self.dev, "更多")
        self.assertIsNone(self.app("room_wake_begin", {"member": self.dev})["packet"])
        self.assertNotEqual(self.app("room_state", {"state": "open"}, check=False).returncode, 0)
        self.app("room_settings", {"budget": {"wakes": 10, "hours": None, "warn": 0.8, "quotaFloor": 10}})
        self.app("room_state", {"state": "open"})
        self.assertIsNotNone(self.wake(self.dev)["packet"])

    # Back-and-forth limit ----------------------------------------------------------------------------
    def test_back_and_forth_pauses_the_pair_with_a_choice(self):
        self.open(pingPong=3)
        for index in range(3):
            self.ok(self.dev, "send", "--to", self.review, "--text", f"我认为用方案 A（{index}）")
            self.wake(self.review)
        reply = self.ok(self.dev, "send", "--to", self.review, "--text", "还是方案 A")
        self.assertIn("paused", reply["next"])
        self.assertEqual(self.error(self.dev, "send", "--to", self.review, "--text", "再说一次"), "pair_paused")
        card = next(card for card in self.room()["asks"] if card["pair"])
        self.assertEqual(card["kind"], "choose")
        self.assertIn("方案 A", card["options"][0] + card["options"][1])
        self.app("room_answer", {"ask": card["id"], "action": "answer", "choice": 0})
        self.ok(self.dev, "send", "--to", self.review, "--text", "好的，按 A 做")
        self.assertIn("decision", [event["kind"] for event in self.queue(self.dev)])

    def test_progress_resets_the_discussion_count(self):
        self.open(pingPong=2)
        work = self.new_task(self.lead, self.dev)
        self.ok(self.dev, "send", "--to", self.review, "--text", "1")
        self.ok(self.dev, "send", "--to", self.review, "--text", "2")
        self.ok(self.dev, "task", "take", work)
        self.ok(self.dev, "task", "set", work, "--status", "done", "--note", "完成", "--artifact", str(self.artifact))
        self.ok(self.dev, "send", "--to", self.review, "--text", "3")
        self.ok(self.dev, "send", "--to", self.review, "--text", "4")
        self.assertFalse(any(card["pair"] for card in self.room()["asks"]))

    # Decision cards ----------------------------------------------------------------------------------
    def test_decision_references_are_scoped_to_one_card_and_round(self):
        rid = self.open()["id"]
        path = str(self.artifact)
        link = "https://example.org/figure/2"
        ask = self.ok(self.lead, "ask", "--task", "T-1", "--title", "实验方案", "--kind", "choose", "--option", "甲", "--option", "乙",
                      "--ref", link, "原论文", "--item-ref", "2", path, "复现实验", "--ref-text", "摘要", "**乙** 更稳")["id"]
        refs = [{"path": link, "label": "原论文"}, {"path": path, "label": "复现实验", "item": 1}, {"label": "摘要", "text": "**乙** 更稳"}]
        self.assertEqual(self.room()["asks"][0]["references"], refs)
        self.assertEqual(self.app("room_view", {"ask": ask})["card"]["references"], refs)
        query = {"roomId": rid, "task": "T-1", "ask": ask, "artifact": path}
        self.assertEqual(self.app("room_view", query), {"registered": True, "ask": ask, "room": None})
        # Another card on the same task and an unrelated whiteboard entry must not authorize this read.
        other = self.ok(self.lead, "ask", "--task", "T-1", "--title", "另一个问题")["id"]
        note = self.bin / "unrelated.md"
        note.write_text("not a reference")
        self.ok(self.lead, "note", "--text", "白板", "--artifact", str(note))
        for change in ({"ask": other}, {"ask": None}, {"ask": "../A-1"}, {"task": "T-2"}, {"task": None},
                       {"artifact": str(note)}, {"artifact": link}, {"roomId": str(uuid.uuid4())}, {"roomId": None}):
            self.assertNotEqual(self.app("room_view", {**query, **change}, check=False).returncode, 0, change)
        self.assertNotEqual(self.app("room_view", {"roomId": rid, "task": "T-1", "artifact": path}, check=False).returncode, 0)
        self.artifact.write_text("New data")  # unbound reference, not a condition of approval
        self.app("room_answer", {"ask": ask, "action": "answer", "choice": 0})
        self.app("room_state", {"state": "closed"})
        current = self.open()["id"]
        self.assertEqual(self.ok(self.lead, "ask", "--task", "T-1", "--title", "新轮次")["id"], ask)
        self.assertNotEqual(self.app("room_view", {**query, "roomId": current}, check=False).returncode, 0)
        self.assertEqual(self.app("room_view", query)["ask"], ask)
        self.artifact.unlink()
        self.artifact.symlink_to(note)
        self.assertNotEqual(self.app("room_view", query, check=False).returncode, 0)

    def test_reference_validation_is_atomic(self):
        self.open()
        path = str(self.artifact)
        for args in (["--ref", "../relative"], ["--ref", "https://user:test@example.org"], ["--ref", "file:///tmp/file"],
                     ["--ref", self.home], ["--ref", path, "x" * 81], ["--ref", path, "label", "extra"],
                     ["--ref-text", "title", ""], ["--ref-text", "title", "x" * 1601], ["--item-ref", "1", path],
                     ["--kind", "questions", "--question", "test", "--item-ref", "2", path],
                     ["--kind", "checklist", "--item", "test", "--item-ref", "0", path],
                     [arg for i in range(7) for arg in ("--ref", f"https://example.org/{i}")]):
            self.assertEqual(self.error(self.lead, "ask", "--task", "T-1", "--title", "test", *args), "invalid_reference")
        self.assertFalse(self.room()["asks"])
        self.ok(self.lead, "ask", "--task", "T-1", "--title", "test", "--ref", path, "--ref", path)
        self.assertEqual(self.room()["asks"][0]["references"], [{"path": path}])

    def test_reference_gate_binding_and_lazy_compare(self):
        rid = self.open()["id"]
        path = str(self.artifact)
        ask = self.ok(self.lead, "ask", "--task", "T-1", "--title", "批准", "--file", path)["id"]
        query = {"roomId": rid, "ask": ask, "task": "T-1", "artifact": path}
        binding = self.app("room_view", {"ask": ask})["card"]["file"]
        self.assertEqual(self.app("room_view", query)["sha256"], binding["sha256"])
        # Same length and timestamp, and no observation poll between preview and answer.
        info = self.artifact.stat()
        self.artifact.write_text("edited\n")
        os.utime(path, ns=(info.st_atime_ns, info.st_mtime_ns))
        self.assertNotEqual(self.app("room_answer", {"ask": ask, "action": "accept"}, check=False).returncode, 0)
        self.assertEqual(self.app("room_view", {"ask": ask})["card"]["state"], "expired")
        right = self.bin / "alt.md"
        right.write_text("new version")
        pair = self.ok(self.lead, "ask", "--task", "T-1", "--title", "比较", "--kind", "compare", "--left", path, "--right", str(right))["id"]
        for file in (path, str(right)):
            self.assertEqual(self.app("room_view", {**query, "ask": pair, "artifact": file})["ask"], pair)
        self.assertNotIn("compare", self.app("room_view", {"ask": pair, "includeDiff": False}))
        self.assertIn("+new version", self.app("room_view", {"ask": pair})["compare"]["diff"])
        self.ok(self.lead, "ask", "--withdraw", pair)
        self.ok(self.lead, "task", "set", "T-1", "--status", "done", "--note", "好了", "--artifact", path, "--artifact", str(right))
        gate = next(card for card in self.room()["asks"] if card["gate"])
        self.assertEqual(gate["references"], [{"path": path}, {"path": str(right)}])
        self.assertTrue(self.app("room_view", {**query, "ask": gate["id"]})["registered"])

    def test_short_card_recovers_complete_references(self):
        self.open()
        args = [field for i in range(6) for field in ("--ref-text", f"证据 {i}", "试" * 1600)]
        for i in range(5):
            self.ok(self.lead, "ask", "--task", "T-1", "--title", str(i), *args)
        room = self.room()
        self.assertLessEqual(len(json.dumps(room, ensure_ascii=False).encode()), 96 * 1024)
        self.assertEqual(len(room["asks"]), 5)
        for card in room["asks"]:
            self.assertTrue(card["short"])
            self.assertFalse(card.get("references"))
        full = self.app("room_view", {"ask": room["asks"][0]["id"]})["card"]
        self.assertEqual(full["references"][-1], {"label": "证据 5", "text": "试" * 1600})

    def test_request_references_is_idempotent_and_only_the_creator_can_supplement(self):
        rid = self.open()["id"]
        work = self.new_task(self.lead, self.dev)
        ask = self.ok(self.dev, "ask", "--task", work, "--title", "选一种", "--kind", "choose", "--option", "甲", "--option", "乙")["id"]
        mid = str(uuid.uuid4())
        payload = {"kind": "requestReferences", "roomId": rid, "task": work, "ask": ask, "to": self.dev,
                   "text": "请附上乙的实验结果", "messageId": mid, "referenceVersion": 0}
        for patch in ({"roomId": str(uuid.uuid4())}, {"to": self.review}, {"ask": "A-2"}, {"task": "T-1"}, {"text": ""},
                      {"text": "x"*241}, {"messageId": "../bad"}, {"referenceVersion": 1}):
            self.assertNotEqual(self.app("room_user", {**payload, **patch}, check=False).returncode, 0)
        self.assertTrue(self.room()["asks"][0]["canRequestReferences"])
        for _ in range(2):
            reply = self.app("room_user", payload)
            self.assertEqual(reply["messageId"], mid)
            self.assertEqual(reply["room"]["asks"][0]["referenceRequest"]["text"], payload["text"])
        for patch in ({"messageId": str(uuid.uuid4())}, {"text": "different"}):
            self.assertNotEqual(self.app("room_user", {**payload, **patch}, check=False).returncode, 0)
        self.assertEqual(len([e for e in self.queue(self.dev) if e.get("ask") == ask and e["kind"] == "user"]), 1)
        self.assertIn(f"ask --supply {ask} {mid}", self.wake(self.dev)["packet"])
        self.assertIn(mid, json.dumps(self.ok(self.dev, "room")))
        args = ["ask", "--supply", ask, mid, "--item-ref", "2", str(self.artifact), "复现"]
        self.assertEqual(self.error(self.review, *args), "invalid_supply")
        self.assertEqual(self.error(self.dev, "ask", "--supply", ask, str(uuid.uuid4()), "--ref", str(self.artifact)), "invalid_supply")
        for extra in (["--withdraw", ask], ["--title", "change question"], ["--file", str(self.artifact)]):
            self.assertEqual(self.error(self.dev, *args, *extra), "invalid_supply")
        self.assertEqual(self.ok(self.dev, *args)["id"], ask)
        self.assertEqual(self.error(self.dev, *args), "invalid_supply")
        self.assertNotEqual(self.app("room_user", payload, check=False).returncode, 0)
        [card] = self.room()["asks"]
        self.assertFalse(card.get("referenceRequest"))
        self.assertEqual(card["recentReferences"], 1)
        self.assertEqual(card["references"], [{"item": 1, "path": str(self.artifact), "label": "复现"}])
        self.assertEqual((card["title"], card["state"], card["options"], card["referenceVersion"]), ("选一种", "pending", ["甲", "乙"], 1))
        self.assertEqual(self.task(work)["status"], "in_review")
        answer = {"ask": ask, "action": "answer", "choice": 0}
        self.assertNotEqual(self.app("room_answer", answer, check=False).returncode, 0, "review newly added references before answering")
        self.app("room_answer", {**answer, "referenceVersion": 1})
        self.assertNotEqual(self.app("room_user", {**payload, "referenceVersion": 1}, check=False).returncode, 0)
        self.assertEqual(self.error(self.dev, *args), "invalid_supply")

    def test_decision_can_be_answered_while_reference_request_is_pending(self):
        rid = self.open()["id"]
        ask = self.ok(self.lead, "ask", "--task", "T-1", "--title", "继续？")["id"]
        mid = str(uuid.uuid4())
        payload = {"kind": "requestReferences", "task": "T-1", "ask": ask, "to": self.lead,
                   "text": "补截图", "messageId": mid, "referenceVersion": 0}
        self.app("room_user", payload)
        self.app("room_answer", {"ask": ask, "action": "reject", "note": "下次再做"})
        self.assertFalse(any(e.get("ask") == ask and e["kind"] == "user" for e in self.queue(self.lead)))
        self.assertNotIn("referenceRequest", self.app("room_view", {"ask": ask})["card"])
        args = ["ask", "--supply", ask, mid, "--ref", str(self.artifact)]
        self.assertEqual(self.error(self.lead, *args), "invalid_supply")
        self.app("room_state", {"state": "closed", "roomId": rid})
        self.open()
        self.assertEqual(self.ok(self.lead, "ask", "--task", "T-1", "--title", "新问题")["id"], ask)
        self.app("room_user", {**payload, "messageId": str(uuid.uuid4())})
        self.assertEqual(self.error(self.lead, *args), "invalid_supply")

    def test_finished_reference_request_never_replays_after_explicit_refusal(self):
        self.open()
        ask = self.ok(self.lead, "ask", "--task", "T-1", "--title", "继续？")["id"]
        mid = str(uuid.uuid4())
        self.app("room_user", {"kind": "requestReferences", "task": "T-1", "ask": ask, "to": self.lead,
                               "text": "补截图", "messageId": mid, "referenceVersion": 0})
        begin = self.app("room_wake_begin", {"member": self.lead})
        self.assertIn(mid, begin["packet"])
        self.app("room_answer", {"ask": ask, "action": "reject", "note": "下次再做"})
        self.app("room_wake_release", {"member": self.lead, "receipt": begin["receipt"], "reason": "busy"})
        retry = self.app("room_wake_begin", {"member": self.lead})
        self.assertNotIn(mid, retry["packet"])
        self.assertIn("下次再做", retry["packet"])
        self.assertIn("T-1", retry["packet"])

    def test_lost_receipt_keeps_original_request_for_inspection_only(self):
        self.open()
        ask = self.ok(self.lead, "ask", "--task", "T-1", "--title", "继续？")["id"]
        mid = str(uuid.uuid4())
        self.app("room_user", {"kind": "requestReferences", "task": "T-1", "ask": ask, "to": self.lead,
                               "text": "补截图", "messageId": mid, "referenceVersion": 0})
        begin = self.app("room_wake_begin", {"member": self.lead})
        self.ok(self.lead, "ask", "--supply", ask, mid, "--ref-text", "截图说明", "说明")
        self.app("room_wake_finish", {"member": self.lead, "receipt": begin["receipt"], "outcome": "uncertain"})
        stored = json.loads((self.root / "room/queues.json").read_text())[self.lead]
        self.assertIn(mid, json.dumps(stored["uncertainWakes"][-1]["events"]))
        self.assertIsNone(self.app("room_wake_begin", {"member": self.lead})["packet"])

    def test_diff_bounds_long_lines_and_refuses_replaced_symlinks(self):
        self.open()
        right = self.bin / "after.md"
        right.write_text("x" * 380000)
        pair = self.ok(self.lead, "ask", "--task", "T-1", "--title", "比较", "--kind", "compare",
                       "--left", str(self.artifact), "--right", str(right))["id"]
        diff = self.app("room_view", {"ask": pair})["compare"]
        self.assertLess(len(json.dumps(diff).encode()), 100 * 1024)
        self.assertTrue(diff["truncated"])
        right.unlink()
        right.symlink_to(self.artifact)
        self.assertEqual(self.app("room_view", {"ask": pair})["compare"]["kind"], "files")
        self.assertEqual(self.error(self.lead, "ask", "--task", "T-1", "--title", "绑定", "--file", str(right)), "invalid_ask")
        right.unlink()
        right.write_bytes(self.artifact.read_bytes())
        bound = self.ok(self.lead, "ask", "--task", "T-1", "--title", "绑定", "--file", str(right))["id"]
        right.unlink()
        right.symlink_to(self.artifact)
        self.assertNotEqual(self.app("room_answer", {"ask": bound, "action": "accept"}, check=False).returncode, 0)
        self.assertEqual(self.app("room_view", {"ask": bound})["card"]["state"], "expired")

    def test_card_state_machine(self):
        self.open()
        work = self.new_task(self.lead, self.dev)
        self.ok(self.dev, "task", "take", work)
        cards = {}
        for kind, extra in (("confirm", ["--file", str(self.artifact)]), ("choose", ["--option", "A", "--option", "B", "--recommend", "2"]),
                            ("questions", ["--question", "期刊？", "--question", "截止？"]), ("checklist", ["--item", "图 1", "--item", "表 2"]),
                            ("verdicts", ["--item", "意见 1", "--item", "意见 2"]),
                            ("compare", ["--left", str(self.artifact), "--right", str(self.artifact)])):
            cards[kind] = self.ok(self.dev, "ask", "--task", work, "--kind", kind, "--title", f"{kind} 卡", "--then", "wake-on-accept", *extra)["id"]
        self.assertEqual(self.task(work)["status"], "in_review")
        self.assertEqual(self.error(self.dev, "ask", "--task", work, "--kind", "choose", "--title", "x", "--option", "A"), "invalid_ask")
        self.assertEqual(self.error(self.review, "ask", "--task", work, "--title", "x"), "not_assignee")
        recommend = next(card for card in self.room()["asks"] if card["id"] == cards["choose"])["recommend"]
        self.assertEqual(recommend, 1)
        # Invalid answers leave the card pending.
        for payload in ({"ask": cards["confirm"], "action": "reject"}, {"ask": cards["questions"], "action": "answer", "answers": ["JMLR"]},
                        {"ask": cards["verdicts"], "action": "answer", "verdicts": [{"verdict": "accept"}]},
                        {"ask": cards["choose"], "action": "answer", "choice": 7}, {"ask": cards["checklist"], "action": "accept"}):
            self.assertNotEqual(self.app("room_answer", payload, check=False).returncode, 0, payload)
        self.app("room_answer", {"ask": cards["choose"], "action": "answer", "choice": 1})
        self.app("room_answer", {"ask": cards["questions"], "action": "answer", "answers": ["JMLR", "三月"]})
        self.app("room_answer", {"ask": cards["checklist"], "action": "answer", "checked": [1]})
        self.app("room_answer", {"ask": cards["verdicts"], "action": "answer",
                                 "verdicts": [{"verdict": "accept"}, {"verdict": "reject", "note": "不同意"}]})
        self.app("room_answer", {"ask": cards["compare"], "action": "accept", "choice": 0})
        # A resolved card cannot change again.
        self.assertNotEqual(self.app("room_answer", {"ask": cards["choose"], "action": "answer", "choice": 0}, check=False).returncode, 0)
        # The bound file changed: the confirmation expires instead of being accepted on stale content.
        self.artifact.write_text("changed\n")
        self.room()
        states = {card["id"]: card["state"] for card in self.room()["asks"]}
        self.assertEqual([states[cards[kind]] for kind in ("confirm", "choose", "questions", "checklist", "verdicts", "compare")],
                         ["expired", "answered", "answered", "answered", "answered", "accepted"])
        self.assertEqual(self.task(work)["status"], "in_progress")
        kinds = [event["kind"] for event in self.queue(self.dev)]
        self.assertEqual(kinds.count("decision"), 5)
        self.assertIn("reminder", kinds)
        # Rejections with wake-on-accept only remind; withdrawals are the creator's.
        card = self.ok(self.dev, "ask", "--task", work, "--title", "继续吗", "--then", "wake-on-accept")["id"]
        self.assertEqual(self.error(self.review, "ask", "--withdraw", card), "not_allowed")
        self.ok(self.dev, "ask", "--withdraw", card)
        card = self.ok(self.dev, "ask", "--task", work, "--title", "发布吗", "--then", "wake-on-accept")["id"]
        self.app("room_answer", {"ask": card, "action": "reject", "note": "先别发布"})
        last = self.queue(self.dev)[-1]
        self.assertEqual((last["kind"], last["wake"]), ("reminder", False))

    def test_monitor_fallback_turns_prose_questions_into_cards(self):
        self.open()
        work = self.new_task(self.lead, self.dev)
        self.ok(self.dev, "task", "take", work)
        # The exchange passes the Monitor board to the room on each read; feed the same entry point a board row
        # that Monitor marked as a question to the user.
        module = load_room()
        members = json.loads((self.root / "members.json").read_text())
        board = {"members": [{"id": self.dev, "state": "decision", "question": "要不要换数据集？", "decisionSince": int(time.time())}]}
        for _ in range(2):
            module.observe(self.root, members, self.routes, {}, board)
        cards = [card for card in self.room()["asks"] if card["source"] == "monitor"]
        self.assertEqual(len(cards), 1)
        self.assertEqual((cards[0]["kind"], cards[0]["questions"], cards[0]["task"]), ("questions", ["要不要换数据集？"], work))
        self.assertIn("reminder", [event["kind"] for event in self.queue(self.dev)])
        # Monitor's guess leaves the task and the member working: no review, and its reminder does not wake.
        self.assertEqual(self.task(work)["status"], "in_progress")
        reminder = next(event for event in self.queue(self.dev) if event["kind"] == "reminder")
        self.assertEqual((reminder["ask"], reminder["wake"]), (cards[0]["id"], False))

    def test_monitor_fallback_ignores_questions_without_content(self):
        self.open()
        work = self.new_task(self.lead, self.dev)
        self.ok(self.dev, "task", "take", work)
        module = load_room()
        members = json.loads((self.root / "members.json").read_text())
        before = self.queue(self.dev)
        since = int(time.time())
        # Lead-ins cut off before the question, very short questions and CLI prompts or menus are not decisions.
        empty = ["请确认一下你的意图：", "请确认一下你的意图", "**请确认：**", "Please confirm:", "选哪个？", "Do you want to proceed?",
                 "❯ 1. Yes", "Proceed? (y/n)", "Continue?"]
        for offset, question in enumerate(empty):
            board = {"members": [{"id": self.dev, "state": "decision", "question": question, "decisionSince": since + offset}]}
            for _ in range(2):
                module.observe(self.root, members, self.routes, {}, board)
        self.assertEqual([card["questions"] for card in self.room()["asks"] if card["source"] == "monitor"], [])
        self.assertEqual(self.task(work)["status"], "in_progress")
        added = self.queue(self.dev)[len(before):]
        self.assertEqual([(event["kind"], event["wake"]) for event in added], [("reminder", False)] * len(empty))

    def test_question_content_check(self):
        module = load_room()
        for question in ("要不要换数据集？", "Should I push the release branch to main?", "两个方案选哪个：A 先写实验，B 先写方法？",
                         "请确认：主实验用时间划分还是随机划分？", "- 目标会议选哪个？", "这版图可以吗"):
            self.assertTrue(module.substantive_question(question), question)
        for question in ("", "请确认一下你的意图：", "请确认一下你的意图", "我想确认几件事：", "选哪个？", "Please choose one:",
                         "Do you want to proceed?", "❯ 1. Yes", "1. Yes  2. No", "Allow this command? (y/n)", "Continue?",
                         "Press Enter to continue", "Esc to cancel",
                         # Statements, list items and cut-off lines are not questions.
                         '- A-3: a card asking whether Dev2 should also fix the bug where the room nudges a member for "no',
                         "已经按你的意见改完了。", "- 要不要换数据集", "1) 我已经跑完实验", "他问我要不要换数据集，我回答不要。",
                         "Should I push to main", "我想确认一下“发布范围…", "下一步：问用户要不要发布",
                         "他问“要不要换数据集？", "要不要换成（时间划分？", 'Should I keep the "draft?'):
            self.assertFalse(module.substantive_question(question), question)

    def test_monitor_fallback_skips_a_turn_that_already_asked(self):
        self.open()
        work = self.new_task(self.lead, self.dev)
        self.ok(self.dev, "task", "take", work)
        module = load_room()
        members = json.loads((self.root / "members.json").read_text())
        self.ok(self.dev, "ask", "--task", work, "--kind", "confirm", "--title", "要不要换数据集")
        # The reply ends a while after the card and repeats the question in prose: no second card.
        since = int(time.time()) + 40
        board = {"members": [{"id": self.dev, "state": "decision", "question": "要不要换数据集？", "decisionSince": since}]}
        module.observe(self.root, members, self.routes, {}, board)
        self.assertEqual([card["id"] for card in self.room()["asks"] if card["source"] == "monitor"], [])
        # A later turn's prose question, long after that card, still gets one.
        board = {"members": [{"id": self.dev, "state": "decision", "question": "要不要把对比实验也重跑一遍？", "decisionSince": since + 4000}]}
        module.observe(self.root, members, self.routes, {}, board)
        self.assertEqual(len([card for card in self.room()["asks"] if card["source"] == "monitor"]), 1)

    def test_user_can_dismiss_a_monitor_card(self):
        self.open()
        work = self.new_task(self.lead, self.dev)
        self.ok(self.dev, "task", "take", work)
        module = load_room()
        members = json.loads((self.root / "members.json").read_text())
        since = int(time.time())
        # Ten seconds apart, so the second question is not taken for a repeat of the first card.
        for offset, question in zip((0, 10), ("要不要换数据集？", "要不要把对比实验也重跑一遍？")):
            board = {"members": [{"id": self.dev, "state": "decision", "question": question, "decisionSince": since + offset}]}
            module.observe(self.root, members, self.routes, {}, board)
        first, second = [card["id"] for card in self.room()["asks"] if card["source"] == "monitor"]
        # Ignoring a card while the task is still in progress only records it; the member is not woken.
        self.app("room_answer", {"ask": first, "action": "dismiss"})
        card = next(card for card in self.room()["asks"] if card["id"] == first)
        self.assertEqual((card["state"], card["response"].get("dismissed")), ("withdrawn", True))
        last = self.queue(self.dev)[-1]
        self.assertEqual((last["ask"], last["wake"]), (first, False))
        # A card raised before this fix had put the task in review; ignoring it sends the member back to work.
        room = module.Room(self.root, members, self.routes)
        task = room.task(work)
        task["status"] = "in_review"
        room.save_task(task)
        room.commit()
        self.app("room_answer", {"ask": second, "action": "dismiss"})
        self.assertEqual(self.task(work)["status"], "in_progress")
        last = self.queue(self.dev)[-1]
        self.assertEqual((last["ask"], last["wake"]), (second, True))
        # Only Monitor's cards can be ignored; a member's own card still needs an answer, and a closed card stays closed.
        mine = self.ok(self.dev, "ask", "--task", work, "--kind", "confirm", "--title", "发布吗")["id"]
        self.assertNotEqual(self.app("room_answer", {"ask": mine, "action": "dismiss"}, check=False).returncode, 0)
        self.assertNotEqual(self.app("room_answer", {"ask": first, "action": "dismiss"}, check=False).returncode, 0)
        self.assertEqual(next(card for card in self.room()["asks"] if card["id"] == mine)["state"], "pending")

    # Membership, workflow and context ---------------------------------------------------------------------
    def test_workflow_import_and_member_removal(self):
        self.open(lead=None, tasks=[{"title": "起草", "to": self.dev, "accept": "草稿路径"}])
        coordination = self.root / "coordination.json"
        data = json.loads(coordination.read_text()) if coordination.exists() else {}
        data["workflow"] = {"mode": "sequence", "index": 0, "steps": [
            {"member": self.dev, "text": "跑实验", "gate": False}, {"member": self.review, "text": "审阅结果", "gate": True}]}
        coordination.write_text(json.dumps(data, ensure_ascii=False))
        created = self.app("room_import", {})["created"]
        first, second = (self.task(identifier) for identifier in created)
        self.assertEqual((second["blockedBy"], second["status"], second["gate"]), ([first["id"]], "blocked", True))
        self.assertFalse([event for event in self.queue(self.review) if event.get("wake")])
        self.app("setup", {"members": {self.lead: "Lead", self.dev: "Dev"}, "routes": [{"from": self.lead, "to": self.dev}]})
        self.assertIsNone(self.task(second["id"])["assignee"])
        self.assertNotIn(self.review, self.room()["members"])

    def test_context_switches_to_room_instructions(self):
        def context():
            return subprocess.run([sys.executable, Path(self.home) / ".local/share/happiest/tied/context.approval.py", "codex", self.dev,
                                   "SessionStart"], encoding="utf8", capture_output=True, env=self.env(), timeout=10).stdout
        self.assertIn("send --to MEMBER_ID", context())
        self.open()
        text = context()
        self.assertIn("A Tied Room is open", text)
        self.assertIn("task take", text)
        self.assertNotIn("subject to approval", text)

    def test_large_rooms_stay_within_the_exchange_output_limit(self):
        self.open()
        long = "长" * 2300
        for index in range(60):
            work = self.new_task(self.lead, self.dev, f"任务 {index}", "说明" * 300, "--body", long)
        self.ok(self.dev, "task", "take", work)
        for index in range(40):
            self.ok(self.dev, "ask", "--task", work, "--kind", "checklist", "--title", f"清单 {index}", "--body", long,
                    *[value for item in range(30) for value in ("--item", "项" * 390)])
            self.ok(self.dev, "note", "--text", long)
        result = self.app("read", {})
        self.assertLess(len(json.dumps(result, ensure_ascii=False).encode()), 200 * 1024)
        room = result["room"]
        shown = [card for card in room["asks"] if card["state"] == "pending"]
        self.assertEqual(len(shown) + room["hiddenAsks"], 40)
        self.assertEqual([card["title"] for card in shown], [f"清单 {index}" for index in range(len(shown))])
        self.assertTrue(all(len(card["items"]) == 30 for card in shown))
        self.assertIn("T-1", [task["id"] for task in room["tasks"]])
        self.assertTrue(shown[0]["short"])
        full = self.app("room_view", {"ask": shown[0]["id"]})
        self.assertEqual(full["card"]["items"][0], "项" * 390)
        self.assertNotIn("short", full["card"])

    def test_artifacts_survive_bounded_summary_close_and_upgrade(self):
        rid = self.open()["id"]
        work = self.new_task(self.lead, self.dev)
        paths = [str(self.artifact)] + [f"https://example.test/{n}" for n in range(5)]
        self.ok(self.dev, "task", "take", work)
        self.ok(self.dev, "task", "set", work, "--status", "done", "--note", "ready",
                *(arg for p in paths for arg in ("--artifact", p)))
        self.ok(self.dev, "note", "--text", "board", "--artifact", str(self.artifact))
        root = self.root / "room"
        for n in range(36):
            load_room().append_line(root / "notes.jsonl", {"t": n, "by": self.dev, "text": str(n), "artifact": None})
        original = (root / "tasks" / f"{work}.json").read_bytes()
        # Enough large finished tasks to remove even the task headers from the poll.
        for n in range(3, 45):
            task = dict(json.loads(original), id=f"T-{n}", artifacts=["https://example.test/" + "中"*930]*4)
            (root / "tasks" / f"T-{n}.json").write_text(json.dumps(task))
        self.app("room_state", {"state": "closed"})
        current = load_room().REVISION
        legacy = self.helpers["room"].replace(f"version: {current}", f"version: {current - 1}", 1).replace(
            f"REVISION = {current}", f"REVISION = {current - 1}", 1)
        (self.root / "room.py").write_text(legacy + "\nLEGACY_SENTINEL = True\n")
        self.app("upgrade")
        self.assertNotIn("LEGACY_SENTINEL", (self.root / "room.py").read_text()[-64:])
        self.assertEqual((root / "tasks" / f"{work}.json").read_bytes(), original)
        room = self.room()
        self.assertEqual(room["state"], "closed")
        self.assertLess(len(room["tasks"]), room["taskCount"])
        self.assertGreater(room["notesBefore"], 0)
        def view(**payload):
            return self.app("room_view", {"roomId": rid, **payload})
        self.assertIn(work, [t["id"] for t in view(taskIndex=True)["tasks"]])
        self.assertEqual(view(task=work)["task"]["artifacts"], paths)
        self.assertNotEqual(self.app("room_view", {"task": work}, check=False).returncode, 0)
        module = load_room()
        for n in range(120):
            module.append_line(root / "tasks" / f"{work}.thread.jsonl",
                               {"t": n, "by": self.dev, "kind": "comment", "text": "文" * 1200})
        detail = view(task=work)
        self.assertTrue(detail["olderComments"])
        self.assertEqual(detail["task"]["artifacts"], paths)
        self.assertEqual(detail["thread"][-1]["t"], 119)
        self.assertLess(len(json.dumps(detail, ensure_ascii=False).encode()), 262144)
        page = view(notes=True, before=room["notesBefore"])
        notes = [*reversed(room["notes"]), *page["notes"]]
        while page["before"]:
            page = view(notes=True, before=page["before"])
            notes += page["notes"]
        self.assertEqual(len(notes), 37)
        self.assertIn(str(self.artifact), [n["artifact"] for n in notes])
        for task in (work, None):
            self.assertTrue(view(task=task, artifact=str(self.artifact))["registered"])
        for extra in [dict(roomId="stale"), dict(task="T-1"), dict(artifact="/unregistered")]:
            args = {"roomId": rid, "artifact": str(self.artifact), "task": work, **extra}
            self.assertNotEqual(self.app("room_view", args, check=False).returncode, 0)

    def test_artifact_rejects_invalid_addresses_and_silent_eviction(self):
        self.open()
        work = self.new_task(self.lead, self.dev)
        self.ok(self.dev, "task", "take", work)
        args = ("task", "set", work, "--status", "done", "--note", "ready")
        for bad in ("file:///tmp/local", "https://user:pass@example.test/", "https://?a", str(self.artifact)+"\n"):
            self.assertFalse(self.agent(self.dev, *args, "--artifact", bad)["ok"])
        self.assertFalse(self.agent(self.dev, *args, *(arg for n in range(21) for arg in ("--artifact", f"https://example.test/{n}")))["ok"])
        self.assertEqual(self.task(work)["artifacts"], [])

    def test_cross_round_guard_and_read_only_archive(self):
        first = self.open()["id"]
        self.ok(self.lead, "ask", "--kind", "confirm", "--title", "Old decision")
        self.app("room_state", {"state": "closed", "roomId": first})
        current = self.open()["id"]
        self.ok(self.lead, "ask", "--kind", "confirm", "--title", "New decision")
        for operation, body in [("room_user", {"kind": "say", "task": "T-1", "text": "stale"}),
                                ("room_answer", {"ask": "A-1", "action": "accept"})]:
            for token in (first, None):
                with self.subTest(operation=operation, token=token):
                    payload = {**body, **({"roomId": token} if token else {})}
                    self.assertNotEqual(self.app(operation, payload, check=False, bind=False).returncode, 0)
        room = self.room()
        self.assertEqual(room["asks"][0]["state"], "pending")
        self.assertFalse(any("stale" in event["text"] for event in room["activity"]))
        self.assertEqual([item["id"] for item in room["history"]], [first])
        previous = self.app("room_view", {"roomId": first, "snapshot": True})["archiveRoom"]
        self.assertEqual((previous["state"], previous["id"]), ("closed", first))
        self.assertEqual(self.app("room_view", {"roomId": first, "ask": "A-1"})["card"]["title"], "Old decision")
        self.assertNotEqual(self.app("room_view", {"roomId": "../bad", "snapshot": True}, False).returncode, 0)
        self.app("room_answer", {"roomId": current, "ask": "A-1", "action": "accept"})
        self.assertEqual(self.room()["asks"][0]["state"], "accepted")

    def test_missing_and_broken_room_are_distinct(self):
        self.assertFalse(self.app("read").get("roomReadFailed"))
        self.open()
        (self.root / "room/room.json").write_text("{bad")
        read = self.app("read")
        self.assertTrue(read.get("roomReadFailed"))
        self.assertIsNone(read["room"])

    def test_council_counts_and_delivery(self):
        room = self.open(deliverables=["Old", {"title": "Paper", "status": "done", "order": 0},
                        {"title": "Check", "status": "pending", "order": 2, "due": "2027-01-04"}],
                         tasks=[{"title": "one", "to": self.dev}, {"title": "two", "to": self.dev, "after": [0]}])
        self.assertEqual((room["taskCount"], room["doneCount"], room["blockedCount"]), (3, 0, 1))
        self.assertEqual(room["deliverables"][2]["due"], "2027-01-04")
        self.assertEqual(room["deliverables"][0], "Old")
        edit = {"roomId":room["id"], "expectedDeliverables": room["deliverables"], "deliverables":["Updated"]}
        self.app("room_settings", edit)
        self.assertNotEqual(self.app("room_settings", {**edit, "deliverables":["Stale"]}, False).returncode, 0)
        self.assertEqual(self.room()["deliverables"], ["Updated"])
        for item in [{"title":"X", "due":"2027-02-31"}, {"title":"X", "status":"bad"}, {"title":"X","order":-1}]:
            self.assertNotEqual(self.app("room_settings", {"roomId":room["id"], "deliverables":[item]}, False).returncode, 0)
        self.app("room_user", {"roomId":room["id"], "kind":"status", "task":"T-2", "status":"done"})
        self.assertEqual(self.room()["doneCount"], 1)

    def test_room_revision_upgrade_preserves_pending_state(self):
        room_id = self.open()["id"]
        work = self.new_task(self.lead, self.dev, "保留升级中的任务")
        ask = self.ok(self.dev, "ask", "--task", work, "--kind", "confirm", "--title", "保留待审决定")["id"]
        task_path = self.root / "room/tasks" / f"{work}.json"
        ask_path = self.root / "room/asks" / f"{ask}.json"
        task_before, ask_before = task_path.read_bytes(), ask_path.read_bytes()
        events = self.queue(self.dev)
        # An existing revision-1 installation must be replaced, not just a missing helper.
        current = load_room().REVISION
        legacy = self.helpers["room"].replace(f"# Happiest Tied helper version: {current}", "# Happiest Tied helper version: 1", 1)
        legacy = legacy.replace(f"REVISION = {current}", "REVISION = 1", 1) + "\nLEGACY_ROOM_SENTINEL = True\n"
        (self.root / "room.py").write_text(legacy)
        self.app("upgrade", {})
        installed = (self.root / "room.py").read_text()
        self.assertTrue(installed.startswith(f"# Happiest Tied helper version: {current}"), "revision-1 Room was not upgraded")
        self.assertNotIn("LEGACY_ROOM_SENTINEL", installed)
        self.assertEqual(task_path.read_bytes(), task_before)
        self.assertEqual(ask_path.read_bytes(), ask_before)
        self.assertEqual(self.queue(self.dev), events)
        self.assertEqual(self.room()["id"], room_id)

    def test_helpers_upgrade_installs_the_room(self):
        (self.root / "room.py").unlink()
        self.assertEqual(self.app("read", {})["roomRevision"], 0)
        self.app("upgrade", {})
        self.assertTrue((self.root / "room.py").is_file())
        self.open()
        self.assertEqual(self.room()["state"], "open")


if __name__ == "__main__":
    unittest.main()
