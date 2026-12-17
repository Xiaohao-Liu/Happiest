"""Run the same tmux selection fragment as the workbench on isolated sockets."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


SELECT = (Path(__file__).resolve().parents[1] / "src-tauri/src/ssh/tmux-client.sh").read_text()
QUERY = '"${HAPPIEST_TMUX:-tmux}" -L happiest-prototype display-message -p "#{version}"'


class TmuxClientTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix="happiest-tmux-")
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.env = {**os.environ, "TMUX_TMPDIR": folder.name}
        self.env.pop("TMUX", None)
        self.env.pop("TMUX_PANE", None)

    def client(self, directory, source):
        exe = self.root / directory / "tmux"
        exe.parent.mkdir()
        exe.write_text('#!/bin/sh\n[ "$1" = -L ] && [ "$2" = happiest-prototype ] || exit 1\n' + source)
        exe.chmod(0o700)
        return str(exe.parent)

    def run_shell(self, command):
        return subprocess.run(["/bin/sh", "-c", command], env=self.env, input="任务\n",
                              capture_output=True, text=True, timeout=5)

    def test_zero_exit_with_old_server_error_preserves_stdin_and_path(self):
        new = self.client("new", 'echo "server version is too old for client" >&2; exit 0')
        old = self.client("old client", 'echo 3.0a')
        self.env["PATH"] = os.pathsep.join([new, old, "/usr/bin", "/bin"])
        before = self.run_shell(QUERY)
        self.assertEqual(before.returncode, 0)
        self.assertIn("server version is too old", before.stderr)
        after = self.run_shell(SELECT + QUERY + '; cat; echo "$PATH"')
        self.assertEqual(after.stdout, "3.0a\n任务\n" + self.env["PATH"] + "\n")
        self.assertEqual(after.stderr, "")

    def test_first_launch_uses_default_client(self):
        first = self.client("new", 'echo "no server running" >&2; exit 1')
        self.env["PATH"] = os.pathsep.join([first, self.client("other", "echo 3.0a")])
        result = self.run_shell(SELECT + 'command -v "${HAPPIEST_TMUX:-tmux}"')
        self.assertEqual(result.stdout.strip(), first + "/tmux")

    def test_real_mixed_versions_keep_the_same_pane(self):
        old = Path("/usr/bin/tmux")
        new = shutil.which("tmux")
        if not new or not old.exists() or old.samefile(new):
            self.skipTest("requires separate system and user tmux clients")
        tmux = [str(old), "-L", "happiest-prototype", "-f", "/dev/null"]
        def run(*args):
            return subprocess.check_output([*tmux, *args], env=self.env, text=True, timeout=5)
        run("new-session", "-ds", "fixture", "sleep 30")
        try:
            pid = run("display-message", "-p", "#{pane_pid}")
            version = run("display-message", "-p", "#{version}")
            result = self.run_shell(SELECT + QUERY)
            self.assertEqual(result.stdout, version, result.stderr)
            self.assertEqual(run("display-message", "-p", "#{pane_pid}"), pid)
        finally:
            run("kill-session", "-t", "fixture")


if __name__ == "__main__":
    unittest.main()
