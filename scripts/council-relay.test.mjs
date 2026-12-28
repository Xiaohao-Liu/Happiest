// Exercise the real Mac reconciler against installed helpers. Only the Tauri transport is replaced.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import test from "node:test";
import { build } from "esbuild";

const base = "src-tauri/src/ssh";
const source = Object.fromEntries(Object.entries({
  source:"exchange", context:"context", board:"monitor", room:"room", councilSource:"council",
}).map(([key, script]) => [key,readFileSync(join(base, "tied-"+script+".py"), "utf8")]));
const { outputFiles } = await build({ entryPoints:["src/tied-bridge.ts"], bundle:true, platform:"node",
  packages:"external", format:"cjs", write:false });

test("relay requires explicit liaisons without public names, survives reloading and withdraws the grant on reconnect", async t => {
  const home = mkdtempSync("/tmp/happiest-relay-");
  t.after(() => rmSync(home, { force:true, recursive:true }));
  const store = new Map(), calls = [], failures = [];
  const folder = id => join(home,".local/share/happiest/tied",id);
  const read = (id,file) => JSON.parse(readFileSync(join(folder(id),"council",file),"utf8"));
  function app(group,operation,payload) {
    return JSON.parse(execFileSync("python3",[join(base,"tied-exchange.py"),"app",operation,group],{
      input:JSON.stringify(payload), encoding:"utf8", timeout:10000,
      env:{...process.env,HOME:home,TMUX_TMPDIR:home,HAPPIEST_ROOM_INLINE_WATCHDOG:"1"},
    }));
  }
  async function invoke(cmd, {group,operation,payload}) {
    try {
      assert.equal(cmd,"tied_exchange");
      calls.push({group,operation,payload});
      return app(group,operation,payload);
    } catch (err) { failures.push(err.message); throw err; }
  }
  const module = {exports:{}};
  new Function("module","exports","require","navigator","document","localStorage",outputFiles[0].text)(module,module.exports,
    id => id==="@tauri-apps/api/core" ? {invoke} : createRequire(import.meta.url)(id),{userAgent:"",platform:""},{documentElement:{}},
    {getItem:key=>store.get(key)??null,setItem:(key,value)=>store.set(key,value)});
  const assignments = {}, inboxes = {};
  const local = {local:true}, remote = {host:"example.invalid",port:22,username:"test"};
  function group(title,machineId) {
    const id = randomUUID(), roles = {["codex-"+randomUUID()]:"Owner", ["claude-"+randomUUID()]:"Lead"};
    app(id,"setup",{...source,members:roles,routes:[]});
    inboxes[id]={};
    return {id,members:Object.entries(roles).map(([sid,role])=>{
      const key=JSON.stringify([machineId,sid]);
      assignments[key]={space:"S",session:{id:sid,machineId,title}};
      return {key,role};
    })};
  }
  const host=group("Studio","local"), peer=group("Writing",JSON.stringify([remote.host,22,remote.username]));
  host.council={scope:{mode:"all",ids:[]}};
  let issuedAt=Date.now();
  async function sync(connected=[local,remote]) {
    calls.length=0;
    await module.exports.reconcile({groups:[host,peer],inboxes,assignments,connected,listings:{},
      snapshot:{pending:{},counts:{}}},issuedAt++,()=>true);
    assert.deepEqual(failures,[]);
  }
  const setLiaison=g=>g.external={name:"",description:"",targets:[],liaison:g.members[0].key};
  await sync();
  assert.ok(calls.every(c=>!c.payload.councilAccess));
  setLiaison(host);
  await sync();
  assert.deepEqual(read(host.id,"access.json").links,{});
  assert.throws(()=>app(host.id,"council_ui",{op:"start",topic:"Blocked",groups:[peer.id],hours:20,deadline:Math.floor(Date.now()/1000)+1800}),/没有对接人/);
  setLiaison(peer);
  await sync();
  assert.equal(calls.length,2);
  for (const {payload} of calls) assert.deepEqual(payload.targets,{});
  const link = () => read(peer.id,"access.json").links[peer.id];
  assert.equal(link().name,"Writing");
  assert.equal(link().roomId,"");
  assert.equal(link().liaison,assignments[peer.members[0].key].session.id);
  const m=app(host.id,"council_ui",{op:"start",topic:"Priorities",groups:[peer.id],hours:20,deadline:Math.floor(Date.now()/1000)+1800});
  app(host.id,"council_ui",{op:"invite",id:m.id,rev:m.rev,version:m.version,reviewed:true});
  await sync();
  const project=()=>read(peer.id,m.id+"/record.json");
  assert.equal(project().state,"invited");
  assert.equal(existsSync(join(folder(peer.id),"room/room.json")),false);
  const lead=assignments[peer.members[1].key].session.id;
  inboxes[peer.id]=app(peer.id,"room_open",{goal:"Next round",lead});
  await sync();
  assert.equal(link().liaison,assignments[peer.members[0].key].session.id);
  assert.ok(!project().revoked);
  delete inboxes[peer.id];
  await sync();
  assert.equal(link()?.online,false);
  assert.ok(!project().revoked);
  delete peer.external;
  await sync([local]);
  assert.deepEqual(read(host.id,"access.json").links,{});
  await sync();
  assert.deepEqual(read(peer.id,"access.json").links,{});
  assert.ok(project().revoked);
  await sync();
  assert.ok(!calls.some(c=>c.group===peer.id));

  // New flow: neither side has a liaison. Never grant an ordinary send route.
  delete host.external;
  const owner = assignments[host.members[0].key].session.id;
  const mid = assignments[peer.members[0].key].session.machineId;
  inboxes[host.id]=app(host.id,"room_open",{goal:"Coordinator",lead:owner});
  inboxes[peer.id]=app(peer.id,"read",{});
  const listings = {local:{sessions:[{id:owner}]}, [mid]:{sessions:[{id:lead,activity:"running"}]}};
  const coord={info:()=>({}),todos:()=>[],read:()=>({syncedAt:1}),refresh:async id=>listings[id],inboxes:async()=>0};
  const run=async connected=>{
    await module.exports.reconcile({groups:[host,peer],inboxes,assignments,connected,listings,coord,
      snapshot:{pending:{},counts:{}}},issuedAt++,()=>true);
    assert.deepEqual(failures,[]);
  };
  const cli=(...args)=>JSON.parse(execFileSync("python3",[join(folder(host.id),"exchange.approval.py"),
    "--as",owner,"coord",...args,"--json"],{env:{...process.env,HOME:home,TMUX_TMPDIR:home},stdio:"pipe"})).result;
  await run([local,remote]);
  const row=cli("show","--group",peer.id);
  assert.equal(row.lead,lead);
  assert.equal(row.state,"running");
  const p=cli("assign","--group",peer.id,"--title","Review","--accept","Report");
  const room=id=>app(id,"read",{}).room;
  await run([local,remote]);
  assert.equal(room(peer.id).tasks.length,1);
  app(host.id,"room_answer",{roomId:inboxes[host.id].room.id,ask:p.ask,action:"accept"});
  await run([local]);
  assert.match(room(host.id).tasks.at(-1).note,/排队中/);
  await run([local,remote]);
  await run([local,remote]);
  assert.equal(room(peer.id).tasks.length,2);
  assert.equal(room(peer.id).tasks.at(-1).assignee,lead);
  assert.match(room(host.id).tasks.at(-1).note,/已送达/);
  host.council.scope={mode:"groups",ids:[]};
  await run([local,remote]);
  assert.throws(()=>cli("show","--group",peer.id));
  assert.deepEqual(JSON.parse(readFileSync(join(folder(host.id),"bridges.json"))).targets,{});

});
