"""Exercise the bundled Linux CLI on a private PTY, never printing an invitation."""
import fcntl
import json
import os
from pathlib import Path
import pty
import select
import socket
import struct
import subprocess
import sys
import tempfile
import termios
import time

binary = Path(sys.argv[1]).resolve()
scripts = Path(__file__).resolve().parent
node = binary.with_name("node")
assert node.is_file(), "Pass the path to an unpacked Linux happiest-server"


def launch(*args):
    master, slave = pty.openpty()
    try:
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 120, 200, 0, 0))
        process = subprocess.Popen(
            [binary, *args, "--data", str(home / "server")],
            cwd=home, env=env, stdin=slave, stdout=slave, stderr=slave,
        )
    finally:
        os.close(slave)
    return process, master


def read(master, running=False):
    output = b""
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        if not select.select([master], [], [], 0.1)[0]:
            continue
        try:
            chunk = os.read(master, 16384)
        except OSError:
            break
        if not chunk:
            break
        output += chunk
        if running and b"\n" in output:
            break
    return output.decode().replace("\r", "")


def cli(*args):
    proc, master = launch(*args)
    try:
        output = read(master)
        assert proc.wait(timeout=2) == 0, args[0]
        return output
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
        os.close(master)


with tempfile.TemporaryDirectory(prefix="happiest-cli-") as temp:
    home = Path(temp)
    env = {"HOME": temp, "TMUX_TMPDIR": temp, "SHELL": "/bin/bash",
           "PATH": "/usr/bin:/bin:/usr/local/bin", "LANG": "C.UTF-8", "TERM": "xterm-256color"}
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = str(sock.getsockname()[1])
    address = "127.0.0.1:" + port
    service, terminal = launch("serve", "--listen", "127.0.0.1", "--port", port, "--name", "PTY fixture")
    try:
        assert "PTY fixture · " + address in read(terminal, running=True)
        result = cli("pair", "--address", address, "--role", "control", "--qr")
        first = result.splitlines()[0]
        assert first.startswith("happiest-ws1.") and "PTY fixture · control · SHA-256" in result and len(result.splitlines()) > 30
        # Use stdin. Invitations and device tokens never appear in arguments or stdout.
        paired = subprocess.run([node, "--input-type=module", "-e", """
            import { readFileSync } from "node:fs";
            import { invite, Peer } from "./workspace-test-client.mjs";
            const code = invite(readFileSync(0,"utf8"));
            if (!code.address.startsWith("127.0.0.1:") || code.name !== "PTY fixture") process.exit(1);
            await Peer.pair(code, "Test tablet");
        """], cwd=scripts, env=env, input=first, text=True, capture_output=True, timeout=15)
        assert paired.returncode == 0, "Pairing failed"
        [device] = json.loads(cli("devices"))
        assert device["role"] == "control" and device["name"] == "Test tablet"
        assert "tokenHash" not in device
        assert "已撤销" in cli("revoke", device["id"])
        assert not json.loads(cli("devices"))
        print("PASS Linux PTY serve, pair with QR, TLS registration, devices, revoke")
    finally:
        service.terminate()
        service.wait(timeout=5)
        os.close(terminal)
