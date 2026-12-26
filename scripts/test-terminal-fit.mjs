// Isolated Android grid regression. Run from the repository root with Node.
import { build } from "esbuild";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";

const tmp = await mkdtemp(join(tmpdir(), "happiest-terminal-fit-"));
const output = process.env.HAPPIEST_TEST_ARTIFACTS;
const binary = process.env.HAPPIEST_TEST_BROWSER || join(homedir(),
  "Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell");
let browser, socket;
const results = [];

async function start() {
  const profile = join(tmp, "profile");
  browser = spawn(binary, ["--headless", "--disable-gpu", "--remote-debugging-port=0", "--user-data-dir="+profile, "about:blank"], {stdio:"ignore"});
  await once(browser,"spawn");
  let port;
  for (let i=0;i<120 && !port;i++) {
    port = (await readFile(join(profile,"DevToolsActivePort"),"utf8").catch(()=>"")).split("\n")[0];
    if (!port) await sleep(50);
  }
  if (!port) throw Error("Headless browser did not start");
  const pages = await (await fetch("http://127.0.0.1:"+port+"/json")).json();
  socket = new WebSocket(pages.find(p=>p.type==="page").webSocketDebuggerUrl);
  await once(socket,"open");
  let seq = 0;
  const pending = new Map();
  socket.addEventListener("message",event=>{
    const m=JSON.parse(event.data);
    if (m.method==="Runtime.exceptionThrown") console.error(m.params.exceptionDetails.exception?.description);
    pending.get(m.id)?.(m);
  });
  return (method,params={})=>new Promise((ok,fail)=>{
    const id=++seq;
    const timer=setTimeout(()=>{pending.delete(id);fail(Error(method+" timeout"));},10000);
    pending.set(id,m=>{
      clearTimeout(timer);
      pending.delete(id);
      if(m.error) fail(Error(m.error.message)); else ok(m.result);
    });
    socket.send(JSON.stringify({id,method,params}));
  });
}

try {
  if(output) await mkdir(output,{recursive:true});
  await build({entryPoints:["scripts/fixtures/terminal-fit.tsx"],outfile:join(tmp,"fit.js"),bundle:true,jsx:"automatic",
    format:"iife",logLevel:"error",define:{"process.env.NODE_ENV":'"production"',"import.meta.env.VITE_HAPPIEST_MOBILE_LAYOUT":'"phone"'}});
  await writeFile(join(tmp,"fit.html"),'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="fit.css"><div id="root"></div><script src="fit.js"></script>');
  const cdp=await start();
  const evaluate=async expression=>{
    const r=await cdp("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  async function record(name,pass,observation) {
    results.push({name,pass,observation});
    console.log(pass?"PASS":"FAIL",name,JSON.stringify(observation));
    if(output) {
      const shot=await cdp("Page.captureScreenshot",{format:"png"});
      await writeFile(join(output,name+".png"),Buffer.from(shot.data,"base64"));
    }
  }
  const viewport=(width,height,deviceScaleFactor)=>cdp("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor,mobile:true});
  await cdp("Runtime.enable");
  await cdp("Network.setUserAgentOverride",{platform:"Linux armv8l",userAgent:"Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile Safari/537.36"});
  await viewport(400,820,1);
  await cdp("Page.navigate",{url:pathToFileURL(join(tmp,"fit.html")).href});
  for (let i=0;i<100 && !await evaluate("typeof burst==='function'");i++) await sleep(40);
  // Reuse the same terminal across changes. A single fit must settle; eight
  // calls in one frame must not erode the width. Check the painted result too.
  for (const [layout,w,h,dpr,zoom,font] of [
    ["phone",400,820,1,1,12], ["phone",400,820,1,1,18], ["phone",353,775,2.625,1,12], ["phone",388,820,1,1,12],
    ["hd",1160,820,1,0.7,12], ["hd",800,640,2,1.2,14], ["hd",640,960,2.625,1,12],
  ]) {
    await viewport(w,h,dpr);
    const show=shared=>evaluate(`show("${layout}",${zoom},${font},${shared})`);
    const name=[layout,w,font].join("-");
    await show(0);
    const trial=await evaluate("burst(80)");
    const {columns,after}=trial;
    await record(name,columns.every(c=>c===columns[0]) && columns[0]===trial.before.proposal.cols &&
      after.cols===columns[0] && after.fits && after.width>after.room*0.9 && after.scale===1,trial);
    const shared=w===400 ? 100 : 132;
    await show(shared);
    const mirror=await evaluate("burst(0)");
    const actual=await evaluate("toggleSize()");
    const restored=await evaluate("toggleSize()");
    // Shared columns are a minimum. Wide tablets leave extra columns available.
    const expected=Math.max(shared,mirror.before.proposal.cols);
    const fitted=r=>r.cols===expected && r.fits && r.scale===Math.min(1,r.proposal.cols/shared) &&
      r.rows===Math.min(300,Math.floor(r.proposal.rows/r.scale));
    await record(name+"-mirror",mirror.columns.every(c=>c===expected) && fitted(mirror.after) &&
      actual.actual && actual.scale===1 && actual.cols===expected && !restored.actual && fitted(restored),
      {shared,fitted:mirror.after,actual,restored});
  }
  if(results.some(test=>!test.pass)) process.exitCode=1;
} finally {
  socket?.close();
  if(browser?.pid && browser.exitCode===null && browser.signalCode===null) {
    const exited=once(browser,"exit");
    browser.kill();
    await exited;
  }
  if(output) await writeFile(join(output,"measurements.json"),JSON.stringify(results,null,2)+"\n");
  await rm(tmp,{recursive:true,force:true,maxRetries:4});
}
