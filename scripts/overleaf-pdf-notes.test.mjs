import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
const bundle = await build({ entryPoints:["src/overleaf-pdf-notes.ts"], format:"esm", write:false, bundle:true });
const { pageBox, pdfInstructions, replaceNote, noteChanged, canSave, adoptAnchor, pendingNotes, proposalTag, linkedNotes, batchFor, saveDraft, noteState, copyNotes, continueNote, parseAnswer, pinRows } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
const box = {x:0.25,y:0.5,width:0.75,height:0.25};
const a = {id:"a",revision:"A",page:2,boxes:[box],mode:"area",message:"Move figure",source:"fig.tex:21",quote:"A B",staged:true};
const b = {...a,id:"b",revision:"B",mode:"text",quote:'"Chinese" 中文\nend',message:"Rephrase",source:"main.tex:10"};
test("PDF notes clip reverse drags to the page and preserve order when edited", () => {
  assert.deepEqual(pageBox({x:1.5,y:.75},{x:.25,y:.5}),box);
  assert.deepEqual(replaceNote([a,b],{...a,message:"  New  "}),[{...a,message:"New",staged:false},b]);
  assert.equal(a.message,"Move figure");
});
test("a new PDF drops stale SyncTeX hints without discarding the original note or quote", () => {
  const text = pdfInstructions("project-1","Test", "B",[a,b],false);
  assert.match(text,/propose/);
  const batch = JSON.parse(text.split("\n\n").at(-1));
  assert.equal(batch.project,"project-1");
  assert.deepEqual(batch.notes[0],{number:1,type:"layout",page:2,pdf:"previous build, locate again in current source",positionFromTopLeft:["25%","50%"],size:["75%","25%"],quote:"A B",request:"Move figure"});
  assert.equal(batch.notes[1].sourceHint,"main.tex:10");
  assert.equal(batch.notes[1].quote,b.quote);
  assert.equal(batch.notes[1].type,"content");
});
test("the Agent receives only explicitly attached crop references, never raw bitmap data in the prompt", () => {
  const draft = {...a, crop:"private-crop"};
  const text = pdfInstructions("p", "N", "A", [draft, {...draft,attach:true}],true);
  assert.doesNotMatch(text,/private-crop|area-1/);
  assert.match(text,/area-2.jpg/);
});

const ticket = 'c95e7f64-9bf4-4bc1-8652-e84e1c4826db';
const question = {...b, message:'', task:'evidence', review:true, ticket, staged:false};
test("a prompt-free preset is actionable, and toggling it never overwrites an instruction", () => {
  assert.equal(canSave(question),true);
  assert.equal(canSave({...question, task:undefined, message:"  "}),false);
  assert.equal(canSave({...question, task:"polish"}),false);
  assert.equal(noteChanged({...question, message:"  Test "},{...question, message:"Test"}),false);
  const [revised] = replaceNote([question],{...question, message:" My claim ",task:"reviewer"});
  assert.equal(revised.message,"My claim");
  assert.notEqual(revised.ticket,ticket);
  assert.equal(noteChanged({...question, evidence:[a]},question),true);
});
test("review feedback remains separate from modifications, including in a mixed batch", () => {
  const reference = {...a,attach:true,crop:"never-send-me",quote:"Table 4 shows 27%"};
  const q={...question,evidence:[reference],message:"Keep the numbers"};
  const text = pdfInstructions("p","N","B",[q],false,true);
  assert.doesNotMatch(text,/propose|never-send-me|fig.tex:21|area-1.jpg/);
  assert.ok(text.indexOf(" context\n") < text.indexOf(" feedback "));
  assert.ok(text.includes(" feedback "+ticket+" < answer.txt"));
  const many = pdfInstructions("p","N","B",[q, {...q,ticket:crypto.randomUUID()}],false,true);
  assert.match(many,/feedback "\$replyId" < answer.txt/);
  const data=JSON.parse(text.split("\n\n").at(-1));
  assert.equal(data.notes[0].replyId,ticket);
  assert.equal(data.notes[0].evidence[0].quote,reference.quote);
  assert.equal(data.notes[0].sourceHint,"main.tex:10");
  assert.equal(data.notes[0].request,"Keep the numbers");
  assert.match(data.notes[0].task,/claim/);
  const edit={...a,ticket:'4524ffc7-c1b8-4db7-b1ff-e605e24418cc'};
  const mixed=pdfInstructions("p","N","B",[q,edit],true,true);
  const parsed=JSON.parse(mixed.split("\n\n").at(-1)).notes;
  assert.match(mixed,/propose/);
  assert.equal(parsed[0].proposalTag,undefined);
  assert.equal(parsed[1].replyId,undefined);
  assert.equal(parsed[1].proposalTag,proposalTag(edit));
  assert.deepEqual(linkedNotes([edit,q],parsed[1].proposalTag+' first '+parsed[1].proposalTag),[edit]);
  assert.deepEqual(linkedNotes([edit,q],"no match"),[]);
  assert.doesNotMatch(pdfInstructions("p","N","B",[q],true,false),/feedback|replyId|propose/);
});
test("a revised anchor requires an explicit selection, drops old hints and does not resend an agreed note", () => {
  const original={...a,attach:true,crop:"old",ticket};
  const updated=adoptAnchor(original,{...a,id:"other",page:4,revision:"B",source:undefined,crop:"after",quote:"New figure"});
  assert.equal(updated.id,"a");
  assert.equal(updated.source,undefined);
  assert.equal(updated.attach,false);
  assert.equal(updated.staged,true);
  assert.equal(updated.ticket,ticket);
  assert.equal(updated.page,4);
  assert.equal(original.crop,"old");
  assert.equal(original.source,"fig.tex:21");
  assert.deepEqual(pendingNotes([updated]),[]);
});
test("a one-note send excludes unrelated drafts, resolved notes and uncertain receipts", () => {
  const another={...a,staged:false};
  const held={...b,id:"held",staged:false,uncertain:true};
  const done={...b,id:"done",staged:false,resolved:true};
  const notes=[another,question,held,done];
  assert.deepEqual(pendingNotes(notes),[another,question]);
  assert.deepEqual(batchFor(notes,question.id),[question]);
  assert.deepEqual(batchFor(notes,held.id),[]);
  assert.deepEqual(batchFor(notes,"missing"),[]);
});

test("a saved note keeps its paper number across deletion, editing, filtering and a one-item delivery", () => {
  const book={notes:[]};
  saveDraft(book,{...a,staged:false});
  saveDraft(book,{...b,staged:false});
  book.notes.pop();
  saveDraft(book,{...question,id:"c"});
  const [first,last]=book.notes;
  saveDraft(book,{...first,message:"Revised"});
  assert.deepEqual(book.notes.map(n=>n.serial),[1,3]);
  assert.equal(JSON.parse(pdfInstructions("p","N","B",[last],false).split("\n\n").at(-1)).notes[0].number,3);
  assert.deepEqual(book.notes.map(n=>n.id),["a","c"]);
});
test("holding a note excludes it from batch and clipboard without losing a reply or duplicating staged work", () => {
  const hold={...question,held:true};
  const staged={...a,held:true};
  assert.equal(noteState(hold,[ticket]),"held");
  assert.equal(noteState({...hold,uncertain:true},[ticket]),"uncertain");
  assert.equal(noteState({...hold,held:false},[ticket]),"answered");
  assert.equal(noteState({...hold,held:false,resolved:true},[ticket]),"resolved");
  assert.deepEqual(batchFor([hold,staged]),[]);
  assert.deepEqual(copyNotes([hold,staged]),[]);
  assert.deepEqual(copyNotes([hold,a]),[a]);
  assert.deepEqual(copyNotes([hold,a,{...b,uncertain:true}]),[]);
  assert.deepEqual(pendingNotes([{...staged,held:false}]),[]);
  assert.deepEqual(pendingNotes([question],[ticket]),[]);
});
test("a follow-up starts a fresh request, keeps bounded discussion locally, and shares just the chosen context", () => {
  const sent={...question,serial:7,staged:true,attach:true,crop:"LOCAL",resolved:true};
  let n=continueNote(sent,{question:"Earlier",reply:"Earlier advice"},true,"");
  assert.equal(canSave(n),false);
  assert.equal(n.ticket,undefined);
  assert.equal(n.serial,7);
  assert.ok(!n.staged && !n.attach && !n.resolved && !n.held && !n.task);
  assert.equal(sent.ticket,ticket);
  assert.equal(sent.staged,true);
  assert.equal(noteChanged(n,sent),true);
  for(let i=0;i<12;i++) n=continueNote(n,{question:"Turn "+i,reply:"Advice "+i},true,"Next");
  const last=continueNote(n,{question:"Final",reply:"Narrow claim"},false,"Only report these data");
  assert.equal(last.thread.length,8);
  assert.equal(last.review,false);
  assert.equal(last.thread[0].question,"Turn 5");
  const prompt=pdfInstructions("p","N","B",[last],false,true);
  assert.doesNotMatch(prompt,/Earlier|Turn |Advice |LOCAL|answer.txt/);
  assert.match(prompt,/Narrow claim/);
  assert.doesNotMatch(pdfInstructions("p","N","B",[{...last,priorReview:undefined}],false,true),/Narrow claim/);
  assert.match(pdfInstructions("p","N","B",[question],false,true),/--option/);
  assert.doesNotMatch(pdfInstructions("p","N","B",[question],false,false),/--option/);
});
test("legacy replies work and malformed options cannot replace plain feedback",()=>{
  assert.deepEqual(parseAnswer("Earlier host"),{text:"Earlier host",options:[]});
  assert.deepEqual(parseAnswer({text:"Question",options:["A","B"]}),{text:"Question",options:["A","B"]});
  assert.equal(parseAnswer(null),undefined);
  assert.equal(parseAnswer({text:{}}),undefined);
  for(const options of [["A"],[1,2],["A","a\nb"],"ABC",["A","A"],[" ","A"],["A","答".repeat(81)]]) {
    assert.deepEqual(parseAnswer({text:"Question",options}),{text:"Question",options:[]});
  }
});
test("nearby marks fan out along each edge without changing document order",()=>{
  const points=[.49,.48,.48,.995,.99,.01,.02,.03];
  const placed=pinRows(points,250);
  assert.equal(placed.length,points.length);
  assert.ok(placed.every(y=>y>=10 && y<=240));
  const sorted=[...placed].sort((a,b)=>a-b);
  assert.ok(sorted.every((y,i)=>!i || y-sorted[i-1]>=20));
  assert.ok(placed[1]<placed[0] && placed[2]<placed[0]);
});
