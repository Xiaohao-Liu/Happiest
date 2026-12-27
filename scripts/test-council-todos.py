"""Exercise the real CLI, using only a temporary HOME."""
import concurrent.futures
import copy
import uuid
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

TOOL = Path(__file__).resolve().parents[1] / "src-tauri/src/ssh/happiest-todos.py"


class Plan(unittest.TestCase):
    def run_cli(self,*args,data=None,ok=True):
        p=subprocess.run([sys.executable,str(TOOL),*args,"--json"], input=json.dumps(data), text=True,
                         env={**os.environ,"HOME":self.tmp.name},capture_output=True,timeout=5)
        if ok is not None:
            self.assertEqual(p.returncode==0,ok,p.stderr or p.stdout[:400])
        ret=json.loads(p.stdout)
        return ret if ok is None else ret["result" if ok else "error"]

    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path=Path(self.tmp.name)/".local/share/happiest/todos/todos.json"
        item=lambda id,h:dict(id=id,time=f"{h:02d}:00-{h+1:02d}:00",title=id,actions=[])
        self.item=item
        self.plan=dict(version=2,date="2027-01-04",items=[item("keep",9),item("review",10),item("remove",16)],
                       plans=[dict(date="2027-01-05",items=[item("tomorrow",9)]),dict(date="2027-01-10",summary="other")])
        self.seed=self.run_cli("write",data=self.plan)
        self.run_cli("done","keep")

    def test_group_source_has_no_fictitious_task(self):
        uid=lambda: str(uuid.uuid4())
        ref=dict(machine="local",group=uid(),roomId="",task="",host=uid(),meeting=uid(),version=1,action="a1",representative="Lead")
        plan=self.change()
        plan["items"][2]["source"]=ref
        self.run_cli("preview",data=plan)
        ref["task"]="T-1"
        self.run_cli("preview",data=plan,ok=False)

    def test_no_blind_replacement(self):
        raw=self.path.read_bytes()
        self.run_cli("write",data={**self.plan,"items":[]},ok=False)
        self.assertEqual(self.path.read_bytes(),raw)


    def change(self,plan=None):
        return {**(plan or self.plan),"items":[self.item("keep",9),self.item("review",11),self.item("a2",13)]}

    def test_preview_cancel_and_rebase(self):
        raw=self.path.read_bytes()
        v=self.seed["revision"]
        diff=self.run_cli("preview",data=self.change())["diff"]
        self.assertEqual([x["id"] for x in diff["added"]],["a2"])
        self.assertEqual([x["after"]["id"] for x in diff["rescheduled"]],["review"])
        self.assertEqual([x["id"] for x in diff["removed"]],["remove"])
        self.assertFalse(diff["conflicts"])
        self.assertEqual(raw,self.path.read_bytes())
        original=Path(self.tmp.name)/"base.json"
        original.write_bytes(raw)
        updated=copy.deepcopy(self.plan)
        updated["plans"][0]["items"][0]["time"]="15:00-16:00"
        v2=self.run_cli("write","--base",v,data=updated)["revision"]
        self.assertNotEqual(v,v2)
        before=self.path.read_bytes()
        failed=self.run_cli("write","--base",v,data=self.change(),ok=False)
        self.assertRegex(failed["next"],"show.*revision.*write --base.*merge")
        self.assertEqual(failed["current"],updated)
        self.assertEqual(self.path.read_bytes(),before)
        merge=self.run_cli("merge","--base",v,"--original",str(original),data=self.change())
        self.assertTrue(merge["stale"])
        self.assertFalse(merge["diff"]["conflicts"])
        self.assertEqual(merge["content"],self.change(updated))
        result=self.run_cli("write","--base",merge["revision"],data=merge["content"])
        self.assertEqual(result["done"],["keep"])
        self.assertTrue(self.run_cli("write","--base",merge["revision"],data=merge["content"])["unchanged"])
        self.assertEqual(self.run_cli("show")["content"],self.change(updated))

    def test_race_and_conflicts(self):
        original=Path(self.tmp.name)/"base"
        original.write_bytes(self.path.read_bytes())
        v=self.seed["revision"]
        def update(hour):
            return {**self.plan,"items":[self.item("keep",9),self.item("review",hour),self.item("remove",16)]}
        with concurrent.futures.ThreadPoolExecutor() as pool:
            results=list(pool.map(lambda h:self.run_cli("write","--base",v,data=update(h),ok=None),[11,12]))
        self.assertEqual(sum(r["ok"] for r in results),1)
        for candidate in [update(14),{**self.plan,"items":[]}]:
            diff=self.run_cli("merge","--base",v,"--original",str(original),data=candidate)["diff"]
            item=diff["conflicts"][0]
            self.assertEqual(item["id"],"review")
            self.assertEqual(item["current"]["time"],self.run_cli("show")["content"]["items"][1]["time"])
            self.assertEqual(item["proposed"],None if not candidate["items"] else dict(self.item("review",14),date=self.plan["date"]))
        overlap=update(9)
        self.assertEqual(self.run_cli("preview",data=overlap)["diff"]["conflicts"][0]["kind"],"overlap")

    def test_failed_validation_and_check_state(self):
        before=self.path.read_bytes()
        for wrong in [dict(self.plan,items=[self.item("tomorrow",8)]),dict(self.plan,preface="x"*100000)]:
            self.run_cli("write","--base",self.seed["revision"],data=wrong,ok=False)
            self.assertEqual(before,self.path.read_bytes())
        self.run_cli("undone","keep")
        self.assertFalse(self.run_cli("write","--base",self.seed["revision"],data=self.change())["done"])

    def test_writer_and_council_source(self):
        import uuid
        uid=lambda:str(uuid.uuid4())
        session="codex-"+uid()
        tmux=Path(self.tmp.name)/"tmux"
        tmux.write_text('#!/bin/sh\ncase "$*" in\n*display-message*) echo "%2|2|0|0|0|codex";;\n*capture-pane*) echo "› $DRAFT";;\n*) exit 4;;\nesac\n')
        tmux.chmod(0o700)
        plan=self.change()
        ref=dict(machine="local",group=uid(),roomId=uid(),task="T-1",host=uid(),meeting=uid(),version=1,action="a2",representative="Lead")
        plan["items"][2]["source"]=ref
        before=self.path.read_bytes()
        payload=dict(op="save",base=self.seed["revision"],proposed=plan,confirmed=True)
        def call(draft,body):
            return subprocess.run([sys.executable,str(TOOL),"_draft",session], input=json.dumps(body),text=True,
                              env={**os.environ,"HOME":self.tmp.name,"HAPPIEST_TMUX":str(tmux),"DRAFT":draft},capture_output=True,timeout=5)
        self.assertNotEqual(call("typing",payload).returncode,0)
        self.assertNotEqual(call("",dict(payload,confirmed=False)).returncode,0)
        self.assertEqual(self.path.read_bytes(),before)
        saved=call("",payload)
        self.assertEqual(saved.returncode,0,saved.stderr)
        snapshot=self.run_cli("done","a2")
        self.assertEqual(snapshot["content"]["items"][2]["source"],ref)
        self.assertEqual(snapshot["done"],["keep","a2"])
        self.assertFalse((Path(self.tmp.name)/".local/share/happiest/tied").exists())



if __name__ == "__main__":
    unittest.main()
