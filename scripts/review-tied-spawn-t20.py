"""Review-only (T-20, not a Dev test). T-20 independent probes of the Tied helper member-request path (real `app` entry, throwaway HOME)."""
import json, sys, uuid, unittest
from pathlib import Path
import importlib.util
spec = importlib.util.spec_from_file_location("ts", Path(__file__).resolve().parent / "test-tied-spawn.py")
ts = importlib.util.module_from_spec(spec); spec.loader.exec_module(ts)

class Review(ts.TiedSpawn):
    def req_file(self, rid): return self.root / "requests" / f"{rid}.json"
    def join(self, a, member, receipt): return {"peer": self.lead, "role": a["role"], "member": member, "routeFrom": self.lead,
                                               "spawn": {"id": a["id"], "receipt": receipt}}

    def test_r1_expired_claim_second_window(self):
        a = self.approval(); self.app("request_claim", a)
        f = self.req_file(a["id"]); d = json.loads(f.read_text()); d["claimUntil"] = 1; f.write_text(json.dumps(d))
        b = {**a, "receipt": str(uuid.uuid4())}
        second = self.app("request_claim", b, check=False)
        first_join = self.app("join", self.join(a, f"codex-{uuid.uuid4()}", a["receipt"]), check=False)
        print("R1 second claim after expiry rc=", second.returncode, "| first join after takeover rc=", first_join.returncode)
        self.assertEqual(second.returncode, 0); self.assertNotEqual(first_join.returncode, 0)

    def test_created_member_removed_keeps_card(self):
        a = self.approval(); self.app("request_claim", a); m = f"codex-{uuid.uuid4()}"
        self.app("join", self.join(a, m, a["receipt"]))
        self.app("setup", {"members": {self.lead: "Lead", self.dev: "Dev"}, "routes": [{"from": self.lead, "to": self.dev}]})
        reqs = self.app("read", {})["memberRequests"]
        print("member removed -> cards:", [(r.get("createdMember") == m, r["text"]) for r in reqs])
        self.assertEqual(len(reqs), 1)
        stage = self.app("request_stage", {"id": a["id"], "member": m, "receipt": str(uuid.uuid4()), "text": a["text"]}, check=False)
        reclaim = self.app("request_claim", {**a, "receipt": str(uuid.uuid4())}, check=False)
        print("  stage to removed member rc=", stage.returncode, "| re-claim without member rc=", reclaim.returncode, "| missing flag", reqs[0].get("memberMissing"))
        r = {**a, "receipt": str(uuid.uuid4()), "member": m}; again = self.app("request_claim", r, check=False)
        m2 = f"codex-{uuid.uuid4()}"; j2 = self.app("join", self.join(a, m2, r["receipt"]), check=False)
        [card] = self.app("read", {})["memberRequests"]
        print("  R6 explicit re-claim naming missing member rc=", again.returncode, "| new join rc=", j2.returncode, "| card rebound", card.get("createdMember") == m2, "| text kept", card["text"] == a["text"])
        self.assertTrue(reqs[0].get("memberMissing")); self.assertNotEqual(stage.returncode, 0); self.assertNotEqual(reclaim.returncode, 0)
        self.assertEqual((again.returncode, j2.returncode), (0, 0)); self.assertEqual(card["createdMember"], m2); self.assertEqual(card["text"], a["text"])

    def test_r1_unprepared_worktree_not_taken_over(self):
        a = {**self.approval(), "worktree": "new", "name": "rev"}; self.app("request_claim", a)
        f = self.req_file(a["id"]); d = json.loads(f.read_text()); d["claimUntil"] = 1; f.write_text(json.dumps(d))
        second = self.app("request_claim", {**a, "receipt": str(uuid.uuid4())}, check=False)
        release = self.app("request_release", a, check=False)
        print("R1 worktree unconfirmed + expired: second claim rc=", second.returncode, "| release rc=", release.returncode)
        self.assertNotEqual(second.returncode, 0); self.assertNotEqual(release.returncode, 0)

    def test_reject_states(self):
        a = self.approval(); self.app("request_claim", a)
        r1 = self.app("request_reject", {"id": a["id"]}, check=False)
        m = f"codex-{uuid.uuid4()}"; self.app("join", self.join(a, m, a["receipt"]))
        r2 = self.app("request_reject", {"id": a["id"], "member": m}, check=False)
        print("reject while reserved rc=", r1.returncode, "| reject after create (explicit dismiss) rc=", r2.returncode)
        self.assertNotEqual(r1.returncode, 0); self.assertEqual(r2.returncode, 0)

    def test_length_boundary_chinese_path(self):
        a = self.approval(); header = len(f"[Tied from Lead {self.lead} · 任务，无需回复]\n")
        path = "/Users/测试/论文 草稿/图 1.png "
        ok = (path * 200)[:2400 - header]; over = ok + "中"
        r_over = self.app("request_claim", {**a, "text": over}, check=False)
        r_ok = self.app("request_claim", {**a, "text": ok}, check=False)
        m = f"codex-{uuid.uuid4()}"; self.app("join", self.join(a, m, a["receipt"]))
        st = self.app("request_stage", {"id": a["id"], "member": m, "receipt": str(uuid.uuid4()), "text": ok})
        print("2401 rc=", r_over.returncode, "| 2400 rc=", r_ok.returncode, "| delivery len", len(st["delivery"]), "verbatim", st["delivery"].endswith(ok))
        self.assertNotEqual(r_over.returncode, 0); self.assertEqual(len(st["delivery"]), 2400); self.assertTrue(st["delivery"].endswith(ok))

    def test_lost_stage_reply_survives_reread(self):
        a = self.approval(); self.app("request_claim", a); m = f"codex-{uuid.uuid4()}"
        self.app("join", self.join(a, m, a["receipt"]))
        s = {"id": a["id"], "member": m, "receipt": str(uuid.uuid4()), "text": a["text"]}; self.app("request_stage", s)
        for _ in range(3): reqs = self.app("read", {})["memberRequests"]
        again = self.app("request_stage", {**s, "receipt": str(uuid.uuid4())}, check=False)
        print("unknown receipt kept after 3 reads:", reqs[0].get("receipt") == s["receipt"], "| auto re-stage rc=", again.returncode)
        self.assertNotEqual(again.returncode, 0)

    def members(self): return set(json.loads((self.root / "members.json").read_text()))

    def test_x1_release_before_join(self):
        a = self.approval(); self.app("request_claim", a); before = self.members()
        rel = self.app("request_release", a, check=False)
        old = self.app("join", self.join(a, f"codex-{uuid.uuid4()}", a["receipt"]), check=False)
        b = {**a, "receipt": str(uuid.uuid4())}; new_claim = self.app("request_claim", b, check=False)
        m = f"codex-{uuid.uuid4()}"; new_join = self.app("join", self.join(a, m, b["receipt"]), check=False)
        after = self.members() - before
        print("X1 release-first: release rc=", rel.returncode, "| old-token join rc=", old.returncode,
              "| new claim rc=", new_claim.returncode, "| new join rc=", new_join.returncode, "| members added", len(after))
        self.assertEqual((rel.returncode, new_claim.returncode, new_join.returncode), (0, 0, 0))
        self.assertNotEqual(old.returncode, 0); self.assertEqual(after, {m})

    def test_x2_join_before_release(self):
        a = self.approval(); self.app("request_claim", a); before = self.members()
        m = f"codex-{uuid.uuid4()}"; j = self.app("join", self.join(a, m, a["receipt"]), check=False)
        rel = self.app("request_release", a, check=False)
        new_claim = self.app("request_claim", {**a, "receipt": str(uuid.uuid4())}, check=False)
        [card] = self.app("read", {})["memberRequests"]; after = self.members() - before
        print("X2 join-first: join rc=", j.returncode, "| release rc=", rel.returncode, "| new claim rc=", new_claim.returncode,
              "| members added", len(after), "| card bound", card.get("createdMember") == m)
        self.assertEqual(j.returncode, 0); self.assertNotEqual(rel.returncode, 0); self.assertNotEqual(new_claim.returncode, 0)
        self.assertEqual(after, {m}); self.assertEqual(card["createdMember"], m)

if __name__ == "__main__":
    unittest.main(defaultTest="Review", argv=["x", "-k", "test_r1", "-k", "test_r1_unprepared", "-k", "test_created", "-k", "test_reject_states", "-k", "test_length", "-k", "test_lost", "-k", "test_x1", "-k", "test_x2"], verbosity=1)
