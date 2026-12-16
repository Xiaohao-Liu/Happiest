"""Exercise the git tools helper through its real entry point (python3 -c SOURCE op) on throwaway repositories."""
import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import uuid

ROOT = Path(__file__).resolve().parents[1]
HELPER = ROOT / "src-tauri/src/ssh/git-tools.py"
SOURCE = HELPER.read_text()
sys.path.insert(0, str(HELPER.parent))
import importlib.util  # noqa: E402

spec = importlib.util.spec_from_file_location("git_tools", HELPER)
tools = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tools)


def git(cwd, *args):
    env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True, env=env).stdout


class GitToolsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="hap-git-")
        self.home = Path(self.temp.name).resolve()
        self.repo = self.home / "work" / "app"
        self.repo.mkdir(parents=True)
        git(self.repo, "init", "-q", "-b", "main")
        (self.repo / ".gitignore").write_text(".env\nconfig/\nnode_modules/\n")
        (self.repo / "app.py").write_text("one\ntwo\nthree\n")
        git(self.repo, "add", ".")
        git(self.repo, "commit", "-qm", "init")

    def tearDown(self):
        self.temp.cleanup()

    def call(self, op, payload):
        env = dict(os.environ, HOME=str(self.home), GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t",
                   GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")
        env.pop("XDG_DATA_HOME", None)
        result = subprocess.run([sys.executable, "-c", SOURCE, op], input=json.dumps(payload), capture_output=True,
                                text=True, env=env, timeout=60)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def ok(self, op, payload):
        reply = self.call(op, payload)
        self.assertIn("ok", reply, reply)
        return reply["ok"]

    def test_location_is_beside_the_repository_and_collisions_get_suffixes(self):
        taken = {"/w/app.worktrees/fix", "/w/app.worktrees/fix-2"}
        self.assertEqual(tools.plan_location("/w/app", "fix", lambda name, path: path in taken),
                         ("fix-3", "/w/app.worktrees/fix-3"))
        self.assertEqual(tools.plan_location("/w/app/", "new", lambda name, path: False), ("new", "/w/app.worktrees/new"))

    def test_include_parser_refuses_escapes_patterns_and_absolute_paths(self):
        paths, skipped = tools.parse_include(
            "# comment\n\n.env\n./config/local.json\nconfig/\n../secret\n/etc/passwd\n~/x\na/../../b\n*.key\n!keep\n.git/config\n")
        self.assertEqual(paths, [".env", "config/local.json", "config"])
        self.assertEqual({item["path"]: item["reason"] for item in skipped}, {
            "../secret": "outside", "/etc/passwd": "absolute", "~/x": "absolute", "a/../../b": "outside",
            "*.key": "pattern", "!keep": "pattern", ".git/config": "outside"})

    def test_relative_path_rejects_traversal(self):
        for value in ("../a", "a/../../b", "/abs", "a\0b", "", "a\\b"):
            with self.assertRaises(tools.Refusal):
                tools.relative_path(value)
        self.assertEqual(tools.relative_path("./src//main.ts"), "src/main.ts")

    def test_create_copies_ignored_includes_and_numbers_collisions(self):
        (self.repo / ".env").write_text("TOKEN=1\n")
        (self.repo / "config").mkdir()
        (self.repo / "config" / "local.json").write_text("{}")
        (self.repo / ".worktreeinclude").write_text(".env\nconfig\napp.py\n../escape\nmissing.txt\n")
        (self.home / "work" / "escape").write_text("no")
        first = self.ok("create", {"cwd": str(self.repo), "name": "fix"})
        self.assertEqual(first["path"], str(self.home / "work" / "app.worktrees" / "fix"))
        self.assertEqual(first["branch"], "happiest/fix")
        self.assertEqual(first["startCommit"], git(self.repo, "rev-parse", "HEAD").strip())
        self.assertEqual(sorted(first["copied"]), [".env", "config"])
        reasons = {item["path"]: item["reason"] for item in first["skipped"]}
        self.assertEqual(reasons, {"app.py": "tracked", "../escape": "outside", "missing.txt": "missing"})
        self.assertEqual((Path(first["path"]) / ".env").read_text(), "TOKEN=1\n")
        self.assertFalse((self.home / "work" / "app.worktrees" / "escape").exists())
        second = self.ok("create", {"cwd": str(self.repo), "name": "fix"})
        self.assertEqual((second["path"].rsplit("/", 1)[1], second["branch"]), ("fix-2", "happiest/fix-2"))
        nested = self.ok("create", {"cwd": first["path"], "name": "child"})
        self.assertEqual(nested["repo"], str(self.repo))
        self.assertEqual(nested["path"], str(self.home / "work" / "app.worktrees" / "child"))

    def test_create_rejects_bad_names_branches_and_start_points(self):
        for payload in ({"name": "../x"}, {"name": "-x"}, {"name": "a b"}, {"name": "ok", "branch": "-D"},
                        {"name": "ok", "branch": "bad..name"}, {"name": "ok", "start": "--orphan"},
                        {"name": "ok", "start": "no-such-ref"}, {"name": "ok", "branch": "main"}):
            reply = self.call("create", dict(payload, cwd=str(self.repo)))
            self.assertIn("error", reply, payload)
        self.assertEqual(git(self.repo, "worktree", "list").count("\n"), 1)

    def test_check_lists_changes_and_unmerged_commits_and_remove_needs_registered_worktree(self):
        created = self.ok("create", {"cwd": str(self.repo), "name": "task", "start": "main"})
        path = Path(created["path"])
        clean = self.ok("check", {"path": str(path), "startRef": "main", "startCommit": created["startCommit"]})
        self.assertEqual((clean["changeCount"], clean["unmergedCount"]), (0, 0))
        (path / "app.py").write_text("one\nTWO\nthree\n")
        (path / "notes.md").write_text("n\n")
        git(path, "commit", "-qam", "edit")
        (path / "draft.txt").write_text("d\n")
        dirty = self.ok("check", {"path": str(path), "startRef": "main", "startCommit": created["startCommit"]})
        self.assertEqual(sorted(dirty["changes"]), ["draft.txt", "notes.md"])
        self.assertEqual(dirty["unmergedCount"], 1)
        self.assertEqual(dirty["unmerged"][0]["subject"], "edit")
        status = self.ok("status", {"path": str(path), "startRef": "main", "startCommit": created["startCommit"]})
        self.assertEqual((status["ahead"], status["behind"], status["dirty"]), (1, 0, 2))
        # The main checkout and unrelated directories are never removable.
        self.assertIn("error", self.call("remove", {"path": str(self.repo)}))
        self.assertIn("error", self.call("remove", {"path": str(self.home)}))
        # Without --force, git refuses while untracked files remain and the worktree stays.
        refused = self.call("remove", {"path": str(path), "branch": "happiest/task", "deleteBranch": True})
        self.assertIn("error", refused)
        self.assertTrue(path.is_dir())
        (path / "draft.txt").unlink()
        (path / "notes.md").unlink()
        removed = self.ok("remove", {"path": str(path), "branch": "happiest/task", "deleteBranch": True})
        self.assertEqual(removed, {"removed": True, "branchDeleted": True})
        self.assertFalse(path.exists())
        self.assertNotIn("happiest/task", git(self.repo, "branch"))

    def test_remove_can_keep_the_branch(self):
        created = self.ok("create", {"cwd": str(self.repo), "name": "keep"})
        self.assertEqual(self.ok("remove", {"path": created["path"], "branch": "happiest/keep", "deleteBranch": False}),
                         {"removed": True, "branchDeleted": False})
        self.assertIn("happiest/keep", git(self.repo, "branch"))

    def test_review_summary_merges_staged_unstaged_and_untracked(self):
        base = git(self.repo, "rev-parse", "HEAD").strip()
        (self.repo / "app.py").write_text("one\n2\nthree\nfour\n")
        (self.repo / "staged.txt").write_text("s\n")
        git(self.repo, "add", "staged.txt")
        (self.repo / "new.txt").write_text("a\nb")
        (self.repo / "blob.bin").write_bytes(b"\0\1\2")
        (self.repo / ".env").write_text("ignored\n")
        summary = self.ok("review_summary", {"cwd": str(self.repo), "base": base})
        files = {item["path"]: item for item in summary["files"]}
        self.assertEqual(sorted(files), ["app.py", "blob.bin", "new.txt", "staged.txt"])
        self.assertEqual((files["app.py"]["added"], files["app.py"]["removed"], files["app.py"]["status"]), (2, 1, "M"))
        self.assertEqual((files["staged.txt"]["added"], files["staged.txt"]["untracked"]), (1, False))
        self.assertEqual((files["new.txt"]["added"], files["new.txt"]["untracked"]), (2, True))
        self.assertTrue(files["blob.bin"]["binary"])
        diff = self.ok("review_file", {"cwd": str(self.repo), "base": base, "path": "app.py"})
        self.assertIn("-two\n+2\n", diff["diff"])
        untracked = self.ok("review_file", {"cwd": str(self.repo), "base": base, "path": "new.txt", "untracked": True})
        self.assertIn("+a\n+b", untracked["diff"])
        self.assertIn("error", self.call("review_file", {"cwd": str(self.repo), "path": "../app/app.py"}))

    def test_numstat_parser_handles_renames_and_binary(self):
        data = "1\t2\tsrc/a.ts\x00-\t-\timg.png\x003\t0\t\x00old name.txt\x00new name.txt\x00"
        self.assertEqual(tools.parse_numstat(data), [
            {"path": "src/a.ts", "oldPath": None, "added": 1, "removed": 2, "binary": False},
            {"path": "img.png", "oldPath": None, "added": 0, "removed": 0, "binary": True},
            {"path": "new name.txt", "oldPath": "old name.txt", "added": 3, "removed": 0, "binary": False}])

    def test_stage_writes_only_inside_happiest_data(self):
        identity = str(uuid.uuid4())
        review = self.ok("stage", {"kind": "review", "id": identity, "files": {identity + ".md": {"text": "# Review\n"}}})
        self.assertEqual(review["files"][identity + ".md"], str(self.home / ".local/share/happiest/reviews" / (identity + ".md")))
        design = self.ok("stage", {"kind": "design", "id": identity, "files": {
            "brief.md": {"text": "x"}, "element-1.png": {"base64": base64.b64encode(b"png").decode()}}})
        self.assertEqual(Path(design["files"]["element-1.png"]).read_bytes(), b"png")
        self.assertEqual(design["folder"], str(self.home / ".local/share/happiest/design" / identity))
        for bad in ({"kind": "design", "id": identity, "files": {"../x": {"text": "x"}}},
                    {"kind": "design", "id": identity, "files": {".bashrc": {"text": "x"}}},
                    {"kind": "review", "id": identity, "files": {"other.md": {"text": "x"}}},
                    {"kind": "design", "id": "../../etc", "files": {"a": {"text": "x"}}},
                    {"kind": "other", "id": identity, "files": {"a": {"text": "x"}}}):
            self.assertIn("error", self.call("stage", bad), bad)

    def test_inspect_reports_linked_worktrees(self):
        self.assertEqual(self.ok("inspect", {"cwd": str(self.home)}), {"repo": False})
        info = self.ok("inspect", {"cwd": str(self.repo)})
        self.assertEqual((info["branch"], info["linked"], info["branches"]), ("main", False, ["main"]))
        created = self.ok("create", {"cwd": str(self.repo), "name": "w"})
        linked = self.ok("inspect", {"cwd": created["path"]})
        self.assertEqual((linked["linked"], linked["mainRoot"], linked["branch"]), (True, str(self.repo), "happiest/w"))


if __name__ == "__main__":
    unittest.main()
