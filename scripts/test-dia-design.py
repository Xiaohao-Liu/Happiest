"""Dia design mode mailbox in the connector (src-tauri/src/dia-browser.py), run against a throwaway HOME."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "src-tauri/src/dia-browser.py"


def load(home):
    with mock.patch.dict(os.environ, {"HOME": home}):
        spec = importlib.util.spec_from_file_location("dia_browser", SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
    return module


class DesignMailboxTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="hap-dia-")
        self.dia = load(self.temp.name)
        self.dia.DESIGN.mkdir(parents=True)

    def tearDown(self):
        self.temp.cleanup()

    def publish(self, targets, age=0):
        self.dia.DESIGN_TARGETS.write_text(json.dumps({"updatedAt": (time.time() - age) * 1000, "targets": targets}))

    def test_only_a_fresh_matching_page_can_suggest_a_published_session(self):
        self.publish([{"key": "k", "title": "Session"}])
        request = {"op": "targets", "page": "a" * 64}
        for page, key, lifetime, expected in [("a", "k", 60, "k"), ("b", "k", 60, None),
                                               ("a", "other", 60, None), ("a", "k", -5, None)]:
            (self.dia.DESIGN / "sources.json").write_text(json.dumps([
                {"page": page * 64, "key": key, "expires": time.time() + lifetime}]))
            self.assertEqual(self.dia.design(request).get("source"), expected)

    def test_targets_expire_when_happiest_stops_publishing(self):
        self.publish([{"key": "k", "title": "Session", "focused": True}])
        self.assertEqual(self.dia.design({"op": "targets"})["result"], [{"key": "k", "title": "Session", "detail": "", "space": "", "group": "", "tie": "", "focused": True}])
        self.publish([{"key": "k", "title": "Reviewer", "space": "Work", "group": "Pinned", "tie": "Planner · Reviewer", "x": "dropped"}])
        self.assertEqual(self.dia.design({"op": "targets"})["result"], [{"key": "k", "title": "Reviewer", "detail": "", "space": "Work", "group": "Pinned", "tie": "Planner · Reviewer", "focused": False}])
        self.publish([{"key": "k", "title": "Session"}], age=600)
        self.assertEqual(self.dia.design({"op": "targets"})["result"], [])

    def test_send_only_queues_for_a_listed_session_and_picks_its_own_file_name(self):
        self.publish([{"key": "k", "title": "Session"}])
        refused = self.dia.design({"op": "send", "batch": {"target": "../../etc", "items": [{}]}})
        self.assertFalse(refused["ok"])
        self.assertFalse(self.dia.DESIGN_OUTBOX.exists())
        answer = self.dia.design({"op": "send", "batch": {"target": "k", "page": {"url": "https://a"}, "items": [{"note": "x"}] * 30}})
        self.assertTrue(answer["ok"])
        files = list(self.dia.DESIGN_OUTBOX.iterdir())
        self.assertEqual(len(files), 1)
        self.assertRegex(files[0].name, r"^\d+-[0-9a-f]{12}\.json$")
        self.assertEqual(files[0].stat().st_mode & 0o777, 0o600)
        stored = json.loads(files[0].read_text())
        self.assertEqual((stored["target"], len(stored["items"])), ("k", 20))

    def test_confirmed_send_waits_for_the_terminal_result(self):
        self.publish([{"key": "k", "title": "Session"}])
        message = {"op": "send-confirmed", "batch": {"target": "k", "items": [{"note": "change"}]}}
        for answer in [{"ok": True}, {"ok": False, "error": "CLI busy"}]:
            with ThreadPoolExecutor(max_workers=1) as pool:
                pending = pool.submit(self.dia.confirmed_delivery, message, 3)
                for _ in range(100):
                    files = list(self.dia.DESIGN_OUTBOX.glob("[0-9]*.json"))
                    if files:
                        break
                    time.sleep(.01)
                self.assertTrue(json.loads(files[0].read_text())["confirm"])
                self.assertFalse(pending.done())
                files[0].unlink()
                files[0].with_suffix(".receipt").write_text(json.dumps(answer))
                self.assertEqual(pending.result(), answer)
        self.assertFalse(self.dia.confirmed_delivery(message, timeout=0)["ok"])
        self.assertEqual(list(self.dia.DESIGN_OUTBOX.iterdir()), [])

    def test_copy_is_confirmed_without_queueing_a_paste_for_an_older_app(self):
        self.publish([{"key": "k", "title": "Reviewer"}])
        batch = {"target": "k", "items": [{"note": "change"}]}
        answer = self.dia.design({"op": "copy-confirmed", "batch": batch})
        stored = json.loads((self.dia.DESIGN_OUTBOX / answer["result"]["queued"]).read_text())
        self.assertTrue(stored["confirm"])
        self.assertEqual(stored["items"], [])
        self.assertEqual(stored["copyItems"], batch["items"])
        answer = self.dia.design({"op": "send-confirmed", "batch": {"target": "k", "items": [], "preparedId": "saved"}})
        stored = json.loads((self.dia.DESIGN_OUTBOX / answer["result"]["queued"]).read_text())
        self.assertEqual(stored["preparedId"], "saved")

    def test_oversized_and_unknown_requests_are_refused(self):
        self.publish([{"key": "k", "title": "Session"}])
        self.dia.DESIGN_MAX_BATCH = 100
        self.assertFalse(self.dia.design({"op": "send", "batch": {"target": "k", "items": [{"html": "x" * 200}]}})["ok"])
        self.assertFalse(self.dia.design({"op": "delete"})["ok"])


if __name__ == "__main__":
    unittest.main()
