import importlib.util
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("todos", Path(__file__).with_name("happiest-todos.py"))
todos = importlib.util.module_from_spec(spec)
spec.loader.exec_module(todos)


class TodosTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        # Apply the same isolated root to each operation.
        self.root = Path(folder.name)
        replacement = patch.object(todos, "ROOT", self.root)
        replacement.start()
        self.addCleanup(replacement.stop)
        self.board = {"version": 1, "date": "2026-12-07", "items": [{"id": "a", "time": "14:00-15:30", "title": "Release", "actions": [{"text": "Build"}]}]}

    def test_validation(self):
        self.assertEqual(todos.write(self.board)["content"], self.board)
        for changes, field in [({"title": None}, "title"), ({"title": "z" * 161}, "title"), ({"id": "../x"}, "id")]:
            with self.assertRaisesRegex(todos.Invalid, field):
                todos.write({**self.board, "items": [{**self.board["items"][0], **changes}]})
            self.assertEqual(todos.show()["content"], self.board)
        with self.assertRaisesRegex(todos.Invalid, "date"):
            todos.write({"version": 1})
        with self.assertRaisesRegex(todos.Invalid, "items"):
            todos.write({"version": 1, "date": "2026-12-07"})

    def test_failed_replace_preserves_bytes(self):
        todos.write(self.board)
        path = self.root / "todos.json"
        previous = path.read_bytes()
        with patch.object(todos.os, "replace", side_effect=OSError("disk failed")), self.assertRaises(OSError):
            todos.write({**self.board, "items": []}, todos.show()["revision"])
        self.assertEqual(path.read_bytes(), previous)
        self.assertEqual(list(self.root.glob(".happiest-*")), [])

    def test_checkmarks_survive_rewrite(self):
        todos.write(self.board)
        todos.check("a", True)
        self.assertEqual(todos.write({**self.board, "items": []}, todos.show()["revision"])["done"], [])
        self.assertEqual(todos.write(self.board, todos.show()["revision"])["done"], ["a"])
        self.assertEqual(todos.check("a", False)["done"], [])

    def test_dated_plans_and_legacy_writes_preserve_other_days(self):
        tomorrow = {"date": "2026-12-08", "summary": "Review",
                    "items": [{**self.board["items"][0], "id": "b"}]}
        week_two = {"date": "2026-12-18", "summary": "Publish"}
        plan = {**self.board, "version": 2, "plans": [tomorrow, week_two]}
        self.assertEqual(todos.write(plan)["content"], plan)
        self.assertEqual(todos.check("b", True)["done"], ["b"])
        self.assertEqual(todos.write(self.board)["content"], plan)
        legacy_update = {**self.board, "date": tomorrow["date"], "items": tomorrow["items"]}
        migrated = todos.write(legacy_update, todos.show()["revision"])
        self.assertEqual(migrated["content"]["plans"], [week_two])
        self.assertEqual(migrated["done"], ["b"])

    def test_invalid_preview_leaves_original_document(self):
        todos.write(self.board)
        for plans, message in [
            ([{"date": self.board["date"], "summary": "Duplicate"}], "duplicate"),
            ([{"date": "2026-12-08", "items": self.board["items"]}], r"items\[0\].id"),
            ([{"date": "2026-12-09"}], "summary"),
            ([{"date": "2026-02-29", "summary": "Invalid date"}], "YYYY-MM-DD"),
        ]:
            with self.assertRaisesRegex(todos.Invalid, message):
                todos.write({**self.board, "version": 2, "plans": plans})
        self.assertEqual(todos.show()["content"], self.board)

if __name__ == "__main__":
    unittest.main()
