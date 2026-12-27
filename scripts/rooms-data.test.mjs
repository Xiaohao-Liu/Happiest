import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";

async function load(entry) {
  const { outputFiles } = await build({ entryPoints: [entry], platform: "node", bundle: true, packages: "external", format: "cjs", write: false });
  const bundled = { exports: {} };
  new Function("module", "exports", "require", outputFiles[0].text)(bundled, bundled.exports, createRequire(import.meta.url));
  return bundled.exports;
}
const { roomsData, nextDelivery, inboxReadState } = await load("src/rooms-data.ts");
const { readTiedGroups } = await load("src/tied-sessions.ts");
const { roomDecisions, roomDecisionCards, decisionTally, decisionText } = await load("src/room-decisions.ts");
function fixture(count = 4, size = 2) {
  const spaces = Array.from({length:5},(_,i)=>({id:"s"+i, name:"Space "+i}));
  const sessions = [], ties=[], inboxes={};
  for(let i=0;i<count;i++){
    const id="g"+i, members=[], machineId=i%2?"remote":"local";
    for(let j=0;j<size;j++){
      const sid=id+"m"+j, key=JSON.stringify([machineId,sid]);
      members.push({key,role:j===0?(i===0?"Write":"Writer"):"Contact"});
      sessions.push({key,id:sid,title:sid,agent:"codex",machine:machineId,machineId,space:"s"+(i%5),activity:"idle"});
    }
    ties.push({id,members,tags:["Fusion Gap"],pinned:false,routes:[{from:members[0].key,to:members[1].key}],
      external:{name:"Team"+i,description:"public",liaison:members[1].key,targets:[]}});
    inboxes[id]={syncedAt:1000,path:"",messages:[],room:{version:1,id:"r"+i,goal:"Goal "+i,state:i===1?"paused":"open",
      lead:id+"m0",members:{},deliverables:["paper"],tasks:[{id:"T-1",title:"Private",status:"done"}],asks:[],activity:[]}};
  }
  return {ties,spaces,inboxes,sessions:()=>sessions,queue:[]};
}
test("same display label and task id stay separate; history, role and goal filter by exact scope",()=>{
  const s=fixture();
  assert.deepEqual(roomsData(s,1010,{search:"Fusion Gap"}).rows.map(r=>r.id),["g0","g1","g2","g3"]);
  assert.deepEqual(roomsData(s,1010,{search:"Team0"}).rows.map(r=>r.id),["g0"]);
  for (const g of s.ties) delete g.external;
  s.inboxes.g0.room.history=[{id:"old",state:"closed",goal:"old",lead:"g0m0"}];
  const ids=f=>roomsData(s,1010,f).rows.map(r=>r.roomId);
  assert.deepEqual(ids({lead:"Write"}),["r0"]);
  assert.deepEqual(ids({state:"paused",search:"Fusion Gap"}),["r1"]);
  assert.deepEqual(ids({search:"Goal 0"}),["r0"]);
  assert.deepEqual(ids({state:"closed"}),["old"]);
  assert.equal(new Set(roomsData(s,1010).rows.map(r=>r.key)).size,4);
  assert.deepEqual(roomsData(s,1010).rows[0].routes,[["g0m0","g0m1"]]);
});
test("50 groups, 300 members, hidden asks and counters from the uncut room",()=>{
  const s=fixture(50,6);
  for(const i of [0,49]) s.inboxes["g"+i].room.asks=[{id:"A-1",state:"pending"}];
  Object.assign(s.inboxes.g24.room,{taskCount:30,doneCount:20,blockedCount:3,blocker:"waiting"});
  const m=roomsData(s,1001);
  assert.equal(m.pending,2);assert.equal(m.rows.length,50);
  assert.equal(m.spaces.flatMap(sp=>sp.groups.flatMap(g=>g.members)).length,300);
  assert.deepEqual(m.rows.filter(r=>r.expanded).map(r=>r.id),["g0","g24","g49"]);
  assert.deepEqual(m.rows.filter(r=>r.blocked).map(r=>[r.total,r.done,r.blocker]),[[30,20,"waiting"]]);
  s.inboxes.g49.room.hiddenAsks=11;
  assert.equal(roomsData(s,1002).pending,13);
  assert.equal(roomsData(s,1002,{space:"s4",state:"pending"}).pending,12);
});
test("failed reads keep their timestamp and cache, never fabricate a no-room result",()=>{
  let s=fixture();
  const inbox=inboxReadState(s.inboxes.g0,undefined,1200);
  assert.equal(inbox.syncedAt,1000);
  s.inboxes.g0=inbox;
  s.sessions()[0].offline=true;
  delete s.inboxes.g1;
  s.inboxes.g2=inboxReadState(undefined,{path:"",messages:[]},1200);
  const rows=roomsData(s,1200,{state:"all"}).rows;
  assert.equal(rows[0].members[0].status,"unknown"); assert.ok(rows[0].offline && rows[0].failed);
  assert.equal(rows[1].state,"unknown");assert.equal(rows[2].state,"none");assert.ok(rows[3].stale);
});
test("legacy strings, completed and cancelled deliveries and explicit order",()=>{
  assert.deepEqual(nextDelivery(["First","Second"]),{title:"First"});
  assert.deepEqual(nextDelivery([{title:"old",order:0,status:"done"},{title:"Y",order:4,status:"pending"},
    {title:"X",due:"2027-01-04",order:2,status:"in_progress"}]),{title:"X",due:"2027-01-04"});
  assert.equal(nextDelivery([{title:"skip",order:0,status:"cancelled"}]),undefined);
});
test("scope and ordinary route permissions remain independent across duplicate names and missing liaisons",()=>{
  const s=fixture(), [a,b,c,d]=s.ties;
  a.external.targets=[b.id,c.id];
  a.council={scope:{mode:"groups",ids:[b.id]}};
  const edges=()=>roomsData(s,1000).links.map(e=>[e.kind,e.from,e.to]);
  assert.deepEqual(edges(),[["bridge","g0","g1"],["bridge","g0","g2"],["coordination","g0","g1"]]);
  a.council.scope={mode:"spaces",ids:["s2"]};
  assert.equal(edges().at(-1)[2],"g2");s.sessions()[4].space="s3";
  assert.equal(edges().length,2);
  a.council.scope={mode:"trusted",ids:[]}; b.council={trusted:true};
  assert.equal(edges().length,3);
  d.external.name="TEAM1";assert.deepEqual(edges(),[["bridge","g0","g2"],["coordination","g0","g1"]]);
  c.external.liaison="missing";assert.deepEqual(edges(),[["coordination","g0","g1"]]);
  assert.deepEqual(readTiedGroups(s.ties)[0].council,a.council);
});

const {topology, bridgePeer, shareGrant, saveCouncilGroup, councilDirectory} = await load("src/council.ts");

test("coordinator discovery does not grant send or share private data; rotate, revoke and re-authorize",()=>{
  const s=fixture(), [a,b,c]=s.ties;
  const spaceOf = g => s.sessions().find(m=>m.key===g.members[0].key).space;
  a.council={scope:{mode:"groups",ids:["g1"]}};
  const grant=shareGrant(bridgePeer(a),bridgePeer(b));
  b.council={share:{grant,text:"Approved topic",updatedAt:917}};
  const directory = id=>councilDirectory(topology(s.ties,spaceOf),id,()=>"idle");
  assert.deepEqual(JSON.parse(JSON.stringify(directory(a.id))),[{name:"Team1",description:"public",activity:"idle",role:"Contact",
    summary:{text:"Approved topic",updatedAt:917}}]);
  assert.deepEqual(directory(b.id).map(p=>[p.name,p.summary]),[["Team0",undefined]]);
  assert.deepEqual(directory(c.id),[]);
  assert.deepEqual(topology(s.ties,spaceOf).routes.get(a.id),[]);
  for(const target of [a,b]) {
    const original={...target.external};
    target.external.name="Changed";
    assert.equal(directory(a.id)[0].summary,undefined);
    target.external={...original,liaison:target.members[0].key};
    assert.equal(directory(a.id)[0].summary,undefined);
    target.external=original;
  }
  s.ties=saveCouncilGroup(s.ties,{...a,council:undefined},spaceOf);
  assert.deepEqual(directory(a.id),[]);
  assert.equal(s.ties[1].council.share,undefined);
  s.ties=saveCouncilGroup(s.ties,a,spaceOf);
  assert.equal(directory(a.id)[0].summary,undefined);
  s.ties=saveCouncilGroup(s.ties,{...c,council:{scope:{mode:"groups",ids:[b.id]}}},spaceOf);
  assert.deepEqual(directory(a.id),[]);
  assert.equal(directory(c.id)[0].summary,undefined);
  assert.equal(s.ties.filter(t=>t.council?.scope).length,1);
});

test("malformed or competing coordinators fail closed, a missing liaison keeps the coordinator visible but ineligible",()=>{
  const s=fixture(), [a,b]=s.ties;
  a.council={scope:{mode:"trusted",ids:["unexpected"]},share:{text:"forged",grant:"x",updatedAt:0}};
  assert.equal(readTiedGroups(s.ties)[0].council,undefined);
  a.council=b.council={scope:{mode:"groups",ids:["g3"]}};
  assert.equal(topology(s.ties,()=>undefined).coordinator,undefined);
  delete a.council;b.external.liaison="missing";
  assert.equal(roomsData(s,1002).coordinator.id,b.id);
  assert.equal(topology(s.ties,()=>undefined).coordinator,undefined);
});

test("all scope persists but the current lead and first member are not liaisons",()=>{
  const s=fixture(), [a,b]=s.ties;
  delete a.external; delete b.external;
  a.council={scope:{mode:"all",ids:[]}};
  delete s.inboxes[a.id].room;
  s.inboxes[b.id].room.lead="g1m1";
  assert.deepEqual(readTiedGroups(s.ties)[0].council,a.council);
  const model=roomsData(s,1002,{state:"all"});
  assert.equal(model.coordinator.liaison,undefined);
  assert.equal(model.rows.find(r=>r.id===b.id).liaison,undefined);
  assert.equal(model.links.filter(l=>l.kind==="coordination").length,0);
  assert.deepEqual(model.links.filter(l=>l.kind==="bridge"),[]);
  a.council.scope.ids=["unexpected"];
  assert.equal(readTiedGroups(s.ties)[0].council,undefined);
});
test("R-02: with several cards in one room the you node, Needs me, the chip, each row and each capsule count the same items",()=>{
  const s=fixture(3,2);
  Object.assign(s.inboxes.g0.room,{asks:[{id:"A-1",state:"pending"},{id:"A-2",state:"pending"},{id:"A-3",state:"answered"}],hiddenAsks:1});
  s.inboxes.g2.room.asks=[{id:"B-1",state:"pending"}];
  Object.assign(s.inboxes.g1.room,{state:"closed",asks:[{id:"C-1",state:"pending"}],hiddenAsks:4});
  const meetings=[{phase:"preview"},{phase:"collecting"},{phase:"decision"},{phase:"done"}];
  const current=roomsData(s,1001), pendingOnly=roomsData(s,1001,{state:"pending"});
  const chip=decisionTally(pendingOnly.rows,meetings), you=decisionTally([{pending:current.pending}],meetings);
  assert.deepEqual(chip,{cards:4,meetings:2,total:6});
  assert.deepEqual(you,chip);
  // The old chip counted rooms, not items: 2 rooms + 2 meetings.
  assert.equal(pendingOnly.rows.length+chip.meetings,4);
  // Each row and each Room capsule show the room's own items; a closed room asks nothing.
  assert.deepEqual(roomsData(s,1001,{state:"all"}).rows.map(r=>[r.id,r.pending]),[["g0",3],["g1",0],["g2",1]]);
  for(const g of s.ties) assert.equal(roomDecisions(s.inboxes[g.id].room),{g0:3,g1:0,g2:1}[g.id]);
  // Needs me lists the shown cards and one entry for the held-back ones that counts as many.
  const listed=s.ties.map(g=>roomDecisionCards(s.inboxes[g.id].room)).reduce((n,{cards,held})=>n+cards.length+held,0);
  assert.equal(listed+meetings.filter(m=>m.phase==="preview"||m.phase==="decision").length,chip.total);
  assert.equal(decisionText(chip,zh=>zh),"6 项（4 张房间决策卡 · 2 场会议）");
  assert.equal(decisionText(chip,(zh,en)=>en),"6 items (4 room cards · 2 meetings)");
  assert.equal(decisionText({cards:1,meetings:0,total:1},(zh,en)=>en),"1 item (1 room card)");
  assert.equal(decisionText({cards:0,meetings:0,total:0},zh=>zh),"暂无待决定");
});
