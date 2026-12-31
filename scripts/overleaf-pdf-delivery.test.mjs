import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

// Exercise both the PDF entry point and the actual manual paste state machine.
// Only disk, project authorization and the terminal transport are mocked.
const { outputFiles } = await build({
  stdin: { contents: 'export * from "./src/overleaf-pdf-delivery";export * from "./src/tied-delivery"', resolveDir: process.cwd() },
  platform: "node", bundle: true, format: "cjs", write: false,
  plugins: [{ name:"fixture", setup(builder) {
    builder.onResolve({filter:/^\.\/(worktrees|overleaf-controller|native)$/}, args=>({path:args.path,namespace:"test"}));
    builder.onLoad({filter:/.*/,namespace:"test"},() => ({contents:
      'export const gitTools=(...args)=>fixture.files(...args),overleaf=op=>fixture.verify(op),invoke=(...args)=>fixture.invoke(...args)'}));
  } }],
});

function harness() {
  const key='["local","cli"]';
  const calls=[];
  const f={
    attachment:{id:"pane",ready:true,sessionKey:key,readOnly:false},
    active:true,
    verify: async op=>{ calls.push(op.kind);return true; },
    files: async (id,op,{files})=>{ calls.push('files');return {files:Object.fromEntries(Object.keys(files).map(k=>[k,"/test/"+k]))}; },
    invoke: async (name,args)=>{ calls.push(name); return true; },
  };
  const mod={exports:{}};
  new Function("module","exports","fixture","localStorage","document","window",outputFiles[0].text)(
    mod, mod.exports, f, {getItem:()=>"en"}, {documentElement:{}}, globalThis);
  const {deliverNotes,stageAttachedDraft,UncertainDraftError}=mod.exports;
  const binding={account:"a",project:"p",name:"Project A",grantId:crypto.randomUUID(),live:true,writable:true};
  const note={id:"note",revision:"one",page:1,boxes:[{x:.1,y:.1,width:.3,height:.02}],quote:"Original",
    message:"Test",mode:"text",task:"evidence",review:true};
  const target={key,binding,session:"cli",terminal:()=>f.attachment,current:()=>f.active,
    stage:async (to,text,tip,verify)=>{
      assert.equal(to,key);
      await stageAttachedDraft(()=>f.attachment,"cli",text,verify);
    }};
  const deliver = (copy=false,notes=[note])=>deliverNotes(notes,"one",copy,target);
  return {calls,f,note,target,binding,deliver,UncertainDraftError};
}

test("a file preparation delay cannot redirect the paper to another attachment or project", async () => {
  for(const change of [f=>{f.attachment={...f.attachment}},f=>{f.attachment.id="other"},f=>{f.active=false}]){
    const {f,note,calls,deliver}=harness();
    note.message='x'.repeat(2500);
    const stage=f.files;
    f.files=async (...a)=>{change(f); return stage(...a)};
    await assert.rejects(deliver(),/Check the terminal/);
    assert.deepEqual(calls,["files"]);
  }
});
test("a review revalidates the exact note id and session on explicit refusal only",async()=>{
  const {f,note,binding,deliver}=harness();
  const checks=[],writes=[];
  f.verify=async info=>{checks.push(info);return true;};
  f.invoke=async (cmd,args)=>{assert.equal(cmd,"terminal_stage_tied");writes.push(args);return writes.length>1;};
  await deliver();
  assert.deepEqual(checks,Array(2).fill({kind:"preparePdfNotes",session:"cli",grantId:binding.grantId,questions:[note.ticket],fill:true}));
  assert.equal(writes.length,2);
  assert.deepEqual(writes[0],writes[1]);
  assert.equal(writes[1].attachmentId,"pane");
  assert.equal(writes[1].sessionId,"cli");
  assert.ok(writes[1].text.includes(note.ticket));
  assert.doesNotMatch(writes[1].text,/propose|\r|\n$/);
});
test("a connecting terminal may become ready, but a replacement cannot take its request",async()=>{
  for(const replaced of [false,true]) {
    const {f,calls,deliver}=harness();
    f.attachment.ready=false;
    setTimeout(()=>{
      if(replaced) f.attachment={...f.attachment,id:"next"};
      f.attachment.ready=true;
    },20);
    if(replaced) {
      await assert.rejects(deliver());
      assert.deepEqual(calls,[]);
    } else {
      await deliver();
      assert.deepEqual(calls,["preparePdfNotes","terminal_stage_tied"]);
    }
  }
});
test("lost receipts and refusals followed by a new session are never replayed",async()=>{
  for(const lost of [true,false]){
    const {f,deliver,UncertainDraftError}=harness();
    let attempts=0;
    f.invoke=async()=>{attempts++;if(lost)throw Error("Timed out"); f.active=false;return false;};
    await assert.rejects(deliver(),lost?UncertainDraftError:/Check the terminal/);
    assert.equal(attempts,1);
  }
});
test("missing attachments, read-only targets and changes during validation abort without writing",async()=>{
  for(const changed of [f=>{f.attachment=null},f=>{f.attachment.readOnly=true},f=>{f.active=false},
    f=>{f.attachment.sessionKey="different"}, f=>{f.attachment.ready=false}]){
    const {f,deliver,calls}=harness();
    f.verify=async()=>{changed(f);return true;};
    await assert.rejects(deliver());
    assert.deepEqual(calls,[]);
  }
});
test("an incomplete screenshot batch never reaches the terminal or clipboard",async()=>{
  const {note,f,deliver,calls}=harness();
  note.attach=true;
  note.crop='image';
  f.files=async()=>({files:{"request.md":"/test/request.md"}});
  await assert.rejects(deliver(),/could not be prepared/);
  await assert.rejects(deliver(true),/could not be prepared/);
  await assert.rejects(deliver(false,Array(40).fill(note)),/16 MiB/);
  assert.deepEqual(calls,[]);
});
test("copy on a read-only project never stages to its CLI, even with no attachment",async()=>{
  const {f,binding,calls,deliver}=harness();
  binding.writable=false;
  f.attachment=null;
  await assert.rejects(deliver());
  await deliver(true);
  assert.deepEqual(calls,["preparePdfNotes","terminal_clipboard_write"]);
});
test("an older host must still match the project and can only return answers via the terminal",async()=>{
  const {f,binding,deliver,calls}=harness();
  delete binding.grantId;
  f.verify=async()=>({cli:{binding:{...binding,project:"other"}}});
  await assert.rejects(deliver());
  assert.deepEqual(calls,[]);
  f.verify=async()=>({cli:{binding}});
  let text;
  f.invoke=async(_cmd,args)=>{text=args.text;return true};
  await deliver();
  assert.ok(text.includes("in the terminal"));
  assert.doesNotMatch(text,/replyId|feedback/);
});
