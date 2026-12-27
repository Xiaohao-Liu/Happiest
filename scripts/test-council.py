"""Run the installed helper in separate temporary HOMEs; no user rooms or terminal input."""
import concurrent.futures
import json
import os
import runpy
import time
import unittest
import uuid
from pathlib import Path

bridge = runpy.run_path(str(Path(__file__).with_name("test-tied-bridge.py")))
Base = bridge["BridgeTest"]
SOURCE = bridge["SOURCE"]
if (bridge["FILES"] / "tied-council.py").exists():
    SOURCE["councilSource"] = (bridge["FILES"] / "tied-council.py").read_text()


os.environ["HAPPIEST_ROOM_INLINE_WATCHDOG"]="1"

class Council(unittest.TestCase):
    setUp, call, app, folder, agent = Base.setUp, Base.call, Base.app, Base.folder, Base.agent

    def seed(self, targets="BC", **params):
        self.targets = targets
        self.links = {}
        self.room_files = {}
        self.clock = int(time.time())
        for name in targets:
            _, group, liaison, lead = self.groups[name]
            room = self.app(name, "room_open", {"goal":"PRIVATE", "lead":lead})["room"]
            path = self.folder(name)/"room"/"room.json"
            self.room_files[name] = (path, path.read_bytes())
            self.links[name] = dict(host=self.groups["A"][1], hostName="A", hostContact=self.groups["A"][2],
                                    target=group, name=name, liaison=liaison, machine="local" if name=="B" else "remote",
                                    roomId=room["id"], lead=lead, due=None, online=True, grant="grant-"+name,
                                    evidence="summary:42")
        self.sync()
        self.data = dict(topic="Priorities", groups=list(targets), hours=20, deadline=self.clock+1800, budget=24)
        self.data.update(params)
        self.m = self.cli("A","start", self.data)

    def sync(self, skip=""):
        packets = []
        for name in "A"+self.targets:
            if name in skip:
                continue
            links = list(self.links.values()) if name=="A" else [self.links[name]] if name in self.links else []
            targets = {v["name"].lower():dict(name=v["name"], grant=v["grant"], role="Contact",
                      description="",activity="idle") for v in links} if name=="A" else {}
            result = self.app(name, "bridge_sync", dict(name=name, liaison=self.groups[name][2], targets=targets,
                             councilAccess={"host":name=="A","links":links}, issuedAt=time.time_ns()//1000000))
            packets.extend(result.get("councilPackets",[]))
        return packets

    def cli(self, name, op, data=None, who=2, ok=True):
        args = ["council",op]
        if op not in ("list","start"):
            args += ["--id", self.m["id"]]
        if data is not None:
            args += ["--data",json.dumps(data)]
        return self.agent(name,*args,index=who,succeeds=ok)["result" if ok else "error"]

    def ui(self, op="show", ok=True, **fields):
        payload = dict(op=op, id=self.m["id"],rev=self.m["rev"],version=self.m["version"])
        result = self.app("A","council_ui",{**payload,**fields},ok)
        if ok:
            self.m = result
        return result

    def deliver(self, packet, ack=True, ok=True):
        group = lambda key: next(n for n,v in self.groups.items() if v[1]==packet[key])
        receipt = self.app(group("to"),"council_import",packet,ok)
        if ack and ok:
            self.app(group("from"),"council_ack",{"packet":packet,"receipt":receipt})
        return receipt

    def relay(self):
        packets = self.sync()
        for p in packets:
            self.deliver(p)
        self.ui()
        return packets

    def test_preview_only(self):
        self.seed()
        self.assertEqual(self.m["state"],"preview")
        self.assertEqual(self.sync(),[])
        self.ui("cancel")
        self.assertEqual(self.sync(),[])
        self.assertEqual(self.m["state"],"cancelled")
        self.assertNotIn("PRIVATE",json.dumps(self.m))


    def invite(self):
        self.ui("invite",reviewed=True)
        invites=self.relay()
        self.assertEqual(sorted(p["pair"]["name"] for p in invites),
                         sorted(n for n,link in self.links.items() if link["online"]))
        return invites

    def speak(self,name,**extra):
        return self.cli(name,"submit",dict(self.statement(name),**extra),who=3)

    def statement(self,name):
        ideal,minimum={"B":(18,14),"C":(12,4),"D":(10,8)}[name]
        return dict(deliverable="draft "+name,due="2027-01-12",ideal=ideal,minimum=minimum,impact="late",needs="time",
                    evidence=["summary:42"])

    def discuss(self,targets="BC",**data):
        self.seed(targets,**data)
        self.invite()
        for n in targets:
            self.cli(n,"represent")
            self.speak(n,fixed=n=="D")
        self.relay()

    def card(self,**hours):
        allocations={}
        for name,n in hours.items():
            actions=[dict(id="a1",text="Private to "+name)]
            if name=="B":
                actions.append(dict(id="a2",personal=True,text="Review graphs"))
            allocations[name]=dict(hours=n,reason="protect minimum",actions=actions)
        return dict(recommendation="A",alternative="B",tradeoff="delay",assumptions=["maintenance"],allocations=allocations)

    def propose(self):
        self.discuss()
        self.cli("A","propose",self.card(B=15,C=5))
        self.ui()

    def test_roles_scope_redaction_and_risk(self):
        self.seed(topic="Check /tmp/file")
        self.ui("invite",ok=False,reviewed=True)
        self.ui("invite",reviewed=True,riskConfirmed=True)
        invites=self.relay()
        self.assertEqual(len(invites),2)
        self.assertTrue((self.folder("B")/"council"/("notice-"+self.groups["B"][2])).is_file())
        self.assertFalse((self.folder("B")/"council"/("notice-"+self.groups["B"][3])).is_file())
        self.assertFalse(self.sync())
        self.cli("D","show",ok=False)
        self.cli("B","show",who=3,ok=False)
        self.cli("B","represent",who=3,ok=False)
        self.cli("B","submit",self.statement("B"),ok=False)
        self.cli("B","represent")
        self.speak("B")
        self.cli("B","propose",{},who=3,ok=False)
        self.relay()
        view=json.dumps(self.cli("A","show"))
        for name in self.targets:
            for secret in self.groups[name][2:]:
                self.assertNotIn(secret,view)
            path,contents=self.room_files[name]
            self.assertEqual(path.read_bytes(),contents)
        self.assertNotIn("PRIVATE",view)
        self.assertNotIn("draft B",json.dumps(self.cli("C","show")))

    def test_validation_and_duplicate_statements(self):
        self.seed()
        self.invite()
        self.cli("B","represent")
        for extra in [dict(ideal=-1),dict(minimum=23),dict(evidence=["/private/file"]),dict(due="2027-02-30")]:
            self.cli("B","submit",dict(self.statement("B"),**extra),3,False)
        self.speak("B",due=None)
        self.relay()
        self.assertEqual(self.m["projects"]["B"]["opinion"]["missing"],["due"])
        self.assertEqual(self.m["projects"]["B"]["status"],"incomplete")
        self.speak("B")
        first=self.relay()[0]
        self.deliver(first)
        self.speak("B")
        self.assertEqual(self.sync(),[])
        self.assertEqual(self.m["projects"]["B"]["status"],"submitted")

    def test_conflict_round_and_feasible_card(self):
        self.discuss("BCD",hours=30)
        self.cli("A","follow",{"question":"Can we reduce?"})
        followed=self.relay()
        self.assertEqual(sorted(p["pair"]["name"] for p in followed),["B","C"])
        self.assertFalse(self.sync())
        self.cli("A","follow",{"question":"again"},ok=False)
        self.speak("B")
        self.speak("C")
        self.relay()
        self.cli("A","propose",self.card(B=16,C=7,D=8),ok=False)
        self.cli("A","propose",self.card(B=16,C=6,D=8))
        m=self.ui()
        self.assertEqual([m["card"][k] for k in ("ideal","minimum","total","reduction")],[40,26,30,10])
        self.assertEqual(m["projects"]["D"]["answered"],1)

    def test_below_minimum_needs_explicit_tradeoff(self):
        self.discuss("BCD",hours=25)
        draft=self.card(B=13,C=4,D=8)
        self.cli("A","propose",draft,ok=False)
        draft["allocations"]["B"]["exception"]="reduce"
        self.cli("A","propose",draft)
        self.assertEqual(self.ui()["card"]["below"],["B"])
        self.ui("accept",ok=False)
        self.ui("accept",confirmBelow=True)
        self.assertEqual(len(self.m["deliveries"]),4)

    def test_versions_and_concurrent_adjudication(self):
        self.propose()
        first=self.m["rev"]
        self.ui("return")
        self.assertFalse(self.sync())
        self.ui("edit",**self.card(B=14,C=6))
        self.assertEqual(self.m["version"],2)
        self.assertEqual(self.ui(cardVersion=1)["card"]["allocations"]["B"]["hours"],15)
        self.ui("accept",rev=first,version=1,ok=False)
        self.ui()
        def try_vote(op):
            try:
                self.app("A","council_ui",dict(id=self.m["id"],rev=self.m["rev"],version=2,op=op))
                return True
            except AssertionError:
                return False
        with concurrent.futures.ThreadPoolExecutor() as pool:
            self.assertEqual(sum(pool.map(try_vote,["accept","reject"])),1)
        end=self.ui()
        self.assertIn(end["state"],["accepted","rejected"])
        self.assertEqual(len(self.sync()),3 if end["state"]=="accepted" else 0)

    def test_deadline_offline_refusal_and_expiry(self):
        self.seed("BCD")
        self.links["D"]["online"]=False
        self.sync()
        self.ui()
        self.invite()
        self.cli("C","decline")
        self.relay()
        self.age(deadline=1)
        m=self.ui()
        self.assertEqual([m["projects"][n]["status"] for n in "BCD"],["absent","declined","offline"])
        self.assertEqual(m["stop"],"deadline")
        self.cli("B","represent")
        self.speak("B")
        self.deliver(self.sync()[0],ok=False)
        self.cli("A","propose",self.card(B=5),ok=False)
        self.cli("A","propose",self.card())
        self.age(expires=1)
        self.assertEqual(self.ui()["state"],"expired")
        self.ui("accept",ok=False)
        self.assertFalse(self.m["todos"])

    def age(self,**changes):
        path=self.folder("A")/"council"/self.m["id"]/"record.json"
        path.write_text(json.dumps({**json.loads(path.read_bytes()),**changes}))

    def test_participation_changes_prevent_old_decision(self):
        self.propose()
        self.speak("B",due="2027-02-01")
        self.relay()
        self.assertTrue(self.m["projects"]["B"]["changed"])
        self.ui("accept",ok=False)
        self.ui("edit",**self.card(B=14,C=6))
        self.cli("B","represent",dict(member=self.groups["B"][2]))
        self.relay()
        self.ui("accept",ok=False)
        self.ui("reject")
        self.assertEqual(self.sync(),[])

    def test_revocation_stops_late_invitation_and_read(self):
        self.seed()
        self.ui("invite",reviewed=True)
        packets=self.sync()
        b=next(p for p in packets if p["pair"]["name"]=="B")
        del self.links["B"]
        self.sync()
        self.deliver(b,ok=False)
        self.assertNotIn("B",self.cli("A","show")["projects"])
        self.cli("B","show",ok=False)

    def test_action_isolation_retry_idempotency_and_receipts(self):
        self.propose()
        self.ui("accept")
        self.assertEqual([a["action"]["id"] for a in self.m["todos"]],["a2"])
        packets=sorted(self.sync(),key=lambda p:(p["pair"]["name"],p["body"]["action"]["id"]))
        self.assertEqual(len(packets),3)
        self.deliver(packets[0],ack=False)
        self.deliver(packets[0])
        bad=json.loads(json.dumps(packets[0]))
        bad["body"]["action"]["text"]="Replacement"
        self.deliver(bad,ok=False)
        for p in packets[1:]:
            self.app("A","council_ack",{"packet":p,"failed":True})
        self.assertEqual(self.sync(),[])
        self.assertEqual(len(self.cli("B","show")["actions"]),1)
        self.ui()
        self.ui("retry_action",group=packets[1]["to"],action=packets[1]["body"]["action"]["id"])
        self.assertEqual([p["key"] for p in self.sync()],[packets[1]["key"]])
        self.ui("retry_action",ok=False,group=packets[1]["to"],action=packets[1]["body"]["action"]["id"])
        self.ui("retry")
        self.assertEqual(len(self.sync()),2)
        self.deliver(packets[1])
        self.assertEqual(len(self.sync()),1)
        self.deliver(packets[2])
        self.assertFalse(self.sync())
        c=self.cli("C","show")
        self.assertEqual(len(c["actions"]),1)
        self.assertEqual(c["actions"][0]["action"]["text"],"Private to C")
        self.assertNotIn("B",c["actions"][0]["action"]["text"])
        self.assertEqual(len(self.cli("B","show")["actions"]),2)
        self.cli("D","show",ok=False)
        for status in ("received","running","verified"):
            self.cli("B","receipt",dict(version=1,action="a1",status=status),3)
            ack=self.relay()[0]
            row=next(d for d in self.m["deliveries"] if d["name"]=="B" and d["action"]["id"]=="a1")
            self.assertEqual(row["status"],status)
            if status=="received":
                old=ack
        self.deliver(old)
        self.cli("B","receipt",dict(version=1,action="a1",status="running"),3,False)
        self.assertIn("verified",[d["status"] for d in self.ui()["deliveries"]])
        self.assertEqual(self.m["todos"][0]["source"]["roomId"],self.links["B"]["roomId"])
        self.assertEqual(self.m["todos"][0]["source"]["task"],"T-1")
        self.assertEqual(self.m["todos"][0]["source"]["meeting"],self.m["id"])

    def test_delivered_retained_on_revocation(self):
        self.propose()
        self.ui("accept")
        before=self.sync()
        delivered,late=[x for x in before if x["pair"]["name"]=="B"]
        self.deliver(delivered)
        del self.links["B"]
        remaining=self.sync()
        self.assertEqual([p["pair"]["name"] for p in remaining],["C"])
        self.deliver(late,ok=False)
        self.assertTrue(any(a.get("warning")=="reviewDelivered" for a in self.ui()["deliveries"]))
        self.assertFalse(self.m["todos"])
        path=self.folder("B")/"council"/self.m["id"]/"record.json"
        self.assertEqual(len(json.loads(path.read_bytes())["actions"]),1)



    def test_cold_start_does_not_revoke(self):
        self.discuss()
        link=self.links["B"]
        self.links["B"]=dict(link,roomId=None,lead=None,online=False,unresolved=True)
        self.sync(skip="B")
        self.links["B"]=link
        self.sync()
        self.assertEqual(self.ui()["projects"]["B"]["status"],"submitted")

    def test_approval_is_exact_and_old_card_is_read_only(self):
        self.propose()
        self.ui("edit",**self.card(B=14,C=6))
        old=self.ui(cardVersion=1)
        self.assertEqual(old["version"],1)
        self.ui("accept",ok=False)
        self.ui()
        self.links["B"]["due"]="2027-01-15"
        self.sync()
        self.ui("accept",ok=False)
        self.assertTrue(self.ui()["projects"]["B"]["changed"])

    def test_inflight_denial_and_room_rollover(self):
        self.propose()
        self.ui("accept")
        b=next(p for p in self.sync() if p["pair"]["name"]=="B")
        self.app("B","room_state",dict(state="closed",roomId=self.links["B"]["roomId"]))
        self.app("B","room_open",dict(lead=self.groups["B"][3],goal="Different project"))
        self.deliver(b,ok=False)
        self.cli("B","show",ok=False)

    def test_budget_boundary_and_retry_shutdown(self):
        self.seed(budget=2)
        self.invite()
        self.assertEqual(self.m["stop"],"budget")
        self.cli("A","follow",dict(question="Again?"),ok=False)
        self.assertEqual(self.sync(),[])
        self.cli("A","propose",self.card())
        self.ui()
        self.assertEqual([p["status"] for p in self.m["projects"].values()],["absent","absent"])

    def test_only_user_can_resolve(self):
        self.propose()
        self.cli("A","accept",ok=False)
        self.cli("B","show",who=3)
        self.cli("A","show",who=3,ok=False)
        self.ui("reject")
        self.assertFalse(self.sync())



del Base
if __name__ == "__main__":
    unittest.main()
