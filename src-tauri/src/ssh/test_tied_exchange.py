"""Contract for the Tied agent CLI output."""
import contextlib
import io
import json
from pathlib import Path
import runpy
import tempfile
import unittest


AGENT = runpy.run_path(str(Path(__file__).with_name("tied-exchange.py")))["agent"]
SENDER = "codex-12345678-1234-1234-1234-123456789012"
TARGET = "claude-12345678-1234-1234-1234-123456789013"


class AgentOutputTest(unittest.TestCase):
    def test_errors_and_success_keep_the_public_contract(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / "group"
            root.mkdir()
            (root / "messages").mkdir()
            (root / "members.json").write_text(json.dumps({SENDER: "Dev", TARGET: "Audit"}))
            self.assertEqual(self.run_cli(root, "team").splitlines()[-1],
                             "Next: Use a recipient ID with status --of or send --to.")
            roster = json.loads(self.run_cli(root, "team", "--json"))
            self.assertEqual(roster["result"]["recipients"], [TARGET])
            result = json.loads(self.run_cli(root, "send", "--to", TARGET, "--text", "Review the local artifact", "--json"))
            self.assertEqual(result["result"]["status"], "pending")
            self.assertTrue((root / "messages" / (result["result"]["id"] + ".json")).is_file())
            error = json.loads(self.run_cli(root, "--json", "send", "--to", TARGET, "--text", "a" * 2401, exit_code=2))
            self.assertEqual(error["error"]["code"], "invalid_task")
            self.assertEqual(error["error"]["next"], "Shorten the task and remove control characters, then resend.")
            self.assertIn("Next: ", self.run_cli(root, "status", "--of", "invalid", exit_code=2).splitlines()[-1])

    def run_cli(self, root, *args, exit_code=0):
        stdout = io.StringIO()
        with contextlib.redirect_stdout(stdout):
            self.assertEqual(AGENT(root, ["--as", SENDER, *args]), exit_code)
        return stdout.getvalue()


if __name__ == "__main__":
    unittest.main()
