import base64
import io
import json
import os
from pathlib import Path
import runpy
import stat
import tempfile
import unittest
from unittest.mock import patch
import zipfile

MODULE = runpy.run_path(str(Path(__file__).resolve().parents[1] / "src-tauri/src/ssh/skills.py"))
OWNER = "test-library"
AGENT = "codex"
NAME = "fixture-skill"
DOC = b"---\nname: fixture-skill\ndescription: Verify Skills synchronization.\n---\nUse the fixture.\n"


class Skills(unittest.TestCase):
    def setUp(self):
        self.home = tempfile.TemporaryDirectory()
        self.addCleanup(self.home.cleanup)
        env = patch.dict(os.environ, {"HOME": self.home.name})
        env.start()
        self.addCleanup(env.stop)
        cli = patch("shutil.which", return_value="/fixture/codex")
        cli.start()
        self.addCleanup(cli.stop)
        self.library = MODULE["location"]("library", True) / NAME
        self.target = MODULE["location"](AGENT, True) / NAME

    def call(self, action, agent=AGENT, **kw):
        return MODULE["run"]({"action": action, "agent": agent, "name": NAME, "owner": OWNER, **kw})

    def fixture(self, path):
        path.mkdir()
        (path / "SKILL.md").write_bytes(DOC)
        return path

    def test_name_and_paths(self):
        for value in ["", "..", "../a", "a/b", "Foo", "-a", "a--b", "a"*65]:
            with self.assertRaises(ValueError):
                MODULE["name"](value)
        for value in ["../a", "/a", "x/../../a", "x//a", "x\\y", "x\0y"]:
            with self.assertRaises(ValueError):
                MODULE["path_in_archive"](value)
        self.fixture(self.library)
        (self.library / "outside").symlink_to(Path(self.home.name) / "private")
        with self.assertRaisesRegex(ValueError, "符号链接"):
            self.call("read", "library")

    def test_archive_paths_and_links_are_rejected(self):
        for name, mode in [("../SKILL.md", stat.S_IFREG), ("SKILL.md", stat.S_IFLNK)]:
            stream = io.BytesIO()
            with zipfile.ZipFile(stream, "w") as archive:
                info = zipfile.ZipInfo(name)
                info.external_attr = mode << 16
                archive.writestr(info, DOC)
            with self.assertRaises(ValueError):
                self.call("write", "library", archive=base64.b64encode(stream.getvalue()).decode())

    def test_hash_execution_modes_exclusions_and_size(self):
        left = self.fixture(self.library)
        right = self.fixture(Path(self.home.name) / "other")
        for folder, order in [(left, ["a", "b"]), (right, ["b", "a"])]:
            for file in order:
                (folder / file).write_text(file)
        get_hash = lambda folder: MODULE["metadata"](MODULE["canonical_files"](folder)[0])["hash"]
        self.assertEqual(get_hash(left), get_hash(right))
        (right / "a").chmod(0o700)
        self.assertNotEqual(get_hash(left), get_hash(right))
        (left / ".env").write_text("token=sensitive")
        (left / "script.txt").write_text("-----BEGIN PRIVATE KEY-----")
        files, skipped = MODULE["canonical_files"](left)
        self.assertEqual(skipped, 2)
        self.assertEqual([file[0] for file in files], ["SKILL.md", "a", "b"])
        with (left / "large.txt").open("wb") as file:
            file.truncate(MODULE["LIMIT"] + 1)
        with self.assertRaisesRegex(ValueError, "20 MiB"):
            self.call("read", "library")

    def test_import_sync_conflict_modified_and_removal(self):
        original = self.fixture(self.target)
        archive = self.call("read")
        self.call("write", "library", archive=archive["archive"])
        state = lambda hash: MODULE["check_state"](self.target, OWNER, hash)[0]
        self.assertEqual(state(archive["hash"]), "conflict")
        with self.assertRaises(ValueError):
            self.call("write", archive=archive["archive"], overwrite=True)
        self.call("remove")
        self.assertEqual((original / "SKILL.md").read_bytes(), DOC)
        original.rename(original.with_name("unmanaged-original"))
        self.call("write", archive=archive["archive"])
        self.assertEqual(state(archive["hash"]), "synced")
        (self.library / "SKILL.md").write_bytes(DOC + b"Library update.\n")
        updated = self.call("read", "library")
        self.assertEqual(state(updated["hash"]), "pending")
        self.call("write", archive=updated["archive"])
        self.assertEqual(state(updated["hash"]), "synced")
        (self.target / "SKILL.md").write_bytes(DOC + b"Target changes.\n")
        (self.target / ".env").write_text("Do not copy")
        self.assertEqual(state(updated["hash"]), "modified")
        with self.assertRaises(ValueError):
            self.call("write", archive=updated["archive"])
        actual = MODULE["check_state"](self.target, OWNER, updated["hash"])[1]
        returned = self.call("read", managed=True, expected=actual)
        self.call("write", "library", archive=returned["archive"], overwrite=True)
        self.call("acknowledge", expected=actual, hash=returned["hash"])
        self.assertEqual(state(returned["hash"]), "synced")
        self.assertTrue((self.target / ".env").exists())
        self.assertFalse((self.library / ".env").exists())
        self.assertIn(b"Target changes", (self.library / "SKILL.md").read_bytes())
        self.call("remove")
        self.assertFalse(self.target.exists())

    def test_failed_rename_restores_old_skill(self):
        self.fixture(self.library)
        original = Path.rename

        def fake_rename(path, destination):
            if path.name.startswith(".happiest-stage-"):
                raise OSError("fixture rename failure")
            return original(path, destination)

        with patch.object(Path, "rename", fake_rename), self.assertRaisesRegex(OSError, "fixture rename failure"):
            MODULE["replace"](self.library, [("SKILL.md", False, b"replacement")])
        self.assertEqual((self.library / "SKILL.md").read_bytes(), DOC)

    def test_versions_are_scanned_and_automatic_writes_check_the_saved_hash(self):
        self.fixture(self.library)
        manifest = self.library / "SKILL.md"
        manifest.write_bytes(DOC.replace(b"---\nUse", b'metadata:\n  version: "1.10.0-rc.2" # release candidate\n---\nUse'))
        old = self.call("read", "library")
        self.assertEqual(old["version"], "1.10.0-rc.2")
        self.call("write", archive=old["archive"])
        self.assertEqual(self.call("scan", hashes={NAME: old["hash"]})["rows"][0]["version"], old["version"])
        manifest.write_bytes(DOC.replace(b"---\nUse", b"version: '1.10.0'\n---\nUse").replace(b"\n", b"\r\n"))
        new = self.call("read", "library")
        self.assertEqual(new["version"], "1.10.0")
        (self.target / "local-note.md").write_text("Changed after the scan")
        with self.assertRaises(ValueError):
            self.call("write", archive=new["archive"], expected=old["hash"], overwrite=True, automatic=True)
        self.assertEqual((self.target / "local-note.md").read_text(), "Changed after the scan")
        with self.assertRaises(ValueError):
            self.call("write", "library", archive=old["archive"], expected=old["hash"], overwrite=True, automatic=True)
        self.assertEqual(self.call("read", "library")["version"], new["version"])


if __name__ == "__main__":
    unittest.main()
