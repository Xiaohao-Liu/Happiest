import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
const bundle = await build({ entryPoints:["src/overleaf-pdf-notes.ts"], format:"esm", write:false, bundle:true });
const { pageBox, pdfInstructions, replaceNote } = await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].text).toString("base64"));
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
