import json
import runpy
import socket
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
HELPER = runpy.run_path(str(ROOT / 'src-tauri/src/ssh/tied-exchange.py'))

class RegisteredHostsTest(unittest.TestCase):
    def test_real_source_probe_is_read_only_and_keeps_ports_and_groups(self):
        with tempfile.TemporaryDirectory() as folder, socket.socket() as listener:
            listener.bind(('127.0.0.1', 0)); listener.listen()
            port = listener.getsockname()[1]
            candidate = {'name':'node', 'destination':'worker@127.0.0.1', 'host':'127.0.0.1', 'port':port, 'group':'Compute', 'password':'NEVER_TRANSFER'}
            reply = HELPER['host_action'](Path(folder), 'hosts_registered', {'candidates':[candidate]})
            item = reply['candidates'][0]
            self.assertTrue(item['reachable']); self.assertEqual(item['port'],port); self.assertEqual(item['group'],'Compute')
            self.assertNotIn('password',item); self.assertEqual(list(Path(folder).iterdir()),[])
    def test_unreachable_and_ping_fallback(self):
        candidate = {'name':'node','destination':'dev@node.invalid','host':'node.invalid','port':2222}
        calls = []
        def run(args, timeout):
            calls.append(args)
            return type('Reply',(),{'returncode': 0 if args[0]=='ping' else 1})()
        globals_ = HELPER['registered_candidates'].__globals__
        with patch.dict(globals_, {'run':run}):
            self.assertTrue(HELPER['registered_candidates']([candidate])[0]['reachable'])
        self.assertEqual(calls[-1],['ping','-n','-c','1','node.invalid'])
        with patch.dict(globals_, {'run':lambda *args:None}):
            self.assertFalse(HELPER['registered_candidates']([candidate])[0]['reachable'])
    def test_group_uses_only_registered_jump_path_and_keeps_pending_fingerprint(self):
        candidate = {"name": "child", "host": "10.0.0.2", "destination": "worker@10.0.0.2", "port": 2200,
                     "jump": "dev@entry:2222,worker@hop:2223", "group": "Compute", "groupId": "compute-1"}
        calls = []
        def run(args, timeout):
            calls.append(args)
            return type("Reply", (), {"returncode": 255, "stderr": "Host key verification failed."})()
        with patch.dict(HELPER["registered_candidates"].__globals__, {"run": run}):
            result = HELPER["registered_candidates"]([candidate])[0]
            self.assertTrue(result["reachable"])
            self.assertEqual(result["routeStatus"], "hostkey")
            self.assertEqual(result["jump"], candidate["jump"])
            self.assertEqual(result["groupId"], "compute-1")
            self.assertEqual(len(calls), 1)
            self.assertEqual(calls[0][-6:], ["-p", "2200", "-J", candidate["jump"], "worker@10.0.0.2", "true"])
            with self.assertRaises(ValueError):
                HELPER["registered_candidates"]([{**candidate, "jump": "dev@entry,-invalid"}])
        self.assertEqual(len(calls), 1)

    def test_invalid_targets_are_rejected_before_any_command(self):
        base={'name':'node','destination':'dev@node','host':'node','port':22}
        for changed in [{'host':'-help'},{'host':'x\ny'},{'name':'bad/name'},{'port':0}]:
            with self.subTest(changed=changed), patch.dict(HELPER['registered_candidates'].__globals__,{'run':lambda *args:self.fail('ran invalid command')}):
                with self.assertRaises(ValueError): HELPER['registered_candidates']([{**base,**changed}])


    def test_automatic_hosts_follow_profile_changes_without_overwriting_manual_or_bypassing_trust(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "members.json").write_text("{}")
            manual = {"name": "node", "destination": "my-alias", "port": None, "jump": None,
                      "note": "user-maintained", "status": "ok", "resolved": "worker@gpu1:2200"}
            (root / "hosts.json").write_text(json.dumps([manual]))
            hosts = [{"name": "node", "destination": f"worker@gpu{i}", "port": 2200, "jump": None, "note": ""}
                     for i in range(1, 20)]
            probes = []
            def probe(items):
                probes.extend(items)
                return [{**item, "status": "hostkey", "checkedAt": 42, "fingerprints": [],
                         "command": HELPER["host_command"](item)} for item in items]
            g = HELPER["sync_group_hosts"].__globals__
            with patch.dict(g, {"probe_hosts": probe}):
                HELPER["sync_group_hosts"](root, hosts + [hosts[-1]])
                public = HELPER["public_hosts"](root)
                self.assertEqual(len(public), 16)
                self.assertEqual(public[0]["note"], "user-maintained")
                self.assertNotIn("worker@gpu1", [item["destination"] for item in public])
                self.assertTrue(public[1]["automatic"])
                self.assertEqual(public[1]["name"], "node-2")
                self.assertEqual(public[1]["status"], "hostkey")
                self.assertIn("HostName=gpu2", public[1]["command"])
                self.assertIn("StrictHostKeyChecking=yes", public[1]["command"])
                self.assertIn("ForwardAgent=no", public[1]["command"])
                self.assertEqual(len(probes), 15)
                HELPER["sync_group_hosts"](root, hosts + [hosts[-1]])
                self.assertEqual(len(probes), 15)
                changed = {**hosts[-1], "name": "renamed", "port": 2222}
                HELPER["sync_group_hosts"](root, [changed])
                self.assertEqual([(host["name"], host["port"]) for host in HELPER["public_hosts"](root)],
                                 [("node", None), ("renamed", 2222)])
                HELPER["sync_group_hosts"](root, [])
                self.assertEqual([host["name"] for host in HELPER["public_hosts"](root)], ["node"])

if __name__=='__main__': unittest.main()
