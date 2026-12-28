import json
import os
import runpy
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch
from pathlib import Path

Base = runpy.run_path(str(Path(__file__).with_name("test-tied-bridge.py")))["BridgeTest"]
os.environ["HAPPIEST_ROOM_INLINE_WATCHDOG"] = "1"

class Coord(unittest.TestCase):
    call, app, folder, agent = Base.call, Base.app, Base.folder, Base.agent

    def setUp(self):
        Base.setUp(self)
        self.room = self.app("A","room_open",dict(goal="Test",lead=self.groups["A"][2]))["room"]["id"]
        self.group, self.member = self.groups["B"][1:3]
        self.summary = dict(id=self.group, name="B", lead=self.member, members=[dict(id=self.member)],
                            roomId="", terminal=True, grant="test", goal="password=SUPERSECRET")
        self.sync()

    def sync(self):
        return self.app("A","bridge_sync",dict(name="",targets={},issuedAt=time.time_ns()//1000000,
            coord=dict(grants={self.group:"test"},updates=[self.summary]) if self.summary else None)).get("coord",{})

    def cli(self, *args, ok=True):
        return self.agent("A","coord",*args,succeeds=ok)["result" if ok else "error"]

    def test_guide(self):
        guide = self.cli("guide")["guide"]
        for text in ["[来源:", "[redacted]", "propose-end", "tail"]:
            self.assertIn(text,guide)

    def test_archive_revision(self):
        payload=dict(goal="第一轮",lead=self.member)
        first=self.app("B","room_open",payload)["room"]
        self.app("B","room_state",dict(roomId=first["id"],state="closed"))
        second=self.app("B","room_open",dict(payload,goal="第二轮"))["room"]
        self.app("B","room_user",dict(roomId=second["id"],kind="say",task="T-1",text="password=TOPSECRET"))
        args=dict(roomId=second["id"],memberIds=list(self.groups["B"][2:]))
        archive=self.app("B","coord_snapshot",args)
        self.assertNotIn("TOPSECRET",str(archive))
        self.assertIn("[redacted]",str(archive))
        self.assertEqual([r["meta"]["goal"] for r in archive["rounds"]],["第二轮","第一轮"])
        self.app("B","room_user",dict(roomId=second["id"],kind="say",task="T-1",text="late comment"))
        self.app("B","disable",dict(args,archiveRevision=archive["revision"]),False)
        self.assertTrue((self.folder("B")/"members.json").exists())
        self.app("B","coord_snapshot",dict(args,memberIds=[self.member]),False)
        (self.folder("B")/"room/tasks/T-1.thread.jsonl").unlink()
        (self.folder("B")/"room/tasks/T-1.thread.jsonl").symlink_to(self.folder("B")/"members.json")
        self.app("B","coord_snapshot",args,False)

    def test_default_human_output(self):
        args = [self.folder("A")/"exchange.approval.py","--as",self.groups["A"][2],"coord","groups"]
        self.call("A",args,json_output=False)

    def test_per_group_opt_out_and_retry(self):
        self.summary["terminal"] = False
        self.sync()
        self.cli("tail","--group",self.group,ok=False)
        self.cli("show","--group",self.group)
        p = self.cli("open-room","--group",self.group,"--goal","Review")
        self.app("A","room_answer",dict(roomId=self.room,ask=p["ask"],action="accept"))
        self.app("A","room_answer",dict(roomId=self.room,ask=p["ask"],action="accept"),False)
        self.app("A","coord_result",dict(id=p["id"],status="failed",receipt={"error":"offline"}))
        self.assertFalse(self.sync()["jobs"])
        self.app("A","coord_retry",dict(id=p["id"]))
        self.assertEqual(self.sync()["jobs"][0]["status"],"queued")

    def test_expired_or_replaced_grants_do_not_reveal_pending_tail(self):
        self.cli("tail","--group",self.group)
        job = self.sync()["jobs"][0]
        self.app("A","coord_result",dict(id=job["id"],status="delivered",receipt={"text":"cached", "lines":1}))
        self.summary["terminal"] = False
        self.sync()
        self.cli("tail","--group",self.group,ok=False)
        path = self.folder("A") / "coord.json"
        self.assertNotIn("cached",path.read_text())
        data = json.loads(path.read_text())
        data["expires"] = 1
        path.write_text(json.dumps(data))
        self.cli("show","--group",self.group,ok=False)
        self.agent("B","coord","groups",succeeds=False)

    def test_summary_limit_and_redaction(self):
        self.summary["activity"] = ["Bearer abcdef12345", "CLOUD_CREDENTIAL_ID=abcdef12345",
            "-----BEGIN PRIVATE KEY-----\nabcdef12345\n-----END PRIVATE KEY-----", "eyJabc.def.abcdef12345"]
        self.summary["board"] = {"secret":"abcdef12345"}
        self.sync()
        self.assertNotIn("abcdef12345",str(self.cli("show","--group",self.group)))
        self.summary["tasks"] = ["页"*45000]
        self.app("A","bridge_sync",dict(name="",targets={},issuedAt=time.time_ns()//1000000,
            coord=dict(grants={self.group:"test"},updates=[self.summary])),False)

    def test_scope(self):
        self.assertNotIn("SUPERSECRET",json.dumps(self.cli("show","--group",self.group)))
        self.assertIn(self.group,json.dumps(self.cli("groups")))
        self.summary = None
        self.sync()
        self.cli("show","--group",self.group,ok=False)

    def test_approval(self):
        p=self.cli("assign","--group",self.group,"--title","Audit","--accept","tests")
        q=self.cli("propose-end","--group",self.group,"--why","Finished")
        r=self.cli("propose-group","--name","Team","--members","codex:Dev","claude:Audit","--why","New")
        self.assertFalse(self.sync()["jobs"])
        self.assertFalse((self.folder("B")/"room").exists())
        self.app("A","room_answer",dict(roomId=self.room,ask=q["ask"],action="reject",note="keep"))
        self.app("A","room_answer",dict(roomId=self.room,ask=p["ask"],action="accept",coordCard="replaced"),False)
        card=self.app("A","room_view",dict(roomId=self.room,ask=p["ask"]))["card"]
        self.app("A","room_answer",dict(roomId=self.room,ask=p["ask"],action="accept",coordCard=card["body"]))
        jobs=self.sync()["jobs"]
        self.assertEqual([x["ask"] for x in jobs],[p["ask"]])
        job=jobs[0]
        self.app("A","coord_result",dict(id=job["id"],status="queued"))
        self.assertEqual(self.sync()["jobs"][0]["id"],job["id"])
        a=self.app("B","coord_execute",job)
        self.assertEqual(a,self.app("B","coord_execute",job))
        self.app("A","coord_result",dict(id=job["id"],status="delivered",receipt=a))
        self.assertFalse(self.sync()["jobs"])
        self.app("A","room_answer",dict(roomId=self.room,ask=r["ask"],action="accept"))
        self.assertEqual([x["ask"] for x in self.sync()["jobs"]],[r["ask"]])

    def test_tail(self):
        temp = tempfile.TemporaryDirectory(dir="/tmp")
        self.addCleanup(temp.cleanup)
        with patch.dict(os.environ, {"TMUX_TMPDIR":temp.name}):
            cmd=["tmux","-L","happiest-prototype"]
            subprocess.check_call(cmd+["new-session","-d","-s",self.member,"printf 'hello token=SUPERSECRET\\n'; sleep 30"])
            self.addCleanup(subprocess.run,cmd+["kill-session","-t",self.member],env=dict(os.environ))
            self.cli("tail","--group",self.group)
            self.cli("tail","--group",self.group,ok=False)
            job=self.sync()["jobs"][0]
            result=self.app("B","coord_capture",job)
            self.assertIn("hello",result["text"])
            self.assertNotIn("SUPERSECRET",result["text"])
            self.app("B","coord_capture",job,False)
            self.app("A","coord_result",dict(id=job["id"],status="delivered",receipt=result))
            self.assertIn("hello",json.dumps(self.cli("tail","--group",self.group)))
            self.assertIn(self.member,(self.folder("A")/"room/notes.jsonl").read_text())

if __name__=="__main__":
    unittest.main(defaultTest="Coord")
