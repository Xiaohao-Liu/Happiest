import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({stdin:{contents:`
  export * from "./src/council-meetings";
  export * from "./src/council-todos";
  export * from "./src/council";
`,resolveDir:process.cwd()},platform:"node",bundle:true,packages:"external",format:"cjs",write:false});
const module = {exports:{}};
const calls=[];
new Function("module","exports","require","navigator",outputFiles[0].text)(module,module.exports,
  id=>id==="@tauri-apps/api/core" ? {invoke:(op,params)=>calls.push([op,params])}:createRequire(import.meta.url)(id),
  {userAgent:"",platform:""});
const {meetingGrants,permittedPacket,topology,councilCall,meetingRisks,scheduleAction,resolveAction,councilPlan}=module.exports;
const project=(id,host=false)=>{
  const liaison=JSON.stringify([host?"local":"remote",id+"-liaison"]);
  return {id,members:[{key:liaison,role:"Contact"}],external:{name:id,liaison,description:"",targets:host?["B","C"]:[]},
    council:host?{scope:{mode:"groups",ids:["B"]}}:{}};
};
const inboxes={B:{room:{id:"r2",lead:"writer",state:"open",deliverables:[{title:"x",order:0,status:"pending",due:"2027-01-12"}],
  tasks:[{title:"PRIVATE"}]}},C:{room:{id:"r3",state:"paused"}}};

test("Council exchange needs both permissions; a receipt is not a reverse send route",()=>{
  const groups=[project("A",true),project("B"),project("C")];
  const grants=()=>meetingGrants(topology(groups,()=>""),inboxes,()=>true);
  const access=grants();
  assert.deepEqual([...access.keys()],["A","B"]);
  const link=access.get("A").links[0];
  assert.equal(link.due,"2027-01-12");
  assert.ok(!JSON.stringify(link).includes("PRIVATE"));
  const {online,due,evidence,unresolved,...pair}=link;
  const msg={from:"A",to:"B",kind:"invite",pair};
  assert.ok(permittedPacket(access,"A",msg));
  assert.ok(!permittedPacket(access,"C",msg));
  assert.ok(permittedPacket(access,"B",{...msg,from:"B",to:"A",kind:"reply"}));
  assert.ok(!permittedPacket(access,"B",{...msg,from:"B",to:"A"}));
  assert.ok(!permittedPacket(access,"A",{...msg,pair:{...pair,roomId:"r1"}}));
  assert.ok(!permittedPacket(meetingGrants(topology(groups,()=>""),{},()=>true),"A",msg));
  groups[0].external.targets=[];
  assert.ok(!permittedPacket(grants(),"A",msg));
  groups[0].external.targets=["B"];
  groups[0].council.scope.ids=[];
  assert.ok(!permittedPacket(grants(),"A",msg));
});

test("Risk review, phone relay and writer identity are explicit at the app boundary",()=>{
  calls.length=0;
  councilCall({throughMac:true,group:"A"},{op:"show",id:"Q"});
  assert.equal(calls[0][1].request.op,"tied_settings");
  assert.equal(calls[0][1].request.args.operation,"council_ui");
  assert.ok(meetingRisks({topic:"Check /private/path and 10.0.0.1"}).risks.length>=2);
  assert.ok(meetingRisks({topic:"Review https://example or token=x"}).risks.length);
  councilPlan({throughMac:true,machineId:"remote",writerKey:"W"},{op:"preview",base:"S10",proposed:{}});
  assert.equal(calls[1][1].action.writerKey,"W");
  assert.equal(calls[1][1].paired,true);
});

test("Personal scheduling is idempotent and cannot retarget a different meeting, machine or round",()=>{
  const source={machine:"remote",group:"B",roomId:"r2",task:"T-1",meeting:"Q",version:1,action:"a2",host:"A"};
  const line={action:{id:"a2",personal:true,text:"Review"},source};
  const meeting={id:"Q",version:1,state:"accepted",deliveries:[line]};
  const snapshot={content:{version:2,date:"2027-01-04",items:[],plans:[{date:"2027-01-10",summary:"keep"}]},revision:"S10"};
  const plan=scheduleAction(snapshot,line,"2027-01-04","13:00-14:00","new");
  assert.deepEqual(plan.plans,snapshot.content.plans);
  assert.equal(snapshot.content.items.length,0);
  assert.deepEqual(scheduleAction({...snapshot,content:plan},line,"2027-01-04","14:00-15:00","duplicate"),plan);
  assert.deepEqual(resolveAction(plan.items[0].source,meeting),{group:"B",roomId:"r2",task:"T-1"});
  for (const change of [{roomId:"r1"},{machine:"local"},{meeting:"Z"},{group:"C"},{task:"T-2"},{version:2}])
    assert.equal(resolveAction({...source,...change},meeting),undefined);
  const later={...snapshot,content:{...snapshot.content,items:[{id:"other",time:"16:00-17:00",title:"Keep"}]}};
  const scheduled=scheduleAction(later,line,"2027-01-04","13:00-14:00","new");
  assert.deepEqual(scheduled.items.map(i=>i.id),["new","other"]);
  assert.equal(resolveAction({...source,representative:"different"},meeting),undefined);
  line.warning="reviewDelivered";
  assert.equal(resolveAction(source,meeting),undefined);
  assert.throws(()=>scheduleAction(snapshot,line,"2027-01-04","13:00-14:00","revoked"));
});
