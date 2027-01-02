import test from "node:test";
import assert from "node:assert/strict";
import { paperChecks, unindexedCitations } from "../src/overleaf-paper-checks.ts";

test("a linked diff highlights changed values, including scientific notation, signs, repeats and escaped percent", () => {
  const checks=paperChecks('ACC 92.1\\% for 16 and 16. Loss -1.5e-3. % 20','ACC 92.1\\% for 16. Loss +1.5e-3. % 40');
  assert.deepEqual(checks,[{kind:"numbers",before:["92.1%","16","16","-1.5e-3"],after:["92.1%","16","+1.5e-3"]}]);
});
test("citation lists with optional arguments and labels remain distinct from numerical facts", () => {
  assert.deepEqual(paperChecks("\\citep[see][p. 3]{A2020, B} \\label{fig:2}\\eqref{a}", "\\textcite{C2023} \\label{fig:2}\\eqref{b}"),[
    {kind:"citations",before:["A2020","B"],after:["C2023"]},
    {kind:"references",before:["label:fig:2","eqref:a"],after:["label:fig:2","eqref:b"]},
  ]);
});
test("math and theorem text are compared without running TeX or counting comments as evidence", () => {
  const before="A $x+y$ \\[a=b\\] \\begin{align}c&=d\\end{align} % \\cite{gone}";
  const after="B $x-y$ \\[a=b\\] \\begin{align}c&=d\\end{align} % \\cite{new}";
  assert.deepEqual(paperChecks(before,after),[{kind:"math",before:["$x+y$","\\[a=b\\]","\\begin{align}c&=d\\end{align}"],after:["$x-y$","\\[a=b\\]","\\begin{align}c&=d\\end{align}"]}]);
  assert.deepEqual(paperChecks("word \\verb|2019|","rewritten \\verb|2050|"),[]);
  assert.deepEqual(paperChecks("The experiment had 2 runs.","We ran the experiment 2 times."),[]);
  assert.equal(paperChecks("x".repeat(64001),""),undefined);
  assert.equal(paperChecks("\\(".repeat(15_000),""),undefined);
  assert.equal(paperChecks("\\begin{equation}".repeat(512),""),undefined);
});
test("only newly introduced citations are compared against loaded bibliography indexes", () => {
  const changes=paperChecks("\\cite{earlier}","\\citep{earlier,known,new,new}");
  const indexes=new Map([["draft.tex",{cites:["new"]}]]);
  assert.equal(unindexedCitations(changes,indexes),undefined);
  indexes.set("refs/Sources.BIB",{cites:["known"]});
  assert.deepEqual(unindexedCitations(changes,indexes),["new"]);
  indexes.set("papers.bib",{cites:["new"]});
  assert.deepEqual(unindexedCitations(changes,indexes),[]);
  assert.deepEqual(unindexedCitations(paperChecks("\\cite{a}",""),new Map()),[]);
});
