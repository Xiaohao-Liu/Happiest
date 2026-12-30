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

const {deriveMenu, publisher}=await load('src/menu-bar-model.ts');
const initial={enabled:true,numbers:true,zh:true,offline:2,sessions:[],rooms:[],approvals:[],quotas:[]};
test('only titles, bounded sections, most recent first, exact targets, held cards and low quota',()=>{
  const sessions=Array.from({length:18},(_,i)=>({key:String(i),title:'Test\ncase',space:'Main',state:i<9?'waiting':'running',since:i,agent:'claude',instruction:'PRIVATE'}));
  const rooms=[{group:'G',name:'Paper',id:'R',count:2,alerts:1,cards:[{id:'A-1',title:'Check',body:'PRIVATE'}]}];
  const approvals=[{group:'G',id:'req',from:'UI',to:'Dev'}];
  const full=deriveMenu({...initial,sessions,rooms,approvals,quotas:[['Codex',100],['Codex',12]]});
  assert.equal(full.waiting,12); assert.equal(full.running,9); assert.equal(full.offline,2);
  assert.equal(full.attention.length,8); assert.equal(full.active.length,8);
  assert.deepEqual(full.active[0].target,['session','17']);
  assert.equal(full.limits[0].title,'⚠ Codex · 12%');
  assert.ok(!JSON.stringify(full).includes('PRIVATE'));
  const small=deriveMenu({...initial,zh:false,rooms,approvals,todo:'Plan'});
  assert.deepEqual(small.attention.map(r=>r.target),[['room','G','R','A-1'],['inbox','G','req']]);
  assert.deepEqual(small.rooms[0].target,['room','G','R']);
  assert.deepEqual(small.todo.target,['todos']);
  assert.ok(!deriveMenu(initial).todo);
});

test('100 updates produce 25 changes. 500 ms merge, 1 Hz cap, no idle wakeups',async()=>{
  let now=0, due;
  const writes=[];
  const p=publisher(async snapshot=>writes.push([now,snapshot.offline]),()=>now,(fn,delay)=>{
    assert.ok(!due); due={time:now+delay,fn};return 1;
  },()=>{due=undefined});
  async function advance(time) {
    now=time;
    if (due && due.time<=now) { const f=due.fn;due=undefined;f();await new Promise(resolve=>setImmediate(resolve)); }
  }
  for(let i=0;i<100;i++){
    p.update(deriveMenu({...initial,offline:Math.floor(i/4)}));
    await advance(now+500);
  }
  assert.equal(writes.length,25);assert.equal(writes[0][0],500);
  assert.ok(!due);
  p.update(deriveMenu({...initial,offline:25}));
  await advance(now+100);
  p.update(deriveMenu({...initial,offline:26}));
  await advance(now+400);
  assert.equal(writes.at(-1)[1],26);
  p.update(deriveMenu(initial));
  await advance(now+500);assert.equal(writes.length,26);
  await advance(now+500);assert.equal(writes.length,27);
  p.update(deriveMenu({...initial,offline:4}));p.stop();assert.ok(!due);
});
