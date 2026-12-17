"""Carry one Happiest service over an encrypted daemon terminal."""
import base64
import os
import shutil
import socket
import subprocess
import sys
import threading
import tty


def start():
    service = sys.argv[1]
    if service == "files":
        os.chdir(os.path.expanduser("~"))
        paths = ("/usr/libexec/sftp-server", "/usr/lib/openssh/sftp-server",
                 "/usr/lib/ssh/sftp-server", "/usr/libexec/openssh/sftp-server",
                 "/opt/homebrew/libexec/sftp-server", "/usr/local/libexec/sftp-server")
        server = next((p for p in paths if os.access(p, os.X_OK)), None) or shutil.which("sftp-server")
        if not server:
            print("HAPPIEST-NO-SFTP", flush=True)
            sys.exit(1)
        child = subprocess.Popen([server], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        return child.stdout, child.stdin
    if service == "models":
        client = socket.socket(socket.AF_UNIX)
        client.connect(sys.argv[2])
    elif service == "preview":
        client = socket.create_connection((sys.argv[2], int(sys.argv[3])), timeout=8)
        client.settimeout(None)
    else:
        sys.exit(1)
    return client.makefile("rb"), client.makefile("wb")


def read_requests():
    # Use a private reader. A blocked daemon thread holding sys.stdin's
    # buffered lock would abort the interpreter on remote HTTP EOF.
    with os.fdopen(os.dup(0), "rb") as reader, sink:
        for line in reader:
            sink.write(base64.b64decode(line.strip(), validate=True))
            sink.flush()


tty.setraw(0)
try:
    source, sink = start()
except OSError as error:
    print("HAPPIEST-ERROR:", error.strerror, flush=True)
    sys.exit(1)

print("HAPPIEST-READY", flush=True)
reader = threading.Thread(target=read_requests, daemon=True)
reader.start()
while True:
    chunk = source.read1(12288)
    if not chunk:
        break
    print("HAPPIEST-DATA:" + base64.b64encode(chunk).decode(), flush=True)
print("HAPPIEST-EOF", flush=True)
# The daemon coalesces terminal output. Let the client close this owned
# terminal after it receives EOF, or reap it if the client disappeared.
reader.join(timeout=10)
