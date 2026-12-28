"""Real coordinator commands in an isolated PTY. No installed user sessions."""
import json
import os
import platform
import pty
import runpy
import sys
from pathlib import Path

case = runpy.run_path(str(Path(__file__).with_name("test-coordinator.py")))["Coord"]()
case.setUp()
home, _, sender, _ = case.groups["A"]
helper = case.folder("A") / "exchange.approval.py"

def command(*args):
    pid, fd = pty.fork()
    if not pid:
        os.chdir(home)
        os.execve(sys.executable, [sys.executable,str(helper),"--as",sender,"coord",*args,"--json"],
                  {"HOME":str(home),"PATH":os.environ["PATH"],"TMUX_TMPDIR":str(home)})
    data = b""
    try:
        while True:
            chunk=os.read(fd,8192)
            if not chunk:
                break
            data+=chunk
    except OSError:
        pass
    finally:
        os.close(fd)
    assert os.waitpid(pid,0)[1]==0, data
    result=json.loads(data)["result"]
    print(args[0], sorted(result))
    return result

try:
    print(platform.platform(),sys.version.split()[0],helper.read_text().splitlines()[0])
    assert "[redacted]" in command("guide")["guide"]
    assert command("groups")["groups"][0]["id"] == case.group
    assert "SUPERSECRET" not in str(command("show","--group",case.group))
    assert command("tail","--group",case.group,"--member",case.member,"--lines","20")["id"]
    proposal=command("open-room","--group",case.group,"--goal","Inspect")
    assert command("assign","--group",case.group,"--title","Review","--accept","Evidence","--body","Inspect")["ask"]
    assert command("propose-end","--group",case.group,"--why","Complete")["ask"]
    assert command("propose-group","--name","Team","--members","codex:Dev","claude:Review","--why","Parallel")["ask"]
    assert [job["op"] for job in case.sync()["jobs"]]==["tail"]
    case.app("A","room_answer",dict(roomId=case.room,ask=proposal["ask"],action="accept"))
    job=case.sync()["jobs"][-1]
    assert job["op"]=="open-room"
    result=case.app("B","coord_execute",job)
    assert result["task"]=="T-1" and result==case.app("B","coord_execute",job)
finally:
    case.doCleanups()
