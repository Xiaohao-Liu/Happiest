// Run this against a built Linux archive. Every file, process, socket and
// pairing created by this test belongs to a new, private temporary directory.
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, symlinkSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { invite, Peer } from "./workspace-test-client.mjs";

const server = resolve(process.argv[2] || "server/dist/happiest-server");
// Upload receipts use canonical paths. On macOS /tmp points to /private/tmp.
const root = realpathSync(mkdtempSync("/tmp/happiest-fixture-"));
const data = join(root,"host");
const env = { HOME:root, USER:"workspace-test", LOGNAME:"workspace-test", PATH:"/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin:" + process.env.PATH,
  TMUX_TMPDIR:root, HAPPIEST_HOME:data, SHELL:"/bin/bash", LANG:"C.UTF-8" };
const options = { env, cwd:root, encoding:"utf8", stdio:["ignore","pipe","pipe"] };
const cli = (...args) => execFileSync(server, args, options);
const tmux = (...args) => execFileSync("tmux", ["-L","happiest-prototype","-f","/dev/null",...args], options);
const sha = raw => createHash("sha256").update(raw).digest("hex");
const reserve = async fn => {
  const s = createServer(fn);
  s.listen(0, "127.0.0.1");
  await once(s,"listening");
  return s;
};
async function until(check, timeout = 5000) {
  for (const end = Date.now() + timeout; Date.now() < end;) {
    if (await check()) return;
    await delay(35);
  }
  throw Error("Timed out waiting for " + check.toString().slice(0,90));
}
const openSockets = new Set();
const fixture = await reserve(stream => {
  openSockets.add(stream);
  stream.on("close", () => openSockets.delete(stream));
  stream.on("error", () => {});
  stream.once("data", chunk => {
    if (chunk.toString().startsWith("GET /chat ")) {
      stream.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=\r\n\r\n");
      stream.once("data",message => {
        const data = Buffer.from(message.subarray(6));
        for (let i=0;i<data.length;i++) data[i] ^= message[2+i%4];
        stream.end(Buffer.concat([Buffer.from([0x81,data.length]),data]));
      });
    } else if (chunk.toString().startsWith("GET /")) {
      stream.end("HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: 9\r\n\r\nWorkspace");
    } else { stream.write(chunk); stream.pipe(stream); }
  });
});
const allocation = await reserve();
const port = allocation.address().port;
await new Promise(done => allocation.close(done));
let service;
let logs = "";
async function start() {
  service = spawn(server, ["serve","--port",String(port),"--name","WSL fixture"], options);
  service.stderr.on("data",chunk => { logs += chunk; });
  await once(service.stdout,"data", { signal:AbortSignal.timeout(10_000) });
}
async function stop() {
  if (!service || service.exitCode !== null || service.signalCode) return;
  const done = once(service,"exit");
  service.kill();
  await done;
}
const offer = role => invite(cli("pair","--address","127.0.0.1:"+port,"--role",role));
const clients = [];
const open = async (...args) => {
  const p = await Peer.open(...args);
  clients.push(p);
  return p;
};
const sid = "claude-" + randomUUID();
const assistant = "claude-" + randomUUID();
const session = {machineId:"local",sessionId:sid};
const key = JSON.stringify(["local",sid]);
const sourceSession = {id:sid, machineId:"local", agent:"claude", title:"Original", cwd:"/Users/fixture/code",createdAt:1};
const spaces = {items:[{id:"default",name:"Research"}],assignments:{[key]:{space:"default",session:sourceSession}},
  views:{},ties:[],updatedAt:7};
const hostAddress = "192.0.2.44";
const profile = {host:hostAddress,username:"fixture",port:"22",remembered:true};
const account = JSON.stringify([hostAddress,22,"fixture"]);
const snapshot = JSON.stringify({
  version:1, machines:{version:1,profiles:[profile],hostKeys:{"192.0.2.44:22":"fixture-pin"}}, forwards:[], removals:{},
  values:{"happiest.spaces":JSON.stringify(spaces),"happiest.profiles":JSON.stringify([profile]),
    "happiest.noAutoReconnect":JSON.stringify([account]),"happiest.sessionDetails":JSON.stringify({[key]:{name:"Original",tags:[]}})},
  scheduler:{"happiest.todos.schedules":JSON.stringify({[key]:"2026-2-3"}),"happiest.councilRecipients":"alpha,beta"},
});
const digest = sha(snapshot);
const example = randomBytes(24).toString("base64");
const copy = {action:"copy",snapshot,digest,attempt:randomUUID(),credentials:{[account]:{method:"password",password:example}}};
try {
  await start();
  const code = offer("owner");
  const auth = await Peer.pair(code);
  await assert.rejects(Peer.pair(code));
  const viewer = await Peer.pair(offer("view"),"Tablet");
  const control = await Peer.pair(offer("control"),"Other workbench");
  const a = await open(code,auth);
  const b = await open(code,viewer);
  const c = await open(code,control);
  await assert.rejects(b.call("terminal_input",{attachmentId:"old",data:"blocked"}));
  await assert.rejects(b.call("workspace_patch",{key:"happiest.sessionDetails",before:null,value:"{}"}));
  await assert.rejects(c.call("workspace_vh",{action:"login"}));
  await assert.rejects(c.call("workspace_patch",{key:"happiest.profiles",before:null,value:JSON.stringify([profile])}));
  await assert.rejects(c.call("connect",{...profile,port:22,login:null,trusted:null,interactive:false,remember:false}),/重连/);
  await assert.rejects(a.call("workspace_patch",{key:"happiest.spaces",before:null,value:null}));
  await assert.rejects(a.call("vh_account",{action:"restore"}));
  await assert.rejects(a.call("machine_store_import",{}));
  await assert.rejects(a.call("workspace_patch",{key:"happiest.endpoint",before:null,value:"{}"}));
  assert.equal((await a.call("workspace_snapshot")).revision,0);
  assert.equal((await a.call("workspace_schedule",{enabled:false})).paused,true);
  await assert.rejects(c.call("workspace_schedule",{enabled:true}));
  assert.equal((await a.call("workspace_schedule",{enabled:true})).running,true);
  assert.equal((await a.call("local_machine")).listing.sessions.length,0);
  assert.deepEqual(await a.call("overleaf_ui",{operation:{kind:"accounts"}}),[]);
  console.log("PASS  single-use pairing, permissions, command boundary, Linux host");

  // The same paginated SFTP operations used by a hosted project must preserve
  // the session root and the viewer restriction across the JSON/Rust bridge.
  const projectRoot = join(root,"project");
  mkdirSync(projectRoot);
  for (let i=0;i<2500;i++) writeFileSync(join(projectRoot,"result-"+String(i).padStart(4,"0")+".csv"),String(i));
  const directory = { machineId:"local", root:projectRoot, path:projectRoot };
  await assert.rejects(b.call("remote_directory",directory));
  const first = await a.call("remote_directory",directory);
  const second = await c.call("remote_directory",{...directory,cursor:first.next});
  const last = await a.call("remote_directory",{...directory,cursor:second.next});
  assert.deepEqual([first.entries.length, second.entries.length, last.entries.length],[1000,1000,500]);
  assert.equal(last.partial,false);
  assert.equal(last.entries.at(-1).name,"result-2499.csv");
  const preview = { ...directory, path:last.entries.at(-1).path };
  assert.equal(Buffer.from(await c.call("remote_preview",preview),"base64").toString(),"2499");
  await assert.rejects(b.call("remote_preview",preview));
  const link = join(projectRoot,"outside");
  writeFileSync(join(root,"other.txt"),"unrelated");
  symlinkSync(join(root,"other.txt"),link);
  await assert.rejects(a.call("remote_preview",{...directory,path:link}));
  await assert.rejects(a.call("remote_directory",{...directory,cursor:first.next}));
  console.log("PASS  project cursor through host engine, 2500 files, viewer denial, out-of-root link and expired cursor");

  const migrate = async params => {
    const p = await open(code,auth,"migration");
    try { return await p.once(params); } finally { p.close(); }
  };
  const active = () => JSON.parse(readFileSync(join(data,"active.json")));
  const old = active();
  assert.equal((await migrate({action:"preview"})).empty,true);
  await assert.rejects(migrate({...copy,digest:"wrong"}));
  await assert.rejects(migrate({...copy,credentials:{"unexpected":copy.credentials[account]}}));
  assert.equal(active(),old);
  const saved = await migrate(copy);
  assert.equal(saved.digest,digest);
  assert.equal(saved.localSessions,1);
  assert.equal(saved.credentials,1);
  assert.notEqual(old,active());
  assert.deepEqual(await migrate({action:"verify",digest}),saved);
  const cleanup = {action:"verifyCleanup",digest,attempt:copy.attempt};
  await assert.rejects(migrate(cleanup));
  assert.deepEqual(await migrate(copy),saved);
  await assert.rejects(migrate({...copy,attempt:randomUUID()}));
  await assert.rejects(migrate({...copy,credentials:{}}));
  const changedSnapshot = snapshot.replace("Original","New value");
  await assert.rejects(migrate({...copy,snapshot:changedSnapshot,digest:sha(changedSnapshot)}));
  const dir = join(data,"workspaces",active());
  assert.equal(JSON.parse(readFileSync(join(dir,"source.json"))),snapshot);
  const history = JSON.parse(readFileSync(join(dir,"scheduler.json")));
  assert.equal(history["happiest.councilRecipients"],"alpha,beta");
  assert.equal(history['scheduled:["source-mac:'+saved.id+'","'+sid+'"]'],"2026-02-03");
  assert.equal(readFileSync(join(dir,"vault.json"),"utf8").includes(example),false);
  assert.equal(statSync(join(data,"master.key")).mode & 0o777,0o600);
  await until(()=>a.ended && b.ended && c.ended);
  await stop();
  await start();
  const p = await open(code,auth);
  const q = await open(code,viewer);
  const r = await open(code,control);
  const state = await p.call("workspace_snapshot");
  assert.equal(state.scheduler.paused,true);
  assert.equal(Object.hasOwn(JSON.parse(state.values["happiest.spaces"]).assignments,key),false);
  assert.equal(JSON.parse(state.values["happiest.profiles"])[0].remembered,true);
  await assert.rejects(r.call("workspace_schedule",{enabled:true,digest}));
  const activate = {enabled:true,digest,source:copy.attempt,activate:true};
  assert.equal(state.scheduler.pending,true);
  assert.equal(state.receipt.attempt,undefined);
  await assert.rejects(p.call("workspace_schedule",{enabled:true,digest}));
  assert.equal((await p.call("workspace_schedule",activate)).running,true);
  await assert.rejects(migrate({...cleanup,attempt:randomUUID()}));
  assert.deepEqual(await migrate(cleanup),saved);
  assert.equal((await p.call("workspace_schedule",{enabled:false,digest})).paused,true);
  assert.equal((await p.call("workspace_schedule",activate)).running,false);
  const handback = {digest,enabled:false,local:true,source:copy.attempt};
  await assert.rejects(p.call("workspace_schedule",{...handback,source:randomUUID()}));
  assert.equal((await p.call("workspace_schedule",handback)).local,true);
  await assert.rejects(migrate(cleanup));
  await assert.rejects(p.call("workspace_schedule",{enabled:true,digest}));
  assert.equal((await p.call("workspace_schedule",{...activate,activate:false})).running,true);
  console.log("PASS  first activation is one-shot, explicit pause and handback survive stale activation");
  console.log("PASS  atomic verified copy, rollback, encrypted vault, restart, no Mac aliasing or automatic replay");

  const syncKey = "happiest.sessionDetails", baseline = state.values[syncKey];
  const patch = (client,before, fields) => client.call("workspace_patch", {key:syncKey,before,value:JSON.stringify({...JSON.parse(before),...fields})});
  await Promise.all([patch(p,baseline,{first:"1"}),patch(r,baseline,{second:"2"})]);
  const latest = await p.call("workspace_snapshot");
  const fields = JSON.parse(latest.values[syncKey]);
  assert.equal(fields.first,"1"); assert.equal(fields.second,"2");
  await assert.rejects(patch(r,baseline,{second:"conflict"}));
  assert.equal((await p.call("workspace_snapshot",{since:latest.revision})).values,undefined);
  console.log("PASS  concurrent edits merge, competing edits stop, incremental refresh");

  tmux("new-session","-d","-s",sid,"-x","120","-y","42","-c",root,"exec cat");
  const listing = await p.call("list_sessions",{machineId:"local"});
  const current = listing.sessions.find(row=>row.id===sid);
  assert.ok(current);
  await assert.rejects(p.call("todos_action",{...session,action:{kind:"requestUpdate",sessionId:sid,today:"2026-12-30"}}),/写入会话已变化/);
  const writer = {...session,createdAt:current.createdAt,slot:0,attachmentId:"first",readOnly:false,cols:119,rows:41};
  const reader = {...writer,attachmentId:"reader",readOnly:true,cols:51,rows:20};
  const takeover = {...writer,attachmentId:"second",cols:108,rows:33};
  const input = (peer,attachmentId,data) => peer.call("terminal_input",{attachmentId,data});
  const output = peer => peer.events.filter(e=>e.data?.kind==="data").map(e=>Buffer.from(e.data.data,"base64").toString()).join("");
  await q.call("attach",reader);
  await until(()=>q.events.some(e=>e.data?.kind==="data"));
  assert.equal((await p.call("session_terminal_state",session)).attached,false,"a spectator must not take the input lease");
  await assert.rejects(p.call("attach",{...writer,createdAt:1}));
  await p.call("attach",writer);
  assert.equal((await r.call("session_terminal_state",session)).attached,true);
  await assert.rejects(r.call("attach",takeover));
  await assert.rejects(input(q,"reader","unauthorized"));
  await q.call("terminal_resize",{attachmentId:"reader",cols:20,rows:5});
  await input(p,"first","writer-one\r");
  await until(()=>output(q).includes("writer-one"));
  const cols = async () => (await p.call("list_sessions",{machineId:"local"})).sessions.find(row=>row.id===sid)?.windowCols;
  assert.equal(await cols(),119);
  await r.call("attach",{...takeover,takeControl:true});
  await assert.rejects(input(p,"first","stale"));
  await assert.rejects(p.call("terminal_stage_tied",{...session,attachmentId:"first",text:"late"}));
  await input(r,"second","writer-two\r");
  await until(()=>output(q).includes("writer-two"));
  await until(()=>p.events.some(e=>e.data?.kind==="closed"));
  assert.equal(p.events.find(e=>e.data?.kind==="closed").data.takeoverCols,108);
  assert.equal(await cols(),108);
  const viewport = () => q.events.filter(e=>e.data?.kind==="viewport").at(-1)?.data;
  await until(()=>viewport()?.cols===108);
  assert.equal(viewport().rows,33);
  await r.call("terminal_resize",{attachmentId:"second",cols:100,rows:31});
  await until(()=>viewport()?.cols===100);
  assert.equal(viewport().rows,31);
  await assert.rejects(q.call("mirror_resize",{attachmentId:"reader",cols:60,rows:21}));
  await q.call("terminal_resize",{attachmentId:"reader",cols:65,rows:21});
  await until(async()=>await cols()===100);
  const clientSizes = () => tmux("list-clients","-F","#{client_width}x#{client_height}").trim().split("\n");
  await until(()=>clientSizes().length===2 && clientSizes().every(size=>size==="100x31"));
  assert.equal(q.events.some(e=>e.data?.kind==="closed"),false);
  assert.equal(await p.call("terminal_auto_tied",{...session,text:"blocked by another writer",createdAt:current.createdAt}),false);
  assert.equal(await r.call("terminal_auto_tied",{...session,text:"reused id",createdAt:1}),false);
  console.log("PASS  simultaneous read-only and writer attachments, dimensions, takeover, stale input rejection");

  const reviewId = randomUUID();
  await p.call("workspace_review",{ids:[reviewId]});
  await assert.rejects(r.call("tied_exchange",{machineId:"local",operation:"ack",payload:{id:reviewId}}),/正在编辑/);
  await p.call("workspace_review",{ids:[]});
  console.log("PASS  stale Todos writer rejected, approval under review protected from competing devices");

  const bytes = randomBytes(8*1024*1024+119);
  const file = join(root,"binary.dat");
  const transfer = async () => {
    const up = await open(code,auth,"transfer");
    const stored = up.once({command:"upload",size:bytes.length,args:{machineId:"local",name:"binary.dat",root,directory:root}});
    for(let i=0;i<bytes.length;i+=131072) up.send(bytes.subarray(i,i+131072));
    up.send({sha256:sha(bytes)});
    assert.equal(await stored,file);
    const down=await open(code,auth,"transfer");
    assert.equal(await down.once({command:"download",args:{machineId:"local",path:file,root}}),bytes.length);
    await until(()=>down.ended);
    assert.equal(down.bytes.pop().toString("hex"),sha(bytes));
    assert.equal(Buffer.concat(down.bytes).equals(bytes),true);
  };
  const ongoing = transfer();
  const latency=[];
  for(let i=0;i<15;i++) {
    const mark = "echo-number-"+i+"-end";
    const start = performance.now();
    await input(r,"second",mark+"\r");
    await until(()=>output(q).includes(mark));
    latency.push(Math.round(performance.now()-start));
  }
  await ongoing;
  const up = await open(code,auth,"transfer");
  const denied = up.once({command:"upload",size:1,args:{machineId:"local",name:"binary.dat",root,directory:root}});
  up.send(Buffer.from("x"));
  up.send({sha256:sha("x")});
  assert.equal(await denied,null);
  assert.equal(up.prompts.length,1);
  assert.equal(readFileSync(file).equals(bytes),true);
  for (const commit of [false,true]) {
    const interrupted = await open(code,auth,"transfer");
    const request = interrupted.once({command:"upload",size:1,args:{machineId:"local",name:"partial.dat",root,directory:root}});
    interrupted.send(Buffer.from("x"));
    if (commit) interrupted.send({sha256:sha("y")});
    else interrupted.close();
    await assert.rejects(request);
    assert.equal(readdirSync(root).includes("partial.dat"),false);
  }
  const path = join(root,"notes.md");
  writeFileSync(path,"hello");
  const document = {path,root,machineId:"local"};
  const read = await p.call("remote_read_text",document);
  assert.equal(read.text,"hello");
  assert.equal(Buffer.from(await p.call("remote_preview",document),"base64").toString(),"hello");
  await p.call("remote_save_text",{...document,revision:read.revision,text:"你好\nLinux"});
  await assert.rejects(p.call("remote_save_text",{...document,revision:read.revision,text:"stale"}));
  assert.equal(readFileSync(path,"utf8"),"你好\nLinux");
  console.log("PASS  binary checksums, interrupted send, cancel overwrite, stale save and preview, concurrent terminal echoes, max sampled ms",Math.max(...latency));

  const row = await p.call("start_port_forward",{machineId:"local",remotePort:fixture.address().port,localPort:0,name:"Forward"});
  const tunnel = await open(code,auth,"tunnel",{machineId:"local",id:row.id});
  tunnel.socket.write("GET / HTTP/1.1\r\nHost: localhost\r\n\r\n");
  await until(()=>tunnel.ended);
  assert.ok(Buffer.concat(tunnel.bytes).toString().endsWith("Workspace"));
  await assert.rejects(p.call("start_port_forward",{machineId:"local",remoteHost:"192.0.2.1",remotePort:fixture.address().port,localPort:0}));
  const chat = await open(code,auth,"tunnel",{machineId:"local",id:row.id});
  chat.socket.write("GET /chat HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n");
  await until(()=>Buffer.concat(chat.bytes).toString().includes("101 Switching Protocols"));
  chat.socket.write(Buffer.from("818537fa213d7f9f4d5158","hex"));
  await until(()=>chat.ended);
  assert.ok(Buffer.concat(chat.bytes).subarray(-7).equals(Buffer.from("810548656c6c6f","hex")));
  assert.equal(row.automatic,true);
  const stream = await open(code,control,"tunnel",{machineId:"local",id:row.id});
  const duplex = Buffer.from("socket stream");
  stream.socket.write(duplex);
  await until(()=>Buffer.concat(stream.bytes).equals(duplex));
  const activeFile = await open(code,control,"transfer");
  cli("revoke",control.device);
  await until(()=>stream.ended && activeFile.ended && r.ended);
  await assert.rejects(Peer.open(code,control));
  assert.equal(JSON.parse(cli("devices")).length,2);
  await p.call("stop_port_forward",{id:row.id});
  console.log("PASS  HTTP, WebSocket upgrade and echo, active terminal, tunnel and transfer revocation");
  // A real Linux Tied group and reviewed, read-only Python check. Close every
  // client before the due time and verify the persisted result on reconnect.
  tmux("new-session","-d","-s",assistant,"-x","120","-y","42","-c",root,"exec cat");
  const members = (await p.call("list_sessions",{machineId:"local"})).sessions.filter(s => [assistant,sid].includes(s.id));
  assert.equal(members.length,2);
  const group = randomUUID();
  const project = JSON.parse(state.values["happiest.spaces"]);
  const keys = members.map(s => JSON.stringify(["local",s.id]));
  project.ties = [{ id:group,tags:["Host test"],pinned:false,autoMode:false,members:keys.map((key,i)=>({key,role:i?"review":"lead"})) }];
  members.forEach((s,i) => { project.assignments[keys[i]] = {space:"default",session:{...s,machineId:"local"}}; });
  await p.call("workspace_patch",{key:"happiest.spaces",before:state.values["happiest.spaces"],value:JSON.stringify(project)});
  const scriptKey = "happiest.work.autopilot." + group;
  const script = { id:group,at:Date.now(),source:[
    "import json,sys", "group=json.load(sys.stdin)",
    "print(json.dumps(dict(status='ok', summary=group['group'] + ' ' + str(len(group['members'])))))",
  ].join("\n"),interval:5,condition:"always",failures:0,next:Date.now()+800,history:[] };
  const setCheck = {key:scriptKey,before:null,value:JSON.stringify(script)};
  await assert.rejects(q.call("workspace_patch",setCheck));
  await p.call("workspace_patch",setCheck);
  assert.equal((await q.call("workspace_snapshot")).values[scriptKey],undefined);
  p.close(); q.close();
  await until(() => p.ended && q.ended);
  const onDisk = () => JSON.parse(JSON.parse(readFileSync(join(dir,"workspace.json"))).values[scriptKey]);
  await until(() => onDisk().history.length===1,24000);
  const again = await open(code,auth);
  const checked = JSON.parse((await again.call("workspace_snapshot")).values[scriptKey]);
  assert.equal(checked.history[0].status,"ok");
  assert.equal(checked.history[0].summary,"Host test 2");
  assert.ok(checked.next > Date.now());
  const fresh = await again.call("tied_exchange",{machineId:"local",group,operation:"read",payload:{}});
  assert.ok(fresh.version>=2 && Array.isArray(fresh.messages));
  await assert.rejects(again.call("autopilot_check",{id:group,at:script.at-1,context:{}}));
  const roomOp = (operation,payload) => again.call("tied_exchange",{machineId:"local",group,operation,payload});
  const round = (await roomOp("room_open",{goal:"Review notes",lead:members[0].id})).room;
  const helper = join(root,".local/share/happiest/tied",group,"exchange.approval.py");
  const ask = (...args) => JSON.parse(execFileSync("python3",[helper,"--as",members[0].id,"--json","ask",...args],options)).result;
  const card = ask("--task","T-1","--title","Use the draft?","--ref",path,"Notes");
  const request = {group,roomId:round.id,anchor:members[0].id,machineId:"local",task:{id:"T-1",ask:card.id},path};
  const decisionReader = await open(code,viewer);
  await assert.rejects(decisionReader.call("room_artifact_preview",{request}));
  await assert.rejects(again.call("room_artifact_preview",{request:{...request,task:{id:"T-1",ask:"A-2"}}}));
  assert.equal(Buffer.from(await again.call("room_artifact_preview",{request}),"base64").toString(),"你好\nLinux");
  const messageId = randomUUID();
  const address = {roomId:round.id,ask:card.id,task:"T-1"};
  const requestMore = {...address,kind:"requestReferences",text:"Include a table",to:members[0].id,referenceVersion:0,messageId};
  assert.equal((await roomOp("room_user",requestMore)).messageId,messageId);
  assert.equal(ask("--supply",card.id,messageId,"--ref-text","Study","| Group | Value |\n|---|---|\n| A | 4 |").added,1);
  await assert.rejects(roomOp("room_answer",{...address,action:"accept"}));
  const answer = await roomOp("room_answer",{...address,action:"accept",referenceVersion:1});
  assert.equal(answer.room.asks[0].state,"accepted");
  await roomOp("room_state",{roomId:round.id,state:"closed"});
  decisionReader.close();
  console.log("PASS  hosted decision preview, view-only restriction, supplemental reference and stale answer guard");
  tmux("kill-session","-t","="+assistant);
  console.log("PASS  unconnected host maintains Tied and runs the approved check once, results visible on reconnect");
  writeFileSync(join(dir,"source.json"),JSON.stringify("damaged"));
  await assert.rejects(migrate({action:"verify",digest}));
  assert.ok(readdirSync(join(data,"workspaces")).includes(old));
  console.log("PASS  corrupt remote snapshot blocks local cleanup permission");
  assert.doesNotMatch(logs, /MaxListenersExceeded|Uncaught|panic/i);
} finally {
  for(const peer of clients) peer.close();
  for(const socket of openSockets) socket.destroy();
  fixture.close();
  await stop();
  try { tmux("kill-server"); } catch {}
  rmSync(root,{recursive:true,force:true});
}
