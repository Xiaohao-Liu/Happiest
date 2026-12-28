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

    def app(self, action, payload=None, check=True):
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

    def test_parent_cannot_finish_with_open_children(self):
        self.open()
        self.new_task(self.lead, self.dev)
        self.assertEqual(self.error(self.lead, "task", "set", "T-1", "--status", "done", "--note", "x"), "guard_done")

    # Liveness ----------------------------------------------------------------------------------------
    def test_liveness_continues_twice_then_flags(self):
        self.open()
        self.new_task(self.lead, self.dev)
        token = "a" * 32
        self.wake(self.dev, token=token)
        for round_ in range(3):
            self.app("read", {"observed": {self.dev: ["running", token]}})
            token = f"{round_ + 1:032x}"
            self.app("read", {"observed": {self.dev: ["idle", token]}})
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
        legacy = self.helpers["room"].replace("version: 3", "version: 2", 1).replace("REVISION = 3", "REVISION = 2", 1)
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

    def test_room_revision_upgrade_preserves_pending_state(self):
        room_id = self.open()["id"]
        work = self.new_task(self.lead, self.dev, "保留升级中的任务")
        ask = self.ok(self.dev, "ask", "--task", work, "--kind", "confirm", "--title", "保留待审决定")["id"]
        task_path = self.root / "room/tasks" / f"{work}.json"
        ask_path = self.root / "room/asks" / f"{ask}.json"
        task_before, ask_before = task_path.read_bytes(), ask_path.read_bytes()
        events = self.queue(self.dev)
        # An existing revision-1 installation must be replaced, not just a missing helper.
        legacy = self.helpers["room"].replace("# Happiest Tied helper version: 3", "# Happiest Tied helper version: 1", 1)
        legacy = legacy.replace("REVISION = 3", "REVISION = 1", 1) + "\nLEGACY_ROOM_SENTINEL = True\n"
        (self.root / "room.py").write_text(legacy)
        self.app("upgrade", {})
        installed = (self.root / "room.py").read_text()
        self.assertTrue(installed.startswith("# Happiest Tied helper version: 3"), "revision-1 Room was not upgraded")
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
