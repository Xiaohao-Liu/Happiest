import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
import uuid

HELPER = Path("src-tauri/src/ssh/happiest-exp.py").resolve()
SOURCE = HELPER.read_text()
MONITOR = Path("src-tauri/src/ssh/tied-monitor.py").read_text()
PARSE = runpy.run_path(str(HELPER))


class Experiments(unittest.TestCase):
    def test_progress_metrics_and_failure_patterns(self):
        progress, metrics, alerts = PARSE["parse_log"]([
            "rank=0 20%|##| 2/10 [00:03<00:12]", "rank=1 loss=2.1", "step 3/10 loss=1.2 acc=0.74",
            "rank=0 memory=25", "rank=1 OOM", "loss=NaN", "Traceback (most recent call last):",
        ])
        self.assertEqual(progress, {"cur": 3, "total": 10, "unit": "step"})
        self.assertEqual(metrics, {"loss": 1.2, "acc": 0.74, "memory": 25.0})
        self.assertEqual(alerts, ["OOM", "NaN/Inf", "Process error"])
        self.assertEqual(PARSE["parse_log"](["epoch 1/8"])[0]["unit"], "epoch")
        self.assertEqual(PARSE["parse_log"](["3%|  | 3/100 [00:04]"])[0]["cur"], 3)

    def test_state_and_model_validation(self):
        f = PARSE["state_of"]
        self.assertEqual(f({"code": 0}, False, 0, 0, [], 60_000), "completed")
        self.assertEqual(f({"code": 1}, True, 0, 0, [], 60_000), "failed")
        self.assertEqual(f(None, False, 0, 0, [], 60_000), "failed")
        self.assertEqual(f(None, None, 0, 0, [], 60_000), "unknown")
        self.assertEqual(f(None, True, 0, 1, [{"utilization": 1}], 1_300_000), "stalled")
        valid = {"health": "ok", "vsExpect": "偏离", "note": "吞吐低", "evidence": [1]}
        self.assertEqual(PARSE["validate"](valid, 1)["health"], "warn")
        self.assertIsNone(PARSE["validate"]({**valid, "evidence": [2]}, 1))
        self.assertIsNone(PARSE["validate"]({**valid, "note": "a" * 21}, 1))
        self.assertEqual(PARSE["validate"]({**valid, "note": "Throughput is below the expected threshold"}, 1, "en")["health"], "warn")
        self.assertIsNone(PARSE["validate"]({**valid, "note": "a " * 13}, 1, "en"))

    def test_remote_wrapper_uses_existing_ssh_destination_and_collects_exit(self):
        with tempfile.TemporaryDirectory(prefix="hepr-", dir="/tmp") as root:
            home = Path(root)
            remote = home / "remote"
            remote.mkdir()
            ssh = home / "ssh"
            compat = """import subprocess
_original = subprocess.run
def run(*args, **kwargs):
    assert not {"capture_output", "text"}.intersection(kwargs)
    return _original(*args, **kwargs)
subprocess.run = run
"""
            ssh.write_text("#!" + sys.executable + "\nimport os,shlex,sys\n"
                           "assert sys.argv[1:7]==['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=5']\n"
                           "host=sys.argv[7]\n"
                           "if host!='fixture':\n"
                           " print('ssh: Could not resolve hostname '+host, file=sys.stderr)\n"
                           " sys.exit(255)\n"
                           "os.environ['HOME']=os.environ['FIXTURE_REMOTE']\n"
                           "command=shlex.split(sys.argv[-1])\n"
                           f"os.execv(sys.executable,[sys.executable,'-c',{compat!r}+command[2],*command[3:]])\n")
            ssh.chmod(0o700)
            env = {**os.environ, "HOME": root, "PATH": root + ":" + os.environ["PATH"], "FIXTURE_REMOTE": str(remote)}
            session = "claude-" + str(uuid.uuid4())

            def request(args, packet=None, success=True):
                result = subprocess.run([sys.executable, str(HELPER), *args], env=env, cwd=root,
                                        input=json.dumps(packet) if packet else None, text=True,
                                        capture_output=True, timeout=12)
                self.assertEqual(result.returncode == 0, success, result.stderr)
                return result.stdout if success else result

            request(["_app", "configure"], {"enabled": True, "source": SOURCE})
            request(["_app", "session"], {"enabled": True, "session": session})
            root_args = ["--session", session]
            fields = ["--name", "remote attach", "--goal", "measure", "--expect", "finish", "--log", "train.log", "--pid", str(os.getpid())]
            for host in ("missing", "fixture"):
                args = fields if host == "missing" else [*fields, "--cwd", "/path/does-not-exist"]
                failed = request([*root_args, "attach", *args, "--host", host], success=False)
                self.assertEqual(failed.stdout, "")
                self.assertIn("Could not resolve hostname" if host == "missing" else "working directory is unavailable", failed.stderr)
                self.assertEqual(json.loads(request([*root_args, "list"])), [])
            attached = request([*root_args, "attach", *fields, "--host", "FIXTURE"]).strip()
            row = json.loads(request(["_app", "collect"], {"ids": [attached], "source": SOURCE}))["records"][0]
            self.assertEqual(row["meta"]["host"], "fixture")
            self.assertEqual(row["sample"]["state"], "running")
            log = request(["--session", session, "run", "--name", "remote test", "--goal", "measure", "--expect", "finish",
                           "--host", "fixture", "--", sys.executable, "-c", "print('step 2/2 acc=0.82')"])
            rid = log.splitlines()[0]
            result = json.loads(request(["_app", "collect"], {"ids": [rid], "source": SOURCE}))["records"][0]["sample"]
            self.assertEqual(result["state"], "completed")
            self.assertEqual(result["remoteContext"]["cwd"], str(remote))
            self.assertEqual(result["metrics"]["acc"], .82)

    @unittest.skipUnless(shutil.which("tmux"), "isolated tmux is required")
    def test_isolated_tmux_registry_and_model_throttle(self):
        with tempfile.TemporaryDirectory(prefix="hep-", dir="/tmp") as root:
            home = Path(root)
            env = {**os.environ, "HOME": root, "PATH": root + ":" + os.environ["PATH"], "TMUX_TMPDIR": root}
            env.pop("TMUX", None)
            session = "codex-" + str(uuid.uuid4())
            root_data = home / ".local/share/happiest/experiments"
            tmux = [shutil.which("tmux"), "-L", "happiest-prototype", "-f", "/dev/null"]
            fake_log = home / "calls"
            provider = home / "claude"
            provider.write_text("#!/bin/sh\nprintf . >> \"$HOME/calls\"\nprintf '%s\\n' '{\"health\":\"ok\",\"vsExpect\":\"偏离\",\"note\":\"吞吐低\",\"evidence\":[1]}'\n")
            provider.chmod(0o700)

            def app(command, payload):
                out = subprocess.run([sys.executable, str(HELPER), "_app", command], input=json.dumps(payload), env=env,
                                     cwd=home, text=True, capture_output=True, timeout=15, check=True)
                return json.loads(out.stdout)

            def cli(*args, success=True):
                out = subprocess.run([sys.executable, str(HELPER), "--session", session, *args], env=env, cwd=home,
                                     text=True, capture_output=True, timeout=15)
                self.assertEqual(out.returncode == 0, success, out.stderr)
                return out

            app("configure", {"enabled": True, "source": SOURCE})
            fields = ["--name", "fixture", "--goal", "check peak", "--expect", "throughput > 20", "--language", "en"]
            self.assertIn("Happiest", cli("run", *fields, "--", sys.executable, "-c", "print(1)", success=False).stderr)
            self.assertIn("--expect", cli("run", "--name", "missing", "--goal", "x", "--", "true", success=False).stderr)
            app("session", {"session": session, "enabled": True})
            installed = root_data / "happiest-exp"
            self.assertTrue(os.access(installed, os.X_OK))
            self.assertEqual((home / ".local/bin/happiest-exp").resolve(), installed.resolve())
            command = [str(installed), "--session", session, "run", *fields, "--", sys.executable, "-c",
                       "print('step 1/3 loss=2 acc=.7');print('step 3/3 loss=1 acc=.8')"]
            try:
                subprocess.run([*tmux, "new-session", "-d", "-s", "fixture", *command], env=env, cwd=home, check=True)
                deadline = time.monotonic() + 5
                done = []
                while not done and time.monotonic() < deadline:
                    done = list(root_data.glob("*/exit.json"))
                    if not done:
                        time.sleep(0.04)
                self.assertEqual(len(done), 1)
                rid = done[0].parent.name
                cli("expect", rid, "throughput > 25", "--watch", "OOM")
                cli("note", rid, "merged config")
                cli("result", rid, "--metric", "acc=0.8", "--artifact", "fixture.out")
                summary = app("collect", {"ids": [rid], "source": SOURCE})["records"][0]
                self.assertEqual(summary["sample"]["state"], "completed")
                self.assertEqual(summary["sample"]["progress"]["cur"], 3)
                self.assertEqual(summary["events"][-1]["metrics"]["acc"], 0.8)
                self.assertEqual(summary["meta"]["watch"], "OOM")
                self.assertEqual(summary["meta"]["language"], "en")

                bad = cli("run", *fields, "--", sys.executable, "-c", "print('OOM loss=NaN');raise SystemExit(2)", success=False)
                failed = bad.stdout.splitlines()[0]
                self.assertEqual(app("collect", {"ids": [failed], "source": SOURCE})["records"][0]["sample"]["alerts"], ["OOM", "NaN/Inf"])
                cli("outcome", failed, "completed", "--reason", "Workload succeeded but the log follower returned exit 2.")
                corrected = app("collect", {"ids": [failed], "source": SOURCE})["records"][0]
                self.assertEqual(corrected["sample"]["state"], "completed")
                self.assertEqual(corrected["exit"]["code"], 2)
                self.assertEqual(corrected["outcome"]["phase"], "completed")

                alive = subprocess.Popen([sys.executable, "-c", "import time;time.sleep(60)"], env=env, cwd=home)
                try:
                    log = home / "attach.log"
                    log.write_text("step 9/10 throughput=8\n")
                    attached = cli("attach", *fields, "--pid", str(alive.pid), "--log", str(log)).stdout.splitlines()[0]
                    self.assertEqual(app("collect", {"ids": [attached], "source": SOURCE})["records"][0]["sample"]["state"], "running")
                    alive.kill()
                    alive.wait()
                    self.assertEqual(app("collect", {"ids": [attached], "source": SOURCE})["records"][0]["sample"]["state"], "unverified")
                finally:
                    if alive.poll() is None:
                        alive.kill()
                        alive.wait()

                model = {"id": rid, "provider": "claude", "monitor": MONITOR, "lines": ["throughput=8"],
                         "context": {"expect": "throughput > 25"}}
                result = app("analyse", {**model, "language": "en"})["result"]
                self.assertEqual(result["health"], "warn")
                self.assertEqual(result["excerpts"], [{"line": 1, "text": "throughput=8"}])
                app("analyse", {**model, "manual": True})
                app("analyse", model)
                self.assertEqual(fake_log.read_text(), ".")
                ledger = root_data / "analysis" / rid / "latest.json"
                saved = json.loads(ledger.read_text())
                saved["attemptedAt"] -= 61_000
                ledger.write_text(json.dumps(saved))
                app("analyse", model)
                self.assertEqual(fake_log.read_text(), ".")
                app("analyse", {**model, "manual": True})
                self.assertEqual(fake_log.read_text(), "..")

                app("session", {"session": session, "enabled": False})
                self.assertIn("not enabled", cli("run", *fields, "--", "true", success=False).stderr)
                self.assertTrue(app("collect", {"ids": [rid], "source": SOURCE})["records"][0]["sample"])
                app("configure", {"enabled": False})
                self.assertNotIn("sample", app("collect", {"ids": [rid], "source": SOURCE})["records"][0])
                app("mark", {"id": rid, "mark": "archived"})
                self.assertTrue((root_data / rid / "stdout.log").is_file())
                self.assertTrue(any(item["mark"] == "archived" for item in app("list", {})["records"]))
            finally:
                subprocess.run([*tmux, "kill-server"], env=env, capture_output=True)


if __name__ == "__main__":
    unittest.main()
