"""Carry one Happiest service over an encrypted daemon terminal."""
import base64
import os
import socket
import subprocess
import sys
import threading
import tty

tty.setraw(0)
service = sys.argv[1]
if service == "files":
    os.chdir(os.path.expanduser("~"))
    paths = ("/usr/libexec/sftp-server", "/usr/lib/openssh/sftp-server", "/usr/lib/ssh/sftp-server")
    child = subprocess.Popen([next(p for p in paths if os.access(p, os.X_OK))],
                             stdin=subprocess.PIPE, stdout=subprocess.PIPE)
    source, sink = child.stdout, child.stdin
else:
    if service == "models":
        client = socket.socket(socket.AF_UNIX)
        client.connect(sys.argv[2])
    else:
        client = socket.create_connection((sys.argv[2], int(sys.argv[3])), timeout=8)
        client.settimeout(None)
    source, sink = client.makefile("rb"), client.makefile("wb")


def read_requests():
    try:
        for line in sys.stdin.buffer:
            sink.write(base64.b64decode(line.strip(), validate=True))
            sink.flush()
    finally:
        sink.close()


print("HAPPIEST-READY", flush=True)
threading.Thread(target=read_requests, daemon=True).start()
while True:
    chunk = source.read1(12288)
    if not chunk:
        break
    print(base64.b64encode(chunk).decode(), flush=True)
