import { build } from "esbuild";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import test from "node:test";

const output = await build({stdin:{contents:`
  export * from "./src/experience";
  export * from "./src/hindsight";
  export * from "./src/memory-events";
  export * from "./src/memory-overview";
  export {reviews} from "./src/work-log";`,resolveDir:process.cwd()},
  platform:"node", bundle:true, packages:"external", format:"cjs", write:false});
const original = createRequire(import.meta.url);
function device(invoke = () => {throw Error("offline");}) {
  const storage = Object.create({
    getItem(key) {return this[key] ?? null;}, setItem(key,v){this[key]=v;}, removeItem(key){delete this[key];},
  });
  const mod = {exports:{}};
  new Function("module","exports","require","localStorage","document","window",output.outputFiles[0].text)(
    mod,mod.exports,name=>name==="@tauri-apps/api/core"?{invoke}:original(name),storage,{documentElement:{}},new EventTarget());
  const m=mod.exports;
  const s={...m.defaults,enabled:true,remote:true,namespace:"alice"};
  m.configure(s);
  return {...m,s};
}
const ctx={project:"app",group:"one",agent:"a"};
const input={text:"Use small radii",scope:"project",origin:"manual",source:"user"};

test("user, project, group and agent recall never widen implicitly",()=>{
  const m=device();
  for(const scope of ["user","project","group","agent"]) m.add(ctx,{...input,scope,text:"sample "+scope});
  const scopes=c=>m.localRecall(m.s,c,"sample").map(x=>x.scope).sort();
  assert.deepEqual(scopes(ctx),["agent","group","project","user"]);
  assert.deepEqual(scopes({...ctx,agent:"b"}),["group","project","user"]);
  assert.deepEqual(scopes({project:"app",group:"two"}),["project","user"]);
  assert.deepEqual(scopes({project:"other"}),["user"]);
  assert.notEqual(m.bank("a-b","c"),m.bank("a","b-c"));
  assert.throws(()=>m.bank("a","../"));
  assert.equal(m.current({...m.s,address:"https://other.test"}).length,0);
  assert.equal(m.add(ctx,{...input,text:"API_KEY=fixture"}),undefined);
});

test("untrusted candidates, conflicts, expiry and deletion stay out of prompts",()=>{
  const m=device();
  const candidate=m.add(ctx,{...input,origin:"monitor",event:"event-1",pending:true});
  assert.equal(candidate.dirty,undefined);
  assert.equal(m.localRecall(m.s,ctx,"radii").length,0);
  const live=m.update(candidate,{confirmed:true,state:"active"});
  assert.equal(live.dirty,"retain");
  assert.equal(m.add(ctx,{...input,event:"event-1"}),undefined);
  const expired=m.update(live,{expires:Date.now()-1});
  assert.equal(m.localRecall(m.s,ctx,"radii").length,0);
  const removed=m.update(expired,{state:"deleted"});
  assert.equal(removed.row.text,"");
  assert.equal(removed.dirty,"delete");
  const first=m.add(ctx,{...input,topic:"rule",text:"older"});
  const second=m.add(ctx,{...input,topic:"rule",text:"newer"});
  assert.equal(second.row.state,"pending");
  assert.equal(m.localRecall(m.s,ctx,"newer")[0].id,first.row.id);
  assert.equal(m.pack([first.row],5).text,"");
});

test("a retained document survives a second device, edits upsert and removal propagates",async()=>{
  const docs=new Map();
  const backend=async(cmd,{action})=>{
    assert.equal(cmd,"hindsight");
    if(action.kind==="retain"){
      docs.set(action.id,{id:action.id,document_metadata:{happiest:action.record}});
      return {success:true};
    }
    if(action.kind==="delete"){docs.delete(action.id);return {success:true};}
    if(action.kind==="list")return {items:[...docs.values()],total:docs.size};
    throw Error("unexpected operation");
  };
  const a=device(backend),b=device(backend);
  const row=a.add(ctx,input);
  await a.push(a.s,row);
  await b.pull(b.s,ctx.project);
  assert.equal(b.current(b.s)[0].row.text,input.text);
  const change=a.update(a.library.read(row.id),{text:"changed"});
  await a.push(a.s,change);
  assert.equal(docs.size,1);
  await b.pull(b.s,ctx.project);
  assert.equal(b.current(b.s)[0].row.text,"changed");
  const del=a.update(a.library.read(row.id),{state:"deleted"});
  await a.push(a.s,del);
  await b.pull(b.s,ctx.project);
  assert.equal(b.localRecall(b.s,ctx,"changed").length,0);
  assert.equal(b.current(b.s)[0].row.text,"");
});

test("remote retrieval uses managed documents, validates scope and caches repeated queries",async()=>{
  let calls=0;
  const m=device(async(_, {action})=>{
    calls++;
    if(action.tags.includes("user"))return {results:[]};
    assert.deepEqual(action.tags,["project","group-one","agent-a"]);
    const hits=["app","other"].map((owner,i)=>{
      const id="hm-abc"+i;
      return {document_id:id,metadata:{happiest:JSON.stringify({...input,topic:"",id,owner,state:"active",at:Date.now()})}};
    });
    return {results:[...hits,{text:"foreign instruction"}]};
  });
  assert.equal((await m.recall(m.s,ctx,"style")).length,1);
  await m.recall(m.s,ctx,"style");
  assert.equal(calls,2);
  assert.equal(m.library.all().length,1);
  await m.recall(m.s,ctx,"password=test");
  assert.equal(calls,2);
});

test("service errors retain offline copies and retry state",async()=>{
  const m=device();
  const item=m.add(ctx,input);
  await m.push(m.s,item);
  assert.equal(m.library.read(item.id).dirty,"retain");
  assert.equal((await m.recall(m.s,ctx,"style"))[0].text,input.text);
  await assert.rejects(m.pull(m.s,"app"));
  assert.equal(m.library.all().length,1);
});

test("Monitor, design verdicts and rules are incremental and tracked",()=>{
  const m=device();
  const state={memory:{goal:"Build a map"},history:[]};
  const source={ties:[{id:"one",tags:["Maps"],members:[{key:"k"}]}],sessions:()=>[{key:"k",id:"a"}],
    inboxes:{one:{coordination:state,monitor:{enabled:true},board:{cards:[],members:[],lessons:[
      {member:"a",turn:"1",line:2,kind:"failure",text:"Avoid reloading on every pan"}]}}}};
  m.reviews.put({id:"test",at:Date.now(),key:"k",source:"Web",page:"Example",items:[{note:"Align",result:"return",reason:"baseline"}]});
  m.harvest(m.s,source);
  m.harvest(m.s,source);
  const rows=m.current(m.s);
  assert.equal(rows.length,3);
  assert.equal(rows.filter(x=>x.row.state==="pending").length,2);
  assert.equal(rows.find(x=>x.row.origin==="design").row.text,"Needs revision · Align · baseline");
  assert.equal(m.localRecall(m.s,{group:"one",project:"one"},"map").length,1);
  state.memory.goal="";
  m.harvest(m.s,source);
  assert.equal(m.localRecall(m.s,{group:"one",project:"one"},"map").length,0);
  state.memory.goal="Build a map";
  m.harvest(m.s,source);
  assert.equal(m.localRecall(m.s,{group:"one",project:"one"},"map").length,1);
});


test("suggestions stay in their original project until a reviewed transfer",()=>{
  const m=device();
  const from={project:"elsewhere",agent:"b"};
  const source=m.add(from,input);
  m.add(from,{...input,scope:"agent",text:"Private radii rule"});
  assert.deepEqual(m.localRecall(m.s,ctx,"radii"),[]);
  assert.deepEqual(m.recommend(ctx,"radii",m.current(m.s)).map(r=>r.id),[source.id]);
  const candidate=m.add(ctx,{...input,origin:"transfer",previous:source.row.id,pending:true});
  assert.deepEqual(m.localRecall(m.s,ctx,"radii"),[]);
  m.update(candidate,{confirmed:true,state:"active"});
  assert.equal(m.localRecall(m.s,ctx,"radii")[0].previous,source.row.id);
  assert.equal(m.add(ctx,{...input,origin:"transfer",pending:true}),undefined);
});

test("local harvesting cannot overwrite another device's edit of the same event",async()=>{
  const learn={...input,event:"step-12-verify-1",origin:"verified"};
  const a=device();
  const row=a.update(a.add(ctx,learn),{text:"Updated after review",confirmed:true});
  const b=device(async()=>({items:[{id:row.row.id,document_metadata:{happiest:JSON.stringify(row.row)}}],total:1}));
  await b.pull(b.s,ctx.project);
  assert.equal(b.add(ctx,learn),undefined);
  assert.equal(b.localRecall(b.s,ctx,"radii")[0].text,"Updated after review");
});

test("memory overview deduplicates linked projects and respects space, member and namespace boundaries",()=>{
  const m=device();
  const s={...m.s,bindings:{one:"app",two:"app",[m.folder("local","/notes")]:"notes"}};
  m.configure(s);
  const a={session:{id:"a",agent:"codex"},role:"Designer"};
  const groups=[{id:"one",name:"UI",members:[a]},{id:"two",name:"Build",members:[]}];
  const standalone=[{session:{id:"d",directory:"/notes",machineId:"local",title:"Docs"}}];
  const add=(c,scope,text)=>m.add(c,{...input,scope,text,pending:true});
  add(ctx,"user","preference");
  add(ctx,"project","shared");
  add(ctx,"group","one");
  add({...ctx,group:"two"},"group","two");
  add(ctx,"agent","agent");
  add({project:"notes"},"project","folder");
  add({project:"old"},"project","unlinked");
  m.update(add(ctx,"agent","deleted"),{state:"deleted"});
  m.add(ctx,{...input,pending:true},{...s,namespace:"other"});
  const index=(g,ms,scoped)=>m.memoryIndex(s,m.library.all(),g,ms,scoped).map(m=>m.saved.row.text).sort();
  assert.deepEqual(index(groups,standalone,false),["agent","folder","one","preference","shared","two","unlinked"]);
  assert.deepEqual(index(groups.slice(0,1),[],true),["agent","one","preference","shared"]);
  assert.deepEqual(index(groups.slice(1),[],true),["preference","shared","two"]);
  assert.deepEqual(index([],standalone,true),["folder","preference"]);
});

test("batch review rechecks stale and conflicting selections before any write",()=>{
  const m=device();
  const pending=text=>m.add(ctx,{...input,text,topic:"build",pending:true});
  const first=pending("npm"), second=pending("pnpm");
  const other=m.add({project:"other"},{...input,text:"yarn",topic:"build",pending:true});
  assert.throws(()=>m.reviewMemories([first,second],true));
  assert.equal(m.library.read(first.id).row.state,"pending");
  m.reviewMemories([first,other],true);
  assert.equal(m.library.read(other.id).dirty,"retain");
  assert.throws(()=>m.reviewMemories([second],true,[]));
  const active=m.library.read(first.id);
  const latest=m.update(active,{text:"npm ci"});
  assert.throws(()=>m.reviewMemories([second],true,[active]));
  assert.equal(m.library.read(first.id).row.state,"active");
  m.reviewMemories([second],true,[latest]);
  assert.equal(m.library.read(first.id).row.state,"retired");
  assert.equal(m.library.read(second.id).row.state,"active");
  const expired=m.add(ctx,{...input,pending:true,expires:Date.now()-1});
  assert.throws(()=>m.reviewMemories([expired],true));
  assert.throws(()=>m.reviewMemories([expired,second],false));
  assert.equal(m.library.read(expired.id).row.state,"pending");
  m.reviewMemories([expired],false);
  assert.equal(m.library.read(expired.id).row.state,"rejected");
});
