import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {tmpdir,homedir} from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';
import assert from 'node:assert/strict';
const baseRoot=resolve('docs/ui-design');
const out=resolve('dist-mobile/reviews/ui-audit-2026-12-26/specimen');
await mkdir(out,{recursive:true});
const server=createServer(async(req,res)=>{try{const path=resolve(baseRoot,'.'+new URL(req.url,'http://localhost').pathname);if(!path.startsWith(baseRoot+'/'))throw Error('path');res.setHeader('Content-Type',path.endsWith('.css')?'text/css':path.endsWith('.js')?'text/javascript':'text/html');res.end(await readFile(path));}catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const profile=await mkdtemp(join(tmpdir(),'happiest-specimen-'));
const binary=join(homedir(),'Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell');
const chrome=spawn(binary,['--no-sandbox','--disable-gpu','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
let ws;const manifest=[];
try{
 let port;for(let i=0;i<150&&!port;i++){try{port=(await readFile(profile+'/DevToolsActivePort','utf8')).split('\n')[0];}catch{await sleep(40);}}if(!port)throw Error('browser');
 ws=new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(p=>p.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));let seq=0;const pending=new Map(),errors=[];
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);pending.get(m.id)?.(m);pending.delete(m.id);if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description);});
 const cdp=(method,params={})=>new Promise((ok,no)=>{const id=++seq;pending.set(id,m=>m.error?no(Error(m.error.message)):ok(m.result));ws.send(JSON.stringify({id,method,params}));});
 const read=async expression=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);return r.result.value;};
 const wait=async expression=>{for(let i=0;i<150;i++){if(await read(expression).catch(()=>false))return;await sleep(30);}throw Error('timeout '+expression);};
 await cdp('Runtime.enable');await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false});
 const go=async query=>{await cdp('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/catalogue.html?${query}`});await wait("!!document.querySelector('#stage > *')");await sleep(60);};
 const shoot=async name=>{const rect=await read("(()=>{const r=document.getElementById('stage').getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,scale:1}})()");const data=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:rect});await writeFile(join(out,name+'.png'),Buffer.from(data.data,'base64'));manifest.push({name,...rect});};
 for(const lang of ['zh','en'])for(const theme of ['light','dark'])for(const page of ['components','workbench','settings','room','overleaf','preview']){await go(`lang=${lang}&theme=${theme}&page=${page}`);assert.equal(await read('document.documentElement.dataset.theme'),theme);await shoot(`${page}-${lang}-${theme}`);}
 for(const page of ['components','workbench','settings','room','overleaf','preview']){await go(`lang=zh&theme=light&page=${page}&width=phone`);assert.equal(await read('document.getElementById("stage").clientWidth'),388);await shoot(`${page}-phone-zh-light`);}
 for(const theme of ['light','dark']){
  await go(`page=room&width=short&theme=${theme}`);
  const bodyFits="(()=>{const c=document.querySelector('.composer').getBoundingClientRect(),s=document.getElementById('stage').getBoundingClientRect(),b=document.querySelector('.room-body');return c.bottom<=s.bottom&&c.top>=s.top&&b.clientHeight>=144})()";
  assert(await read(bodyFits),JSON.stringify(await read("[...document.querySelectorAll('.room,.room-header,.room-body,.composer')].map(e=>({class:e.className,top:e.getBoundingClientRect().top,bottom:e.getBoundingClientRect().bottom,height:e.clientHeight}))")));await shoot(`room-short-${theme}`);
  await read("document.getElementById('toggleChart').click()");assert.equal(await read("document.getElementById('chart').hidden"),false);assert(await read(bodyFits),JSON.stringify(await read("[...document.querySelectorAll('.room,.room-header,.room-body,.composer')].map(e=>({class:e.className,top:e.getBoundingClientRect().top,bottom:e.getBoundingClientRect().bottom,height:e.clientHeight}))")));
  await read("document.querySelector('.composer textarea').value='Keep this draft';document.querySelector('.composer details').open=true");
  await wait("document.getElementById('chart').hidden");assert(await read(bodyFits),JSON.stringify(await read("[...document.querySelectorAll('.room,.room-header,.room-body,.composer')].map(e=>({class:e.className,top:e.getBoundingClientRect().top,bottom:e.getBoundingClientRect().bottom,height:e.clientHeight}))")));await shoot(`room-short-expanded-${theme}`);
  await read("document.getElementById('jumpDecision').click()");assert.equal(await read("document.activeElement.id"),'decisionHeading');assert.equal(await read("document.querySelector('.composer textarea').value"),'Keep this draft');assert.equal(await read("document.querySelector('.composer details').open"),false);assert(await read(bodyFits),JSON.stringify(await read("[...document.querySelectorAll('.room,.room-header,.room-body,.composer')].map(e=>({class:e.className,top:e.getBoundingClientRect().top,bottom:e.getBoundingClientRect().bottom,height:e.clientHeight}))")));
 }
 for(const theme of ['light','dark']){
  await go(`page=components&theme=${theme}`);
  const r=await read("(()=>{const r=document.querySelector('.primary').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()");await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',...r});await sleep(30);
  const colors=await read("(()=>{const s=getComputedStyle(document.querySelector('.primary'));return{s:s.color,b:s.backgroundColor}})()");
  const luminance=color=>{const rgb=color.match(/[\d.]+/g).slice(0,3).map(Number).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;};
  const l=[luminance(colors.s),luminance(colors.b)].sort((a,b)=>a-b);assert((l[1]+.05)/(l[0]+.05)>=4.5);await shoot(`components-primary-hover-${theme}`);await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:1,y:1});
  const before=await read("(()=>{const s=getComputedStyle(document.querySelector('.segment input:checked+span'));return s.backgroundColor+'|'+s.borderColor+'|'+s.fontWeight})()");
  await read("document.querySelector('.segment input:checked').focus()");await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
  assert.equal(await read("document.querySelector('.segment input:checked').value"),'1');
  assert(await read("(()=>{const checked=getComputedStyle(document.querySelector('.segment input:checked+span')),other=getComputedStyle(document.querySelector('.segment input:not(:checked)+span'));return checked.backgroundColor!==other.backgroundColor||checked.borderColor!==other.borderColor})()"));await shoot(`components-density-keyboard-${theme}`);
 }
 for(const lang of ['zh','en']){
  await go(`page=settings&width=phone&lang=${lang}`);
  await read("document.querySelector('.settings-nav').scrollLeft=1000;document.querySelector('[data-setting=\"7\"]').click()");
  assert(await read("(()=>{const n=document.querySelector('.settings-nav').getBoundingClientRect(),a=document.querySelector('[data-setting=\"7\"]').getBoundingClientRect();return a.left>=n.left&&a.right<=n.right})()"));assert.equal(await read("document.activeElement.dataset.setting"),'7');await shoot(`settings-phone-last-${lang}`);
 }
 // Replay entry-order and relayout regressions, not only fresh-page states.
 const changeControl=async(id,value)=>read(`(()=>{const e=document.getElementById(${JSON.stringify(id)});e.focus();e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
 const roomBounds="(()=>{const stage=document.getElementById('stage').getBoundingClientRect(),body=document.querySelector('.room-body'),composer=document.querySelector('.composer').getBoundingClientRect(),button=document.querySelector('.composer details[open] button')?.getBoundingClientRect();return body.clientHeight>=144&&composer.bottom<=stage.bottom&&(!button||button.bottom<=stage.bottom)})()";
 for(const lang of ['zh','en'])for(const theme of ['light','dark'])for(const order of ['input-first','chart-first']){
  await go(`page=room&width=phone&lang=${lang}&theme=${theme}`);
  await read("document.querySelector('.composer textarea').value='Retain across relayout'");
  if(order==='input-first'){await read("document.querySelector('.composer details').open=true");await sleep(20);await read("document.getElementById('toggleChart').click()");}
  else{await read("document.getElementById('toggleChart').click();document.querySelector('.composer details').open=true");await sleep(20);}
  assert(await read("document.querySelector('.composer details').open&&!document.getElementById('chart').hidden"));
  await changeControl('width','short');await wait(roomBounds);assert.equal(await read("document.querySelector('.composer textarea').value"),'Retain across relayout');assert.equal(await read('document.activeElement.id'),'width');
  await changeControl('width','phone');await changeControl('width','short');await wait(roomBounds);assert.equal(await read("document.querySelector('.composer textarea').value"),'Retain across relayout');await shoot(`room-relayout-${order}-${lang}-${theme}`);
 }
 for(const lang of ['zh','en'])for(const theme of ['light','dark']){
  await go(`page=settings&lang=${lang}&theme=${theme}`);await read("document.querySelector('[data-setting=\"7\"]').click()");await changeControl('width','phone');
  const selectedVisible="(()=>{const n=document.querySelector('.settings-nav').getBoundingClientRect(),a=document.querySelector('[aria-pressed=true][data-setting]').getBoundingClientRect();return a.left>=n.left&&a.right<=n.right})()";
  await wait(selectedVisible);assert.equal(await read('document.activeElement.id'),'width');await changeControl('language',lang==='zh'?'en':'zh');await wait(selectedVisible);assert.equal(await read('document.activeElement.id'),'language');await shoot(`settings-relayout-from-${lang}-${theme}`);
 }
 for(const lang of ['zh','en'])for(const theme of ['light','dark'])for(const width of ['phone','short']){
  await go(`page=preview&lang=${lang}&theme=${theme}&width=${width}`);await read("document.getElementById('previewOverview').click();document.getElementById('previewOverview').focus()");
  assert(await read("(()=>{const s=document.getElementById('stage').getBoundingClientRect();return [...document.querySelectorAll('.preview-page>.workspace>.panel-header button')].every(e=>{const r=e.getBoundingClientRect();return r.left>=s.left+2&&r.right<=s.right-2})})()"));
  await read("document.querySelector('.annotation-note textarea').value='Keep the annotation';document.querySelector('.annotation-note').open=false");await changeControl('language',lang==='zh'?'en':'zh');assert.equal(await read("document.querySelector('.annotation-note textarea').value"),'Keep the annotation');assert.equal(await read("document.querySelector('.annotation-note').open"),false);await shoot(`preview-relayout-${width}-from-${lang}-${theme}`);
 }
 for(const lang of ['zh','en'])for(const theme of ['light','dark']){
  await go(`page=settings&lang=${lang}&theme=${theme}`);
  await read("document.querySelector('[data-state-key=terminalFontSize]').value='16 px';document.querySelector('[data-state-key=completion]').click();document.querySelector('[data-state-key=activityAnimation]').click()");
  await changeControl('width','short');await changeControl('language',lang==='zh'?'en':'zh');await changeControl('theme',theme==='light'?'dark':'light');await read("document.querySelector('[data-page=workbench]').click();document.querySelector('[data-page=settings]').click()");
  assert.deepEqual(await read("({font:document.querySelector('[data-state-key=terminalFontSize]').value,completion:document.querySelector('[data-state-key=completion]').getAttribute('aria-checked'),activity:document.querySelector('[data-state-key=activityAnimation]').getAttribute('aria-checked')})"),{font:'16 px',completion:'false',activity:'true'});await shoot(`settings-control-state-from-${lang}-${theme}`);
  await go(`page=overleaf&lang=${lang}&theme=${theme}`);await read("document.querySelector('[data-state-key=autoCompile]').click()");await changeControl('width','phone');await changeControl('language',lang==='zh'?'en':'zh');await changeControl('theme',theme==='light'?'dark':'light');await read("document.querySelector('[data-page=workbench]').click();document.querySelector('[data-page=overleaf]').click()");assert.equal(await read("document.querySelector('[data-state-key=autoCompile]').getAttribute('aria-checked')"),'true');await shoot(`overleaf-control-state-from-${lang}-${theme}`);
 }
 await go('page=settings');const y=await read("document.querySelector('.settings-nav').getBoundingClientRect().y");await read("document.querySelector('[data-setting=\"3\"]').click()");assert.equal(await read("document.querySelector('.settings-nav').getBoundingClientRect().y"),y);await read("document.querySelector('[data-setting=\"6\"]').click()");assert.equal(await read("document.querySelector('.settings-nav').getBoundingClientRect().y"),y);await shoot('settings-shortcuts-stable');
 assert.deepEqual(errors,[]);await writeFile(join(out,'manifest.json'),JSON.stringify({kind:'design-specimen-not-application',screenshots:manifest,checks:['theme/language render','phone canvas width','short Room collapsed and expanded composer bounds','organization chart/composer mutual exclusion and draft retention','primary hover contrast >=4.5','native radio selection/keyboard and distinct selected appearance','phone selected final category remains visible','stable settings category position','Room entry-order/downsize/round-trip draft retention','settings width/language relayout with toolbar focus preserved','narrow English/Chinese preview toolbar and annotation draft retention','font size and switch state across width/language/theme/page changes'],errors},null,2));console.log(`PASS design specimen: ${manifest.length} screenshots; themes, phone, short Room and settings stability. ${out}`);
}finally{
 ws?.close();
 if(chrome.exitCode===null&&chrome.signalCode===null){const stopped=new Promise(r=>chrome.once('exit',r));chrome.kill();await Promise.race([stopped,sleep(1500)]);if(chrome.exitCode===null&&chrome.signalCode===null){chrome.kill('SIGKILL');await Promise.race([stopped,sleep(1000)]);}}
 server.close();await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:100});
}
