"""A CLI smoke test in a private PTY. Uses the isolated Council fixture only."""
import json
import os
import platform
import pty
import runpy
import sys
from pathlib import Path

scripts = Path(__file__).resolve().parent
case = runpy.run_path(str(scripts / "test-council.py"))["Council"]()
case.setUp()


def command(name, executable, *args, allowed=True):
    home = str(case.groups[name][0])
    pid, terminal = pty.fork()
    if not pid:
        os.chdir(home)
        os.execve(sys.executable, [sys.executable, str(executable), *args],
                  {**os.environ, "HOME": home, "TMUX_TMPDIR": home})
    result = b""
    try:
        while True:
            try:
                chunk = os.read(terminal, 8192)
            except OSError:
                break
            if not chunk:
                break
            result += chunk
    finally:
        os.close(terminal)
    status = os.waitpid(pid, 0)[1]
    assert (status == 0) == allowed, result[:240]
    if result:
        reply = json.loads(result)
        assert reply["ok"] == allowed
        return reply.get("result") if allowed else reply["error"]


def cli(name, who, op, data=None, allowed=True):
    script = case.folder(name) / "exchange.approval.py"
    args = ["--as", case.groups[name][who], "--json", "council", op]
    if op not in ("start", "list", "guide"):
        args += ["--id", case.m["id"]]
    if data is not None:
        args += ["--data", json.dumps(data)]
    return command(name, script, *args, allowed=allowed)


try:
    print(platform.platform(), sys.version.split()[0])
    case.seed()
    print((case.folder("A") / "exchange.approval.py").read_text().splitlines()[0])
    case.ui("cancel")
    assert cli("A",2,"guide")["guide"]
    case.m=cli("A",2,"start",case.data)
    case.ui()
    case.invite()
    for name in case.targets:
        assert cli(name,2,"list")["meetings"]
        cli(name,2,"represent")
        cli(name,3,"submit",case.statement(name))
    case.relay()
    cli("A",2,"follow",dict(question="Which parts can be deferred?"))
    case.relay()
    for name in case.targets:
        cli(name,3,"submit",case.statement(name))
    case.relay()
    cli("A",2,"propose",case.card(B=15,C=5))
    cli("A",2,"accept",allowed=False)
    case.ui()
    case.ui("accept")
    case.relay()
    assert len(cli("B",3,"show")["actions"])==2
    for stage in ("received","running","verified"):
        cli("B",3,"receipt",dict(action="a1",version=1,status=stage))
        case.relay()
    assert any(item["status"]=="verified" for item in case.m["deliveries"])
    print("PASS: invite, represent, submit, follow, propose, agent denied adjudication, three actions, receipts")
    home = case.groups["A"][0]
    source = scripts.parent / "src-tauri/src/ssh/happiest-todos.py"
    tool = home / ".local/bin/happiest-todos"
    tool.parent.mkdir(parents=True, exist_ok=True)
    tool.write_bytes(source.read_bytes())
    original = home/"old.json"
    new = home/"new.json"
    original.write_text(json.dumps(dict(version=2,date="2027-01-04",items=[])))
    new.write_text(json.dumps(dict(version=2,date="2027-01-04",items=[dict(id="a2",title="Review",
                        actions=[],time="13:00-14:00",source=case.m["todos"][0]["source"])])))
    base=command("A",tool,"write",str(original),"--json")["revision"]
    assert command("A",tool,"preview",str(new),"--json")["diff"]["added"]
    command("A",tool,"write","--base",base,str(new),"--json")
    command("A",tool,"write","--base",base,str(original),"--json",allowed=False)
    command("A",tool,"merge","--base",base,"--original",str(original),str(new),"--json")
    assert command("A",tool,"show","--json")["content"]["items"][0]["source"]["meeting"]==case.m["id"]
    print("PASS: Todos v2 preview, conditional save, stale write refused, merge and meeting reference")
finally:
    case.doCleanups()

# Two contacts with the same display name, no public bridge addresses and no
# active rounds. Use a new set of temporary homes so no old grant can help.
case = runpy.run_path(str(scripts / "test-council.py"))["Council"]()
case.setUp()
try:
    case.idle()
    case.ui("cancel")
    team = command("A",case.folder("A")/"exchange.approval.py","--as",case.groups["A"][2],"--json","team")
    assert team["bridges"] == []
    ids = [entry["group"] for entry in team["council"]]
    assert set(ids) == {case.groups[name][1] for name in "BC"}
    request = dict(topic="Next review", hours=12, deadline=4000000000)
    cli("A",2,"start",dict(request,groups=["Writing team"]),allowed=False)
    case.m = cli("A",2,"start",dict(request,groups=ids))
    assert set(case.m["projects"]) == {"Writing team · "+group for group in ids}
    case.ui()
    case.ui("invite",reviewed=True)
    for packet in case.sync_groups():
        case.deliver(packet)
    for name in "BC":
        cli(name,2,"represent")
        cli(name,2,"submit",dict(case.statement(name),evidence=[]))
    for packet in case.sync_groups():
        case.deliver(packet)
    assert all(p["status"]=="submitted" for p in cli("A",2,"show")["projects"].values())
    assert not (case.folder("B")/"room/room.json").exists()
    print("PASS: ambiguous name refused, team IDs invite idle and closed groups, appointed contacts represent and submit")
    # Exercise start in the installed CLI as well as the app. A missing
    # liaison must not silently redirect to the other group of the same name.
    config = case.configs["A"]
    missing = case.groups["B"][1]
    config["councilMissing"] = {missing: "Writing team"}
    config["councilAccess"]["links"] = [case.links["C"]]
    config["council"] = [row for row in config["council"] if row["group"] != missing]
    case.app("A", "bridge_sync", config)
    for token in (missing, "Writing team"):
        assert "该组没有对接人" in str(cli("A",2,"start",dict(request,groups=[token]),allowed=False))
    config["councilLiaison"] = None
    case.app("A", "bridge_sync", config)
    assert "该组没有对接人" in str(cli("A",2,"start",dict(request,groups=[case.groups["C"][1]]),allowed=False))
    print("PASS: missing target by ID or ambiguous name and missing coordinator liaison refused by council start")
finally:
    case.doCleanups()
