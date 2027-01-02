import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";

const { outputFiles } = await build({
  stdin: { contents: [
    "./src/workspace-keys", "./src/workspace-storage", "./src/workspace-migration", "./server/terminal",
    "./server/migration", "./server/storage", "./server/changes", "./server/scheduler", "./server/host", "./src/todos-data",
    "./src/very-happy-client", "./server/very-happy",
  ].map(name => 'export * from "' + name + '";').join("\n"), resolveDir: process.cwd() },
  platform: "node", bundle: true, packages: "external", format: "cjs", write: false,
  plugins:[{ name:"host-account", setup(build) {
    build.onResolve({ filter:/^\.\/(native|ui-language)$/ },() => ({path:resolve("server/context.ts")}));
  }}],
});
const mod = { exports: {} };
const require = createRequire(import.meta.url);
new Function("module","exports","require",outputFiles[0].text)(mod,mod.exports,require);
const { WorkspaceStorage, readSource, applySource, Terminals, changed, activeWorkspace, prepare, empty, sha, write, verify } = mod.exports;
const profiles = "happiest.profiles", spaces = "happiest.spaces", details = "happiest.sessionDetails";
const delay = () => new Promise(resolve => setImmediate(resolve));

class Memory {
  data = new Map();
  get length() { return this.data.size; }
  key(i) { return [...this.data.keys()][i] ?? null; }
  getItem(key) { return this.data.get(key) ?? null; }
  setItem(key,value) { this.data.set(key,value); }
  removeItem(key) { this.data.delete(key); }
}
test("first migration opens the same Mac views without linking a Mac-local pane to Linux", () => {
  const raw = new Memory(), prefix="happiest.remote.host.";
  const ssh=JSON.stringify([JSON.stringify(["remote.example",22,"me"]),"claude-r"]);
  const vh=JSON.stringify(["vh:machine","codex-v"]);
  const local=JSON.stringify(["local","claude-r"]);
  const original = {paper:{split:true,focus:0,ratio:0.61,sessions:[local,ssh]},lab:{split:true,focus:1,ratio:0.5,sessions:[ssh,vh]}};
  raw.setItem("happiest.activeSpace","paper");
  raw.setItem("happiest.activeSpace:workbench-b","lab");
  raw.setItem("happiest.terminalLayouts",JSON.stringify(original));
  raw.setItem("happiest.terminalLayouts:workbench-b","broken");
  raw.setItem("happiest.sidebarWidths",'{"left":314}');
  raw.setItem("happiest.previewDesign.abc","unsent");
  raw.setItem("happiest.webPreviews","local links");
  raw.setItem(prefix+"happiest.activeSpace:workbench-b","other");
  mod.exports.seedMacViews(raw,"host");
  assert.equal(raw.getItem(prefix+"happiest.activeSpace"),"paper");
  assert.equal(raw.getItem(prefix+"happiest.activeSpace:workbench-b"),"other");
  assert.equal(raw.getItem(prefix+"happiest.sidebarWidths"),'{"left":314}');
  const copied=JSON.parse(raw.getItem(prefix+"happiest.terminalLayouts"));
  assert.deepEqual(copied.paper,{split:true,focus:1,ratio:0.61,sessions:[null,ssh]});
  assert.deepEqual(copied.lab,original.lab);
  assert.equal(raw.getItem("happiest.terminalLayouts"),JSON.stringify(original));
  for(const key of ["happiest.terminalLayouts:workbench-b","happiest.previewDesign.abc","happiest.webPreviews"])
    assert.equal(raw.getItem(prefix+key),null);
  raw.setItem(prefix+"happiest.activeSpace","lab");
  mod.exports.seedMacViews(raw,"host");
  assert.equal(raw.getItem(prefix+"happiest.activeSpace"),"lab");
});
function directory(t) {
  const path = mkdtempSync(join(tmpdir(),"happiest-workspace-unit-"));
  t.after(() => rmSync(path,{recursive:true,force:true}));
  return path;
}
test("invitations accept only addresses clients can use and remove expired offers", t => {
  const root = directory(t), devices = new mod.exports.Devices(root);
  const host = { name:"WSL", id:randomUUID(), cert:"fixture" };
  for (const address of ["my-pc:46987","pc.example.ts.net:443","100.90.1.7:46987","[fd7a:115c:a1e0::1]:46987"]) {
    assert.match(devices.offer(host,address,"owner"),/^happiest-ws1\./);
  }
  for (const address of ["pc:0","0.0.0.0:80","[::]:88","[ff02::1]:42","224.0.0.1:42","pc:65536","a..b:99","pc-:99","a_b:42","999.0.0.1:42"]) {
    assert.throws(()=>devices.offer(host,address,"owner"),undefined,address);
  }
  const expired = join(root,"invitations",sha("old"));
  write(expired,{role:"owner",expires:Date.now()-1});
  devices.offer(host,"my-pc:46987","control");
  assert.equal(existsSync(expired),false);
});

test("a missing schedule handoff file prevents activation and source cleanup", t => {
  const root = directory(t);
  const {workspace,saved,commit} = prepare(root,activeWorkspace(root),hostSnapshot());
  commit();
  rmSync(join(workspace.dir,"paused.json"));
  assert.throws(() => verify(workspace,saved.digest));
  assert.throws(() => activeWorkspace(root));
});

test("only the matching migration host can reserve or release Mac scheduling", () => {
  const raw = new Memory(), { reserveScheduler, releaseScheduler } = mod.exports;
  reserveScheduler("A", raw);
  assert.throws(() => reserveScheduler("B", raw));
  releaseScheduler("B", raw);
  assert.equal(raw.getItem("happiest.remote.schedulerOwner"),"A");
  releaseScheduler("A", raw);
  assert.equal(raw.getItem("happiest.remote.schedulerOwner"),null);
});
test("calendar dates and the daily schedule use the same host time zone on every client", () => {
  const {todosWallClock,todosLocalDate} = mod.exports;
  const stamp = new Date("2026-12-30T19:05:09.121Z");
  const sg = todosWallClock(stamp,"Asia/Singapore");
  const sf = todosWallClock(stamp,"America/Los_Angeles");
  assert.equal(todosLocalDate(sg),"2026-12-31");
  assert.equal(todosLocalDate(sf),"2026-12-30");
  assert.deepEqual([sg.getHours(),sg.getMinutes(),sf.getHours(),sf.getMinutes()],[3,5,11,5]);
  assert.equal(todosWallClock(stamp),stamp);
});
test("local, hosted and view-only windows keep their drafts and compare-and-set baselines separate", async () => {
  const raw = new Memory();
  const a = new WorkspaceStorage(() => raw, () => {});
  const b = new WorkspaceStorage(() => raw, () => {});
  const draft = "happiest.preview.notes", nav = "happiest.activeSpace", theme = "happiest.theme";
  a.setItem(details,"local");
  a.setItem(theme,"light");
  a.setItem(draft,"unsent");
  const writes = [];
  let online = true;
  a.select("A",async (key,before,value) => { writes.push([key,before,value]); return {value}; },() => online);
  a.apply({[details]:"host"},true);
  b.select("A");
  a.setItem(nav,"recent");
  a.setItem(draft,"A work in progress");
  a.setItem(theme,"dark");
  a.setItem(details,"next");
  assert.throws(() => a.select("B"));
  await a.flush();
  assert.equal(b.getItem(details),"host");
  b.setItem(details,"ignored");
  assert.equal(b.getItem(details),"host");
  assert.equal(b.getItem(draft),"A work in progress");
  online = false;
  a.setItem(details,"offline");
  online = true;
  await a.flush();
  assert.deepEqual(writes,[[details,"host","next"]]);
  assert.equal(a.getItem(details),"next");
  a.select("B");
  assert.equal(a.getItem(details),null);
  assert.equal(a.getItem(nav),null);
  assert.equal(a.getItem(draft),null);
  a.select("");
  assert.equal(a.getItem(draft),"unsent");
  assert.equal(a.getItem(theme),"dark");
  assert.equal(a.getItem(details),"local");
});
test("overlapping writes coalesce, resync independent edits and never replay a failed write", async () => {
  const raw = new Memory();
  const seen = [], changes = [], failures = [];
  const s = new WorkspaceStorage(() => raw,(key,value) => changes.push([key,value]),e => failures.push(e.message));
  let finish;
  s.select("A",async (key,before,value) => {
    seen.push([before,value]);
    if (value === "b") await new Promise(resolve => {finish = resolve;});
    if (value === "e") throw Error("lost");
    return {value: value === "d" ? "merged" : value};
  });
  s.apply({[details]:"a"},true);
  s.setItem(details,"b");
  await delay();
  assert.equal(s.apply({[details]:"old"}),false);
  s.setItem(details,"c");
  s.setItem(details,"d");
  finish();
  await s.flush();
  assert.deepEqual(seen,[["a","b"],["b","d"]]);
  assert.equal(s.getItem(details),"merged");
  s.setItem(details,"e");
  await s.flush();
  assert.deepEqual(failures,["lost"]);
  assert.equal(s.getItem(details),"merged");
  s.apply({[details]:"authoritative"});
  await s.flush();
  assert.equal(seen.length,3);
  assert.deepEqual(changes.at(-1),[details,"authoritative"]);
});
test("a change scheduled in the microtask after the last acknowledgement is not lost", async () => {
  const raw = new Memory(), calls = [];
  const s = new WorkspaceStorage(() => raw, () => {});
  s.select("A",(key,before,value) => {
    calls.push([before,value]);
    if (value === "first") queueMicrotask(() => queueMicrotask(() => s.setItem(details,"final")));
    return Promise.resolve({value});
  });
  s.setItem(details,"first");
  await s.flush();
  assert.deepEqual(calls,[[null,"first"],["first","final"]]);
});
test("migration snapshots only workspace data and validates all source keys before clearing or restoring", () => {
  const raw = new Memory();
  const inputs = {[profiles]:"[]",[spaces]:'{"items":[]}',"happiest.todos.schedules":"{}","happiest.cachedMachineSessions":"{}"};
  const preserved = {"happiest.remote.A.happiest.spaces":"remote","happiest.theme":"dark","happiest.work.delivery.1":"draft",
    "happiest.preview.notes":"pending","happiest.remote.schedulerOwner":"A"};
  for (const [key,value] of Object.entries({...inputs,...preserved})) raw.setItem(key,value);
  const copy = readSource(raw);
  const clear = () => applySource(raw,{...copy,clear:true});
  const restore = () => applySource(raw,{...copy,clear:false});
  assert.deepEqual(copy,{values:{[profiles]:"[]",[spaces]:inputs[spaces]},scheduler:{"happiest.todos.schedules":"{}"},cache:{"happiest.cachedMachineSessions":"{}"}});
  raw.setItem(details,"{}");
  assert.throws(clear);
  raw.removeItem(details);
  raw.setItem(spaces,"{}");
  assert.throws(clear);
  assert.equal(raw.getItem(profiles),"[]");
  raw.setItem(spaces,inputs[spaces]);
  assert.throws(() => applySource(raw,{...copy,clear:true,cache:{"happiest.theme":"dark"}}));
  assert.equal(raw.getItem(profiles),"[]");
  raw.removeItem(profiles);
  clear();
  assert.deepEqual(Object.fromEntries(raw.data),preserved);
  raw.setItem(spaces,"{}");
  assert.throws(restore);
  raw.removeItem(spaces);
  restore();
  assert.deepEqual(Object.fromEntries(raw.data),{...inputs,...preserved});
});
test("independent updates merge but stale edits cannot replace another client's session, route or removal", () => {
  const enc = JSON.stringify;
  const old = { name:"A", pinned:false };
  assert.deepEqual(JSON.parse(changed(details,enc(old),enc({...old,name:"B"}),enc({...old,pinned:true}))),{name:"B",pinned:true});
  assert.throws(() => changed(details,enc(old),enc({...old,name:"B"}),enc({...old,name:"C"})));
  assert.throws(() => changed(details,enc({k:old}),enc({k:{...old,name:"B"}}),enc({})));
  const group = { id:"G",members:[{key:"x"}],routes:[{from:"A",to:"B"}] };
  const groups = g => enc({items:[{id:"default"}],assignments:{x:{space:"default"}},ties:[g]});
  assert.throws(() => changed(spaces,groups(group),groups({...group,routes:[{from:"A",to:"C"}]}),groups({...group,routes:[]})));
});

function hostSnapshot() {
  const session = { id:"session-a",machineId:"local" };
  const key = JSON.stringify(["local",session.id]);
  const project = { items:[{id:"default",name:"Original"}],assignments:{[key]:{space:"default",session}},
    ties:[{id:"team",members:[{key}]}], active:"default", views:{} };
  const values = {[spaces]:JSON.stringify(project),[profiles]:"[]","happiest.todos.settings":JSON.stringify({writer:key}),
    "happiest.pinRecords":JSON.stringify({[key]:session}),
    "happiest.sessionOutputs":JSON.stringify([{session:key,target:"/project/demo.txt",kind:"file",openedAt:1}]),
    "happiest.sessionGit":JSON.stringify({[key]:{repo:"/Users/me/demo",startHead:"fixture"}}),
    "happiest.agentMutes":JSON.stringify({[key]:true}),
    "happiest.recentSessions":JSON.stringify([session]),"happiest.experiments.records":JSON.stringify([{machine:"local"}])};
  const snapshot = JSON.stringify({version:1,values,machines:{profiles:[],hostKeys:{}},forwards:[],removals:{[key]:false},scheduler:{}});
  return {snapshot,attempt:randomUUID(),digest:sha(snapshot),credentials:{}};
}
test("passive discovery after a clear only recognizes original local processes, never a new session", () => {
  const raw = new Memory();
  const local = {machineId:"local",id:"original",createdAt:41,agentSessionId:"same",title:"private",cwd:"/private"};
  const ssh = {...local,machineId:"ssh",id:"remote"};
  const assignments=Object.fromEntries([local,ssh,{...local,id:"unknown",createdAt:null}].map(session=>
    [JSON.stringify([session.machineId,session.id]),{session}]));
  raw.setItem(spaces,JSON.stringify({assignments}));
  const source=readSource(raw);
  mod.exports.recordRetainedProcesses(raw,{...source,clear:true});
  const retained=mod.exports.retainedProcesses(raw);
  assert.equal(retained(local),true);
  assert.equal(retained({...local,createdAt:42}),false);
  assert.equal(retained({...local,id:"new"}),false);
  assert.equal(retained({...local,agentSessionId:"new"}),false);
  assert.equal(retained({...local,id:"unknown",createdAt:null}),false);
  assert.equal(retained(ssh),false);
  assert.doesNotMatch(raw.getItem("happiest.remote.retainedProcesses"),/private|remote/);
  mod.exports.recordRetainedProcesses(raw,{...source,clear:false});
  assert.equal(mod.exports.retainedProcesses(raw)(local),false);
});
test("reviewing a clear Mac does not obstruct restore, but even one new setting stops it", () => {
  const raw = new Memory();
  const original = {[profiles]:'[{"host":"fixture"}]',[spaces]:'{"items":[{"id":"default","name":"saved"}]}'};
  for (const [key,value] of Object.entries(original)) raw.setItem(key,value);
  const copy = readSource(raw);
  applySource(raw,{...copy,clear:true});
  const blank = {items:[{id:"default",name:"默认空间"}],ties:[],views:{default:{group:"all",tag:""}},assignments:{},updatedAt:0};
  const autosaved = {[profiles]:"[]",[details]:"{}","happiest.recentSessions":"[]","happiest.agentNotices":"[]",
    "happiest.todos.settings":JSON.stringify({enabled:false,writer:"",model:"off",scheduled:false,time:"09:00"}),
    [spaces]:JSON.stringify(blank)};
  for (const [key,value] of Object.entries(autosaved)) raw.setItem(key,value);
  assert.deepEqual(readSource(raw,true),{values:{},cache:{},scheduler:{}});
  for (const change of [{updatedAt:5},{views:{default:{group:"folders",tag:""}}},{ties:[{id:"new"}]},{items:[{id:"default",name:"custom"}]}]) {
    raw.setItem(spaces,JSON.stringify({...blank,...change}));
    assert.throws(()=>applySource(raw,{...copy,clear:false}));
    assert.equal(raw.getItem(profiles),"[]");
    assert.equal(raw.getItem(details),"{}");
  }
  raw.setItem(spaces,JSON.stringify(blank));
  applySource(raw,{...copy,clear:false});
  assert.deepEqual(Object.fromEntries(raw.data),original);
});
test("a non-empty host cannot be overwritten even if it only has a pin, plugin, schedule or native forward", t => {
  const root = directory(t);
  const w = activeWorkspace(root);
  assert.equal(empty(w),true);
  for (const [k,v] of [[details,'{"a":"custom"}'],["happiest.pinRecords",'{"x":{}}'],
    ["happiest.todos.settings",'{"enabled":false,"writer":"x"}'],["happiest.experiments.settings",'{"enabled":false,"provider":"codex"}']]) {
    w.save({[k]:v});
    assert.throws(() => prepare(root,w,hostSnapshot()));
  }
  w.save({});
  for (const [name,data] of [["local-forwards",[{}]],["machines",{profiles:[],hostKeys:{fixture:"saved"}}],["scheduler",{a:1}],["overleaf-accounts",[{}]]]) {
    const file = join(w.dir,name+".json");
    write(file,data);
    assert.throws(() => prepare(root,w,hostSnapshot()));
    rmSync(file);
  }
  w.vault.set("ssh",{method:"password",password:"fixture"});
  assert.throws(() => prepare(root,w,hostSnapshot()));
});
test("a missing active index, snapshot, vault or key cannot silently initialize an empty host", t => {
  for (const file of ["active.json","workspace.json","vault.json","master.key"]) {
    const root = directory(t);
    const w = activeWorkspace(root);
    w.save({[details]:'{"name":"work"}'});
    w.vault.set("ssh",{method:"password",password:"fixture"});
    const path = join(["active.json","master.key"].includes(file) ? root : w.dir,file);
    rmSync(path);
    assert.throws(() => activeWorkspace(root));
    assert.equal(existsSync(path),false);
  }
});
test("copy remaps the source Mac consistently, encrypts optional plugin sign-ins and verifies the live generation", t => {
  const root = directory(t);
  const w = activeWorkspace(root);
  const args = hostSnapshot();
  const server = "https://overleaf.example.org/";
  const account = {id:server+"#id",server,label:"test"};
  args.credentials["overleaf:"+account.id] = {account,login:{cookie:"fixture-sign-in"}};
  const {workspace,saved,commit} = prepare(root,w,args);
  assert.throws(() => verify(workspace,args.digest));
  commit();
  const live = activeWorkspace(root);
  assert.deepEqual(verify(live,args.digest),saved);
  assert.equal(live.vault.get("overleaf:"+account.id).cookie,"fixture-sign-in");
  assert.equal(readFileSync(join(live.dir,"vault.json"),"utf8").includes("fixture-sign-in"),false);
  const key = JSON.stringify(["source-mac:"+saved.id,"session-a"]);
  const state = live.get("spaces");
  assert.equal(state.active,undefined);
  assert.equal(state.assignments[key].session.machineId,"source-mac:"+saved.id);
  assert.equal(state.ties[0].members[0].key,key);
  assert.equal(live.get("pinRecords")[key].machineId,"source-mac:"+saved.id);
  assert.equal(live.get("sessionOutputs")[0].session,key);
  assert.equal(live.get("sessionGit")[key].repo,"/Users/me/demo");
  assert.equal(live.get("agentMutes")[key],true);
  assert.equal(live.get("recentSessions")[0].machineId,"source-mac:"+saved.id);
  assert.equal(live.get("todos.settings").writer,key);
  assert.equal(live.get("experiments.records")[0].machine,"source-mac:"+saved.id);
  live.vault.set("overleaf:"+account.id);
  assert.throws(() => verify(live,args.digest));
});


test("Very Happy stays on the host, shares one connection and isolates terminal preview owners", async t => {
  const { AccountHost, VeryHappy } = mod.exports;
  const auth = {token:"fixture-token", secret:"fixture-secret", networkCookie:"fixture-cookie", nativeSocket:true};
  const calls = [], streams = [], outputs = [];
  let remembered = true, connects = 0, deny;
  const engine = {
    workspace:{vault:{ get:key => key === "very-happy.web.v1" && remembered ? auth : undefined }},
    async call(command,args,context) {
      calls.push([command,args]);
      if (command === "vh_account") {
        if (args.action === "logout") { remembered = false; return; }
        if (args.action === "pair") return {protocolVersion:3,claimSecretRequired:true,state:"requested"};
        return auth;
      }
      if (command === "vh_bind") { if (context) streams.push(context); return; }
      if (command === "vh_reply") return;
      throw Error("unexpected request " + command);
    },
    release(key) { assert.equal(key,"host/vh"); },
  };
  t.mock.method(VeryHappy.prototype,"connect",async function (info) {
    assert.equal(info,auth);
    connects++;
    await delay();
    return [{id:"fixture",name:"One",active:true},{id:"other",name:"Two",locked:true,active:false}];
  });
  t.mock.method(VeryHappy.prototype,"onAccessDenied",fn => {deny = fn;});
  t.mock.method(VeryHappy.prototype,"handle",async function(machine,payload) {
    if (payload.op==="open") await this.output(payload.terminalId,"cHR5");
    if (payload.op==="close") await this.output(payload.terminalId);
    return "ok";
  });
  const host = new AccountHost(engine);
  t.after(()=>host.stop());
  await Promise.all([host.restore(),host.restore(),host.restore()]);
  assert.equal(connects,1);
  assert.equal(host.status().connected,true);
  assert.equal(host.status().pending,false);
  assert.deepEqual(calls.find(([name])=>name==="vh_bind")[1].ids,["fixture"]);
  assert.doesNotMatch(JSON.stringify(host.status()),/fixture-(token|secret|cookie)/);
  streams[0].event({machine:"fixture",payload:{op:"resize"},request:"one"});
  await delay();
  assert.equal(calls.find(([name])=>name==="vh_reply")[1].value,"ok");
  const preview = (window,op) => host.preview(window,{machine:"fixture",request:{op,terminalId:"preview-a"}},e => outputs.push(e));
  await preview("desktop","open");
  await assert.rejects(preview("phone","input"));
  await assert.rejects(preview("phone","close"));
  assert.deepEqual(outputs,[{kind:"data",data:"cHR5"}]);
  await preview("desktop","input");
  deny();
  assert.equal(host.status().connected,false);
  assert.equal(host.status().access,"restricted");
  assert.deepEqual(outputs.at(-1),{kind:"closed"});
  await host.restore();
  assert.equal(connects,2);
  await host.authorize("desktop",{action:"logout"},()=>{});
  await host.restore();
  assert.equal(connects,2);
  assert.equal(host.status().remembered,false);
  const ui = [];
  const pending = host.authorize("desktop",{action:"google"},v=>ui.push(v));
  await delay();
  assert.equal(ui.length,1);
  assert.deepEqual(Object.keys(ui[0]).sort(),["approvalUrl","fingerprint"]);
  await assert.rejects(host.authorize("phone",{action:"cancel"},()=>{}));
  assert.equal(host.status().pending,true);
  await host.authorize("desktop",{action:"cancel"},()=>{});
  await assert.rejects(pending);
  assert.equal(host.status().pending,false);
  assert.equal(calls.some(([,args])=>args?.action==="paired"),false);
});

function terminalFixture(t) {
  const dir = directory(t);
  const live = {id:"codex-example",createdAt:12,agentSessionId:"instance-1",agent:"codex",activity:"idle",activitySource:"cli",exited:false};
  const session = {machineId:"node",sessionId:live.id,createdAt:live.createdAt,agentSessionId:live.agentSessionId};
  const writer = {...session,attachmentId:"main",slot:0,readOnly:false};
  const calls = [];
  const engine = {
    workspace:{dir}, release() {}, closed() {},
    list: async () => ({sessions:[live]}), paste: async () => true,
    async call(command,args) {
      if (command === "list_sessions") return this.list();
      if (command === "session_terminal_state") return {createdAt:live.createdAt,clients:1,attached:true};
      calls.push({command,args});
      if (command.includes("_tied")) return this.paste();
      return true;
    },
  };
  const terminals = new Terminals(engine);
  const use = (window,command,args,id=randomUUID()) =>
    terminals.call(window,id,command,args,{window,event:() => {}},() => true);
  const text = "Read request.md and apply the design note";
  const draft = {...writer,text};
  const stage = (data=draft,id) => use("writer","terminal_stage_tied",data,id);
  const pastes = () => calls.filter(c => c.command.includes("_tied"));
  return {live,engine,terminals,use,writer,stage,pastes,draft,session};
}
function workflowFixture(t) {
  const {live,engine,terminals,use,writer} = terminalFixture(t);
  const sender = { ...live, id:"codex-sender", agentSessionId:"other-instance" };
  const sessions=[sender,live];
  const members=sessions.map(({id}) => ({key:JSON.stringify(["node",id]),role:id}));
  const group={id:randomUUID(),members,tags:[],autoMode:true,pinned:false};
  const assignments = Object.fromEntries(members.map(({key},i)=>[key,{session:{machineId:"node",...sessions[i]},space:"default"}]));
  const message={id:randomUUID(),sender:sender.id,target:live.id,text:"Review fixture",createdAt:3};
  const tick={groups:[group],assignments,listings:{node:{sessions}},active:()=>true,
    inboxes:{[group.id]:{messages:[message],room:{state:"open",budget:{quotaFloor:0}}}}};
  const operations=[];
  const host={engine,terminals,reviewing:()=>false,list:async()=>({sessions})};
  const scheduler = new mod.exports.Scheduler(host);
  const original = engine.call.bind(engine);
  engine.call=async (command,args) => {
    if (command==="tied_exchange") {
      operations.push(args.operation);
      if (args.operation==="ack") return {delivery:message.text};
      if (args.operation==="room_queue") return {state:"open",members:{[live.id]:{waking:true,staged:false}}};
      if (args.operation==="room_wake_begin") return {receipt:randomUUID(),packet:"Wake"};
      return {};
    }
    operations.push(command);
    if (command==="tied_room_wake") return engine.wake();
    return original(command,args);
  };
  return {live,engine,terminals,use,writer,host,scheduler,group,tick,operations,target:members[1].key};
}
test("host auto-approval does not claim a request for a replaced CLI in the same tmux session", async t => {
  const {live,tick,scheduler,operations,target} = workflowFixture(t);
  const assignment=tick.assignments[target];
  assignment.session.agentSessionId="old-instance";
  await scheduler.auto(tick);
  assert.deepEqual(operations,[]);
  assignment.session.agentSessionId=live.agentSessionId;
  assignment.session.agent="claude";
  await scheduler.auto(tick);
  assert.deepEqual(operations,[]);
  assignment.session.agent=live.agent;
  await scheduler.auto(tick);
  assert.deepEqual(operations,["ack","list_sessions","terminal_auto_tied","finish"]);
});
test("a recipient changing during acknowledgement releases an automatic claim without pasting",async t => {
  const {engine,live,scheduler,tick,operations}=workflowFixture(t);
  for (const change of [{agent:"claude"},{agentSessionId:"new"},{activity:"background"},{activitySource:"unavailable"}]) {
    operations.length=0;
    engine.list=async()=>({sessions:[{...live,...change}]});
    await scheduler.auto(tick);
    assert.deepEqual(operations,["ack","list_sessions","release"]);
  }
});
test("an in-flight host Room wake reserves its real recipient through the native acknowledgement", async t => {
  const {engine,scheduler,tick,group,terminals,target,operations,writer,use} = workflowFixture(t);
  let done;
  engine.wake=()=>new Promise(resolve=>{ done=resolve; });
  const wake=scheduler.wake(tick,group);
  await delay();
  assert.equal(typeof done,"function");
  assert.equal(terminals.stageAvailable(target,"host"),false);
  assert.equal(await use("desktop","terminal_auto_tied",{...writer,text:"Other request"}),false);
  await assert.rejects(use("desktop","attach",{...writer,takeControl:true}),/正在投递/);
  done("submitted");
  await wake;
  assert.equal(terminals.stageAvailable(target,"host"),true);
  assert.deepEqual(operations,["room_queue","room_wake_begin","tied_room_wake","session_terminal_state","room_wake_finish"]);
});
test("a disconnected Room wake is marked uncertain, releases its reservation and is not sent again",async t=>{
  const {engine,terminals,scheduler,tick,group,target,operations}=workflowFixture(t);
  const call = engine.call;
  const replies=[];
  engine.call=async(command,args)=>{
    if (args?.operation==="room_wake_finish") replies.push(args.payload.outcome);
    return call(command,args);
  };
  engine.wake=async()=>{throw Error("No acknowledgement");};
  await scheduler.wake(tick,group);
  assert.equal(terminals.stageAvailable(target,"host"),true);
  await scheduler.wake(tick,group);
  assert.deepEqual(replies,["uncertain"]);
  assert.deepEqual(operations,["room_queue","room_wake_begin","tied_room_wake","room_wake_finish","room_queue"]);
});
test("Todos checks the full assigned writer identity before asking the native CLI to update",async t=>{
  const {live,host,tick,target,operations}=workflowFixture(t);
  const settings={writer:target,enabled:true};
  const assigned=tick.assignments[target].session;
  host.data={snapshot:{values:{"happiest.todos.settings":JSON.stringify(settings)}},
    get:key=>key==="todos.settings"?settings:{assignments:tick.assignments}};
  const send=()=>mod.exports.Host.prototype.requestTodos.call(host,"desktop","node",{kind:"requestUpdate",sessionId:live.id});
  for(const [field,replacement] of Object.entries({id:"other",machineId:"other",agent:"claude",agentSessionId:"older",createdAt:9})) {
    const initial=assigned[field];
    assigned[field]=replacement;
    await assert.rejects(send(),/核对 Todos/);
    assigned[field]=initial;
  }
  assert.deepEqual(operations,[]);
  await send();
  assert.deepEqual(operations,["todos_action"]);
});
test("a passive viewer never owns input and an obsolete session cannot be attached", async t => {
  const {use,writer,session} = terminalFixture(t);
  await use("observer","attach",{...writer,readOnly:true});
  assert.equal((await use("writer","session_terminal_state",session)).attached,false);
  await assert.rejects(use("writer","attach",{...writer,createdAt:43}));
  await use("writer","attach",writer);
  assert.equal((await use("observer","session_terminal_state",session)).attached,true);
});
test("Tied and design writes verify the precise recipient, busy state, viewer and attachment again after listing", async t => {
  const {live,engine,use,writer,stage,pastes,draft} = terminalFixture(t);
  await use("writer","attach",writer);
  await use("reader","attach",{...writer,readOnly:true});
  await assert.rejects(use("reader","terminal_stage_tied",draft));
  assert.equal(await use("reader","terminal_auto_tied",draft),false);
  assert.equal(await stage({...draft,createdAt:13}),false);
  assert.equal(await stage({...draft,agentSessionId:"another"}),false);
  assert.equal(await stage({...draft,machineId:"other"}),false);
  for (const change of [{exited:true},{createdAt:77},{agentSessionId:"recreated"},{activity:"waiting"},{activity:"running"}]) {
    engine.list = async () => ({sessions:[{...live,...change}]});
    assert.equal(await stage(),false);
  }
  engine.list = async () => ({sessions:[live]});
  await assert.rejects(use("other","attach",{...writer,takeControl:true,createdAt:777}));
  await use("writer","terminal_resize",{attachmentId:"main",rows:20,cols:90});
  let finish;
  engine.list = () => new Promise(ok => {finish = () => ok({sessions:[live]});});
  const result = stage();
  await use("writer","detach",{attachmentId:"main"});
  finish();
  assert.equal(await result,false);
  assert.equal(pastes().length,0);
});
test("only an explicit refusal can be retried, and a confirmed receipt can be read after host restart", async t => {
  const {engine,terminals,use,writer,stage,pastes,draft} = terminalFixture(t);
  await use("writer","attach",writer);
  engine.paste = async () => false;
  const refused = randomUUID();
  assert.equal(await stage(draft,refused),false);
  assert.equal(terminals.lookup("writer",refused),"refused");
  engine.paste = async () => true;
  const ack = randomUUID();
  assert.equal(await stage(draft,ack),true);
  assert.equal(await stage(draft,ack),true);
  await assert.rejects(stage());
  assert.equal(new Terminals(engine).lookup("writer",ack),"filled");
  assert.equal(new Terminals(engine).lookup("other",ack),"unknown");
  assert.deepEqual(pastes().map(c => c.args.text),[draft.text,draft.text]);
  assert.ok(!pastes()[1].args.text.endsWith("\n"));
  assert.equal(readFileSync(join(engine.workspace.dir,"deliveries.json"),"utf8").includes(draft.text),false);
});
test("no duplicate paste when a reply is lost, the host restarts or a second window clicks", async t => {
  const {engine,terminals,use,writer,stage,pastes,draft} = terminalFixture(t);
  await use("writer","attach",writer);
  const id = randomUUID();
  let fail;
  engine.paste = () => new Promise((_,reject) => {fail = () => reject(Error("lost"));});
  const started = stage(draft,id);
  await delay();
  assert.equal(new Terminals(engine).lookup("writer",id),"pending");
  await assert.rejects(stage(draft,id));
  assert.equal(await use("other","terminal_auto_tied",draft),false);
  await assert.rejects(use("other","attach",{...writer,takeControl:true}));
  fail();
  await assert.rejects(started);
  assert.equal(terminals.lookup("writer",id),"unknown");
  await assert.rejects(new Terminals(engine).stage("writer","writer",randomUUID(),draft));
  assert.equal(pastes().length,1);
});
test("a keystroke during revalidation prevents both assisted and background fill", async t => {
  const {live,engine,terminals,use,writer,stage,pastes,draft} = terminalFixture(t);
  await use("writer","attach",writer);
  let finish;
  engine.list = () => new Promise(resolve => {finish = () => resolve({sessions:[live]});});
  const pending = stage();
  await use("writer","terminal_input",{attachmentId:"main",data:"my draft"});
  finish();
  assert.equal(await pending,false);
  assert.equal(await terminals.stage("host","host",randomUUID(),draft),false);
  assert.equal(pastes().length,0);
});
