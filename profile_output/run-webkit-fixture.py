"""Run the native WebKit fixture and capture its one isolated WebContent process."""
from pathlib import Path
import subprocess
import sys
import tempfile
import time

here = Path(__file__).resolve().parent
with tempfile.TemporaryDirectory() as work:
    program = str(Path(work) / "fixture")
    subprocess.run(["swiftc", str(here / "webkit-fixture.swift"), "-o", program], check=True)

    def webcontent():
        snapshot = subprocess.check_output(["ps", "-axo", "pid=,comm="], text=True)
        return {
            int(line.strip().split(None, 1)[0]) for line in snapshot.splitlines()
            if line.endswith("/com.apple.WebKit.WebContent")
        }

    existing = webcontent()
    with (here / "webkit-phases.txt").open("w") as phases:
        test = subprocess.Popen([program, sys.argv[1], sys.argv[2]], stdout=phases)
        try:
            target = set()
            until = time.monotonic() + 8
            while not target and time.monotonic() < until:
                time.sleep(0.2)
                target = webcontent() - existing
            if len(target) != 1:
                raise RuntimeError(f"Expected one new WebContent process, got {sorted(target)}")
            pid = target.pop()
            start = time.monotonic()
            with (here / "webkit-comparison.txt").open("w") as output:
                output.write(f"Isolated WebContent PID {pid}; measured from {start:.3f}\n")
                output.flush()
                subprocess.run(
                    ["top", "-l", "63", "-s", "1", "-pid", str(pid), "-stats", "pid,command,cpu,mem"],
                    stdout=output, check=True,
                )
            test.wait(timeout=5)
        finally:
            if test.poll() is None:
                test.terminate()
                test.wait(timeout=5)
