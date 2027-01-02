import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdtemp, mkdir, cp, rm } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const root = await mkdtemp(join(tmpdir(), 'happiest-space-workspaces-'));
const artifacts = resolve(process.env.HAPPIEST_TEST_ARTIFACTS || root);
await mkdir(artifacts, {recursive: true});
await cp('scripts/fixtures/space-workspaces.js', root+'/fixture.js');
if(process.argv.includes('--list-fit'))await writeFile(root+'/fixture.js','\n'+await readFile('scripts/fixtures/ui-overflow-overlay.js','utf8'),{flag:'a'});
await cp('public/happiest.svg', root+'/happiest.svg');
await cp('public/agents', root+'/agents', {recursive:true});
await cp('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', root+'/pdf.worker.min.mjs');
const liveWorkspace = process.argv.includes('--workspace-live');
const workspaceTest = liveWorkspace || process.argv.includes('--workspace');
if (workspaceTest) await writeFile(root+'/fixture.js','\n'+await readFile('scripts/fixtures/remote-workspace.js','utf8'),{flag:'a'});
await build({bundle:true, stdin:{contents:workspaceTest ? "import './src/bootstrap';window.deliverDocked=async payload=>(await import('./src/dia-design')).localPreviewDelivery(payload)" : `import './src/main';import{EditorView}from'@codemirror/view';import{openSearchPanel}from'@codemirror/search';import{undo,redo}from'@codemirror/commands';
  import{Terminal}from'@xterm/xterm';import{bindTerminalLinks}from'./src/terminal-links';
  import { VeryHappy } from './src/very-happy-client';
  import { FitAddon } from '@xterm/addon-fit';
  // On WebGL the xterm rows are painted on canvas, so textContent only holds CSS.
  const opened = new WeakMap(), openTerminal = Terminal.prototype.open;
  Terminal.prototype.open = function(...args) {
    openTerminal.apply(this,args);
    opened.set(this.element,this);
  };
  if(location.search.includes('dropProbe'))window.draftInput=(element,text)=>opened.get(element).input(text,true);
  window.visibleTerminalText = element => {
    const terminal = opened.get(element), buffer = terminal.buffer.active;
    return Array.from({length:terminal.rows},(_,i)=>buffer.getLine(buffer.viewportY+i)?.translateToString(true)).join('\\n');
  };
  const propose = FitAddon.prototype.proposeDimensions;
  window.fitChecks=0;
  FitAddon.prototype.proposeDimensions=function(){window.fitChecks++;return propose.call(this)};
  import { localPreviewDelivery } from './src/dia-design';
  window.deliverDocked = payload => localPreviewDelivery(payload);
  if (new URLSearchParams(location.search).has('vh')) {
    VeryHappy.prototype.connect = async () => [{id:'remote', name:'Remote Mac', active:true}];
    VeryHappy.prototype.rpc = async () => ({terminals:[], sessions:[]});
  }
  window.testLinks=async()=>{
    const host=document.createElement('div');host.style='position:fixed;top:0;left:400px;background:black;z-index:99';document.body.append(host);
    const term=new Terminal({cols:70,rows:5});term.open(host);
    const links=[],keys=[];const binding=bindTerminalLinks(term,v=>links.push(v),true,()=>true);term.onData(v=>keys.push(v));
    const e=String.fromCharCode(27),cr=String.fromCharCode(13,10);
    const st=e+String.fromCharCode(92);await new Promise(r=>term.write(e+'[?1000h'+e+'[?1006hhttps://example.test/a'+cr+e+']8;;https://example.test/osc'+st+'open documentation'+e+']8;;'+st+cr+'/tmp/paper.md'+cr+e+']8;;file:///tmp/example.ts'+st+'example'+e+']8;;'+st,r));
    const screen=host.querySelector('.xterm-screen'),rect=screen.getBoundingClientRect();
    const click=(col,row,metaKey=false)=>{for(const type of ['mousedown','mouseup'])screen.dispatchEvent(new MouseEvent(type,{bubbles:true,cancelable:true,clientX:rect.left+(col+.5)*rect.width/70,clientY:rect.top+(row+.5)*rect.height/5,metaKey,button:0,buttons:type==='mousedown'?1:0}));};
    click(10,0);click(3,1);click(4,2);click(4,2,true);click(1,3);click(1,3,true);const swallowed=keys.length===0;click(2,4);
    binding.dispose();term.dispose();host.remove();return{links,swallowed,ordinaryMouse:keys.length>0};
  };
  window.testEditor=(space)=>EditorView.findFromDOM(document.querySelector('[data-retained-space="'+space+'"] .overleaf-tex .cm-editor'));
  window.testFind=(space)=>openSearchPanel(window.testEditor(space));window.testUndo=(space)=>undo(window.testEditor(space));window.testRedo=(space)=>redo(window.testEditor(space));`,resolveDir:process.cwd(),loader:'tsx'},outfile:root+'/app.js',
  loader:{'.woff2':'file','.woff':'file','.ttf':'file','.svg':'dataurl','.png':'dataurl'},jsx:'automatic',format:'iife',
  define:{'import.meta.env.VITE_HAPPIEST_MOBILE_LAYOUT':'"phone"','process.env.NODE_ENV':'"production"'},
  plugins:[{name:'worker',setup(builder){builder.onResolve({filter:/\?url$/},()=>({path:'worker',namespace:'worker'}));
    builder.onLoad({filter:/.*/,namespace:'worker'},()=>({contents:"export default new URL('pdf.worker.min.mjs',location.href).href;"}));}}]});
await writeFile(root+'/index.html','<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><link rel="stylesheet" href="app.css"><div id="root"></div><script src="fixture.js"></script><script src="app.js"></script>');
const server=createServer(async(req,res)=>{try{
  const path=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
  if(!path.startsWith(root+'/'))throw Error('Invalid path');
  const type=path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':/\.m?js$/.test(path)?'text/javascript':path.endsWith('.svg')?'image/svg+xml':'application/octet-stream';
  res.setHeader('Content-Type',type);res.end(await readFile(path));
}catch{res.writeHead(404);res.end('Not found');}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const binary = process.env.HAPPIEST_TEST_BROWSER || join(homedir(),'Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell');
const profile=root+'/profile';
const chrome=spawn(binary,['--no-sandbox','--disable-gpu','--allow-file-access-from-files','--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'],{stdio:'ignore'});
let ws,completed=false;
const wait=async fn=>{for(let i=0;i<300;i++){try{const r=await fn();if(r)return r;}catch{}await sleep(40);}throw Error('Timeout: '+fn);};
try {
  const port=(await wait(()=>readFile(profile+'/DevToolsActivePort','utf8'))).split('\n')[0];
  const pages=await(await fetch('http://127.0.0.1:'+port+'/json')).json();
  ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
  await new Promise(r=>ws.addEventListener('open',r,{once:true}));
  let seq=0;const requests=new Map(),errors=[];
  ws.addEventListener('message',event=>{const m=JSON.parse(event.data);if(requests.has(m.id)){requests.get(m.id)(m);requests.delete(m.id);}
    if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);});
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;requests.set(id,m=>m.error?reject(Error(m.error.message)):resolve(m.result));ws.send(JSON.stringify({id,method,params}));});
  const read=async expression=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);return r.result.value;};
  const check=async(expr,label)=>{if(!await read(expr))throw Error(label);};
  const click=async(selector)=>{await read(`[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.getClientRects().length).click()`);await sleep(60);};
  const settings=async()=>{await click('.toolbar-more');await click('.tools-panel .settings-toggle');};
  const space=async(name)=>{
    if(await read("!!document.querySelector('.space-picker')")) await click('.space-picker');
    await read(`[...document.querySelectorAll('.space-switcher button')].find(e=>e.getClientRects().length&&e.textContent.trim()===${JSON.stringify(name)}).click()`);
    await sleep(100);
  };
  const open=async()=>{await click('.session-row[data-session-key]');await sleep(100);};
  const screenshot=async(name)=>{const r=await cdp('Page.captureScreenshot',{format:'png'});await writeFile(join(artifacts,name+'.png'),Buffer.from(r.data,'base64'));};
  await cdp('Runtime.enable');
  await cdp('Network.setUserAgentOverride',{platform:'MacIntel',userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36'});
  await cdp('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  const installSpaceScroll = () => read(`window.spaceScroll = (stage, dx = 0, selector = '.session-section', dy = 0) => {
    const bounds = document.querySelector(selector).getBoundingClientRect();
    spaceFixture.emit('trackpad-space-scroll', {stage, dx, dy, x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2});
  };`);
  const warmUrl = 'http://127.0.0.1:'+server.address().port+'/index.html?warm';
  if (liveWorkspace) {
    const {liveWorkspaceUI}=await import('./test-workspace-live.mjs');
    await liveWorkspaceUI({ws,cdp,read,wait,click,settings,open,warmUrl,screenshot,errors});
    if(errors.length)throw Error(errors.join());
  } else if (workspaceTest) {
    const {workspaceUI} = await import('./test-workspace-ui.mjs');
    await workspaceUI({cdp,read,wait,click,settings,open,warmUrl,screenshot,artifacts,errors});
    if(errors.length)throw Error(errors.join());
  } else if (process.argv.includes('--phone-settings')) {
    const {phoneSettings}=await import('./test-phone-settings.mjs');
    await phoneSettings({cdp,read,wait,check,warmUrl,screenshot});
  } else if (process.argv.includes('--world')) {
    const {worldUI}=await import('./test-world-ui.mjs');
    await worldUI({cdp,read,wait,click,check,warmUrl,screenshot});
    if(errors.length)throw Error(errors.join());
  } else if (process.argv.includes('--downloads')) {
    const {downloads}=await import('./test-file-download.mjs');
    await downloads({cdp,read,wait,click,warmUrl,screenshot});
    if(errors.length)throw Error(errors.join());
  } else if (process.argv.includes('--menu-bar')) {
    const {menuBar}=await import('./test-menu-bar.mjs');
    await menuBar({cdp,read,wait,click,warmUrl,screenshot,artifacts});
    if(errors.length)throw Error(errors.join());
  } else if (process.argv.includes('--overleaf-paper')) {
    const {testOverleafPaper}=await import('./test-overleaf-paper.mjs');
    await testOverleafPaper({cdp,read,wait,check,click,space,open,warmUrl,screenshot});
    if(errors.length)throw Error(errors.join());
  } else if (process.argv.includes('--adaptive-strips')) {
    const {adaptiveStrips}=await import('./test-adaptive-strips.mjs');
    await adaptiveStrips({cdp,read,wait,click,warmUrl,screenshot,artifacts});
    if(errors.length)throw Error(errors.join());
  } else if (process.argv.includes('--list-fit')) {
    const {listFit}=await import('./test-list-fit.mjs');
    await listFit({cdp,read,wait,click,open,warmUrl,screenshot,artifacts,settings});
    if(errors.length)throw Error(errors.join());
  } else if (process.argv.includes('--tied-density')) {
    const {tiedDensity}=await import('./test-tied-density.mjs');
    await tiedDensity({cdp,read,wait,click,warmUrl,screenshot,artifacts});
    if(errors.length)throw Error(errors.join());
  } else if (process.argv.includes('--weak-preview')) {
    const {weakPreview}=await import('./test-weak-preview.mjs');
    await weakPreview({cdp,read,wait,click,warmUrl,screenshot});
    if(errors.length)throw Error(errors.join());
  } else if (process.argv.includes('--project-canvas')) {
    const {projectCanvas}=await import('./test-project-canvas.mjs');
    await projectCanvas({cdp,read,wait,click,check,warmUrl,screenshot});
    if(errors.length)throw Error(errors.join());
  } else if (process.argv.includes('--overview-o1')) {
    const {overviewO1}=await import('./test-overview-o1.mjs');
    await overviewO1({cdp,read,wait,click,warmUrl,screenshot,artifacts});
    if(errors.length)throw Error(errors.join());
  } else if (process.argv.includes('--todos-drawer')) {
    const {todosDrawer}=await import('./test-todos-drawer.mjs');
    await todosDrawer({cdp,read,wait,click,warmUrl,screenshot,artifacts});
    if(errors.length)throw Error(errors.join());
  } else if (process.argv.includes('--tied-inset')) {
    const {tiedInset}=await import('./test-tied-inset.mjs');
    await tiedInset({cdp,read,wait,click,warmUrl,screenshot,artifacts});
    if(errors.length)throw Error(errors.join());
  } else if (process.argv.includes('--divider-probe')) {
    const {testDivider}=await import('./test-divider.mjs');
    await testDivider({cdp,read,wait,click,open,warmUrl,screenshot,artifacts});
    if(errors.length)throw Error(errors.join());
  } else {
  const approvalPage = async (extra='') => {
    await cdp('Page.navigate',{url:warmUrl+'&overview&approval'+extra});
    await wait(()=>read("!!document.querySelector('.tied-approval-entry')"));
    await click('.tied-approval-entry');
    await wait(()=>read("!!document.querySelector('.tied-inbox-row .primary')"));
  };
  await approvalPage('&relay');
  await check("document.querySelector('.tied-relay input')?.checked===false", "cross-machine copies need opt-in");
  await click('.tied-relay input');
  await screenshot('tied-relay');
  await read("spaceFixture.failRelay=true");
  await click('.tied-inbox-row .primary');
  await wait(()=>read("spaceFixture.calls.some(c=>c.args.operation==='bridge_release')"));
  await check("!spaceFixture.attempts && !spaceFixture.approval.receipt && !!document.querySelector('.tied-relay input')","relay failure leaves the request and CLI untouched");
  await read("spaceFixture.failRelay=false");
  await click('.tied-inbox-row .primary');
  await wait(()=>read("spaceFixture.finished"));
  await check("spaceFixture.attempts===2 && spaceFixture.staged.text.endsWith('/tmp/happiest-tied-test/1-demo.png') && spaceFixture.calls.filter(c=>c.args.operation==='bridge_relay').length===2","retry only the guarded paste after a successful relay");
  await approvalPage();
  await click('.tied-inbox-row .tied-message-actions button');
  await read("(()=>{const e=document.querySelector('.tied-message-draft');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'Review edits 中文');e.dispatchEvent(new Event('input',{bubbles:true}))})()");
  await click('.tied-inbox-row .primary');
  await wait(()=>read("spaceFixture.finished || spaceFixture.calls.some(c=>c.args.operation==='release')"));
  await check("spaceFixture.finished && spaceFixture.staged?.sessionId===spaceFixture.ids[3] && spaceFixture.staged.text.endsWith('Review edits 中文')","manual approval recovers when the composer initially refuses paste");
  await wait(()=>read("!document.querySelector('.tied-inbox-row') && Object.values(spaceFixture.attachments).some(a=>a.sessionId===spaceFixture.ids[3])"));
  await check("spaceFixture.attempts===2 && spaceFixture.calls.filter(c=>c.args.operation==='ack').length===1 && spaceFixture.calls.findIndex(c=>c.cmd==='terminal_auto_tied')<spaceFixture.calls.findIndex(c=>c.cmd==='attach' && c.args.sessionId===spaceFixture.ids[3])","one approval, guarded fill before opening the other Space");
  await screenshot('tied-manual-filled');
  await approvalPage();
  await read("spaceFixture.uncertain=true");
  await click('.tied-inbox-row .primary');
  await wait(()=>read("document.querySelector('dialog[open]')?.textContent.includes('Could not verify delivery')"));
  await check("spaceFixture.attempts===1 && !spaceFixture.finished && !!spaceFixture.approval.receipt && !spaceFixture.calls.some(c=>c.args.operation==='release')","lost receipt stays available for manual reconciliation without replay");
  await approvalPage();
  await read("spaceFixture.blocked=true");
  await click('.tied-inbox-row .primary');
  await wait(()=>read("spaceFixture.calls.some(c=>c.args.operation==='release')"));
  await check("!spaceFixture.staged && !spaceFixture.finished && !spaceFixture.approval.receipt && spaceFixture.attempts<=5 && !!document.querySelector('.tied-inbox-row .primary')","persistent refusal releases the request without duplicate writes");
  if(errors.length)throw Error(errors.join('\n'));
  console.log('PASS: manual Tied approval, transient refusal, blocked input and ambiguous delivery.');
  // Council setup through the workbench wiring and persisted workspace, without sending an invitation.
  await cdp('Page.navigate',{url:warmUrl+'&overview&room&relay&language=zh&theme=light'});
  await wait(()=>read("!!document.querySelector('.overview-button') && !!document.querySelector('.session-row[data-session-key]')"));
  await click('.overview-button');
  await click('.ov-index [data-view=rooms]');
  await wait(()=>read("!!document.querySelector('.rooms-guide button')"));
  await click('.rooms-guide button');
  await click('.cm-setup .select-trigger');
  await read("[...document.querySelectorAll('.cm-setup li')].find(e=>e.textContent.includes('Origin')).click()");
  await click('dialog:has(.cm-setup) .dialog-actions .primary');
  await wait(()=>read("JSON.parse(localStorage.getItem('happiest.spaces')).ties.find(t=>t.id==='tied-0')?.council?.scope?.mode==='all'"));
  await click('.rooms-mode button:first-child');
  await wait(()=>read("!!document.querySelector('.rooms-host-start')"));
  // The lead meeting is the coordinator's own room: the button opens its panel, marked as the lead meeting, and
  // starting a round is the room's own form. Nothing is sent until the user starts it.
  await click('.rooms-host-start');
  await wait(()=>read("[...document.querySelectorAll('.room-panel .room-meeting-badge')].some(e=>e.getClientRects().length)"));
  await wait(()=>read("[...document.querySelectorAll('.room-open[data-meeting]')].some(e=>e.getClientRects().length)"));
  // T-13: the meeting opens beside the overview; Rooms stays on screen and no space or terminal is switched to.
  await check("[...document.querySelectorAll('.overview-workspace .rooms')].some(e=>e.getClientRects().length) && document.querySelector('.ov-index [data-view=rooms]')?.getAttribute('aria-pressed')==='true'","the lead meeting opens in place beside Rooms");
  await check("!spaceFixture.calls.some(c=>c.args.operation==='council_ui' && ['start','invite'].includes(c.args.payload?.op)) && !spaceFixture.calls.some(c=>c.args.operation==='room_open')","opening the meeting sends no invitation and opens no round by itself");
  await screenshot('room-council-workbench');
  if(errors.length)throw Error(errors.join('\n'));
  console.log('PASS: workbench coordinator persisted; the meeting entry opens the coordinator room with the meeting form and sends nothing.');
  // Tied Room: the Overview tab and inline decision cards, the Mac scheduler's guarded wakes and the phone feed.
  await cdp('Page.navigate',{url:warmUrl+'&overview&room&decisionPreview'});
  await wait(()=>read("spaceFixture.calls.some(c=>c.cmd==='tied_room_claim')"));
  await read("spaceFixture.roomOutcome='busy'");
  await wait(()=>read("spaceFixture.calls.some(c=>c.args.operation==='room_wake_release'&&c.args.payload.reason==='busy')"));
  await check("spaceFixture.roomWakes[0].sessionId===spaceFixture.ids[3] && spaceFixture.roomWakes[0].text.startsWith('[Tied Room · 唤醒]') && !('force' in spaceFixture.roomWakes[0]) && !spaceFixture.calls.some(c=>c.args.operation==='room_wake_finish')","a busy terminal releases the wake and keeps its events");
  await read("spaceFixture.roomOutcome='submitted'");
  await wait(()=>read("spaceFixture.calls.some(c=>c.args.operation==='room_wake_finish'&&c.args.payload.outcome==='submitted')"), );
  await check("spaceFixture.roomWakes.length===2 && spaceFixture.publishedAsks?.[0]?.id==='A-1' && spaceFixture.publishedAsks[0].project==='论文修订'","the retry after backoff submits once and the phone feed carries the pending card");
  await click('.overview-button');
  await click('.pc-inbox');
  await wait(()=>read("!!document.querySelector('.ov-attention .room-card')"));
  await screenshot('room-attention');
  await check("!spaceFixture.calls.some(c=>c.cmd==='room_artifact_preview')","no reference fetch on overview mount");
  await click('.ov-attention .room-card .room-ref-open');
  await wait(()=>read("document.querySelector('.room-artifact-preview .pdf-preview canvas:not([hidden])')?.width>0"));
  await check("spaceFixture.calls.some(({cmd,args:{request:p,relay}})=>cmd==='room_artifact_preview'&&!relay&&p.group==='tied-1'&&p.roomId==='room-1'&&p.task.id==='T-2'&&p.task.ask==='A-1'&&p.anchor===spaceFixture.ids[2]&&p.machineId==='local')","Needs me previews through the Room machine, bound to the correct card");
  await check("!document.querySelector('.room-artifact-preview button[title=\"Download\"],.room-artifact-preview button[title=\"Open externally\"]')","decision previews stay in Happiest");
  await screenshot('room-attention-reference');
  await click('.room-artifact-preview [data-file-preview-close]');
  await wait(()=>read("!document.querySelector('.room-artifact-preview')"));
  await check("!spaceFixture.calls.some(c=>c.args.operation==='room_answer')","viewing evidence never submits a decision");
  const queued = await read("spaceFixture.calls.filter(c=>c.args.operation==='room_queue').length");
  await read("spaceFixture.answeredAt=performance.now();document.querySelector('.ov-attention .room-card .room-primary').click()");
  await wait(()=>read("spaceFixture.calls.some(c=>c.args.operation==='room_answer')"));
  // The answer wakes its creator right away instead of on the next six-second poll.
  await wait(()=>read("spaceFixture.calls.filter(c=>c.args.operation==='room_queue').length>"+queued));
  await check("performance.now()-spaceFixture.answeredAt<1500","an answer runs the scheduler at once");
  await check("JSON.stringify(spaceFixture.calls.find(c=>c.args.operation==='room_answer').args.payload)===JSON.stringify({roomId:'room-1',ask:'A-1',action:'answer',note:'',choice:1,text:''})","the recommended choice is answered from Needs me");
  await wait(()=>read("!document.querySelector('.ov-attention .room-card')"));
  // Room lives beside the terminal: Needs me opens it with the lead's session; a node switches the terminal.
  await read("spaceFixture.overviewData['tied-1'].room.asks.push({...spaceFixture.overviewData['tied-1'].room.asks[0],id:'A-2',state:'pending',title:'是否补做消融实验？'})");
  await click('.ov-refresh');
  await wait(()=>read("[...document.querySelectorAll('.ov-attention .co-row + button, .ov-attention button')].some(b=>b.textContent.includes('是否补做消融实验'))"));
  await read("[...document.querySelectorAll('.ov-attention button')].find(b=>b.textContent.includes('是否补做消融实验')).click()");
  await wait(()=>read("document.querySelectorAll('.room-panel .room-node').length===3"));
  await check("document.querySelector('.app').classList.contains('with-inspector') && document.querySelector('.room-panel .room-node[aria-current=true]')?.textContent.includes('主笔')","the lead's terminal opens next to the room");
  await screenshot('room-panel');
  await read("[...document.querySelectorAll('.room-panel .room-node')].find(b=>b.textContent.includes('审校')).click()");
  await wait(()=>read("document.querySelector('.room-panel .room-node[aria-current=true]')?.textContent.includes('审校')"));
  await check("Object.values(spaceFixture.attachments).some(a=>a.sessionId===spaceFixture.ids[3]) && !!document.querySelector('.room-panel:not([hidden])')","a node opens that member's session and the room stays open");
  await click('.tied-session-block[data-active-tie] .room-button');
  await wait(()=>read("!document.querySelector('.room-panel:not([hidden])')"));
  await click('.terminal-actions .room-header-button');
  await wait(()=>read("!!document.querySelector('.room-panel:not([hidden])')"));
  await read("[...document.querySelectorAll('.session-row[data-session-key]')].find(b=>!b.dataset.sessionKey.includes(spaceFixture.ids[2])&&!b.dataset.sessionKey.includes(spaceFixture.ids[3])&&b.getClientRects().length).click()");
  await wait(()=>read("!document.querySelector('.room-panel:not([hidden])')"));
  await check("!document.querySelector('.app').classList.contains('with-inspector')","the room hides for sessions outside the group");
  if(errors.length)throw Error(errors.join('\n'));
  console.log('PASS: Tied Room panel beside the terminal, inline decision, prompt wake, guarded wake with backoff and phone feed.');
  // Room entries (T-4 IX-01): every expanded Tied group has a labelled Room capsule, faded until a room opens; the terminal
  // header reads "Room · N" and shrinks to the door icon in a narrow terminal; a member's menu opens the group's room;
  // Rooms and the org chart are one click away in the sidebar's More menu and in the command bar.
  for (const [language, theme] of [['zh','dark'],['en','light']]) {
    const zh = language === 'zh';
    await cdp('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    await cdp('Page.navigate',{url:warmUrl+'&overview&room&language='+language+'&theme='+theme});
    await wait(()=>read("!!document.querySelector('.session-row[data-session-key]')"));
    const pills = "[...document.querySelectorAll('.tied-session-block:not([data-folded])')].filter(b=>b.getClientRects().length).map(b=>{const p=b.querySelector('.tied-group-footer .room-pill');return p&&{text:p.textContent,state:p.dataset.state,pending:!!p.dataset.pending,label:p.getAttribute('aria-label'),width:p.getBoundingClientRect().width}})";
    const idle = await read(pills);
    if(!idle.length || idle.some(p=>!p || p.text!=='Room' || p.state!=='none' || p.width<36 || !p.label.includes(zh?'未开启':'not open'))) throw Error('every expanded group shows a faded Room capsule: '+JSON.stringify(idle));
    await space(zh?'研究':'研究');
    await wait(()=>read("[...document.querySelectorAll('.tied-group-footer .room-pill')].some(p=>p.getClientRects().length&&p.dataset.state==='open')"));
    const live = (await read(pills)).find(p=>p?.state==='open');
    if(!live.pending || live.text!=='Room1' || !live.label.includes(zh?'1 项待决定':'1 to decide')) throw Error('an open room with a card reads Room · 1: '+JSON.stringify(live));
    await check("getComputedStyle(document.querySelector('.tied-group-footer .room-pill[data-state=open] .room-button-count'),'::before').content.includes('·')","the count reads Room · 1");
    await read("[...document.querySelectorAll('.session-row[data-session-key]')].find(b=>b.dataset.sessionKey.includes(spaceFixture.ids[2])&&b.getClientRects().length).click()");
    await wait(()=>read("!!document.querySelector('.terminal-actions .room-header-button')"));
    await check("(()=>{const p=document.querySelector('.terminal-actions .room-header-button');return p.textContent==='Room1'&&p.getBoundingClientRect().width>50&&getComputedStyle(p.querySelector('.room-pill-text')).display!=='none'&&getComputedStyle(p.querySelector('svg')).display==='none'})()","the terminal header shows a labelled Room capsule");
    // T-6: Todos moved into the sidebar drawer; nothing floats over the terminal header any more.
    await check("!document.querySelector('.todos-island')&&!!document.querySelector('.sidebar .sidebar-todos-toggle')?.getClientRects().length",'Todos sits in the sidebar drawer, not over the header');
    // S-01: beside Monitor and the Room capsule the active group's name keeps a readable width; Monitor is an icon.
    const nameRoom = await read("(()=>{const b=document.querySelector('.tied-session-block[data-active-tie]');const m=b.querySelector('.tied-group-meta');return {tags:b.querySelector('.tied-group-tags')?.getBoundingClientRect().width??-1,machine:m.querySelector('.tied-group-machine').getBoundingClientRect().width,monitor:!m.querySelector('.tied-monitor-time')?'none':!!m.querySelector('.tied-monitor-time svg')&&!m.querySelector('.tied-monitor-time').textContent.trim()}})()");
    if (!(nameRoom.machine >= 18 && (nameRoom.tags < 0 || nameRoom.tags >= 40) && nameRoom.monitor)) throw Error('S-01 group name squeezed: '+JSON.stringify(nameRoom));
    await screenshot(`room-entry-${language}-${theme}`);
    // The member's menu doubles as the group's menu: its first item opens the room panel.
    await read("(()=>{const row=[...document.querySelectorAll('.session-row[data-session-key]')].find(b=>b.dataset.sessionKey.includes(spaceFixture.ids[3])&&b.getClientRects().length);row.parentElement.querySelector('.session-more').click()})()");
    await wait(()=>read("!!document.querySelector('.session-action-menu:popover-open')"));
    await check(`document.querySelector('.session-action-menu:popover-open button').textContent.trim()===${JSON.stringify(zh?'打开 Room 面板':'Open room panel')}`,"Open room panel heads the group menu");
    await screenshot(`room-entry-menu-${language}-${theme}`);
    await read("document.querySelector('.session-action-menu:popover-open button').click()");
    await wait(()=>read("!!document.querySelector('.room-panel:not([hidden]) .room-brief')"));
    await check("document.querySelector('.terminal-actions .room-header-button').getAttribute('aria-pressed')==='true'","the header capsule shows the open panel");
    // With the room beside it the terminal gets narrow: the capsule becomes the door icon with a badge.
    await cdp('Emulation.setDeviceMetricsOverride',{width:960,height:900,deviceScaleFactor:1,mobile:false});
    await wait(()=>read("(()=>{const w=[...document.querySelectorAll('.workspace')].find(e=>e.getClientRects().length).getBoundingClientRect().width;return w>0&&w<480})()"));
    await check("(()=>{const p=document.querySelector('.terminal-actions .room-header-button');return getComputedStyle(p.querySelector('.room-pill-text')).display==='none'&&getComputedStyle(p.querySelector('svg')).display!=='none'&&getComputedStyle(p.querySelector('.room-button-count')).position==='absolute'&&p.getBoundingClientRect().width<=30})()","a narrow terminal keeps the icon and the count");
    await screenshot(`room-entry-narrow-${language}-${theme}`);
    await cdp('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
    // Command bar: Rooms and the org chart plus each group's room.
    if(!await read("[...document.querySelectorAll('.command-entry')].some(e=>e.getClientRects().length)")) await click('.toolbar-more');
    await click('.command-entry');
    await wait(()=>read("!!document.querySelector('.desktop-palette[open]')"));
    await check(`[...document.querySelectorAll('.desktop-palette [role=option]')].some(o=>o.textContent.includes(${JSON.stringify(zh?'Rooms 与组织架构':'Rooms and org chart')}))&&[...document.querySelectorAll('.desktop-palette [role=option]')].some(o=>o.textContent.includes(${JSON.stringify(zh?'打开 Room 面板 · 论文修订':'Open room panel · 论文修订')}))`,"the command bar offers Rooms and each group's room");
    await read(`[...document.querySelectorAll('.desktop-palette [role=option]')].find(o=>o.textContent.includes(${JSON.stringify(zh?'Rooms 与组织架构':'Rooms and org chart')})).click()`);
    await wait(()=>read("!!document.querySelector('.overview-workspace .rooms[data-mode=org]')"));
    // Sidebar More menu, from a workspace Space.
    await space(zh?'开发':'开发');
    await wait(()=>read("!document.querySelector('.overview-workspace')"));
    await click('.toolbar-more');
    await read(`[...document.querySelectorAll('.tools-panel .toolbar-item')].find(b=>b.textContent.includes(${JSON.stringify(zh?'Rooms 与组织架构':'Rooms and org chart')})).click()`);
    await wait(()=>read("!!document.querySelector('.overview-workspace .rooms[data-mode=org]') && document.querySelector('.ov-index [data-view=rooms]')?.getAttribute('aria-pressed')==='true'"));
    await screenshot(`room-entry-rooms-${language}-${theme}`);
    if(errors.length)throw Error(errors.join('\n'));
  }
  // Phone: the same capsule in the shared sidebar, with a touch-sized target; it opens the room sheet with the avatar strip.
  await cdp('Network.setUserAgentOverride',{platform:'Linux armv8l',userAgent:'Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile Safari/537.36'});
  await cdp('Emulation.setDeviceMetricsOverride',{width:400,height:820,deviceScaleFactor:1,mobile:true});
  for (const [language, theme] of [['zh','dark'],['en','light']]) {
    await cdp('Page.navigate',{url:warmUrl+'&overview&room&layout=phone&studio&language='+language+'&theme='+theme});
    await wait(()=>read("!!document.querySelector('.session-row[data-session-key]')"));
    await space('研究');
    await wait(()=>read("[...document.querySelectorAll('.tied-group-footer .room-pill')].some(p=>p.getClientRects().length&&p.dataset.state==='open')"));
    const phonePill = await read("(()=>{const p=[...document.querySelectorAll('.tied-group-footer .room-pill')].find(p=>p.dataset.state==='open');const r=p.getBoundingClientRect();return {text:p.textContent,height:r.height,right:r.right,width:innerWidth}})()");
    if(phonePill.text!=='Room1'||phonePill.height<28||phonePill.right>phonePill.width) throw Error('the phone sidebar shows a touch-sized Room capsule: '+JSON.stringify(phonePill));
    await screenshot(`room-entry-phone-${language}-${theme}`);
    await read("[...document.querySelectorAll('.tied-group-footer .room-pill')].find(p=>p.dataset.state==='open').click()");
    await wait(()=>read("!!document.querySelector('dialog[open] .room-sheet .room-brief') && document.querySelectorAll('dialog[open] .room-sheet .room-strip-node').length===2"));
    await check("document.querySelector('dialog[open] .room-sheet .room-decisions > [data-menu-card] > .room-card').getBoundingClientRect().top<innerHeight","the first decision card is on the first screen");
    await screenshot(`room-entry-phone-sheet-${language}-${theme}`);
    // T-13 on the phone: Rooms' docked "lead meeting" button opens the coordinator's room sheet over the overview.
    await cdp('Page.navigate',{url:warmUrl+'&overview&room&coordinator&layout=phone&studio&language='+language+'&theme='+theme});
    await wait(()=>read("!!document.querySelector('.session-row[data-session-key]')"));
    if(!await read("[...document.querySelectorAll('.ov-body')].some(e=>e.getClientRects().length)")) await click('.overview-button');
    await wait(()=>read("[...document.querySelectorAll('.ov-tabs [data-view=rooms], .ov-index [data-view=rooms]')].some(e=>e.getClientRects().length)"));
    await click('.ov-tabs [data-view=rooms], .ov-index [data-view=rooms]');
    await wait(()=>read("[...document.querySelectorAll('.rooms-dock .rooms-launch')].some(e=>e.getClientRects().length&&!e.disabled)"));
    await click('.rooms-dock .rooms-launch');
    await wait(()=>read("!!document.querySelector('dialog[open] .room-sheet .room-meeting-badge')"));
    await check("[...document.querySelectorAll('.rooms')].some(e=>e.getClientRects().length) && [...document.querySelectorAll('[data-view=rooms][aria-pressed=true]')].some(e=>e.getClientRects().length)","phone: the lead meeting opens over Rooms without leaving the overview");
    await screenshot(`meeting-in-place-phone-${language}-${theme}`);
    if(errors.length)throw Error(errors.join('\n'));
  }
  await cdp('Network.setUserAgentOverride',{platform:'MacIntel',userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36'});
  await cdp('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  console.log('PASS: Room capsules in the sidebar and terminal header, the group menu, the narrow header, the Rooms entries and the phone sidebar.');
  await cdp('Page.navigate',{url:warmUrl+'&overview&approval&autoReview'});
  await wait(()=>read("!!document.querySelector('.tied-approval-entry')"));
  await click('.overview-button');
  await click('.pc-inbox');
  await read("[...document.querySelectorAll('.ov-attention .co button')].find(b=>b.textContent==='Review').click()");
  await wait(()=>read("!!document.querySelector('textarea[aria-label=\"Review message\"]')"));
  await sleep(1750);
  await check("!spaceFixture.attempts && !spaceFixture.approval.receipt","automatic delivery skips an open manual review");
  await read("[...document.querySelectorAll('.ov-attention .co button')].find(b=>b.textContent==='Approve and fill terminal').click()");
  await wait(()=>read("spaceFixture.finished && !document.querySelector('.overview-workspace:not([inert])') && Object.values(spaceFixture.attachments).some(a=>a.sessionId===spaceFixture.ids[3])"));
  await check("spaceFixture.attempts===2 && spaceFixture.calls.filter(c=>c.args.operation==='finish').length===1","overview approval fills once and reveals the recipient");
  console.log('PASS: manual overview review takes precedence over automatic delivery.');
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/index.html?overview&dashboard&resources&meters&language=zh&theme=light'});
  await wait(()=>read("!!document.querySelector('.session-row[data-session-key]')"));
  await click('.overview-button');
  await click('.mm-toolbar button'); // Project library and metrics
  await wait(()=>read("document.querySelectorAll('.pc-project').length===4"));
  const coClick = async label => {
    await read(`[...document.querySelectorAll('.co button')].find(b=>b.textContent.trim().startsWith(${JSON.stringify(label)})).click()`);
    await sleep(100);
  };
  await click('.pc-inbox');
  await coClick("归档");
  await check("!!document.querySelector('.ov-attention details') && !document.querySelector('.ov-alert')","archive without approving");
  await click('.ov-attention summary');
  await coClick("恢复");
  await check("!!document.querySelector('.ov-alert')","restore decision");
  // T-2: the Workflows board, Deliveries and Acceptance views are gone; a group's workflow opens from its project card.
  await click('.ov-index [data-view=all]');
  await check("JSON.stringify([...document.querySelectorAll('.ov-index [data-view]')].map(b=>b.dataset.view))===JSON.stringify(['all','rooms'])","only Projects and Rooms stay in the primary navigation");
  await check("!document.querySelector('[data-view=board],[data-view=outbox],[data-view=accept],.co-tile,.co-board,.co-link')&&!/协作看板|指令投递|设计验收/.test(document.body.textContent)","no Workflows board, Deliveries or Acceptance entry remains");
  await click('[data-project="group:tied-0"] .pc-open');
  await click('.pc-node[data-kind=workflow] footer button');
  await wait(()=>read("!!document.querySelector('.pc-drawer[data-panel=board] .co h3')"));
  await coClick("让 Monitor 制定");
  await check("!document.querySelector('.co-step') && document.querySelector('.co').textContent.includes('载入草稿')","draft not automatically applied");
  await coClick("载入草稿");
  await check("document.querySelectorAll('.co textarea').length===2","editable steps");
  await screenshot('workflow-editor');
  await coClick("保存并从头开始");
  await coClick("完成此步");
  await check("document.querySelector('.co-step[data-current=true]').textContent.includes('人工验收') && [...document.querySelectorAll('.co button')].some(b=>b.disabled && b.textContent==='验收通过')","verification requires evidence");
  await screenshot('workflow-gate');
  await coClick("Autopilot");
  await check("document.querySelector('.co-code') && [...document.querySelectorAll('.co button')].some(b=>b.disabled && b.textContent==='立即检查')","unreviewed checks cannot run");
  await click('.co input[type=checkbox]');
  await coClick("授权并保存");
  await coClick("立即检查");
  await check("document.querySelector('.co').textContent.includes('Checked fixture group')","reviewed script result");
  await screenshot('autopilot');
  // Back from a workflow returns to the overview.
  await read(`[...document.querySelectorAll('.co h3 button')].find(b=>b.textContent.includes('工作概览')).click()`);
  await wait(()=>read("document.querySelector('.ov-index [data-view=all]').getAttribute('aria-pressed')==='true'&&!document.querySelector('.co-stack')"));
  if(errors.length)throw Error(errors.join('\n'));
  console.log('PASS: decision archiving, editable Monitor draft, verification, script consent and the removed overview views.');
  // Cross-space overview and explicit plan delivery.
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/index.html?overview&dashboard&resources&meters&language=zh&theme=light'});
  await wait(()=>read("!!document.querySelector('.session-row[data-session-key]')"));
  await click('.overview-button');
  await click('.mm-toolbar button'); // Project library and metrics
  await click('.ov-open-resources');
  await wait(()=>read("document.querySelector('.or-agent[data-agent=codex] .or-row')?.textContent.includes('12%') && document.querySelectorAll('.or-machine').length===3"));
  await check("[...document.querySelectorAll('.or-agent[data-agent=codex] .or-value')].map(v=>v.textContent).join('|')==='12%|40%|75%' && !!document.querySelector('.or-value[data-low=true]')","lowest known value per quota window across connected machines");
  await check("document.querySelectorAll('.or-machine[data-state=online]').length===2 && document.querySelector('.or-machine').textContent.includes('1 待确认4 运行') && !spaceFixture.calls.some(c=>c.cmd==='machine_agent_usage' && c.args.machineId.includes('lab.example.test'))","online and offline machines, waiting is separate from running, no offline quota reads");
  await screenshot('resources');
  await click('.or-agent[data-agent=codex] .or-row');
  await check("document.querySelectorAll('.or-readings button').length===2 && document.querySelector('.or-readings').textContent.includes('重置') && document.querySelector('.or-readings').textContent.includes('7500')","machine-specific limits, credits and reset times");
  await screenshot('limits');
  await click('.or-agent[data-agent=codex] .or-row');
  await click('.or-machine');
  await wait(()=>read("document.querySelector('dialog[open]')?.textContent.includes('机器详情')"));
  await read("document.querySelector('dialog[open]').dispatchEvent(new Event('cancel',{cancelable:true}))");
  await wait(()=>read("!document.querySelector('dialog[open]')"));
  await click('.pc-drawer .pc-close');
  await click('[data-project="group:tied-0"] .pc-open');
  await click('.pc-node[data-kind=todo] .pc-caption');
  await click('.pc-inspector .ov-ignore');
  await check("document.querySelector('[data-metric=open] strong').textContent==='3' && !document.querySelector('.pc-inspector .ov-ignore') && !spaceFixture.plan","ignore removes only the chosen project task");
  await click('.ov-undo button');
  await check("document.querySelector('[data-metric=open] strong').textContent==='4' && !!document.querySelector('.pc-inspector .ov-ignore')","immediate undo restores project task");
  await click('.pc-back');
  await click('[data-metric=open]');
  await click('.ov-alert .ov-ignore');
  await click('.ov-refresh');
  await wait(()=>read("!document.querySelector('.ov-refresh').disabled"));
  await check("document.querySelectorAll('.ov-alert').length===3 && !document.querySelector('.ov-feed section>.ov-alert')?.textContent.includes('确认默认搜索范围') && JSON.parse(localStorage.getItem('happiest.overview.ignored.v1')).length===1","ignored task survives refresh and is stored locally");
  await screenshot('ignored');
  await click('.ov-return');
  await click('.overview-button');
  await click('.ov-ignored summary');
  await check("document.querySelector('.ov-ignored').textContent.includes('确认默认搜索范围') && document.querySelectorAll('.ov-alert').length===3","ignored list persists on return");
  await screenshot('recover');
  await click('.ov-ignored button');
  await check("document.querySelectorAll('.ov-alert').length===4 && !document.querySelector('.ov-ignored')","restore does not require another monitor update");
  console.log("PASS: Overview quotas, machine health, task dismissal, confirmation, persistence and restoration.");


  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/index.html?overview&dashboard&language=zh&theme=light'});
  await wait(()=>read("!!document.querySelector('.session-row[data-session-key]')"));
  await click('.overview-button');
  await click('.mm-toolbar button'); // Project library and metrics
  await wait(()=>read("document.querySelector('.ov-kpis [data-metric=finished] strong')?.textContent==='36'"));
  await check("!!document.querySelector('.overview-button .overview-icon') && !!document.querySelector('.ov-index [data-view=all] svg')","the overview strip and Projects navigation have icons");
  await check("document.querySelector('.ov-ring strong').textContent==='10h 37m' && [...document.querySelectorAll('.ov-bars [data-count]')].reduce((n,b)=>n+Number(b.dataset.count),0)===36","dashboard sums Agent time and rolling hourly completions");
  await screenshot('dashboard');
  await click('[data-metric=open]');
  await check("document.querySelectorAll('.ov-alert').length===4","dashboard opens the task queue");
  await click('.ov-index [data-view=all]');
  await click('.ov-legend button');
  await check("document.querySelector('.pc-title').textContent.includes('地图搜索') && !!document.querySelector('.pc-canvas')","project time opens a canvas");
  await click('.pc-back');
  await click('.ov-index [data-filter=paper]');
  await check("document.querySelector('.ov-kpis [data-metric=finished] strong').textContent==='36' && document.querySelectorAll('.pc-project').length===2","scope filters the library, global totals stay visible");
  const readsBefore=await read("spaceFixture.calls.filter(c=>c.cmd==='tied_exchange').length");
  await click('.ov-refresh');
  await wait(()=>read("spaceFixture.calls.filter(c=>c.cmd==='tied_exchange').length>="+(readsBefore+4)+" && !document.querySelector('.ov-refresh').disabled"));
  await check("!spaceFixture.calls.some(c=>c.cmd==='overview_brief')","refreshing data never starts a model by default");
  await click('.ov-index [data-filter=paper]');
  await click('.pc-brief');
  await click('.ov-brief-toggle');
  await click('.ov-generate');
  await wait(()=>read("!!document.querySelector('.ov-next')"));
  await check("spaceFixture.calls.find(c=>c.cmd==='overview_brief').args.provider==='codex' && spaceFixture.calls.find(c=>c.cmd==='overview_brief').args.projects.length===4","manual Sol brief");
  await click('.ov-brief-toggle');
  await click('.pc-drawer .pc-close');
  await click('.ov-immersive');
  await wait(()=>read("!!document.querySelector('.focus-mode .ov-body')"));
  await screenshot('focus');
  await click('.leave-focus');
  await click('.pc-brief');
  await click('.ov-next button');
  await check("document.querySelector('.ov-entry textarea').value.includes('先确认搜索范围') && !spaceFixture.plan","model suggestions are editable drafts only");
  await click('.pc-drawer .pc-close');
  await click('.ov-index [data-filter=paper]');
  await click('.pc-brief');
  await check("!document.querySelector('.ov-next')","scope change invalidates old report");
  await click('.ov-brief-toggle');
  await read("spaceFixture.failBrief=true;const selector=document.querySelector('.ov-ai-controls select');selector.value='claude';selector.dispatchEvent(new Event('change',{bubbles:true}))");
  await click('.ov-ai-controls input');
  await wait(()=>read("!!document.querySelector('.ov-brief [role=alert]')"));
  await check("spaceFixture.calls.filter(c=>c.cmd==='overview_brief').length===2 && spaceFixture.calls.findLast(c=>c.cmd==='overview_brief').args.projects.length===2 && spaceFixture.calls.findLast(c=>c.cmd==='overview_brief').args.provider==='claude' && !!document.querySelector('.ov-stats')","auto briefing scopes the input and preserves metrics on failure");
  console.log("PASS: Overview metrics, dedicated icon, refresh, focus mode, scoped manual and automatic model briefs.");


  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/index.html?overview&language=zh&theme=light'});
  await wait(()=>read("!!document.querySelector('.session-row[data-session-key]')"));
  await click('.overview-button');
  await click('.mm-toolbar button'); // Project library and metrics
  await wait(()=>read("document.querySelectorAll('.pc-project').length===4 && document.querySelector('[data-metric=finished] strong').textContent==='4'"));
  await check("!document.querySelector('.sidebar .session-row') && !localStorage.getItem('happiest.spaces').includes('@overview') && document.querySelector('[data-metric=attention] strong').textContent==='1' && !document.querySelector('.ov-alert,.ov-agenda')","overview replaces session navigation without changing synced spaces, drawers are lazy");
  await screenshot('overview');
  await click('.ov-index [data-filter=paper]');
  await check("document.querySelectorAll('.pc-project').length===2 && document.querySelector('[data-metric=attention] strong').textContent==='1'","scope filters projects without hiding approvals");
  await click('[data-metric=working]');
  await check("document.querySelectorAll('.ov-member').length===4","global running includes background members");
  await click('.pc-drawer .pc-close');
  await click('.ov-index [data-filter=paper]');
  await click('.ov-index [data-view=all]');
  await click('[data-project="group:tied-0"] .pc-open');
  await check("document.querySelectorAll('.pc-node[data-kind=agent]').length===2 && document.querySelectorAll('.pc-node .pc-tasks > div').length===1","canvas shows members and monitor tasks");
  await screenshot('project');
  await click('.pc-inbox');
  await click('.ov-attention .ov-plan');
  await check("document.querySelector('.ov-entry textarea').value.includes('全部城市') && !spaceFixture.plan","drafting a Todos action never sends it automatically");
  await screenshot('draft');
  await read("spaceFixture.failPlan=true");
  await click('.ov-entry button');
  await check("document.querySelector('.ov-writer [role=alert]')?.textContent.includes('busy') && !!document.querySelector('.ov-entry textarea').value","guarded writer failure retains the instruction");
  await read("spaceFixture.failPlan=false");
  await click('.ov-entry button');
  await wait(()=>read("document.querySelector('.ov-day').textContent.includes('更新后的计划')"));
  await check("spaceFixture.plan.action.sessionId===spaceFixture.ids[8] && spaceFixture.plan.action.instruction.includes('全部城市') && !document.querySelector('.ov-entry textarea').value","send explicitly to the configured writer and receive its plan");
  await click('.pc-drawer .pc-close');
  await click('.pc-node[data-kind=agent] footer button');
  await wait(()=>read("!!document.querySelector('[data-retained-space=default]:not([hidden]) .terminal-pane[data-link=live]')"));
  await check("!document.querySelector('.ov-body') && Object.keys(spaceFixture.attachments).length===1","jump to a member opens one terminal");
  await click('.overview-button');
  await click('.ov-return');
  await check("Object.keys(spaceFixture.attachments).length===1 && !!document.querySelector('[data-retained-space=default]:not([hidden]) .terminal-pane[data-link=live]')","return keeps the previous terminal warm");
  console.log("PASS: Overview, monitor details, scope filters, Todos delivery, failure recovery and terminal reuse.");


  await click('.overview-button');
  await click('.pc-back');
  await read("document.querySelector('.pc-list-head input').focus()");
  await cdp('Input.insertText',{text:'图表编号'});
  await wait(()=>read("document.querySelectorAll('.pc-project').length===1"));
  await check("document.querySelector('.pc-project').textContent.includes('论文修订')","search includes monitor progress");
  await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',windowsVirtualKeyCode:27});
  await click('.ov-open-agenda');
  await click('.ov-day header button:last-child');
  await check("!document.querySelector('.ov-task')","change agenda day without touching the project view");
  await click('.ov-day header .text-button');
  await read("const task=document.querySelector('.ov-timeline > div:nth-child(2) .ov-task'); if(task.ariaExpanded!=='true')task.click()");
  await wait(()=>read("!!document.querySelector('.ov-steps p button')"));
  await check("document.querySelector('.ov-steps p button').textContent.includes('地图搜索')","agenda reference resolves to its Tied group");
  await click('.ov-steps > button');
  await check("document.querySelector('.ov-entry textarea').value.includes('确认搜索交互')","reschedule captures the chosen task");
  await click('.pc-drawer .pc-close');
  await click('.ov-index [data-filter=paper]');
  await click('.pc-open');
  await click('.pc-node[data-kind=agent] footer button');
  await wait(()=>read("!!document.querySelector('[data-retained-space=paper]:not([hidden]) .terminal-pane[data-link=live]')"));
  await click('.overview-button');
  await click('.ov-open-agenda');
  await check("document.querySelector('.ov-entry textarea').value.includes('确认搜索交互')","returning from a different Space retains the draft");
  await cdp('Page.navigate',{url:warmUrl});
  await wait(()=>read("document.querySelectorAll('.session-row[data-session-key]').length===6"));
  await click('.overview-button');
  await click('.ov-open-agenda');
  await click('.ov-writer .compact');
  await wait(()=>read("!!document.querySelector('dialog[open] .todos-settings')"));
  console.log("PASS: Overview agenda, exact references, monitor search, cross-space routing and writer setup.");

  // PDF design and proposal delivery in a local Mac session.
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/index.html?pdfDesign&theme=light&language=zh'});
  await wait(()=>read("!!document.querySelector('.session-row[data-session-key]')"));
  await space('Paper');await open();
  await wait(()=>read("!!document.querySelector('.overleaf-pdf canvas')"));
  const markPdf=async(selector,ax,ay,bx,by)=>{
    const rect=await read("document.querySelector("+JSON.stringify(selector)+").getBoundingClientRect().toJSON()");
    for(const [type,x,y] of [['mousePressed',ax,ay],['mouseMoved',(ax+bx)/2,(ay+by)/2],['mouseMoved',bx,by],['mouseReleased',bx,by]]) {
      await cdp('Input.dispatchMouseEvent',{type,x:rect.left+x*rect.width,y:rect.top+y*rect.height,button:'left',buttons:type==='mouseReleased'?0:1,clickCount:1});
    }
    await sleep(100);
  };
  await click('.pdf-design-start');
  await wait(()=>read("!!document.querySelector('.pdf-design-text span')"));
  await markPdf('.pdf-design-text span',0.001,.5,.999,.5);
  await cdp('Input.insertText',{text:'标题里明确写出研究对象。'});
  await sleep(120);
  await screenshot('overleaf-content');
  await check("document.querySelector('.pdf-design-editor blockquote')?.textContent==='Understanding visual attention' && document.activeElement.matches('.pdf-design-editor textarea')","PDF selection captures the exact text and focuses the note");
  await click('.pdf-save');
  await click('.pdf-copy');
  await check("spaceFixture.clipboard.includes('Understanding visual attention')","copy Agent prompt without marking it sent");
  await click('.pdf-note-pin');
  await cdp('Input.insertText',{text:' 请精简。'});
  await space('Alpha');
  await check("!document.querySelector('.pdf-design-text')", "hidden papers release text layers");
  await space('Paper');
  await check("document.querySelector('.pdf-design-editor textarea')?.value.includes('请精简')","unsaved PDF note survives a Space switch");
  await click('.pdf-save');
  await click('.overleaf-pdf-steps button:last-child');
  await check("Math.abs(document.querySelector('.pdf-note-box').getBoundingClientRect().width-document.querySelector('.pdf-design-text span').getBoundingClientRect().width)<2","saved highlights follow zoom");
  await click('.pdf-design-bar [data-tool=area]');
  await markPdf('.pdf-design-area',.85,.46,.10,.27);
  await cdp('Input.insertText',{text:'缩小图和图注之间的间距。'});
  await click('.pdf-design-crop input');
  await screenshot('overleaf-layout');
  await check("document.querySelector('.pdf-design-editor blockquote')?.textContent.includes('Figure 1')","layout notes pick up a nearby caption");
  await cdp('Emulation.setDeviceMetricsOverride',{width:1024,height:730,deviceScaleFactor:1,mobile:false});
  await sleep(150);
  await screenshot("overleaf-narrow");
  await check("document.querySelector('.pdf-design-bar').scrollWidth<=document.querySelector('.pdf-design-bar').clientWidth","compact PDF tools fit");
  await cdp('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await sleep(150);
  await read("spaceFixture.rejectStage=true");
  await click('.pdf-design-editor .pdf-send');
  await wait(()=>read("!!document.querySelector('.pdf-design-list [role=alert]')"));
  await check("document.querySelectorAll('.paper-rows > button').length===2 && !document.querySelector('.pdf-design-bar .pdf-send').disabled","failed staging preserves the batch");
  await read("spaceFixture.rejectStage=false");
  await click('.pdf-design-bar .pdf-send');
  await wait(()=>read("!!spaceFixture.staged && !document.querySelector('.pdf-design-list')"));
  await check("spaceFixture.staged.sessionId===spaceFixture.ids[1] && spaceFixture.staged.text.includes('request.md') && spaceFixture.stagedContext.files['area-2.jpg'].base64.startsWith('/9j/') && ['propose','main.tex:3','Understanding visual attention','缩小图和图注','Figure 1','layout','area-2.jpg'].every(s=>spaceFixture.stagedContext.files['request.md'].text.includes(s)) && document.querySelector('.pdf-design-bar .pdf-send').disabled","send both notes to the bound Agent once");
  await click('.pdf-notes-toggle');
  await screenshot('overleaf-notes');
  await click('.paper-rows > button');
  await click('.pdf-delete');
  await check("document.querySelectorAll('.pdf-note-pin').length===1","delete just the selected PDF note");
  await click('.pdf-design-exit');
  await check("!document.querySelector('.pdf-design-text') && !!document.querySelector('.overleaf-pdf canvas')","normal PDF reading drops the selection layer");
  await click('.pdf-design-start');
  await wait(()=>read("!!document.querySelector('.pdf-design-text span')"));
  await markPdf('.pdf-design-text span',0.001,.5,.999,.5);
  await cdp('Input.insertText',{text:'试'.repeat(2500)});
  await click('.pdf-save');
  await click('.pdf-copy');
  await check("spaceFixture.clipboard.includes('request.md') && spaceFixture.stagedContext.files['request.md'].text.includes('试'.repeat(2500)) && !spaceFixture.stagedContext.files['area-1.jpg']", "long note avoids the terminal limit and excludes earlier batches");
  await click('.pdf-note-pin:last-child');
  await read("spaceFixture.noTree=true;spaceFixture.suggest('change-1','明确标题中的研究对象')");
  await wait(()=>read("!!document.querySelector('.overleaf-suggestion')"));
  await check("!document.querySelector('.overleaf-review-description') && !!document.querySelector('.pdf-design-editor')","new proposal does not interrupt a PDF draft");
  await click('.pdf-design-editor header .icon-button');
  await click('.pdf-design-exit');
  await wait(()=>read("!!document.querySelector('.overleaf-review-description')"));
  await check("document.querySelector('.overleaf-review-description')?.textContent==='明确标题中的研究对象'",'local Agent proposals reach approval even when the project tree is unavailable');
  await screenshot('overleaf-approval');
  await click('dialog[open] .dialog-header-actions button:last-child');
  await click('.overleaf-suggestion');
  await check("document.querySelector('.overleaf-diff')?.textContent.includes('image classification') && !document.querySelector('.overleaf-diff').textContent.includes('undefined')","manual review reopens the original proposal");
  await click('dialog[open] .dialog-header-actions button:last-child');
  await read("spaceFixture.pdfRevision='pdf-2'");
  await click('.overleaf-pdf-build-controls button:last-child');
  await wait(()=>read("document.querySelector('.overleaf-pdf canvas')?.dataset.revision==='pdf-2'"));
  await click('.pdf-design-start');
  await click('.pdf-notes-toggle');
  await check("!document.querySelector('.pdf-note-pin') && document.querySelectorAll('.paper-rows > button').length===2", "recompile keeps the history but never puts obsolete markers on a new PDF");
  await click('.pdf-copy');
  await check("!spaceFixture.stagedContext.files['request.md'].text.includes('main.tex:3') && spaceFixture.stagedContext.files['request.md'].text.includes('previous build')", "stale notes require fresh source lookup");
  await read("spaceFixture.bindings[spaceFixture.ids[1]].binding.writable=false;window.dispatchEvent(new Event('focus'))");
  await wait(()=>read("document.querySelector('.pdf-design-bar .pdf-send')?.disabled"));
  await check("!document.querySelector('.pdf-copy').disabled","read-only Overleaf only offers copy");

  await cdp('Page.navigate',{url:warmUrl+'&running'});
  await wait(()=>read("document.querySelectorAll('.session-status.running').length===6"));
  await wait(()=>read("getComputedStyle(document.querySelector('.space-dots [data-activity=running] i')).opacity==='1'"));
  const stripLine = "getComputedStyle(document.querySelector('.space-strip'),'::after').content!=='none'";
  await check(`(() => {
    const dot=document.querySelector('.space-dots [data-activity=running] i');
    const rows=document.querySelectorAll('.sidebar-scroll .session-item');
    const pitch=rows[1].getBoundingClientRect().top-rows[0].getBoundingClientRect().top;
    return dot.offsetHeight>=7 && pitch<=43 &&
      rows[0].querySelector('.session-meta').clientHeight>0 && !(${stripLine});
  })()`, 'running Space stands out, compact rows retain metadata and the top edge starts clear');
  await read("document.querySelector('.sidebar-scroll').style.maxHeight='150px';document.querySelector('.sidebar-scroll').scrollTop=18");
  await wait(()=>read(stripLine));
  await screenshot('sessions-scrolled');
  await read("document.querySelector('.sidebar-scroll').scrollTop=0");
  await wait(()=>read('!('+stripLine+')'));
  await read("document.querySelector('.sidebar-scroll').style.removeProperty('max-height')");
  await check("document.querySelector('.session-cloud-background') && !document.querySelector('.session-cloud-background canvas')", 'empty workspace defaults to a static background');
  await cdp('Emulation.setDeviceMetricsOverride',{width:680,height:900,deviceScaleFactor:1,mobile:false});
  await cdp('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await open();
  await wait(()=>read("!!document.querySelector('.terminal-pane[data-link=live]')"));
  await check(`document.querySelector('.sidebar').getAnimations({subtree:true}).every(a=>a.effect.getTiming().iterations!==Infinity)`,
    'six running sessions do not keep the compositor drawing indefinitely');
  await read("spaceFixture.emit('tauri://blur')");
  await read("spaceFixture.emit('tauri://focus')");
  const materialCalls = "spaceFixture.calls.filter(c=>c.cmd==='mac_sidebar_material').length";
  const beforeOutput = await read(materialCalls);
  await check("!document.documentElement.hasAttribute('data-vibrant') && !document.querySelector('.mem-hub,[data-view=knowledge]') && !spaceFixture.calls.some(c=>c.cmd==='hindsight')", "no blur or memory plugin");
  if (beforeOutput) throw Error("Unexpected native sidebar material");
  await read(`(() => {
    const output = Object.values(spaceFixture.attachments)[0].events;
    const saved = Uint8Array.fromBase64;
    const send = bytes => output.onmessage({kind:'data',data:btoa(String.fromCharCode(...bytes))});
    try {
      send([27,91,51,49,109,0xe4,0xb8]);
      Uint8Array.fromBase64 = undefined;
      send([0xad,0xe6,0x96,0x87,27,91,48,109,33]);
    } finally { Uint8Array.fromBase64 = saved; }
  })()`);
  await wait(()=>read("document.querySelector('.xterm-rows').textContent.includes('中文!')"));
  await check(materialCalls+"==="+beforeOutput,
    'terminal output does not resubmit native material bounds');
  const press = async (key, windowsVirtualKeyCode) => {
    for (const type of ['keyDown','keyUp']) await cdp('Input.dispatchKeyEvent',{
      type,code:key,key,windowsVirtualKeyCode,text:type==='keyDown'&&key==='Enter'?'\r':undefined
    });
  };
  const pointerClick = async selector => {
    const point = await read(`(() => {
      const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return {x:r.left+r.width/2,y:r.top+r.height/2};
    })()`);
    for (const type of ['mousePressed','mouseReleased']) await cdp('Input.dispatchMouseEvent', {type,...point,button:'left',clickCount:1});
  };
  await check(`(() => {
    const rect = selector => document.querySelector(selector)?.getBoundingClientRect();
    const strip = rect('.space-strip'), first = rect('.overview-button'), meter = rect('.space-strip .space-quota-button');
    return strip && first && meter && first.left < 22 && meter.right >= strip.right-16 && first.right < meter.left &&
      Math.abs(first.top + first.height/2 - meter.top - meter.height/2) <= 1 && first.top >= rect('.space-picker').bottom &&
      document.querySelectorAll('.space-quotas').length === 1 && !document.querySelector('.space-strip .agent-logo') &&
      !document.querySelector('.tools-panel .space-quotas') && document.querySelectorAll('.space-dots button').length === 3;
  })()`, 'one visible row below the title, dots on the left and logo-free limits on the right');
  await pointerClick('.space-dots button:nth-child(2)');
  await wait(()=>read("document.querySelector('#sessions-title').textContent==='Paper' && !document.querySelector('.space-quotas')"));
  await read("document.querySelector('.space-dots [aria-current=true]').focus()");
  await press('ArrowLeft',37);
  await check("document.activeElement.matches('.space-dots button:first-child') && document.querySelector('#sessions-title').textContent==='Paper'", 'arrow keys focus a dot without switching');
  await press('Enter',13);
  await wait(()=>read("document.querySelector('#sessions-title').textContent==='Alpha' && !!document.querySelector('.space-quotas')"));
  await pointerClick('.toolbar-more');
  await wait(()=>read("!!document.querySelector('.tools-panel:popover-open')"));
  await screenshot('toolbar-tools');
  await pointerClick('.tools-panel .command-entry');
  await wait(()=>read("!document.querySelector('.toolbar-panel:popover-open') && !!document.querySelector('.desktop-palette input')"));
  await press('Escape',27);
  await wait(()=>read("!document.querySelector('.desktop-palette') && !!document.querySelector('.space-strip .space-quotas')"));
  await pointerClick('.space-picker');
  await wait(()=>read("!!document.querySelector('.space-panel:popover-open')"));
  await press('ArrowDown',40);
  await check("document.activeElement.matches('.space-item[aria-current=true]')", 'Down moves into the space menu');
  await press('Escape',27);
  await check("!document.querySelector('.space-panel:popover-open') && document.activeElement.matches('.space-picker')", 'Escape restores focus to the title');
  await press('ArrowDown',40);
  await press('ArrowDown',40);
  await press('Enter',13);
  await wait(()=>read("!document.querySelector('.space-panel:popover-open') && document.querySelector('#sessions-title').textContent==='Paper'"));
  await pointerClick('.space-picker');
  await pointerClick('.space-item:nth-child(2)');
  await wait(()=>read("document.querySelector('#sessions-title').textContent==='Alpha' && !document.querySelector('.toolbar-panel:popover-open')"));
  console.log('PASS: pointer and keyboard access to toolbar menus, nested commands and return focus.');
  await cdp('Page.navigate',{url:warmUrl+'&meters&many'});
  await wait(()=>read("document.querySelectorAll('.space-dots button').length===16 && document.querySelectorAll('.space-quota-button').length===3"));
  await installSpaceScroll();
  const quotaCalls = "spaceFixture.calls.filter(c=>c.cmd==='machine_agent_usage' && c.args.quotaOnly)";
  await pointerClick('.space-dots button:nth-child(2)');
  await wait(()=>read("document.querySelector('#sessions-title').textContent==='Paper'"));
  await read("spaceScroll('begin',-120)");
  await wait(()=>read("document.querySelectorAll('.space-strip .space-quota-button:disabled').length===3"));
  await sleep(280);
  await check(quotaCalls+".length===0 && document.querySelector('.space-dots [data-selected]').title==='Alpha' && document.querySelector('.space-dots [aria-current=true]').title==='Paper'",
    'a preview follows the swipe without starting quota reads or committing the Space');
  await read("spaceScroll('end')");
  await wait(()=>read("document.querySelectorAll('.space-strip .quota-bar:not([data-unknown])').length===6"));
  await check(quotaCalls+".length===1 && "+quotaCalls+"[0].args.quotaAgents.length===3", 'one batched quota read for the selected Space');
  const stripFits = `(() => {
    const dots = document.querySelector('.space-dots').getBoundingClientRect();
    const current = document.querySelector('.space-dots [data-selected]').getBoundingClientRect();
    const meters = [...document.querySelectorAll('.space-strip .space-quota-button')];
    const rects = meters.map(b=>b.getBoundingClientRect());
    return dots.left <= current.left + 1 && dots.right >= current.right - 1 && dots.right <= rects[0].left &&
      rects.at(-1).right <= document.querySelector('.sidebar').getBoundingClientRect().right &&
      rects.every((r,i)=>r.width>=20 && r.top===rects[0].top && (!i || r.left>=rects[i-1].right)) &&
      !document.querySelector('.space-strip .agent-logo') && meters.length===3 &&
      new Set(meters.map(b=>getComputedStyle(b.querySelector('.quota-bar i')).backgroundColor)).size===3;
  })()`;
  await check(stripFits,'three distinct agent colors next to an overflowing row of Space dots');
  await sleep(180);
  const barLayout = `[...document.querySelectorAll('.space-strip .quota-bar')].map(e=>{
    const r=e.getBoundingClientRect();return [r.left,r.top,r.width,r.height,getComputedStyle(e).opacity]
  })`;
  const originalBars=await read(barLayout);
  await check(`${barLayout}.length===6 && ${barLayout}.every(([, ,w,h,opacity])=>w<=18 && h>=2 && Number(opacity)>.5)
    && !document.querySelector('.space-strip .space-quota-button svg')`, 'both short readings are visible at rest');
  await screenshot('space-meters');
  const dotSlots = "[...document.querySelectorAll('.space-dots button')].map(b=>[b.offsetLeft,b.offsetWidth]).join()";
  const originalSlots = await read(dotSlots);
  const listTop = await read("document.querySelector('.sidebar-scroll').offsetTop");
  const quotaOpen = "document.querySelector('.space-quota-popover:popover-open')";
  const moveTo = async selector => {
    const point = await read(`(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
  };
  const meterSelector = '.space-quota-button[data-agent=codex]';
  await moveTo(meterSelector);
  await wait(()=>read(quotaOpen+"?.textContent.includes('Credit · 75% remaining')"));
  if (JSON.stringify(await read(barLayout)) !== JSON.stringify(originalBars)) throw Error('Hover resized the quota bars');
  await check(`document.querySelector('.sidebar-scroll').offsetTop===${listTop}`, 'hover opens details without moving sessions');
  await screenshot('space-meters-hover');
  await moveTo('.space-quota-popover:popover-open button');
  await sleep(260);
  await check("!!"+quotaOpen, 'the hover detail stays open while moving to Refresh');
  await moveTo('.space-quota-button[data-agent=antigravity]');
  await wait(()=>read(quotaOpen+"?.textContent.includes('47% remaining')"));
  await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:600,y:400});
  await wait(()=>read("!"+quotaOpen));
  await moveTo(meterSelector);
  await wait(()=>read("!!"+quotaOpen));
  await pointerClick(meterSelector);
  await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:600,y:400});
  await sleep(260);
  await check("!!"+quotaOpen, 'clicking a hovered meter keeps the details open');
  await press('Escape',27);
  await wait(()=>read("!"+quotaOpen));
  await read(`document.querySelector('${meterSelector}').focus()`);
  await press('Enter',13);
  await wait(()=>read("!!"+quotaOpen));
  await press('Escape',27);
  await wait(()=>read("!"+quotaOpen));
  await read("document.activeElement.blur()");
  await check(quotaCalls+".length===1", 'hover and keyboard details reuse the existing readings');
  const motion = "getComputedStyle(document.querySelector('.space-dots [data-selected] i')).transitionProperty";
  await check(motion+".includes('clip-path')", 'selection animates within each button');
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await check(`[...document.querySelectorAll('.space-dots i,.quota-bars,.quota-bar,.quota-bar i')].every(e=>getComputedStyle(e).transitionDuration==='0s')`, 'reduced motion disables all strip transitions');
  await read("spaceScroll('begin',120)");
  await wait(()=>read("document.querySelector('.space-dots [data-selected]')?.title==='Paper'"));
  await check(dotSlots+"==="+JSON.stringify(originalSlots), 'preview never moves neighboring buttons');
  await read("spaceScroll('cancel')");
  await wait(()=>read("document.querySelector('.space-dots [data-selected]')?.title==='Alpha'"));
  await cdp('Emulation.setEmulatedMedia',{features:[]});
  await space('Space 16');
  await check(`(() => {
    const dots = document.querySelector('.space-dots'), last = dots.lastElementChild;
    return dots.scrollLeft>0 && last.hasAttribute('data-selected') && !document.querySelector('.space-quotas') &&
      last.getBoundingClientRect().right <= dots.getBoundingClientRect().right+1;
  })()`, 'the end of the dots scrolls into view and an empty Space clears all meters');
  await space('Alpha');
  for(let i=0;i<9;i++){
    await read("document.querySelector('.workspace .panel-resize-left').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))");
    await sleep(35);
    await check(stripFits,'all meters fit and at least one full dot remains clickable at resize step '+i);
  }
  await check("!!document.querySelector('.sidebar.is-rail') && "+quotaCalls+".length===1",'the narrow rail reuses cached limits');
  await screenshot('space-meters-rail');
  await check(`(() => {
    const app = document.querySelector('.app');
    app.classList.add('is-fullscreen');
    const dots = document.querySelector('.space-dots').getBoundingClientRect();
    const meters = document.querySelector('.space-quotas').getBoundingClientRect();
    const right = document.querySelector('.sidebar').getBoundingClientRect().right;
    app.classList.remove('is-fullscreen');
    return dots.width >= 16 && dots.bottom <= meters.top && meters.right <= right;
  })()`, 'the fullscreen rail gives both controls their own line');
  await pointerClick('.space-strip [data-agent=antigravity]');
  await wait(()=>read("document.querySelector('.space-quota-popover:popover-open')?.textContent.includes('47% remaining')"));
  await screenshot('space-meters-detail');
  console.log('PASS: direct Space navigation, overflow, foreground quota batching and compact rail.');
  await cdp('Page.navigate',{url:warmUrl+'&theme=light&language=zh'});
  await wait(()=>read("document.querySelectorAll('.session-row[data-session-key]').length===6"));
  await open();
  await wait(()=>read("!!document.querySelector('.terminal-pane[data-link=live]')"));
  await screenshot('light-workbench');
  // The standard window buttons are rendered by AppKit at x=24..84 and centered at y=31.
  const titleAligned = `(() => {
    const rect = selector => document.querySelector('.brand ' + selector)?.getBoundingClientRect();
    const toggle = rect('.rail-toggle'), title = rect('#sessions-title span');
    return document.querySelectorAll('#sessions-title').length === 1 && toggle && title &&
      Math.abs(toggle.left + toggle.width/2 - 108) <= 1 && title.left >= toggle.right && title.right <= rect('.toolbar-more').left &&
      [toggle, title, rect('.toolbar-more'), rect('.toolbar-create')].every(r => Math.abs(r.top + r.height/2 - 31) <= 1);
  })()`;
  await check(titleAligned, 'Space title and sidebar toggle align with native window controls');
  await check(`(() => {
    const r = document.querySelector('.workspace .terminal-actions').getBoundingClientRect();
    return Math.abs(r.top + r.height/2 - 31) <= 1;
  })()`, 'the terminal toolbar shares the same center line');
  await check(`(() => {
    const app = document.querySelector('.app'), title = document.querySelector('#sessions-title span');
    app.classList.add('is-fullscreen');
    const expanded = document.querySelector('.brand .rail-toggle').getBoundingClientRect().left < 20;
    app.classList.remove('is-fullscreen');
    return expanded && title.textContent === 'Alpha';
  })()`, 'fullscreen reclaims the window control inset');
  await check("document.querySelector('.sidebar-toolbar').offsetHeight===62 && document.querySelector('.session-row').getBoundingClientRect().top<=94 && document.querySelector('.session-row').getBoundingClientRect().top>=document.querySelector('.space-strip').getBoundingClientRect().bottom", 'default desktop controls fit one title row and one compact status row');
  await click('.space-picker');
  await check("document.querySelectorAll('.space-panel:popover-open .space-item').length===4", 'the title opens the space list');
  await screenshot('toolbar-spaces');
  await click('.brand .space-settings-toggle');
  await wait(()=>read("document.querySelector('.space-settings-form input')?.value==='Alpha'"));
  await read(`document.querySelector('.space-settings-form input').select()`);
  await cdp('Input.insertText', {text:'长标题示例 · A very long space name'});
  await click('.space-settings-form .primary');
  await wait(()=>read("document.querySelector('#sessions-title').textContent==='长标题示例 · A very long space name'"));
  await screenshot('long-space-title');
  for (const width of [148,174,200,220,231,232,240,250,251,252,286,320,385,430]) {
    await read(`document.querySelector('.app').style.setProperty('--sidebar-preferred','${width}px')`);
    await check(`(() => {
      const rect = selector => document.querySelector(selector).getBoundingClientRect();
      const bar = rect('.sidebar-toolbar'), title = rect('.space-picker'), toggle = rect('.brand .rail-toggle');
      const plus = rect('.toolbar-create'), more = rect('.toolbar-more'), search = rect('.sidebar-tools > .command-entry');
      const twoRows = ${width} < 232;
      return toggle.left > 84 && toggle.right <= title.left && title.right <= bar.right &&
        Math.abs(title.top + title.height/2 - 31) <= 1 && more.right <= plus.left && plus.right <= bar.right &&
        (twoRows ? bar.height<=98 && search.width>0 && search.top>=title.bottom && search.right<=more.left :
          bar.height===62 && title.right <= (search.width ? search.left : more.left)) &&
        Math.abs(plus.top + plus.height/2 - more.top - more.height/2) <= 1;
    })()`, 'one or two rows with no overlapping buttons at sidebar width '+width);
    if (width===232 || width===385) await screenshot('toolbar-'+width);
  }
  await read("document.querySelector('.app').style.removeProperty('--sidebar-preferred')");
  for (let i=0;i<9;i++) {
    await read("document.querySelector('.workspace .panel-resize-left').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))");
    await sleep(32);
    if (i===6) {
      await check(`(() => {
        const title = document.querySelector('#sessions-title span');
        const r = title.getBoundingClientRect();
        return r.width >= 28 && r.right <= document.querySelector('.sidebar').offsetWidth &&
          title.scrollWidth > title.clientWidth && getComputedStyle(title).textOverflow === 'ellipsis' &&
          document.querySelector('.brand .rail-toggle').getBoundingClientRect().left > 84 && Math.abs(r.top + r.height/2 - 31) <= 1;
      })()`, 'long space name truncates within a 148 pt sidebar');
      await screenshot('narrow-space-title');
    }
  }
  await wait(()=>read("!!document.querySelector('.sidebar.is-rail')"));
  await check("document.querySelector('.sidebar').offsetWidth===108 && document.querySelector('.brand .rail-toggle').getBoundingClientRect().top>=62 && document.querySelector('.space-picker').getBoundingClientRect().right<108", 'narrow sidebar reserves space for native window controls');
  await check("document.querySelector('.workspace .panel-resize-left').getAttribute('aria-valuemin')==='108'", 'rail minimum matches the native inset');
  await screenshot('native-rail');
  await click('.space-picker');
  await check("document.querySelector('.space-panel:popover-open .space-name').getBoundingClientRect().width>0", 'rail can switch spaces without expanding');
  await screenshot('toolbar-rail-spaces');
  await click('.space-picker');
  await pointerClick('.rail-actions .toolbar-more');
  await wait(()=>read("!!document.querySelector('.rail-actions .tools-panel:popover-open')"));
  await check(`(() => {
    const panel = document.querySelector('.rail-actions .tools-panel');
    const box = panel.getBoundingClientRect();
    return box.top >= 0 && box.bottom < document.querySelector('.rail-actions').getBoundingClientRect().top &&
      panel.querySelector('.command-entry').getClientRects().length > 0;
  })()`, 'rail opens the same searchable panel above the footer');
  await screenshot('toolbar-rail-tools');
  await pointerClick('.rail-actions .toolbar-more');
  await pointerClick('.space-strip .space-quota-button');
  await wait(()=>read("!!document.querySelector('.space-strip .space-quota-popover:popover-open')"));
  await check("document.querySelector('.space-quota-popover:popover-open').getBoundingClientRect().bottom <= innerHeight", 'quota details fit inside the window in rail mode');
  await screenshot('toolbar-rail-limits');
  await press('Escape',27);
  await click('.brand .rail-toggle');
  await read("document.querySelector('.workspace .panel-resize-left').dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}))");
  await wait(()=>read(titleAligned));
  await settings();
  await screenshot('light-settings');
  await cdp('Page.navigate',{url:warmUrl});
  await wait(()=>read("document.documentElement.dataset.theme==='dark'"));
  await wait(()=>read("document.querySelectorAll('.session-row[data-session-key]').length===6"));
  const switchSession = async index => {
    await read(`[...document.querySelectorAll('.session-row[data-session-key]')].find(row=>row.dataset.sessionKey===spaceFixture.keys[${index}]).click()`);
    await wait(()=>read(`document.querySelector('.terminal-pane[data-link=live]') && document.querySelector('.workspace-title-line h2')?.textContent==='Session ${index}'`));
  };
  await switchSession(0);
  await read("window.firstId=Object.keys(spaceFixture.attachments)[0];window.firstScreen=document.querySelector('.terminal-pane[data-link=live] .xterm');spaceFixture.data(firstId,'first-marker')");
  await wait(()=>read("firstScreen.textContent.includes('first-marker')"));
  await check(`(() => {
    const host=firstScreen.closest('.workspace'), style=getComputedStyle(host);
    const r=host.getBoundingClientRect();
    return parseFloat(style.borderRadius)>=8 && style.boxShadow!=='none' &&
      r.top>0 && r.bottom<innerHeight && r.right<innerWidth && host.contains(document.querySelector('.terminal-header'));
  })()`, 'terminal heading and contents share an inset rounded surface');
  await screenshot('desktop-workbench');
  const command = async (code, key, modifiers = 4) => {
    for (const type of ['keyDown','keyUp']) await cdp('Input.dispatchKeyEvent', {type,code,key,modifiers});
    await sleep(90);
  };
  await command('KeyK', 'k');
  await wait(()=>read("!!document.querySelector('.desktop-palette input')"));
  await screenshot('command-palette');
  await cdp('Input.insertText', {text:'Focus mode'});
  await command('Enter','Enter',0);
  await check("!!document.querySelector('.app.focus-mode') && document.querySelector('.sidebar').getClientRects().length===0", 'focus mode hides the sidebar');
  await check("firstScreen.getBoundingClientRect().top >= 44", 'focused terminal leaves room below the native controls');
  await screenshot('desktop-focus');
  await command('Escape','Escape',0);
  await check("!document.querySelector('.app.focus-mode') && firstScreen.isConnected", 'exit focus without losing the terminal');
  await command('Comma',',');
  await wait(()=>read("!!document.querySelector('.desktop-palette input')"));
  await cdp('Input.insertText',{text:'Compact'});
  await command('Enter','Enter',0);
  await check("document.documentElement.dataset.density==='compact'", 'compact appearance applied');
  await screenshot('desktop-compact');
  await click('.workspace-heading[role=button]');
  await wait(()=>read("document.querySelector('.desktop-palette')?.textContent.includes('Edit name and tags')"));
  await command('Escape','Escape',0);
  await check("!document.querySelector('.desktop-palette')",'dismiss action palette');
  const editAlias = async result => {
    await read('spaceFixture.formResult='+JSON.stringify(result));
    await click('.workspace-heading[role=button]');
    await click('.desktop-palette [role=option]:first-child');
    await wait(()=>read("!document.querySelector('.desktop-palette')"));
  };
  await editAlias({cancelled:true});
  await check("document.querySelector('.workspace-title-line h2').textContent==='Session 0' && !document.querySelector('dialog[open]')", 'cancel native edit leaves the title alone');
  await editAlias({values:['新名称','UI，Review']});
  await wait(()=>read("document.querySelector('.workspace-title-line h2').textContent==='新名称'"));
  await editAlias(null);
  await wait(()=>read("document.querySelector('dialog[open] input')?.value==='新名称'"));
  await check("spaceFixture.calls.filter(c=>c.cmd==='mac_form').length===3 && spaceFixture.calls.filter(c=>c.cmd==='mac_form').at(-1).args.request.fields[1].value.includes('Review')", 'native edit round trips alias and tags once');
  await screenshot('session-edit-fallback');
  await click('dialog[open] .dialog-header-actions button');
  await editAlias({values:['','']});
  await wait(()=>read("document.querySelector('.workspace-title-line h2').textContent==='Session 0'"));
  for(const index of [1,0,1,0,1,0]) await switchSession(index);
  const counts=await read("['session_terminal_state','attach','detach'].map(cmd=>spaceFixture.calls.filter(c=>c.cmd===cmd).length)");
  console.log('Seven selections across two sessions (state checks, attaches, detaches)', counts);
  if (counts.join(',')!=='2,2,0') throw Error('Expected both terminal connections to stay warm');
  await wait(()=>read("firstScreen===document.querySelector('.terminal-pane[data-link=live] .xterm') && firstScreen.textContent.includes('first-marker')"));
  await switchSession(1);
  await read("spaceFixture.data(firstId,'late-frame');spaceFixture.replay='early-replay'");
  await check("!document.querySelector('.terminal-pane[data-link=live] .xterm').textContent.includes('late-frame')", "late bytes stay on their original terminal");
  await switchSession(0);
  await wait(()=>read("firstScreen.textContent.includes('late-frameearly-replay')"));
  for (let i=0;i<60;i++) await switchSession(1-i%2);
  await check("spaceFixture.calls.filter(c=>c.cmd==='attach').length===2 && Object.keys(spaceFixture.owners).length===1", "bounded connections and ownership after 60 more switches");
  await read("firstScreen.querySelector('textarea').focus()");
  await cdp('Input.insertText',{text:'warm-input'});
  await wait(()=>read("spaceFixture.writes.at(-1)?.attachmentId===firstId && spaceFixture.writes.at(-1)?.data==='warm-input'"));
  await check("spaceFixture.writes.filter(w=>w.data==='warm-input').length===1", "no duplicate input after repeated restores");
  for(const index of [2,3,4,5]) await switchSession(index);
  await wait(()=>read("Object.keys(spaceFixture.attachments).length===4 && !spaceFixture.attachments[firstId]"));
  await read("const dead=Object.keys(spaceFixture.attachments).find(id=>spaceFixture.attachments[id].sessionId===spaceFixture.ids[4]);delete spaceFixture.attachments[dead]");
  await switchSession(4);
  await check("Object.values(spaceFixture.attachments).some(a=>a.sessionId===spaceFixture.ids[4]&&!a.parked)", "reconnect a lost background attachment");
  // A hidden xterm receives live output while its renderer is suspended. It must paint
  // the new rows before the user releases, without exposing the destination or resizing it.
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/index.html?swipe'});
  await wait(()=>read("location.search==='?swipe' && !!document.querySelector('.session-row[data-session-key]')"));
  await read('spaceFixture.bindings={}');
  await open(); await space('Paper'); await open(); await space('Alpha');
  await wait(()=>read("Object.keys(spaceFixture.attachments).length===2"));
  const swipes=await cdp('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`(async()=>{
    const frame=()=>new Promise(requestAnimationFrame);
    const event=(stage,dx=0)=>{const rect=document.querySelector('.session-section').getBoundingClientRect();
      spaceFixture.emit('trackpad-space-scroll',{stage,dx,dy:0,x:rect.left+5,y:rect.top+5});};
    const count=()=>spaceFixture.calls.filter(c=>['terminal_resize','attach','detach'].includes(c.cmd)).length;
    const before=count();
    const fits=window.fitChecks;
    let stale=0,delayed=0;
    for(let i=0;i<12;i++){
      const target=i%2?'default':'paper';
      const surface=document.querySelector('[data-retained-space='+target+'] .terminal-pane[data-link=live] .xterm');
      const id=Object.keys(spaceFixture.attachments).find(k=>spaceFixture.attachments[k].sessionId===spaceFixture.ids[1-i%2]);
      const marker='fresh-output-'+i+'!';
      spaceFixture.data(id,'line\\r\\n'.repeat(i<2?2200:80)+marker);
      event('begin');event('move',i%2?-120:120);
      for(let f=0;f<6;f++)await frame();
      if(!surface.closest('[inert]') || (surface.getClientRects().length && getComputedStyle(surface).visibility!=='hidden')) throw Error('exposed preview terminal');
      if(!surface.textContent.includes(marker)) stale++;
      event('end');
      if(surface.closest('[inert]')) delayed++;
      for(let f=0;f<5;f++)await frame();
      if(surface.closest('[inert]') || !surface.textContent.includes(marker)) throw Error('incorrect terminal after release');
    }
    return {stale,delayed,extraCalls:count()-before,fits:window.fitChecks-fits};
  })()`});
  if(swipes.exceptionDetails)throw Error(swipes.exceptionDetails.exception.description);
  console.log('12 reversals with filled scrollback',swipes.result.value);
  if(swipes.result.value.stale || swipes.result.value.delayed || swipes.result.value.extraCalls || swipes.result.value.fits>12)throw Error('Stale terminal at release or unexpected native calls');
  // Start from the plugin with no existing terminals and a failed first machine probe.
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/index.html?vh'});
  await wait(()=>read("!!document.querySelector('.session-row[data-session-key]')"));
  await open();
  await settings();
  const clickDialogText = async text => {
    const find = `[...document.querySelectorAll('dialog[open] button')].find(e=>e.getClientRects().length && !e.disabled && (e.getAttribute("aria-label") || e.textContent.trim()).startsWith(${JSON.stringify(text)}))`;
    await wait(()=>read('!!'+find));
    await read(find+'.click()');
  };
  await clickDialogText('Plugins');
  await clickDialogText('Very Happy');
  await read("spaceFixture.vhBlocked=true");
  await clickDialogText('Reconnect and refresh machines');
  await wait(()=>read("!!document.querySelector('.vh-access[open]')"));
  await screenshot('vh-mac-network');
  await read("document.querySelector('input[name=networkPass]').value='fixture-grant'");
  await clickDialogText('Verify access');
  await wait(()=>read("spaceFixture.calls.filter(c=>c.cmd==='vh_account'&&c.args.action==='restore').length>=3 && !document.querySelector('.vh-access')"));
  await clickDialogText('Remote Mac');
  await clickDialogText('Files');
  await wait(()=>read("spaceFixture.calls.some(c=>c.cmd==='remote_directory'&&c.args.machineId==='vh:remote')"));
  await clickDialogText('Port forwarding');
  await wait(()=>read("!!document.querySelector('.port-forward-form input[type=number]')"));
  await read("document.querySelector('.port-forward-form input[type=number]').focus()");
  await cdp('Input.insertText',{text:'8000'});
  await clickDialogText('Add forward');
  await wait(()=>read("spaceFixture.calls.some(c=>c.cmd==='start_port_forward'&&c.args.machineId==='vh:remote'&&c.args.remotePort===8000)"));
  await wait(()=>read("document.querySelector('.port-forward')?.textContent.includes('41234')"));
  console.log('PASS: remote files and port forwarding on a Very Happy machine without a ready Agent.');
  const returnToPlugin = async () => {
    await read("document.querySelector('dialog[open]').dispatchEvent(new Event('cancel',{cancelable:true}))");
    await wait(()=>read("document.querySelector('dialog[open].settings-dialog :is(.plugin-detail-nav,.plugin-detail)')?.getClientRects().length"));
    await check("document.activeElement?.textContent==='Files' && !document.querySelector('.port-forward-form')", "return to the same machine and Files action in the plugin");
    await read("document.querySelector('dialog[open]').dispatchEvent(new Event('cancel',{cancelable:true}))");
    if(await read("!!document.querySelector('.mobile-settings')")){
      await wait(()=>read("!!document.querySelector('.mobile-settings .plugin-list')"));
      await click('.dialog-header-actions button[aria-label=Close]');
    }
    await wait(()=>read("!document.querySelector('dialog[open]')"));
  };
  await returnToPlugin();
  await settings();
  await clickDialogText('Plugins');
  await clickDialogText('Very Happy');
  await clickDialogText('Remote Mac');
  await clickDialogText('New agent session');
  await wait(()=>read("document.querySelector('dialog[open]')?.textContent.includes('Fixture daemon unavailable')"));
  await read("spaceFixture.daemonReady=true");
  await clickDialogText('Retry connection');
  await clickDialogText('Start Codex');
  await wait(()=>read("spaceFixture.calls.some(c=>c.cmd==='attach'&&c.args.machineId==='vh:remote')"));
  await check("spaceFixture.calls.filter(c=>c.cmd==='create_session').length===1 && spaceFixture.calls.some(c=>c.cmd==='create_session'&&c.args.machineId==='vh:remote'&&c.args.agent==='codex'&&!c.args.cwd)", 'Very Happy targets the remote Mac after retry, without inheriting the local path');
  console.log('PASS: Very Happy remote session creation and attachment after retry.');
  await settings();
  await clickDialogText('Machines');
  await wait(()=>read("!![...document.querySelectorAll('.machine-settings .machine-item')].find(e=>e.textContent.includes('Remote Mac'))?.querySelector('[data-state=online]')"));
  const beforeRateLimit = await read("spaceFixture.calls.filter(c=>c.cmd==='list_sessions'&&c.args.machineId==='vh:remote').length");
  await read("spaceFixture.rateLimited=true;window.dispatchEvent(new Event('online'))");
  await wait(()=>read(`spaceFixture.calls.filter(c=>c.cmd==='list_sessions'&&c.args.machineId==='vh:remote').length>${beforeRateLimit}`));
  await check("!![...document.querySelectorAll('.machine-settings .machine-item')].find(e=>e.textContent.includes('Remote Mac'))?.querySelector('[data-state=online]')", 'rate limiting leaves the last known machine connection visible');
  await read("document.querySelector('dialog[open]').dispatchEvent(new Event('cancel',{cancelable:true}))");
  await wait(()=>read("!document.querySelector('dialog[open]')"));
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/index.html?rotate'});
  await wait(()=>read("!!document.querySelector('.session-row[data-session-key]')"));
  await space('Paper');
  await click('.session-more');
  await read("[...document.querySelectorAll('.session-action-menu:popover-open button')].find(e=>e.textContent==='Switch agent').click()");
  await wait(()=>read("document.querySelector('.rotation-reference')?.textContent.includes('20000000-0000-4000-8000-000000000002')"));
  await click('.rotation-reference button');
  await check("spaceFixture.clipboard==='Codex · session ID: 20000000-0000-4000-8000-000000000002' && !document.querySelector('.session-rotation .agent-choices').textContent.includes('Codex') && document.querySelector('.session-rotation input').value==='Paper CLI · Next'",'handoff copies the source native ID and defaults the member name');
  await screenshot('session-rotation');
  await read("document.querySelector('.session-rotation textarea').focus()");
  await cdp('Input.insertText',{text:'Check spacing. '});
  await click('.session-rotation .primary');
  await wait(()=>read("document.querySelector('.session-rotation .form-error')?.textContent.includes('Fixture prompt unavailable')"));
  await read("spaceFixture.readyToPaste=true");
  await click('.session-rotation .primary');
  await wait(()=>read("!!spaceFixture.staged && !document.querySelector('.session-rotation')"));
  await check(`(() => {
    const {calls,staged,ids,attachments}=spaceFixture;
    const creates=calls.filter(c=>c.cmd==='create_session');
    return creates.length===1 && creates[0].args.cwd==='/fixture' && creates[0].args.agent==='claude' &&
      staged.machineId==='local' && staged.sessionId.startsWith('claude-') && staged.text.includes('Check spacing.') &&
      staged.text.includes(spaceFixture.clipboard) && staged.text.includes(ids[1]) &&
      creates[0].args.tied.peerId===ids[1] && !creates[0].args.tied.joinExisting &&
      creates[0].args.tied.role==='Paper CLI · Next' && !calls.some(c=>c.cmd==='rotation_context') &&
      Object.values(attachments).some(a=>a.sessionId===staged.sessionId) &&
      document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Paper' &&
      document.querySelectorAll('.session-row[data-session-key]').length===2 &&
      !calls.some(c=>['end_session','archive_workspace','terminal_write'].includes(c.cmd));
  })()`, 'rotation retries the same draft in the original directory and Space while preserving the source');
  await wait(()=>read("document.activeElement.matches('[data-retained-space=paper] .xterm textarea')"));
  await wait(()=>read("!!document.querySelector('.toolbar-more')"));
  await wait(()=>read("document.querySelector('.space-quota-button[data-agent=codex]')?.ariaLabel.includes('Credit · 75% remaining')"));
  await check(`(() => {
    const codex=document.querySelector('.space-quota-button[data-agent=codex]');
    const bars=[...codex.querySelectorAll('.quota-bar i')];
    const claude=document.querySelector('.space-quota-button[data-agent=claude]');
    return bars.length===2 && bars[0].style.width==='75%' && bars[1].style.width==='40%' &&
      codex.ariaLabel.includes('Weekly · 40% remaining') && claude && !claude.ariaLabel.includes('Credit');
  })()`, 'the two bars and accessible hint retain 5-hour, weekly and metered credit readings');
  await check("document.querySelectorAll('.space-strip .space-quota-button').length>=2", 'the strip shows per-agent quotas');
  await screenshot('space-quota-bars');
  await read("[...document.querySelectorAll('.session-item')].find(e=>e.querySelector('.session-row')?.dataset.sessionKey===spaceFixture.keys[1]).querySelector('.session-more').click()");
  await read("[...document.querySelectorAll('.session-action-menu:popover-open button')].find(e=>e.textContent==='Switch agent').click()");
  await wait(()=>read("document.querySelector('.session-rotation input')?.value==='Paper CLI · Next 2'"));
  await click('.session-rotation .primary');
  await wait(()=>read("!document.querySelector('.session-rotation') && spaceFixture.calls.filter(c=>c.cmd==='create_session').length===2"));
  await check(`(() => {const [first,second]=spaceFixture.calls.filter(c=>c.cmd==='create_session').map(c=>c.args.tied);
    const group=JSON.parse(localStorage.getItem('happiest.spaces')).ties.find(t=>t.id===first.group);
    return first.group===second.group && second.joinExisting && group?.members.length===3 && group.members.some(m=>m.role==='Paper CLI · Next 2');
  })()`, 'repeated rotation appends one distinct member to the same Tied group');
  console.log('PASS: switch agent from a session menu, edit the handoff and retry without creating a duplicate.');
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/index.html?rotate&empty-credit'});
  await wait(()=>read("!!document.querySelector('.toolbar-more')"));
  await wait(()=>read("document.querySelector('.space-quota-button[data-agent=codex]')?.ariaLabel.includes('Credit · 0% remaining')"));
  await click('.space-quota-button[data-agent=codex]');
  await wait(()=>read("document.querySelector('.space-quota-popover:popover-open')?.textContent.includes('Used 10,000 / 10,000')"));
  // HAPPIEST_TEST_THEME=light and HAPPIEST_TEST_LANGUAGE=zh rerun the desktop checks in the other theme or language.
  const look=new URLSearchParams({theme:process.env.HAPPIEST_TEST_THEME||'dark',language:process.env.HAPPIEST_TEST_LANGUAGE||'en'});
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/index.html?'+look});
  await wait(()=>read("!!document.querySelector('.session-row[data-session-key]')"));
  await click('.space-picker');await click('.space-archive');
  await check("document.querySelector('.archive-list').textContent.includes('No archived sessions')",'the Archive icon opens the empty view before the first archive');
  await space('Alpha');
  await open();await wait(()=>read('Object.keys(spaceFixture.attachments).length===1'));
  await read("window.alphaDom=document.querySelector('[data-retained-space=default] .xterm');window.alphaAttachment=Object.keys(spaceFixture.attachments)[0]");
  const checkSidebarCollapse=async(label)=>{
    const width=await read("alphaDom.closest('.workspace').getBoundingClientRect().width");
    await click('button[aria-label="Hide sidebar"]');
    await check(`document.querySelector('.app').classList.contains('sidebar-hidden')&&alphaDom.closest('.workspace').getBoundingClientRect().width>${width}&&alphaDom.querySelector('.xterm-screen').getBoundingClientRect().width>100`,label+': terminal expands into the freed column');
    await check("document.querySelector('[data-retained-space=default] .xterm')===alphaDom&&!!spaceFixture.attachments[alphaAttachment]",label+': terminal DOM and attachment are retained');
    const marker=label.startsWith('single')?'single pane resize output':'split pane resize output';
    await read(`spaceFixture.data(alphaAttachment,${JSON.stringify(marker+'\r\n')})`);
    await wait(()=>read(`alphaDom.querySelector('.xterm-rows')?.textContent.includes(${JSON.stringify(marker)})`));
    await check("document.querySelector('.workspace .terminal-agent').getBoundingClientRect().left>=94", 'terminal logo clears native controls in hidden sidebar mode');
    await screenshot(label.startsWith('single')?'sidebar-collapsed':'sidebar-collapsed-with-details');
    await click('.sidebar-edge-trigger');await click('button[aria-label="Pin sidebar"]');
    await check("!document.querySelector('.app').classList.contains('sidebar-hidden')&&alphaDom.closest('.workspace').getBoundingClientRect().width>100",label+': pinned layout restores');
  };
  await checkSidebarCollapse('single terminal');
  await click('button[aria-label="Two stacked sessions"]');
  await click('button[aria-label="Open current session details"]');
  await wait(()=>read("!!document.querySelector('[data-retained-space=default] .remote-details')"));
  // Measure the actual grid tracks, including gutters, across pointer and window resizes.
  const splitFits = fraction => `(()=>{
    const app=document.querySelector('.app');
    const [left,terminal,right]=getComputedStyle(app).gridTemplateColumns.split(' ').map(parseFloat);
    const available=app.clientWidth-left;
    const grip=app.querySelector('.retained-space-view:not([hidden]) .panel-resize-right');
    if (grip) {
      const rect=grip.getBoundingClientRect();
      const end=grip.parentElement.querySelector('.workspace').getBoundingClientRect().right;
      const dock=[...app.querySelectorAll('.detail-docked')].find(e=>e.getClientRects().length);
      if(dock && Math.abs(rect.left+rect.right-end-dock.getBoundingClientRect().left)>1) return false;
    }
    return Math.abs(terminal+right-available)<1 && Math.abs(right-available*${fraction})<1 &&
      (!grip || (Math.abs(+grip.ariaValueMin-available/3)<1 && Math.abs(+grip.ariaValueMax-available*2/3)<1 &&
        Math.abs(+grip.ariaValueNow-right)<1));
  })()`;
  const splitAt = async (selector, end, fraction) => {
    const point=await read(`(()=>{
      const r=[...document.querySelectorAll('${selector}')].find(e=>e.getClientRects().length).getBoundingClientRect();
      return {x:r.x+r.width/2,y:r.y+r.height/2};
    })()`);
    await cdp('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',buttons:1,clickCount:1});
    await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',...point,x:end,button:'left',buttons:1});
    await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',...point,x:end,button:'left',clickCount:1});
    await wait(()=>read(splitFits(fraction)));
  };
  const rightKey = key => read(`alphaDom.closest('.retained-space-view').querySelector('.panel-resize-right')
    .dispatchEvent(new KeyboardEvent('keydown',{key:'${key}',bubbles:true}))`);
  await splitAt('.panel-resize-right',12,2/3);
  await screenshot('right-two-thirds');
  await cdp('Emulation.setDeviceMetricsOverride',{width:680,height:900,deviceScaleFactor:1,mobile:false});
  await wait(()=>read(splitFits(2/3)));
  await screenshot('right-narrow');
  await cdp('Emulation.setDeviceMetricsOverride',{width:840,height:900,deviceScaleFactor:1,mobile:false});
  await wait(()=>read(splitFits(2/3)));
  await splitAt('.panel-resize-right',830,1/3);
  await cdp('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await wait(()=>read(splitFits(1/3)));
  await screenshot('right-one-third');
  await rightKey('ArrowLeft');
  await wait(()=>read("(()=>{const grip=alphaDom.closest('.retained-space-view').querySelector('.panel-resize-right');return grip.ariaValueNow-grip.ariaValueMin===16})()"));
  await rightKey('ArrowRight');
  await wait(()=>read(splitFits(1/3)));
  await rightKey('Home');
  await checkSidebarCollapse('split terminal with docked details');
  await click('button[aria-label="Hide sidebar"]');
  await splitAt('.panel-resize-right',12,2/3);
  await splitAt('.panel-resize-right',1260,1/3);
  await rightKey('Home');
  await click('.sidebar-edge-trigger');await click('button[aria-label="Pin sidebar"]');
  // Review AI changes: toolbar count, file list, a comment on one line, then send it to the session terminal.
  await wait(()=>read("!!document.querySelector('.review-toolbar-button')?.textContent.includes('+5')"));
  await click('.review-toolbar-button');
  await wait(()=>read("document.querySelectorAll('.review-file').length===2&&!!document.querySelector('.review-line')"));
  await read("(()=>{const g=[...document.querySelectorAll('.review-gutter')].find(e=>e.getAttribute('aria-label').endsWith(' 2')&&e.closest('.review-line').dataset.kind==='add');window.reviewGutter=g;g.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}));})()");
  await sleep(80);await read("reviewGutter.closest('.review-diff').dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))");
  await wait(()=>read("document.activeElement?.matches('.review-panel textarea')"));
  await cdp('Input.insertText',{text:'Validate PORT before using it'});
  await read("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");
  await wait(()=>read("document.querySelector('.review-panel').textContent.includes('Validate PORT before using it')&&!document.querySelector('.review-panel textarea')"));
  await screenshot('review-panel');
  await read("[...document.querySelectorAll('.review-send button')].find(e=>/Send|发送/.test(e.textContent)&&!e.disabled).click()");
  await wait(()=>read("spaceFixture.staged?.text?.includes('src/app.ts:2')&&spaceFixture.staged.text.includes('Validate PORT before using it')"));
  await screenshot('review-panel-sent');
  // Web preview design mode: the workbench publishes sidebar-shaped targets and delivers a preview batch like a Dia one.
  await wait(()=>read("spaceFixture.calls.some(c=>c.cmd==='dia_design_publish'&&c.args.targets.some(t=>t.space==='Alpha'&&t.title==='Alpha CLI'&&t.focused))"));
  await check("(()=>{const t=spaceFixture.calls.filter(c=>c.cmd==='dia_design_publish').at(-1).args.targets;return ['Alpha','Paper','Gamma'].every(n=>t.some(x=>x.space===n))&&t.findIndex(x=>x.space==='Alpha')<t.findIndex(x=>x.space==='Paper')})()",'design targets follow the sidebar spaces in order');
  await read(`spaceFixture.staged=null;spaceFixture.rejectNextStage=true;window.previewStart=spaceFixture.calls.length;spaceFixture.emit('web-preview-design',{request:'preview-1',batch:{target:spaceFixture.keys[0],page:{url:'http://localhost:5173/',title:'Fixture app'},
    items:[{selector:'#hero h1',html:'<h1>Hi</h1>',styles:{color:'red'},rect:{x:1,y:2,width:30,height:20},note:'Make the heading larger',shot:'data:image/png;base64,iVBORw0KGgo='}]}})`);
  await wait(()=>read("spaceFixture.calls.some(c=>c.cmd==='web_preview_design'&&c.args.action==='done'&&c.args.request==='preview-1')"));
  await check("spaceFixture.calls.find(c=>c.cmd==='web_preview_design'&&c.args.request==='preview-1').args.error===null",'preview batch delivered without error');
  await check("(()=>{const attempts=spaceFixture.calls.slice(previewStart).filter(c=>c.cmd==='terminal_stage_tied');return attempts.length===2 && attempts.every(c=>c.args.sessionId===spaceFixture.ids[0] && c.args.attachmentId===spaceFixture.staged.attachmentId && c.args.text===spaceFixture.staged.text)})()", 'a brief refusal retries the same design instruction on the same attachment');
  await check("spaceFixture.stagedContext?.kind==='design'&&spaceFixture.stagedContext.files['request.md']?.text.includes('Make the heading larger')&&spaceFixture.stagedContext.files['request.md'].text.includes('element-1.png')",'request.md and screenshot written through the shared design path');
  await check("/request\\.md/.test(spaceFixture.staged?.text)&&/web preview design mode|网页预览设计模式/.test(spaceFixture.staged.text)",'pointer filled into the terminal, not submitted');
  await read(`spaceFixture.emit('web-preview-design',{request:'preview-2',batch:{target:'["local","missing"]',page:{url:'http://localhost/'},items:[{selector:'a',html:'<a></a>',styles:{},rect:{},note:'x'}]}})`);
  await wait(()=>read("spaceFixture.calls.find(c=>c.cmd==='web_preview_design'&&c.args.request==='preview-2')?.args.error"));
  await read(`spaceFixture.staged=null;spaceFixture.emit('web-preview-design',{request:'preview-copy',copyOnly:true,batch:{target:spaceFixture.keys[0],page:{url:'https://example.test/'},items:[{selector:'a',html:'<a></a>',styles:{},rect:{},note:'Copy without filling'}]}})`);
  await wait(()=>read("spaceFixture.calls.find(c=>c.cmd==='web_preview_design'&&c.args.request==='preview-copy')?.args.batch?.instruction?.includes('request.md')"));
  await check("spaceFixture.staged===null&&spaceFixture.stagedContext.files['request.md'].text.includes('Copy without filling')",'copy saves the request without touching the terminal');
  await read(`window.savedRequest=spaceFixture.calls.find(c=>c.cmd==='web_preview_design'&&c.args.request==='preview-copy').args.batch;
    window.previousStage=spaceFixture.stagedContext;
    spaceFixture.emit('web-preview-design',{request:'preview-reuse',batch:{target:spaceFixture.keys[0],preparedId:savedRequest.preparedId}})`);
  await wait(()=>read("spaceFixture.calls.find(c=>c.cmd==='web_preview_design'&&c.args.request==='preview-reuse')?.args.batch?.filled"));
  await check("!!savedRequest.preparedId && spaceFixture.stagedContext===previousStage && spaceFixture.staged.text===savedRequest.instruction",'copy then send reuses the original request');
  await read(`spaceFixture.emit('web-preview-design',{request:'preview-wrong',batch:{target:spaceFixture.keys[1],preparedId:savedRequest.preparedId}})`);
  await wait(()=>read("spaceFixture.calls.find(c=>c.cmd==='web_preview_design'&&c.args.request==='preview-wrong')?.args.batch?.expired"));
  await read(`window.directDelivery=null;spaceFixture.staged=null;
    deliverDocked({copyOnly:true,batch:{target:spaceFixture.keys[0],page:{url:'https://example.test/'},items:[{selector:'a',html:'<a/>',note:'Direct delivery'}]}})
      .then(result=>{window.directDelivery=result})`);
  await wait(()=>read("!!directDelivery?.preparedId"));
  await check("spaceFixture.staged===null && spaceFixture.stagedContext.files['request.md'].text.includes('Direct delivery')", 'docked previews save directly without filling on copy');
  await read(`window.directStage=spaceFixture.stagedContext;
    deliverDocked({batch:{target:spaceFixture.keys[0],preparedId:directDelivery.preparedId}}).then(result=>{window.directDelivery=result})`);
  await wait(()=>read("directDelivery?.filled && directStage===spaceFixture.stagedContext && spaceFixture.staged.text===directDelivery.instruction"));
  await read(`spaceFixture.testingDia=true;window.diaBatch={receipt:'123-aabbccddeeff',target:spaceFixture.keys[1],page:{title:'Dia fixture'},items:[{selector:'h1',html:'<h1>Title</h1>',note:'Change the title'}]};
    window.beforeDia=spaceFixture.calls.filter(c=>c.cmd==='terminal_auto_tied').length;
    spaceFixture.diaBatch={...diaBatch,receipt:'122-aabbccddeeff',copyItems:diaBatch.items,items:[]};
    spaceFixture.emit('dia-design-ready',null)`);
  await wait(()=>read("spaceFixture.calls.some(c=>c.cmd==='dia_design_done'&&c.args.receipt==='122-aabbccddeeff'&&c.args.result?.preparedId)"));
  await check("spaceFixture.calls.filter(c=>c.cmd==='terminal_auto_tied').length===beforeDia",'Dia copy never writes to the CLI');
  await read(`window.diaSaved=spaceFixture.calls.find(c=>c.cmd==='dia_design_done'&&c.args.receipt==='122-aabbccddeeff').args.result;
    window.diaFiles=spaceFixture.stagedContext;
    spaceFixture.diaBatch={...diaBatch,preparedId:diaSaved.preparedId,items:[]};
    spaceFixture.emit('dia-design-ready',null)`);
  await wait(()=>read("spaceFixture.calls.some(c=>c.cmd==='dia_design_done'&&c.args.receipt===diaBatch.receipt&&c.args.error===null)"));
  await check("spaceFixture.stagedContext===diaFiles && spaceFixture.calls.filter(c=>c.cmd==='terminal_auto_tied').at(-1).args.text===diaSaved.instruction",'Dia reuses saved files and the same instruction');
  await check("spaceFixture.calls.some(c=>c.cmd==='terminal_auto_tied'&&c.args.machineId==='local'&&c.args.sessionId===spaceFixture.ids[1]&&c.args.text.includes('request.md')) && document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Alpha'", 'Dia fills the selected CLI in another Space');
  await read("spaceFixture.diaBusy=true;spaceFixture.diaBatch={...diaBatch,receipt:'124-aabbccddeeff'}");
  await wait(()=>read("spaceFixture.calls.some(c=>c.cmd==='dia_design_done'&&c.args.receipt==='124-aabbccddeeff'&&c.args.error?.includes('request.md'))"));
  await read("spaceFixture.testingDia=false");
  // New session form: the worktree option appears for a git directory, with a name taken from the session name.
  await click('button[aria-label="New session"]');
  await wait(()=>read("!!document.querySelector('dialog[open]')"));
  await read("[...document.querySelectorAll('dialog[open] button, dialog[open] [role=radio], dialog[open] label')].find(e=>e.textContent.trim()==='New session')?.click()");
  await wait(()=>read("!!document.querySelector('dialog[open] .worktree-toggle')"));
  await read("document.querySelector('dialog[open] .worktree-toggle input').click()");
  await read("(()=>{const input=[...document.querySelectorAll('dialog[open] label')].find(e=>e.textContent.startsWith('Session name')).querySelector('input');input.focus();})()");
  await cdp('Input.insertText',{text:'Login Fix'});
  await wait(()=>read("[...document.querySelectorAll('dialog[open] .worktree-fields input')].some(e=>e.placeholder==='login-fix')"));
  await screenshot('worktree-form');
  await read("[...document.querySelectorAll('dialog[open] button')].find(e=>e.textContent.trim()==='Cancel').click()");
  await wait(()=>read("!document.querySelector('dialog[open] .worktree-toggle')"));
  await click('.review-toolbar-button[aria-pressed=true]');
  await wait(()=>read("!document.querySelector('.review-panel')&&getComputedStyle(document.querySelector('[data-retained-space=default] .remote-details')).display!=='none'"));
  await read("[...document.querySelectorAll('[data-retained-space=default] .detail-tabs button')].find(e=>e.textContent.trim()==='Files').click()");
  await wait(()=>read("document.querySelector('[data-retained-space=default] input[aria-label=\"File or folder path\"]')?.value==='/fixture'"));
  await wait(()=>read("!!document.querySelector('.remote-details .file-row[title=\"/fixture/sample.py\"]')"));
  await click('.remote-details .file-row[title="/fixture/sample.py"]');
  await wait(()=>read("!!document.querySelector('.preview-code .code-keyword')"));
  await check("document.querySelector('.preview-code .code-string').textContent==='\"hello\"' && document.querySelector('.preview-code').textContent.startsWith('# fixtures')",'file preview highlights Python without changing the source text');
  await check(`(() => {
    const panel = document.querySelector('.detail-docked[open]');
    const name = panel.querySelector('.file-preview-name');
    const tools = panel.querySelector('.file-preview-actions');
    return name.clientWidth>40 && tools.getBoundingClientRect().right<=panel.getBoundingClientRect().right;
  })()`, 'file name and controls fit the dock');
  await screenshot('code-file-preview');
  await click('button[aria-label="Close file preview"]');
  await read("window.alphaDetails=document.querySelector('[data-retained-space=default] .remote-details');const input=document.querySelector('[data-retained-space=default] input[aria-label=\"File or folder path\"]');input.focus();input.select()");
  await cdp('Input.insertText',{text:'/unsubmitted/path'});
  await space('Paper');await open();
  await wait(()=>read("!!document.querySelector('[data-retained-space=paper] .cm-editor')&&!!document.querySelector('[data-retained-space=paper] .overleaf-pdf canvas')"));
  await splitAt('.overleaf-divider.pdf',12,2/3);
  await splitAt('.overleaf-divider.pdf',1260,1/3);
  await click('[data-retained-space=paper] button[aria-label="Download PDF"]');
  await wait(()=>read("spaceFixture.pdfExport?.revision==='pdf-1'&&spaceFixture.pdfExport?.session===spaceFixture.ids[1]"));
  await check("document.querySelector('[data-retained-space=paper] .overleaf-pdf').textContent.includes('PDF saved')",'PDF export uses the displayed build revision and session');
  await sleep(250);
  await read("window.paperEditor=testEditor('paper');paperEditor.dispatch({changes:{from:0,insert:'% local draft\\n'}});window.paperDom=paperEditor.dom;testFind('paper');document.querySelector('[data-retained-space=paper] input[name=search]').value='workspace';document.querySelector('[data-retained-space=paper] input[name=search]').dispatchEvent(new InputEvent('input',{bubbles:true}))");
  await click('button[aria-label="Zoom in"]');await sleep(250);
  await read("[...document.querySelectorAll('.overleaf-divider.pdf')].find(e=>e.getClientRects().length).dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}))");await sleep(250);
  await read("window.paperSize=document.querySelector('.app').style.getPropertyValue('--overleaf-pdf-size');window.pdfDom=document.querySelector('[data-retained-space=paper] .overleaf-pdf canvas');window.paperZoom=document.querySelector('[data-retained-space=paper] .overleaf-pdf-zoom').textContent");
  await space('Gamma');await open();
  await wait(()=>read('Object.keys(spaceFixture.attachments).length===3'));
  await read("spaceFixture.bindings[spaceFixture.ids[2]]={binding:{...spaceFixture.bindings[spaceFixture.ids[1]].binding,name:'Other view'}}");
  await wait(()=>read("!!document.querySelector('[data-retained-space=last] .cm-editor')&&!!document.querySelector('[data-retained-space=last] .overleaf-pdf canvas')"));
  await check("!testEditor('last').state.doc.toString().startsWith('% local draft')",'same-project spaces retain independent unsaved drafts');
  await read("testEditor('last').dispatch({changes:{from:0,insert:'% gamma draft\\n'}});for(let i=0;i<3;i++)[...document.querySelectorAll('.overleaf-divider.pdf')].find(e=>e.getClientRects().length).dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}))");await sleep(250);
  const before=await read("({attach:spaceFixture.calls.filter(c=>c.cmd==='attach').length,detach:spaceFixture.calls.filter(c=>c.cmd==='detach').length})");
  for(let i=0;i<3;i++)for(const name of ['Alpha','Paper','Gamma'])await space(name);
  await space('Alpha');
  await check("document.querySelector('[data-retained-space=default] .xterm')===alphaDom",'terminal DOM survives space changes');
  await check("document.querySelector('[data-retained-space=default] .remote-details')===alphaDetails&&document.querySelector('[data-retained-space=default] input[aria-label=\"File or folder path\"]').value==='/unsubmitted/path'",'docked details and unsubmitted path input survive');
  await check("[...document.querySelectorAll('[data-retained-space=default] .terminal-pane')].filter(e=>e.getClientRects().length).length===2",'split layout survives');
  await space('Paper');await sleep(250);
  await check("testEditor('paper')===paperEditor&&paperEditor.dom===paperDom&&paperEditor.state.doc.toString().startsWith('% local draft')",'editor, undo state and local draft survive');
  await read("testUndo('paper')");
  await check("!paperEditor.state.doc.toString().startsWith('% local draft')&&testEditor('last').state.doc.toString().startsWith('% gamma draft')",'undo survives and does not change another space draft');
  await read("testRedo('paper')");
  await check("document.querySelector('.app').style.getPropertyValue('--overleaf-pdf-size')===paperSize",'Overleaf pane sizing is independent per space');
  await check("document.querySelector('[data-retained-space=paper] input[name=search]').value==='workspace'",'find state survives');
  await check("document.querySelector('[data-retained-space=paper] .overleaf-pdf canvas')===pdfDom&&document.querySelector('[data-retained-space=paper] .overleaf-pdf-zoom').textContent===paperZoom",'PDF bitmap and zoom survive');
  await check(`spaceFixture.calls.filter(c=>c.cmd==='attach').length===${before.attach}&&spaceFixture.calls.filter(c=>c.cmd==='detach').length===${before.detach}`,'switching performs no attach or detach');
  await check("new Set(Object.values(spaceFixture.attachments).map(a=>a.slot)).size===3",'space attachments have independent native addresses');
  const writes=await read('spaceFixture.writes.length');
  await read("alphaDom.querySelector('textarea').dispatchEvent(new KeyboardEvent('keydown',{key:'x',code:'KeyX',keyCode:88,bubbles:true,cancelable:true}))");
  await check(`spaceFixture.writes.length===${writes}`,'hidden terminal cannot forward keyboard input');
  await read("document.querySelector('[data-retained-space=paper] .xterm textarea').focus()");
  await cdp('Input.insertText',{text:'active-marker'});await sleep(40);
  await check("spaceFixture.writes.at(-1)?.data==='active-marker'&&spaceFixture.attachments[spaceFixture.writes.at(-1).attachmentId]?.sessionId===spaceFixture.ids[1]",'active terminal still routes input to its own attachment');
  await screenshot('retained-overleaf');
  const searchKey = async (key, extra = {}) => read(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',${JSON.stringify({ key, bubbles: true, cancelable: true, ...extra })}))`);
  await searchKey('t', { code: 'KeyT', metaKey: true });
  await wait(()=>read("document.activeElement.matches('.session-search input')"));
  // An empty query lists recent sessions; arrow keys move the highlight between them.
  await check("document.querySelectorAll('.session-search [role=option]').length>=2",'jump palette lists recent sessions before typing');
  await read("window.firstJump=document.querySelector('.session-search [aria-selected=true]').textContent");
  await screenshot('jump-recent');
  await searchKey('ArrowDown');
  await check("document.querySelector('.session-search [aria-selected=true]').textContent!==firstJump",'arrow keys move the highlighted search result');
  await cdp('Input.insertText', {text:'GAMMA 中文回归'});
  await check("document.querySelectorAll('.session-search [role=option]').length===1&&document.querySelector('.session-search [role=option]').textContent.includes('Check the PDF toolbar')",'global search matches a title and a summary in another space');
  await screenshot('session-search');
  await searchKey('Enter');
  await wait(()=>read("!document.querySelector('.session-search[open]')&&document.querySelector('.space-switcher [aria-current=true]')?.textContent.trim()==='Gamma'"));
  await searchKey('t', { code: 'KeyT', metaKey: true });
  await wait(()=>read("document.activeElement.matches('.session-search input')"));
  await cdp('Input.insertText', {text:'Paper CLI'});
  await check("document.querySelectorAll('.session-search [role=option]').length===1&&document.querySelector('.session-search [role=option]').textContent.includes('Paper CLI')",'global search matches by title alone');
  await cdp('Input.dispatchKeyEvent', {type:'keyDown', key:'Escape', code:'Escape', windowsVirtualKeyCode:27});
  await cdp('Input.dispatchKeyEvent', {type:'keyUp', key:'Escape', code:'Escape', windowsVirtualKeyCode:27});
  await wait(()=>read("!document.querySelector('.session-search[open]')"));
  await check("document.querySelector('.space-switcher [aria-current=true]')?.textContent.trim()==='Gamma'",'Escape closes search without switching spaces');
  await searchKey('t', { code: 'KeyT', metaKey: true });
  await wait(()=>read("document.activeElement.matches('.session-search input')"));
  await cdp('Input.insertText', {text:'a'});
  await check("[...document.querySelectorAll('.session-search [role=option]')].some(e=>e.textContent.includes('Settings → About'))&&[...document.querySelectorAll('.session-search [role=option]')].some(e=>e.textContent.includes('Alpha'))",'⌘T lists spaces and settings pages beside sessions');
  await screenshot('jump-places');
  // T-3: the Skills settings page is gone, so ⌘T no longer offers it.
  await read("(()=>{const e=document.querySelector('.session-search input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'');e.dispatchEvent(new Event('input',{bubbles:true}))})()");
  await cdp('Input.insertText', {text:'Skills'});
  await check("![...document.querySelectorAll('.session-search [role=option]')].some(e=>/Settings → Skills|设置 → Skills/.test(e.textContent))",'⌘T no longer lists the removed Skills settings page');
  for (const type of ['keyDown','keyUp']) await cdp('Input.dispatchKeyEvent', {type, key:'Escape', code:'Escape', windowsVirtualKeyCode:27});
  await wait(()=>read("!document.querySelector('.session-search[open]')"));
  await space('Paper');
  // A background ownership transfer must retire only that attachment and must not steal focus.
  await read("spaceFixture.owners[spaceFixture.keys[0]]={window:'workbench-other',slot:0};spaceFixture.emit('owner-changed',[{sessionKey:spaceFixture.keys[0],owner:spaceFixture.owners[spaceFixture.keys[0]]}])");
  await wait(()=>read('!spaceFixture.attachments[alphaAttachment]'));
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Paper'&&Object.keys(spaceFixture.attachments).length===2",'hidden takeover preserves other workspaces');
  // The native stream must commit a flick even when WebKit delivers the DOM wheel late.
  await installSpaceScroll();
  await space('Alpha');
  // Cross a boundary on successive frames without releasing the trackpad.
  const crossing = await cdp('Runtime.evaluate', {awaitPromise:true, returnByValue:true, expression:`(async () => {
    const original = document.querySelector('[data-retained-space=default] .workspace');
    const list = document.querySelector('.space-session-list');
    const attachments = () => spaceFixture.calls.filter(c => ['attach', 'detach', 'terminal_resize'].includes(c.cmd)).length;
    const before = attachments();
    const pill = () => document.querySelector('.space-switcher [data-preview=true]')?.textContent.trim();
    const widths = new Map();
    const motions = [];
    const animate = list.animate.bind(list);
    list.animate = (...args) => { const motion = animate(...args); motions.push(motion); return motion; };
    let previous = 'Alpha';
    const route = [[70, 'Paper'], [-16, 'Paper'], [17, 'Paper'], [153, 'Gamma'], [-112, 'Paper'], [112, 'Gamma']];
    spaceScroll('begin');
    for (const [delta, name] of route) {
      spaceScroll('move', delta);
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      const width = document.querySelector('.space-picker[data-preview=true]')?.getBoundingClientRect().width;
      const oldWidth = widths.get(name);
      if (!width || oldWidth && width !== oldWidth) throw Error('Unstable preview label width');
      widths.set(name, width);
      if (previous !== name) {
        const direction = name === 'Paper' && previous === 'Gamma' ? -1 : 1;
        const effect = motions.at(-1)?.effect;
        const frames = effect?.getKeyframes();
        if (!frames || Math.sign(new DOMMatrix(frames[0].transform).m41) !== direction ||
            effect.getTiming().delay !== 0 || list.getAnimations().length > 1)
          throw Error('Expected one immediate directional slide for ' + name);
      }
      previous = name;
      if (pill() !== name || document.querySelector('#sessions-title').textContent !== name ||
          !list.textContent.includes(name + ' CLI') || !original.getClientRects().length ||
          original.closest('[inert]'))
        throw Error('Expected a stable ' + name + ' sidebar preview with the original terminal before release');
    }
    if (widths.get('Gamma') <= widths.get('Paper') || motions.length !== 4)
      throw Error('Preview labels must fit their titles and only slide on actual crossings');
    delete list.animate;
    if (attachments() !== before) throw Error('Terminal previews changed native attachments or sizes');
  })()`});
  if (crossing.exceptionDetails) throw Error(crossing.exceptionDetails.exception?.description);
  console.log('PASS: sidebar previews follow crossings and stay stable at the boundary while the original terminal remains visible.');
  await wait(()=>read("document.querySelector('#sessions-title').textContent==='Gamma'"));
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Alpha'",'pausing previews the session list without switching workspaces');
  await read("spaceScroll('cancel')");
  await wait(()=>read("document.querySelector('#sessions-title').textContent==='Alpha' && !!document.querySelector('[data-retained-space=default]:not([inert]) .workspace')"));
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await read("spaceScroll('begin',120)");
  await wait(()=>read("document.querySelector('#sessions-title').textContent==='Paper'"));
  await check("!document.querySelector('.space-session-list').getAnimations().length && !!document.querySelector('[data-retained-space=default]:not([hidden]) .workspace')",'reduced motion previews immediately without sliding');
  await read("spaceScroll('cancel')");
  await cdp('Emulation.setEmulatedMedia',{features:[]});
  await read("spaceScroll('begin');spaceScroll('end',120);document.querySelector('.session-section').dispatchEvent(new WheelEvent('wheel',{deltaX:120,bubbles:true,cancelable:true}))");
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Paper' && !!document.querySelector('[data-retained-space=paper]:not([hidden]) .workspace')",'the last native delta and release commit the terminal together despite a late DOM wheel');
  await read("spaceScroll('begin');spaceScroll('move',-120);spaceScroll('end');spaceScroll('begin');spaceScroll('move',120);spaceScroll('end');spaceScroll('begin');spaceScroll('end',120)");
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Gamma'",'back-to-back flicks can reverse direction and accumulate without a quiet period');
  await read("spaceScroll('begin');spaceScroll('move',-224);spaceScroll('cancel');document.querySelector('.session-section').dispatchEvent(new WheelEvent('wheel',{deltaX:-400,bubbles:true,cancelable:true}))");
  await sleep(180);
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Gamma'&&!document.querySelector('[data-trackpad-gesture]')",'cancel clears offset and delayed wheel events cannot switch spaces');
  await read("spaceScroll('begin',0,'.session-section',100);spaceScroll('move',-140);spaceScroll('end')");
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Gamma'",'vertical scrolling cannot turn into a space gesture');
  await read("spaceScroll('begin');spaceScroll('end',-224)");
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Alpha'",'one longer flick can cover multiple spaces');
  // Exercise the real trackpad entry point and its native phase messages at both bounds.
  await read("spaceFixture.emit('web-preview-docked',{url:'http://127.0.0.1:5173/',source:{machineId:'local',machineName:'This Mac'}})");
  await wait(()=>read("!!document.querySelector('.web-preview-docked:not([hidden])')"));
  const preview = '.web-preview-docked:not([hidden])';
  await splitAt('.panel-resize-right',12,2/3);
  await splitAt('.panel-resize-right',1260,1/3);
  await rightKey('Home');
  await wait(()=>read("spaceFixture.calls.some(c=>c.cmd==='web_preview_history')"));
  await check(`document.querySelector('${preview} [aria-label="Go back"]').disabled && document.querySelector('${preview} [aria-label="Go forward"]').disabled`, 'new preview has no history');
  await read("spaceFixture.history={id:spaceFixture.calls.filter(c=>c.cmd==='web_preview_layout'&&c.args.bounds).at(-1).args.id,index:1}");
  await wait(()=>read(`!!document.querySelector('${preview} [aria-label="Go back"]:enabled')`));
  await click(preview+' [aria-label="Go back"]');
  await wait(()=>read(`!!document.querySelector('${preview} [aria-label="Go forward"]:enabled') && spaceFixture.history.index===0`));
  await click(preview+' [aria-label="Go forward"]');
  await wait(()=>read(`!!document.querySelector('${preview} [aria-label="Go forward"]:disabled') && spaceFixture.history.index===1`));
  await click(preview+' [aria-label="Open in Dia"]');
  await wait(()=>read("spaceFixture.calls.some(c=>c.cmd==='web_preview_action'&&c.args.action==='dia'&&c.args.id===spaceFixture.history.id)"));
  await read("spaceFixture.emit('web-preview-space-key',{chord:'Alt+Tab',repeat:false})");
  await wait(()=>read("document.querySelector('.space-switcher [data-preview=true]')?.textContent.trim()==='Paper'"));
  await check("!!document.querySelector('.web-preview-docked:not([hidden])')",'the current page remains visible while previewing the next space');
  await read("spaceFixture.emit('web-preview-space-key',{release:'Alt'})");
  await wait(()=>read("document.querySelector('.space-switcher [aria-current=true]')?.textContent.trim()==='Paper'"));
  await wait(()=>read("!document.querySelector('.web-preview-docked:not([hidden])')"));
  await read("spaceFixture.emit('web-preview-space-key',{chord:'Control+Digit1',repeat:false})");
  await wait(()=>read("document.querySelector('.space-switcher [aria-current=true]')?.textContent.trim()==='Alpha' && !!document.querySelector('.web-preview-docked:not([hidden])')"));
  await read("spaceScroll('begin');spaceScroll('end',120)");
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Paper'",'sidebar swipe still works with a docked webpage');
  await space('Alpha');
  const scrollAt = async (selector, deltaX, deltaY) => {
    const point = await read(`(() => { const rect = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: Math.floor(rect.left + rect.width / 2), y: Math.floor(rect.top + Math.min(rect.height / 2, 30)) }; })()`);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', ...point, deltaX, deltaY });
  };
  // Exercise the real browser wheel entry point without the native IPC fixture.
  await sleep(150);
  await scrollAt('.web-preview-docked:not([hidden]) .web-preview-surface', 130, 0);
  await scrollAt('.sidebar .session-section', 0, 140);
  await sleep(150);
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Alpha'",'page scroll and vertical sidebar scroll stay local');
  await scrollAt('.sidebar .session-section', 122, 3);
  await sleep(220);
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Paper'",'a real sidebar wheel event switches spaces without a native phase');
  await scrollAt('.sidebar .space-picker', -122, 0);
  await wait(()=>read("document.querySelector('.space-switcher [aria-current=true]')?.textContent.trim()==='Alpha'"));
  await read("spaceScroll('begin',0,'.sidebar .session-section')");
  await scrollAt('.sidebar .session-section', 122, 0);
  await read("spaceScroll('end');spaceScroll('momentum-start')");
  await wait(()=>read("document.querySelector('.space-switcher [aria-current=true]')?.textContent.trim()==='Paper'"));
  await scrollAt('.sidebar .session-section', 130, 0);
  await sleep(180);
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Paper'",'inertial wheel cannot switch spaces again');
  await read("spaceScroll('begin');spaceScroll('end',-120)");
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Alpha'",'fresh native swipe bypasses the momentum tail');

  const height=await read("document.querySelector('.sidebar-toolbar').getBoundingClientRect().height");
  await read("spaceScroll('begin',-800,'.session-section');spaceScroll('end')");
  await sleep(200);
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Overview'",'swipe reaches the global overview');
  await read("spaceScroll('begin',-800,'.session-section');spaceScroll('end')");
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Overview'",'first boundary does not wrap');
  // The big Overview page keeps horizontal swipes to itself; only the sidebar switches spaces.
  await read("spaceScroll('begin',300,'.overview-workspace');spaceScroll('end')");
  await sleep(200);
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Overview'",'a native swipe on the Overview page does not switch spaces');
  await scrollAt('.overview-workspace', 130, 0);
  await sleep(220);
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Overview'&&!document.querySelector('[data-trackpad-gesture]')",'swipes on the Overview page do not switch spaces');
  await read("spaceScroll('begin',120,'.session-section');spaceScroll('end')");
  await wait(()=>read("document.querySelector('.space-switcher [aria-current=true]')?.textContent.trim()==='Alpha'"));
  await read("spaceScroll('begin',120,'.session-section')");
  await sleep(60);
  await check(`(()=>{const pill=document.querySelector('.space-picker[data-preview=true]');const label=pill?.querySelector('.space-name');const dot=pill?.querySelector('.space-dot');if(!label||!dot||label.textContent!=='Paper')return false;const a=pill.getBoundingClientRect(),b=label.getBoundingClientRect(),c=dot.getBoundingClientRect();return b.width>0&&b.left>c.right&&b.right<=a.right&&b.top>=a.top&&b.bottom<=a.bottom&&getComputedStyle(pill).backgroundColor!=='rgba(0, 0, 0, 0)';})()`,'trackpad preview places the dot and name inside one visible pill');
  await check(`document.querySelector('.sidebar-toolbar').getBoundingClientRect().height===${height}`,'trackpad previews keep the strip height');
  await check(`(() => {
    const bar = document.querySelector('.web-preview-docked:not([hidden]) .web-preview-controls');
    return bar.clientHeight<48 && bar.scrollWidth<=bar.clientWidth;
  })()`, 'preview controls fit a single row at the default dock width');
  await screenshot('space-preview-pill');
  await read("spaceScroll('end')");await sleep(200);
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Paper'",'native end commits the preview');
  await space('Gamma');
  await read("spaceScroll('begin',800,'.session-section');spaceScroll('end')");
  await sleep(200);
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Gamma'",'last boundary does not wrap');
  await check("(()=>{const e=new WheelEvent('wheel',{deltaX:50,bubbles:true,cancelable:true});[...document.querySelectorAll('.workspace')].find(e=>e.getClientRects().length).dispatchEvent(e);return !e.defaultPrevented})()",'unrelated workspace horizontal scrolling is not captured');
  await space('Alpha');
  await click('.web-preview-docked:not([hidden]) button[aria-label="Close web preview"]');
  await click('.remote-details .file-row[title="/fixture/中文 #.html"]');
  await wait(()=>read("document.querySelector('.web-preview-docked:not([hidden]) .web-preview-address')?.textContent==='中文 #.html'"));
  await check("spaceFixture.calls.some(({cmd,args}) => cmd==='web_preview_layout' && new URL(args.url).searchParams.get('path')==='/fixture/中文 #.html')",'HTML opens through the shared browser with the exact machine path');
  await check("!document.querySelector('iframe.preview-html') && !!document.querySelector('.web-preview-docked:not([hidden]) .preview-design-toggle')",'shared browser exposes design mode for HTML');
  await check("JSON.parse(localStorage.getItem('happiest.sessionOutputs')).some(o=>o.kind==='file' && o.target==='/fixture/中文 #.html')",'HTML stays a file in session outputs');
  await space('Gamma');
  await check("!document.querySelector('.web-preview-docked:not([hidden])')",'HTML follows its Space');
  await space('Alpha');
  await click('.web-preview-docked:not([hidden]) button[aria-label="Open in separate window"]');
  await wait(()=>read("spaceFixture.calls.some(({cmd,args})=>cmd==='open_web_preview_window'&&new URL(args.url).searchParams.get('path')==='/fixture/中文 #.html')"));
  await read(`spaceFixture.emit('web-preview-docked',{url:spaceFixture.calls.find(({cmd})=>cmd==='open_web_preview_window').args.url,source:{machineId:'local',machineName:'This Mac'}})`);
  await wait(()=>read("document.querySelector('.web-preview-docked:not([hidden]) .web-preview-address')?.textContent==='中文 #.html'"));
  await wait(()=>read("!!document.querySelector('.web-preview-docked:not([hidden]) .preview-design-toggle:not(:disabled)')"));
  await click('.web-preview-docked:not([hidden]) button[aria-label="Refresh page"]');
  await wait(()=>read("spaceFixture.calls.some(({cmd,args})=>cmd==='web_preview_action'&&args.action==='refresh')"));
  await click('.web-preview-docked:not([hidden]) button[aria-label="Close web preview"]');
  await settings();
  await read("[...document.querySelectorAll('.settings-nav button')].find(e=>e.textContent.trim()==='Sessions').click()");
  await click('button[aria-label="Delete space Paper"]');
  await click('.management-inline .danger-button');
  await wait(()=>read("![...document.querySelectorAll('.space-switcher button')].some(e=>e.textContent.trim()==='Paper')"));
  await wait(()=>read('Object.keys(spaceFixture.attachments).length===1'));
  await check("!document.querySelector('[data-retained-space=paper]')&&!spaceFixture.owners[spaceFixture.keys[1]]",'deleting a hidden space releases DOM and native ownership');
  await click('dialog[open] .dialog-header button[aria-label="Close"]');
  await space('Alpha');
  await read("[...document.querySelectorAll('.session-row[data-session-key]')].find(e=>e.dataset.sessionKey===spaceFixture.keys[1]).click()");
  await wait(()=>read("!!testEditor('default')&&testEditor('default').state.doc.toString().startsWith('% local draft')"));
  await check("testEditor('last').state.doc.toString().startsWith('% gamma draft')",'deleting a space moves its session without losing either local draft');
  const linkResult=await cdp('Runtime.evaluate',{expression:'testLinks()',returnByValue:true,awaitPromise:true});
  if(linkResult.exceptionDetails)throw Error(linkResult.exceptionDetails.exception?.description);
  const linkCheck=linkResult.result.value;
  if(!linkCheck.swallowed||!linkCheck.ordinaryMouse||linkCheck.links.join('|')!=='https://example.test/a|https://example.test/osc|/tmp/paper.md|file:///tmp/example.ts')throw Error('Terminal mouse routing: '+JSON.stringify(linkCheck));
  await read("[...document.querySelectorAll('.session-more')].find(e=>e.getClientRects().length&&e.getAttribute('aria-label').endsWith('Paper CLI')).click()");
  await read("[...document.querySelectorAll('.session-action-menu:popover-open button')].find(e=>e.textContent.trim()==='Archive session').click()");
  await click('dialog[open] button[type=submit]');
  await wait(()=>read("!document.querySelector('dialog[open]')"));
  await check("!!document.querySelector('.space-navigation > .space-archive')&&!document.querySelector('.space-switcher [title=Archive]')",'Archive has its own icon outside the Space strip');
  await space('Gamma');
  await read("spaceScroll('begin',800,'.session-section');spaceScroll('end')");
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Gamma'",'swiping beyond the final Space skips Archive');
  await read("document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',code:'Tab',altKey:true,bubbles:true,cancelable:true}))");
  await check("document.querySelector('.space-switcher [data-preview=true]')?.textContent.trim()==='Overview'",'keyboard preview wraps to the first Space and skips Archive');
  await read("document.body.dispatchEvent(new KeyboardEvent('keyup',{key:'Alt',code:'AltLeft',bubbles:true}))");
  await click('.space-picker');await click('.space-archive');
  await check("document.querySelector('.space-archive').getAttribute('aria-current')==='page'&&!document.querySelector('.space-switcher [aria-current=true]')",'Archive icon indicates the current view');
  await check("!document.querySelector('.space-session-list').textContent.includes('This space has no sessions yet')",'archive space uses its own empty state');
  await click('.archive-entry');
  await wait(()=>read("document.querySelector('.archive-summary')?.textContent==='Paper archived summary'"));
  await check("!document.querySelector('dialog[open]')&&document.querySelector('.workspace .archive-restore button[type=submit]').disabled",'archive details are inline and require an explicit restore destination');
  await screenshot('archive-summary');
  await read("spaceScroll('begin',-160,'.archive-dashboard');spaceScroll('end')");
  await check("document.querySelector('.space-archive').getAttribute('aria-current')==='page'",'a right swipe stays in Archive');
  await read("spaceScroll('begin',160,'.archive-dashboard')");
  await wait(()=>read("document.querySelector('.space-switcher [data-preview=true]')?.textContent.trim()==='Gamma'"));
  await check("!!document.querySelector('.archive-dashboard .archive-restore')",'trackpad preview retains Archive until release');
  await read("spaceScroll('end')");
  await wait(()=>read("document.querySelector('.space-switcher [aria-current=true]')?.textContent.trim()==='Gamma'"));
  await click('.space-picker');await click('.space-archive');
  await click('.archive-restore .select-trigger');
  await read("[...document.querySelectorAll('.archive-restore [role=option]')].find(e=>e.textContent.trim()==='Gamma').click()");
  await click('.archive-restore button[type=submit]');
  await wait(()=>read("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Gamma'"));
  await check("[...document.querySelectorAll('.session-row')].some(row=>row.dataset.sessionKey===spaceFixture.keys[1])",'restored session appears in the selected space');
  await click('button[aria-label="New session"]');
  await click('dialog[open] .select-trigger[aria-label^="Tie to an existing session"]');
  await read("[...document.querySelectorAll('dialog[open] [role=option]')].find(e=>e.textContent.includes('Gamma CLI')).click()");
  await read("document.querySelector('dialog[open] input[maxlength=\"500\"]').focus()");
  await cdp('Input.insertText',{text:'paper-review'});
  await click('dialog[open] button.pending-button');
  await wait(()=>read("Object.values(spaceFixture.attachments).some(a=>a.sessionId.endsWith('0004'))"));
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Gamma'",'creating a tied session stays in the anchor space');
  await click('button[aria-label="New session"]');
  await click('dialog[open] .session-tied-group input');
  await read("document.querySelector('dialog[open] input[maxlength=\"80\"]').focus()");
  await cdp('Input.insertText',{text:'Review lead'});
  await click('dialog[open] button.pending-button');
  await wait(()=>read("Object.values(spaceFixture.attachments).some(a=>a.sessionId.endsWith('0005'))"));
  await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Gamma'&&spaceFixture.calls.filter(c=>c.cmd==='create_session').at(-1).args.tied.joinExisting",'joining an existing Tied group stays in its non-default space');
  // Returning to a space restores the active Tied group and the sidebar without replaying its entrance.
  await wait(()=>read("!!document.querySelector('.tied-session-block[data-active-tie] .tied-group-meta')"));
  await click('.tied-session-block[data-active-tie] .tied-group-meta');
  await wait(()=>read("!!document.querySelector('.tied-folded-row[aria-current=true][aria-expanded=false]')"));
  await read(`window.gammaAttachment=Object.keys(spaceFixture.attachments).find(id=>spaceFixture.attachments[id].sessionId.endsWith('0005'));
    const scroller=document.querySelector('.sidebar-scroll');scroller.style.maxHeight='24px';
    window.gammaScrolled=false;scroller.addEventListener('scroll',()=>{window.gammaScrolled=true},{once:true});scroller.scrollTop=14;`);
  await wait(()=>read("window.gammaScrolled&&document.querySelector('.sidebar-scroll').scrollTop===14"));
  await space('Alpha');
  await space('Gamma');
  await check("!!document.querySelector('.tied-folded-row[aria-current=true][aria-expanded=false]')",'the active Tied group stays folded after switching spaces');
  await check("document.querySelector('.sidebar-scroll[data-scrolled]')?.scrollTop===14&&!!spaceFixture.attachments[gammaAttachment]",'the sidebar scroll and active terminal attachment are restored');
  await read("document.querySelector('.sidebar-scroll').style.removeProperty('max-height')");
  await screenshot('tied-space-restored-folded');
  await space('Alpha');
  await searchKey('t', { code: 'KeyT', metaKey: true });
  await wait(()=>read("document.activeElement.matches('.session-search input')"));
  await cdp('Input.insertText',{text:'Gamma CLI'});
  await wait(()=>read("document.querySelector('.session-search [role=option]')?.textContent.includes('Gamma CLI')"));
  await searchKey('Enter');
  await wait(()=>read("!!document.querySelector('.tied-session-block[data-active-tie] .tied-group-meta[aria-expanded=true]')"));
  await space('Alpha');
  await space('Gamma');
  await wait(()=>read("!!document.querySelector('.tied-session-block[data-active-tie] .tied-group-meta[aria-expanded=true]')"));
  await check("document.querySelector('.space-session-list').getAnimations().length===0&&getComputedStyle(document.querySelector('.tied-member-strip-track')).transitionDuration==='0s'",'switching does not replay sidebar or Tied member animations');
  await read("spaceFixture.showSpawnRequest=true");
  await click('button[aria-label="Tied settings"]');
  await wait(()=>read("document.querySelectorAll('dialog[open] .tied-spawn-policy input').length===3"));
  await read("window.tiedSwitches=[...document.querySelectorAll('dialog[open] .tied-spawn-policy input')];tiedSwitches[0].click();tiedSwitches[1].click()");
  await check("tiedSwitches[0].checked&&tiedSwitches[1].checked&&tiedSwitches[0].getAttribute('aria-busy')==='true'",'permission switches respond before the machine confirms');
  await wait(()=>read("tiedSwitches.slice(0,2).every(e=>e.checked&&e.getAttribute('aria-busy')==='false')"));
  await check("Object.values(spaceFixture.tiedPolicy).some(ids=>ids.length===2)",'rapid edits save both permissions without losing the first');
  await read("spaceFixture.rejectTiedPolicy=true;tiedSwitches[0].click()");
  await wait(()=>read("document.querySelector('.tied-spawn-policy [role=alert]')?.textContent.includes('Fixture rejected')&&tiedSwitches[0].checked"));
  await read("spaceFixture.rejectTiedPolicy=false");
  await wait(()=>read("!!document.querySelector('dialog[open] .tied-spawn-agents')"));
  await read("[...document.querySelectorAll('dialog[open] .settings-nav button')].find(e=>e.textContent.trim().startsWith('Inbox')).click()");
  await check("[...document.querySelectorAll('dialog[open] .tied-spawn-agents button')].map(e=>e.textContent.trim()).join('|')==='Claude Code|Codex|Antigravity'&&document.querySelector('dialog[open] .tied-spawn-mode').textContent.includes('Open collaboration')",'spawn card names each Agent and previews group-wide communication');
  await screenshot('tied-spawn-agent-names');
  await read("spaceFixture.showSpawnRequest=false");
  await click('dialog[open] .dialog-header button[aria-label="Close"]');
  // Directed collaboration: Monitor drafts the routes, the canvas previews them, applying fills the draft and Save stores it.
  await read("spaceFixture.organize={calls:[],proposal:{}}");
  await click('button[aria-label="Tied settings"]');
  await read("[...document.querySelectorAll('dialog[open] .settings-nav button')].find(e=>e.textContent.trim().startsWith('Collaboration')).click()");
  await read("[...document.querySelectorAll('dialog[open] .tied-graph-section .settings-choices label')].find(e=>e.textContent.includes('Directed')).querySelector('input').click()");
  await wait(()=>read("document.querySelector('dialog[open] .tied-organize-button')?.disabled===false"));
  await check("!document.querySelector('dialog[open] .tied-graph-edge')",'directed mode starts without routes');
  await click('dialog[open] .tied-organize-button');
  await wait(()=>read("spaceFixture.organize.calls.join()==='routes'&&document.querySelector('dialog[open] .tied-organize-button').textContent.includes('organizing')"));
  await check("document.querySelector('dialog[open] .tied-organize-button').disabled",'the button waits while Monitor organizes');
  await read(`window.organizeIds=[spaceFixture.ids[2],...['0004','0005'].map(end=>Object.values(spaceFixture.attachments).find(a=>a.sessionId.endsWith(end)).sessionId)];
    spaceFixture.organize.proposal={at:Date.now()/1000,summary:'Gamma drafts; the reviewers check in turn.',
      routes:[{from:organizeIds[0],to:organizeIds[1],why:'Drafts go to review'},{from:organizeIds[1],to:organizeIds[2],why:'Review lead signs off'},{from:organizeIds[1],to:organizeIds[2]}],
      roles:{[organizeIds[0]]:'Author',[organizeIds[2]]:'Ignored role','codex-gone':'Nobody'}}`);
  await wait(()=>read("!!document.querySelector('dialog[open] .tied-organize-card')"), 'the suggestion arrives with the fast poll');
  await check("document.querySelectorAll('dialog[open] .tied-organize-card li[data-change=added]').length===2&&document.querySelector('dialog[open] .tied-organize-card').textContent.includes('Drafts go to review')",'the suggestion lists each new route with its reason');
  await check("document.querySelectorAll('dialog[open] .tied-graph-edge[data-change=added]').length===2&&!!document.querySelector('dialog[open] .tied-graph-scroll[data-preview]')",'the canvas previews the suggested routes');
  await screenshot('tied-organize-preview');
  await read("document.querySelector('dialog[open] .tied-organize-preview input').click()");
  await wait(()=>read("!document.querySelector('dialog[open] .tied-graph-edge')&&!document.querySelector('dialog[open] .tied-graph-scroll[data-preview]')"));
  await read("document.querySelector('dialog[open] .tied-organize-preview input').click()");
  await click('dialog[open] .tied-organize-card button.primary');
  await wait(()=>read("spaceFixture.organize.calls.join()==='routes,routes_clear'&&!document.querySelector('dialog[open] .tied-organize-card')&&!!document.querySelector('dialog[open] .tied-organize-applied')"));
  await check("document.querySelectorAll('dialog[open] .tied-graph-edge').length===2&&!document.querySelector('dialog[open] .tied-graph-edge[data-change]')",'applying turns the suggestion into editable routes');
  await click('dialog[open] .tied-settings-footer button[type=submit]');
  await wait(()=>read("!document.querySelector('dialog[open]')"));
  await check(`(()=>{const tie=JSON.parse(localStorage.getItem('happiest.spaces')).ties.find(t=>t.members.length===3);
    const key=id=>JSON.stringify(['local',id]);
    return JSON.stringify(tie.routes)===JSON.stringify([{from:key(organizeIds[0]),to:key(organizeIds[1])},{from:key(organizeIds[1]),to:key(organizeIds[2])}])
      &&tie.members.find(m=>m.key===key(organizeIds[2])).role==='Review lead'})()`,'saving stores the applied routes and keeps existing roles');
  await read("spaceFixture.organize=undefined");
  await read("[...document.querySelectorAll('.session-more')].find(e=>e.getClientRects().length&&e.getAttribute('aria-label').endsWith('Gamma CLI')).click()");
  await read("[...document.querySelectorAll('.session-action-menu:popover-open button')].find(e=>e.textContent.trim()==='Archive Tied group').click()");
  await click('dialog[open] button[type=submit]');
  await wait(()=>read("!document.querySelector('dialog[open]')"));
  await click('.space-picker');await click('.space-archive');await click('.archive-entry');
  await wait(()=>read("document.querySelector('.archive-summary')?.textContent==='Tied archive summary'"));
  await check(`['paper-review','Review lead','Check the proof','Prepare the paper for review','Tied settings','Claude Haiku 5.5','review-host'].every(text=>document.querySelector('.archive-dashboard').textContent.includes(text))&&!document.querySelector('dialog[open]')`,'Tied archive displays retained tags, roles, duties and read-only settings');
  await screenshot('tied-archive-dashboard');
  await space('Alpha');
  await read("[...document.querySelectorAll('.session-row')].find(row=>row.dataset.sessionKey===spaceFixture.keys[0]).click()");
  await wait(()=>read("!!document.querySelector('[data-retained-space=default] .terminal-actions')"));
  await settings();
  await check("JSON.stringify([...document.querySelectorAll('dialog[open] .settings-nav button')].map(e=>e.textContent.trim()))===JSON.stringify(['General','Workspace','Sessions','Machines','LAN sync','Plugins','Shortcuts','About'])&&!spaceFixture.calls.some(c=>/skills/i.test(c.cmd||''))",'settings include Workspace and omit Skills and nothing calls the removed Skills command');
  await read("[...document.querySelectorAll('dialog[open] .settings-nav button')].find(e=>e.textContent.trim()==='Plugins').click()");
  await read("[...document.querySelectorAll('dialog[open] .plugin-entry')].find(e=>e.textContent.includes('Experiments')).querySelector('button.compact').click()");
  await click('dialog[open] .dialog-header button[aria-label="Close"]');
  await click('[data-retained-space=default] .experiment-toggle');
  await check("!document.querySelector('[data-retained-space=default] .experiment-toggle').hasAttribute('data-active')",'experiment tracking is off before session consent');
  await screenshot('experiments-inactive');
  await click('.experiment-popover:popover-open input[role=switch]');
  await wait(()=>read("document.querySelector('[data-retained-space=default] .experiment-toggle')?.hasAttribute('data-active')"));
  await click('.experiment-copy-row .select-trigger');
  await read("[...document.querySelectorAll('.experiment-copy-row [role=option]')].find(e=>e.textContent.trim()==='简体中文').click()");
  await wait(()=>read("document.querySelector('.experiment-copy-row .select-trigger')?.textContent.includes('简体中文')"));
  await read("[...document.querySelectorAll('.experiment-popover:popover-open button')].find(e=>e.textContent.trim()==='Copy instructions').click()");
  await wait(()=>read("spaceFixture.clipboard?.includes(spaceFixture.ids[0])&&spaceFixture.clipboard?.includes('--language zh')&&spaceFixture.clipboard?.includes('val_acc=0.71')&&spaceFixture.clipboard?.includes('简体中文')"));
  await screenshot('experiments-active');
  await read("[...document.querySelectorAll('.experiment-popover:popover-open button')].find(e=>e.textContent.trim().startsWith('View experiments')).click()");
  await wait(()=>read("document.querySelectorAll('dialog[open] .experiment-card').length===2"));
  await screenshot('experiments-board');
  await read("document.querySelector('.experiment-search input').focus()");
  await cdp('Input.insertText',{text:'baseline'});
  await wait(()=>read("document.querySelectorAll('.experiment-card').length===1&&document.querySelector('.experiment-card-name').textContent==='Fixture baseline'"));
  await read("spaceFixture.experimentCollectError=true;spaceFixture.batchStart=spaceFixture.calls.length");
  await click('.experiment-update-all');
  await wait(()=>read("document.querySelector('.experiment-update-summary')?.textContent.includes('1 could not be collected')"));
  await check("spaceFixture.calls.slice(spaceFixture.batchStart).filter(c=>c.args?.action==='collect').flatMap(c=>c.args.payload.ids).join() === 'aaff0010-0000-4000-8000-000000000002'&&document.querySelectorAll('.experiment-card').length===1",'batch update respects the search and keeps records when collection fails');
  await read("spaceFixture.experimentCollectError=false");
  await read("(()=>{const input=document.querySelector('.experiment-search input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'');input.dispatchEvent(new Event('input',{bubbles:true}));})()");
  await wait(()=>read("document.querySelectorAll('.experiment-card').length===2"));
  await click('.experiment-update-all');
  await wait(()=>read("document.querySelector('.experiment-update-summary')?.textContent.includes('2 experiments')"));
  await check("spaceFixture.calls.some(c=>c.args?.action==='collect'&&c.args.payload.ids.length===2)",'one board update collects both visible experiments in a single machine request');
  await screenshot('experiments-batch-update');
  await read("[...document.querySelectorAll('dialog[open] input[type=checkbox]')].forEach(element=>element.click())");
  await read("[...document.querySelectorAll('dialog[open] .experiment-board-controls button')].find(e=>e.textContent.trim()==='Compare · 2').click()");
  await wait(()=>read("document.querySelector('dialog[open] table')?.textContent.includes('0.75')"));
  await screenshot('experiments-comparison');
  await click('dialog[open] .dialog-header-back');
  await read("[...document.querySelectorAll('dialog[open] .experiment-card-name')].find(e=>e.textContent.trim()==='Fixture training').click()");
  await wait(()=>read("document.querySelector('dialog[open] .experiment-detail')?.textContent.includes('Accuracy above 0.70')"));
  await check("document.querySelector('.experiment-trajectory progress')?.value===75&&document.querySelector('.experiment-trajectory progress').max===100&&document.querySelector('.experiment-trajectory-target').textContent.includes('Accuracy above 0.70')",'detail shows measured progress alongside the expected endpoint');
  await read("[...document.querySelectorAll('.experiment-detail-tabs button')].find(e=>e.textContent==='Timeline').click()");
  await check("document.querySelectorAll('.experiment-timeline .experiment-timeline-marker').length>=3&&[...document.querySelectorAll('.sidebar-activity')].every(el=>!el.textContent.includes('Fixture training'))&&!document.querySelector('.experiment-sidebar')",'timeline has distinct events and experiment alerts stay out of the sidebar');
  await check("document.querySelector('.experiment-detail .experiment-state').textContent==='Completed'&&document.querySelector('.experiment-timeline').textContent.includes('Exit code 2')&&document.querySelector('.experiment-timeline').textContent.includes('Workload succeeded after the log follower exited.')",'verified experiment outcome is independent of the tracking command exit code');
  await screenshot('experiments-timeline');
  await read("[...document.querySelectorAll('.experiment-detail-tabs button')].find(e=>e.textContent==='Overview').click()");
  await read("[...document.querySelectorAll('dialog[open] .experiment-detail button')].find(e=>e.textContent.trim()==='Update now').click()");
  await wait(()=>read("spaceFixture.calls.some(call=>call.cmd==='experiments_action'&&call.args.action==='analyse'&&call.args.payload.manual&&call.args.payload.context.expect==='Accuracy above 0.70')"));
  await wait(()=>read("!!document.querySelector('.experiment-analysis details')"));
  await click('.experiment-analysis summary');
  await check("document.querySelector('.experiment-analysis details[open] code')?.textContent.includes('loss=1.05')&&spaceFixture.calls.some(c=>c.args?.action==='analyse'&&c.args.payload.language==='en')",'model uses the registered language and displays its captured evidence');
  await screenshot('experiments-detail');
  await wait(()=>read("!document.querySelector('dialog[open] .experiment-detail footer button:disabled')"));
  await read("[...document.querySelectorAll('dialog[open] .experiment-detail footer button')].find(e=>e.textContent.trim()==='Tell Agent').click()");
  try {
    await wait(()=>read("spaceFixture.staged&&!document.querySelector('dialog[open] .experiment-board')||document.querySelector('dialog[open] .detail-inline-error')?.textContent"));
    await check("spaceFixture.staged?.text.includes('acc=0.75')&&spaceFixture.staged?.sessionId===spaceFixture.ids[0]&&!document.querySelector('dialog[open] .experiment-board')",'results staged and board closed');
  } catch(error) {
    throw new Error(error.message+' '+JSON.stringify(await read("({staged:spaceFixture.staged,error:document.querySelector('dialog[open] .detail-inline-error')?.textContent,attachments:Object.values(spaceFixture.attachments).map(a=>[a.sessionId,a.slot]),calls:spaceFixture.calls.slice(-10).map(c=>c.cmd)})")));
  }
  await check("!spaceFixture.writes.some(entry=>entry.data===String.fromCharCode(13))",'telling the Agent stages results without Enter');
  for(const language of ['en','zh']){
    await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/index.html?tailscale&language='+language});
    await wait(()=>read("!!document.querySelector('.settings-toggle')"));
    await settings();
    const tr=(english,chinese)=>language==='en'?english:chinese;
    const button=async(label)=>{await read(`[...document.querySelectorAll('dialog[open] button')].find(e=>e.getClientRects().length&&(e.getAttribute('aria-label')===${JSON.stringify(label)}||e.textContent.trim()===${JSON.stringify(label)})).click()`);await sleep(60);};
    await button(tr('Machines','机器'));await button(tr('Add machine','新增机器'));await button(tr('Add from Tailscale','从 Tailscale 添加'));
    const content=async(text)=>wait(()=>read(`document.querySelector('.tailscale-picker')?.textContent.includes(${JSON.stringify(text)})`));
    await content(tr('Official download','官网下载'));await screenshot('tailscale-missing-'+language);
    await read("spaceFixture.tailscaleState='needsLogin'");await button(tr('Refresh list','刷新列表'));
    await content(tr('Sign in to Tailscale','登录 Tailscale'));await screenshot('tailscale-login-'+language);
    await button(tr('Sign in to Tailscale','登录 Tailscale'));await content('Fixture tailnet');
    await check("document.querySelector('.tailscale-results details')&&!document.querySelector('.tailscale-results details').open&&[...document.querySelectorAll('.tailscale-device button')].some(e=>e.disabled&&e.textContent.includes('Known Workstation'))",'phone devices are collapsed and added machines are marked');
    await content(tr('Offline','离线'));await screenshot('tailscale-running-'+language);
    await read("document.querySelector('.tailscale-search input[type=search]').focus()");
    await cdp('Input.insertText',{text:'Compute'});
    await wait(()=>read("document.querySelectorAll('.tailscale-device').length===1"));
    if(language==='zh')await click('.tailscale-search input[type=checkbox]');
    await click('.tailscale-device button');
    const expected=language==='en'?'compute.example.ts.net':'100.64.0.11';
    await check(`[...document.querySelectorAll('dialog[open] input')].some(e=>e.value===${JSON.stringify(expected)})&&[...document.querySelectorAll('dialog[open] input')].some(e=>e.value==='Compute One')&&document.querySelector('dialog[open] input[type=number]').value==='22'`,'choosing a Tailscale machine prefills the normal add form');
    await screenshot('tailscale-prefill-'+language);
    await check("!spaceFixture.calls.some(c=>c.cmd==='connect'&&c.args.host==='compute.example.ts.net')",'discovery does not initiate SSH');
    await read(`[...document.querySelectorAll('dialog[open] label')].find(e=>e.textContent.trim()===${JSON.stringify(tr('Username','用户名'))}).querySelector('input').focus()`);
    await cdp('Input.insertText',{text:'fixture'});
    await button(tr('Verify host key','核对主机指纹'));
    await wait(()=>read("document.querySelector('dialog[open] .security-notice')?.textContent.includes('SHA256:fixture')"));
    await check("!spaceFixture.calls.some(c=>c.cmd==='connect'&&c.args.username==='fixture'&&c.args.host==='compute.example.ts.net')",'the normal SSH host fingerprint gate remains in effect');
  }
  await cdp('Network.setUserAgentOverride',{platform:'Linux armv8l',userAgent:'Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile Safari/537.36'});
  await cdp('Emulation.setDeviceMetricsOverride',{width:400,height:820,deviceScaleFactor:1,mobile:true});
  await cdp('Page.navigate',{url:warmUrl+'&layout=phone&studio&mirror&rounded'});
  await wait(()=>read("!!document.querySelector('.session-row[data-session-key]')"));
  await open();
  const scaledMirror = "!!document.querySelector('.terminal-mirror .terminal[data-mirror-scale]')";
  await wait(()=>read(scaledMirror));
  // Wait for attachment and renderer initialization, then verify the whole
  // 132-column mirror fits even at a fractional device scale.
  const mirrorFits = `(() => {
    const grid=[...document.querySelectorAll('.terminal-mirror .xterm-screen')].find(e=>e.clientWidth);
    return grid && grid.getBoundingClientRect().right<=grid.closest('.terminal-area > .terminal').getBoundingClientRect().right
      && Object.values(spaceFixture.attachments).some(a=>a.readOnly && a.cols===132);
  })()`;
  await wait(()=>read(mirrorFits));
  await cdp('Emulation.setDeviceMetricsOverride',{width:357,height:780,deviceScaleFactor:2.625,mobile:true});
  await wait(()=>read(mirrorFits));
  await cdp('Emulation.setDeviceMetricsOverride',{width:400,height:820,deviceScaleFactor:1,mobile:true});
  await wait(()=>read(mirrorFits));
  await screenshot('android-mirror-fit');
  await click('.terminal-readonly-notice button');
  await check("!("+scaledMirror+")", "original-size mirror remains available");
  await click('.terminal-readonly-notice button');
  await wait(()=>read(scaledMirror));
  await cdp('Page.navigate',{url:warmUrl+'&overview&approval&layout=phone&studio'});
  await wait(()=>read("!!document.querySelector('.tied-approval-entry')"));
  await click('.tied-approval-entry');
  await wait(()=>read("!!document.querySelector('.tied-inbox-row .primary')"));
  await click('.tied-inbox-row .primary');
  await wait(()=>read("spaceFixture.finished"));
  await check("spaceFixture.attempts===2 && spaceFixture.calls.filter(c=>c.cmd==='terminal_stage_tied').length===2 && !spaceFixture.calls.some(c=>c.cmd==='terminal_auto_tied')","phone uses its own attached terminal and retries refusal");
  console.log("PASS: phone Tied approval retries on the original attachment.");
  // Android appearance is local to this device. Exercise settings and persistence across layouts.
  const tiedPhone=warmUrl+'&overview&pairedOverview&layout=phone&studio&meters&language=zh&rounded';
  await cdp('Page.navigate',{url:tiedPhone});
  await wait(()=>read("document.querySelectorAll('.tied-session-members .session-item').length===4"));
  const memberHeight=(size)=>`[...document.querySelectorAll('.tied-session-block:not([data-active-tie]) .tied-session-members .session-item')].every(item=>
    [item,item.querySelector('.session-row'),item.querySelector('.session-more')].every(el=>el.offsetHeight===${size}))`;
  await check(memberHeight(44),'comfortable single-line members have full-height actions');
  await screenshot('android-comfortable');
  const appearanceChoice=async caption=>{
    await read(`[...document.querySelectorAll('.settings-choices label')].find(x=>x.textContent==='${caption}').click()`);
    await sleep(70);
  };
  const changeRadius=async n=>{
    await read(`(()=>{const slider=document.querySelector('.corner-adjustment input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(slider,${n});
      slider.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await wait(()=>read(`document.querySelector('.corner-adjustment output').textContent==='${n} dp'`));
  };
  const closeGeneral=async()=>{
    await read("document.querySelector('dialog[open]').dispatchEvent(new Event('cancel',{cancelable:true}))");
    await wait(()=>read("document.querySelector('[data-settings-page=general]')?.getClientRects().length"));
    await read("document.querySelector('dialog[open]').dispatchEvent(new Event('cancel',{cancelable:true}))");
    await wait(()=>read("!document.querySelector('dialog[open]')"));
  };
  const panelRadius="getComputedStyle(document.querySelector('.workspace')).borderRadius";
  await settings();
  await click('[data-settings-page=general]');
  await appearanceChoice('紧凑');
  await appearanceChoice('自定义');
  await changeRadius(0);
  await check(panelRadius+"==='0px'","custom radius can reach square corners");
  await changeRadius(22);
  await screenshot('android-appearance');
  await appearanceChoice('自动');
  await check(panelRadius+"==='12px 12px 27px 18px'","automatic mode restores physical insets");
  await appearanceChoice('自定义');
  await check(panelRadius+"==='22px'","manual mode remembers its last radius");
  await closeGeneral();
  await check(memberHeight(36),'compact Tied members and actions occupy 36px each');
  await screenshot('android-compact');
  await click('.tied-session-members .session-more');
  await check("!!document.querySelector('.session-action-menu:popover-open')","compact row action opens its menu");
  await read("document.querySelector(':popover-open').hidePopover()");
  await open();
  await wait(()=>read("!!document.querySelector('.show-terminal .terminal-key-list')"));
  await screenshot('android-custom-terminal');
  await cdp('Emulation.setDeviceMetricsOverride',{width:960,height:650,deviceScaleFactor:1,mobile:true});
  await cdp('Page.navigate',{url:tiedPhone.replace('layout=phone','layout=hd')+'&keepSettings'});
  await wait(()=>read("!!document.querySelector('.layout-hd .tied-session-members .session-row')"));
  await check(memberHeight(36)+" && "+panelRadius+"==='22px'","saved appearance survives restart in HD");
  await open();
  await wait(()=>read("!!document.querySelector('.tied-session-block[data-active-tie] .tied-member-strip')"));
  await check(`document.querySelector('.tied-session-block[data-active-tie] .session-row').offsetHeight===40 &&
    document.querySelector('.tied-session-block[data-active-tie] .tied-member-strip').offsetHeight>=24 &&
    document.querySelector('.tied-session-block:not([data-active-tie]) .session-row').offsetHeight===36`,"active group keeps status strips without stretching inactive rows");
  await screenshot('android-hd-compact');
  await click('.terminal-more');
  await click('.terminal-menu:popover-open button');
  await wait(()=>read("!!document.querySelector('.detail-terminal-overlay[open]')"));
  await check("getComputedStyle(document.querySelector('.detail-terminal-overlay')).borderRadius==='22px'","HD overlay follows custom corners");
  await read("document.documentElement.style.setProperty('--interface-scale','0.8')");
  await check(panelRadius+"==='27.5px'","HD zoom preserves the selected physical radius");
  await cdp('Emulation.setDeviceMetricsOverride',{width:340,height:720,deviceScaleFactor:1,mobile:true});
  await cdp('Page.navigate',{url:warmUrl+'&layout=phone&studio&keepSettings'});
  await wait(()=>read("!!document.querySelector('.layout-phone .session-row .session-meta')"));
  await check(`(()=>{const row=document.querySelector('.session-row[data-session-key]');
    return row.offsetHeight===40 && row.querySelector('.session-meta').offsetWidth>0 && row.scrollWidth<=row.clientWidth})()`,"compact untied sessions retain machine names without overflow");
  console.log("PASS: Android custom corners, auto reset, density, Tied actions and HD persistence.");
  await cdp('Emulation.setDeviceMetricsOverride',{width:400,height:820,deviceScaleFactor:1,mobile:true});
  await cdp('Page.navigate',{url:warmUrl+'&overview&pairedOverview&layout=phone&studio&meters&language=zh'});
  await wait(()=>read("document.querySelectorAll('.session-row[data-session-key]').length>0"));
  await wait(()=>read("spaceFixture.calls.some(c=>c.cmd==='todos_phone_watch')"));
  await check("!document.querySelector('.todos-island')","the phone has no floating Todos island");
  await click('.overview-button');
  await click('.mm-toolbar button'); // Project library and metrics
  await wait(()=>read("document.querySelectorAll('.pc-project').length===4 && !!document.querySelector('[data-metric=attention]') && !!document.querySelector('[data-metric=finished]')"));
  await screenshot('zh-phone');
  if(errors.length)throw Error(errors.join('\n'));
  await check("!document.querySelector('.ov-tabs [data-view=board],.ov-tabs [data-view=outbox],.ov-tabs [data-view=accept]')","the phone tabs have no removed views");
  await screenshot('workflow-phone');
  await click('[data-project="group:tied-0"] .pc-open');
  await click('.pc-node[data-kind=workflow] footer button');
  await wait(()=>read("!!document.querySelector('.co-stack')"));
  await check("!document.querySelector('.co').textContent.includes('Autopilot') && document.querySelector('.co').scrollWidth<=document.querySelector('.co').clientWidth+1","Android workflow editor fits without local automation");
  await screenshot('workflow-phone-group');
  await click('.pc-drawer .pc-close'); await click('.pc-back');
  await click('.pc-inbox');
  await click('.ov-attention .co button');
  await screenshot('workflow-phone-decide');
  await click('.ov-tabs [data-view=all]');
  await click('.ov-open-resources');
  await wait(()=>read("document.querySelector('.or-agent[data-agent=codex]')?.textContent.includes('75%')"));
  await check("document.querySelector('.ov-resources').getBoundingClientRect().top<innerHeight && document.querySelector('.or-machine').textContent.includes('Studio')","phone shortcut opens connected machines and quotas");
  await check("document.querySelector('.or-agent[data-agent=antigravity] .or-row').textContent.includes('Gemini84%92%')","Android Overview uses Gemini windows, not the lower combined reading");
  await screenshot('mobile-resources');
  await click('.pc-drawer .pc-close');
  await click('[data-metric=open]');
  await check("Array.from(document.querySelectorAll('.ov-alert .ov-ignore')).some(button=>{const rect=button.getBoundingClientRect();return rect.top>=0 && rect.bottom<=innerHeight && rect.height>0})","switching from resources brings open tasks into view");
  await click('.ov-ignore');
  await check("document.querySelectorAll('.ov-alert').length===3 && !!document.querySelector('.ov-undo')","mobile task dismissal");
  await click('.ov-undo button');
  await check("document.querySelectorAll('.ov-alert').length===4","mobile task undo");
  await click('.ov-ignore');
  await click('.ov-ignored summary');
  await click('.ov-ignored button');
  await check("document.querySelectorAll('.ov-alert').length===4 && !document.querySelector('.ov-ignored')","mobile restore from ignored list");
  await click('.ov-tabs [data-view=all]');
  await click('.ov-open-agenda');
  await check("document.querySelector('.ov-day header').getBoundingClientRect().top<innerHeight","phone calendar jumps across the feed to today's plan");
  await screenshot('zh-phone-day');
  await click('.pc-drawer .pc-close');
  await click('.pc-inbox');
  await click('.ov-attention .ov-plan');
  await screenshot('zh-phone-writer');
  await click('.ov-entry button');
  await wait(()=>read("document.querySelector('.ov-day').textContent.includes('更新后的计划')"));
  await check("spaceFixture.plan.writerKey===spaceFixture.keys[8] && spaceFixture.plan.instruction.includes('全部城市')","paired phone submits to the shared writer");
  await read(`Object.defineProperty(document,'hidden',{value:true,configurable:true});
    document.dispatchEvent(new Event('visibilitychange'))`);
  await wait(()=>read("!!spaceFixture.pending?.spaces && spaceFixture.calls.some(c=>c.cmd==='todos_unwatch')"));
  await read(`spaceFixture.calls.length=0;
    spaceFixture.background={profiles:[],recent:[],mac:{name:'Studio',username:'demo',address:'192.0.2.5',terminalAccess:true,
      sessions:[{id:'codex-10000000-0000-4000-8000-000000000012',title:'From background',agent:'codex',cwd:'/fixture'}]}};
    delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))`);
  await wait(()=>read("localStorage.getItem('happiest.syncMacSessions')?.includes('From background') && spaceFixture.calls.some(c=>c.cmd==='todos_phone_watch')"));
  await check("!spaceFixture.calls.some(c=>c.args.request?.op==='mac_terminal') && spaceFixture.calls.some(c=>c.args.request?.op==='sync_workspace')","cached sessions restore without granting terminal access and live sync resumes");
  console.log("PASS: Android Overview, shared writer, hidden workspace handoff and offline cache restore.");
  await cdp('Page.navigate',{url:warmUrl+'&layout=phone&studio&meters&rounded'});
  await wait(()=>read("document.querySelectorAll('.session-row[data-session-key]').length===6"));
  await check("!!document.querySelector('.mobile-workbench .sidebar-toolbar .space-picker') && document.querySelectorAll('.space-dots button').length===3 && !spaceFixture.calls.some(c=>c.cmd==='android_workbench')", 'Android uses the shared sidebar directly');
  await click('.overview-button');
  await wait(()=>read("!!document.querySelector('.overview-side .ov-body')"));
  await check("document.querySelector('.ov-body').scrollWidth<=innerWidth && !document.querySelector('.sidebar .session-row')","phone renders the overview inline");
  await screenshot('overview-phone');
  await click('.ov-open-agenda');
  await check("document.querySelector('.ov-writer').getBoundingClientRect().top<innerHeight","phone calendar jumps to Todos");
  await click('.pc-drawer .pc-close');
  await click('.ov-head button:first-child');
  await wait(()=>read("document.querySelectorAll('.session-row[data-session-key]').length===6"));
  await wait(()=>read("document.querySelectorAll('.space-strip .quota-bar:not([data-unknown])').length===6"));
  const barColor = "spaceFixture.calls.filter(c=>c.cmd==='android_system_bars').at(-1)?.args.background";
  await wait(()=>read(barColor+"===0x242425"));
  await check("getComputedStyle(document.querySelector('.workspace')).borderRadius==='12px 12px 27px 18px'",'Android follows only the bottom corners in portrait');
  await click('.space-quota-button[data-agent=antigravity]');
  await check(`(() => {
    const button=document.querySelector('.space-quota-button[data-agent=antigravity]');
    const panel=document.querySelector('.space-quota-popover:popover-open');
    return [...button.querySelectorAll('.quota-bar i')].map(el=>el.style.width).join(',')==='84%,92%' &&
      panel.querySelector('header').textContent.includes('Gemini') && panel.textContent.includes('Claude and GPT models');
  })()`, 'Android shows Gemini in the strip and preserves other groups in details');
  await screenshot('android-gemini');
  await read("document.querySelector(':popover-open').hidePopover()");
  await click('.space-quota-button');
  await check("!!document.querySelector('.space-quota-popover:popover-open li')", 'tap shows machine limits');
  await read("document.querySelector(':popover-open').hidePopover()");
  await click('.session-item:last-child .session-more');
  await check("document.querySelector('.session-action-menu:popover-open').getBoundingClientRect().bottom<=innerHeight-7", 'the last session menu fits above the navigation bar');
  await read("document.querySelector(':popover-open').hidePopover()");
  await click('.sidebar-tools > .command-entry');
  await wait(()=>read("!!document.querySelector('dialog[open] .session-search-result')"));
  await read("document.querySelector('dialog[open]').dispatchEvent(new Event('cancel',{cancelable:true}))");
  await open();
  await wait(()=>read("!!document.querySelector('.show-terminal .terminal-key-list button:nth-child(3):enabled')"));
  const gridFits = `(() => {
    const grid=[...document.querySelectorAll('.terminal-area.has-session:not(.terminal-mirror) .xterm-screen')].find(e=>e.clientWidth);
    if (!grid) return false;
    const r=grid.getBoundingClientRect(), host=grid.closest('.terminal-area > .terminal').getBoundingClientRect();
    return r.width>100 && r.left>=host.left-0.5 && r.right<=host.right+0.5;
  })()`;
  await wait(()=>read(gridFits));
  await screenshot('android-rounded');
  await cdp('Emulation.setDeviceMetricsOverride',{width:353,height:775,deviceScaleFactor:2.625,mobile:true});
  await wait(()=>read(gridFits));
  await cdp('Emulation.setDeviceMetricsOverride',{width:400,height:820,deviceScaleFactor:1,mobile:true});
  await wait(()=>read(gridFits));
  await read("spaceFixture.corners=[];window.dispatchEvent(new Event('resize'))");
  await wait(()=>read("getComputedStyle(document.querySelector('.workspace')).borderRadius==='12px'"));
  await read("spaceFixture.corners=[32,36,0,0];window.dispatchEvent(new Event('resize'))");
  await wait(()=>read("getComputedStyle(document.querySelector('.workspace')).borderRadius==='12px'"));
  await click('.terminal-more');
  await check("document.querySelectorAll('.terminal-menu:popover-open button').length===3", 'terminal actions stay accessible in a single menu');
  await read("document.querySelector(':popover-open').hidePopover()");
  await click('.terminal-key-list button:nth-child(3)');
  await wait(()=>read("spaceFixture.calls.some(c=>c.cmd==='terminal_input' && c.args.data===String.fromCharCode(27))"));
  await click('.terminal-title .back');
  await wait(()=>read("!document.querySelector('.show-terminal')"));
  await check("spaceFixture.calls.filter(c=>c.cmd==='terminal_input' && c.args.data===String.fromCharCode(27)).length===1", 'Esc reaches the Android terminal exactly once');
  await click('.space-dots button:nth-child(2)');
  await wait(()=>read("document.querySelector('.space-picker .space-name').textContent==='Paper'"));
  await wait(()=>read(barColor+"===0x2c3434"));
  await cdp('Page.navigate',{url:warmUrl+'&layout=phone&studio&meters&expiredGemini&theme=light'});
  await wait(()=>read("document.querySelector('.space-quota-button[data-agent=antigravity]')?.ariaLabel.includes('92% remaining')"));
  await check("document.querySelector('.space-quota-button[data-agent=antigravity] .quota-bar').hasAttribute('data-unknown')","expired Gemini window never borrows a different model's limit");
  await wait(()=>read(barColor+">0xcccccc"));
  await check("getComputedStyle(document.querySelector('.workspace')).borderRadius==='12px'","missing Android corner data falls back to the existing panel radius");
  console.log('PASS: Android WebView sidebar, limits, search, terminal keys and Space switching.');
  // HD details share the terminal's grid cell even when Spaces retain separate DOM trees.
  await cdp('Emulation.setDeviceMetricsOverride',{width:1160,height:820,deviceScaleFactor:1,mobile:true});
  await cdp('Page.navigate',{url:warmUrl+'&layout=hd&studio&meters&rounded'});
  await wait(()=>read("!!document.querySelector('.mobile-workbench.layout-hd .session-row[data-session-key]')"));
  await open();
  await wait(()=>read("!!document.querySelector('.terminal-pane[data-link=live] .xterm')"));
  await read("window.hdScreen=document.querySelector('.terminal-pane[data-link=live] .xterm');window.hdId=Object.keys(spaceFixture.attachments)[0];window.hdRect=hdScreen.closest('.workspace').getBoundingClientRect()");
  const hdDetails = async () => {
    await click('.terminal-more');
    await click('.terminal-menu:popover-open button');
    await wait(()=>read("!!document.querySelector('dialog[open] .remote-details')"));
  };
  const hdOverlay = `(() => {
    const panel=document.querySelector('.detail-terminal-overlay[open]');
    const workspace=hdScreen.closest('.workspace');
    const sidebar=document.querySelector('.sidebar').getBoundingClientRect();
    const bounds=workspace.getBoundingClientRect();
    return panel && workspace.inert && getComputedStyle(workspace).visibility==='hidden' &&
      sidebar.height>innerHeight-2 && sidebar.right<=bounds.left && bounds.height>innerHeight-24 &&
      ['left','top','width','height'].every(k=>Math.abs(bounds[k]-panel.getBoundingClientRect()[k])<1);
  })()`;
  const hdRestored = `!document.querySelector('dialog[open]') && hdScreen===document.querySelector('.terminal-pane[data-link=live] .xterm') &&
    !hdScreen.closest('.workspace').inert && getComputedStyle(hdScreen).visibility==='visible' && !!spaceFixture.attachments[hdId]`;
  const hdFile = '.remote-details .file-row[title="/fixture/sample.py"]';
  await hdDetails();
  await check("['.workspace','.detail-terminal-overlay'].every(s=>getComputedStyle(document.querySelector(s)).borderRadius==='12px 19px 27px 12px')","HD keeps the two inside corners aligned with the sidebar");
  await read("[...document.querySelectorAll('dialog[open] .detail-tabs button')].find(e=>e.textContent.trim()==='Files').click()");
  await wait(()=>read("!!document.querySelector('.remote-details .file-row')"));
  await check(hdOverlay+" && Math.abs(hdRect.width-hdScreen.closest('.workspace').getBoundingClientRect().width)<1",'HD file list covers the original terminal without moving the sidebar');
  await screenshot('hd-files');
  await click(hdFile);
  await wait(()=>read("!!document.querySelector('.preview-code .code-keyword')"));
  await check(hdOverlay+" && !document.querySelector('.file-entries').getClientRects().length",'HD preview hides the directory and terminal');
  await screenshot('hd-preview');
  await click('.file-preview button[aria-label="Back to list"]');
  await check("!document.querySelector('.file-preview') && !!document.querySelector('.file-row')",'folder button restores the directory inside the overlay');
  await click(hdFile);
  await click('.file-preview button[aria-label="Back to terminal"]');
  await wait(()=>read(hdRestored));
  await hdDetails();
  await wait(()=>read("!!document.querySelector('.file-preview')"));
  for (const [width,height] of [[820,1160],[640,850],[510,800],[1160,820]]) {
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
    await wait(()=>read(width>600?hdOverlay:"!!document.querySelector('.android-detail-page:modal .file-preview')"));
    await check("document.querySelector('.file-preview-name').clientWidth>80 && document.querySelector('.file-preview-actions').getBoundingClientRect().right<=innerWidth",'HD file title and actions fit at '+width);
    if (width===640) await screenshot('hd-narrow-preview');
  }
  await read("spaceFixture.data(hdId,'behind-preview');spaceFixture.calls.find(c=>c.cmd==='plugin:app|register_listener' && c.args.event==='back-button').args.handler.onmessage({canGoBack:false})");
  await wait(()=>read(hdRestored+" && visibleTerminalText(hdScreen).includes('behind-preview')"));
  await check("spaceFixture.calls.filter(c=>c.cmd==='attach').length===1 && !spaceFixture.calls.some(c=>c.cmd==='detach'||(c.cmd==='android_back'&&c.args.background))",'Android Back restores the live terminal without reconnect or backgrounding');
  await screenshot('hd-terminal-restored');
  console.log('PASS: HD file overlay, portrait and narrow layouts, list, header and Android Back, and retained terminal output.');
  for(const layout of ['phone','hd']){
    await cdp('Emulation.setDeviceMetricsOverride',{width:layout==='phone'?400:1160,height:820,deviceScaleFactor:1,mobile:true});
    const fresh = layout === 'phone';
    await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/index.html?layout='+layout+'&vh='+(fresh?'login':'restore')});
    const openMobileAccount = async () => {
      await wait(()=>read("!!document.querySelector('.settings-toggle')"));
      await settings();
      await clickDialogText('Plugins');
      await clickDialogText('Very Happy');
    };
    if (fresh) {
      await wait(()=>read("!!document.querySelector('.mobile-welcome .mobile-account')"));
      await check("document.querySelector('.mobile-welcome .mobile-workspace')?.innerText.trim()==='Remote workspace'", "unpaired Android shows direct workspace setup");
      await click('.mobile-welcome .mobile-account');
      await wait(()=>read("!!document.querySelector('input[name=username]')"));
      await read("spaceFixture.vhBlocked=true");
      await clickDialogText('Continue with Google');
      await wait(()=>read("!!document.querySelector('.vh-access[open]') && document.querySelector('.plugin-card .form-error')?.textContent.includes('403')"));
      await check("!spaceFixture.calls.some(c=>c.cmd==='open_web_link')", "blocked pairing does not open an unusable approval tab");
      await screenshot('vh-phone-network');
      await read("document.querySelector('input[name=networkPass]').value='fixture-grant'");
      await clickDialogText('Verify access');
      await wait(()=>read("document.querySelector('.plugin-card')?.textContent.includes('Network access verified')"));
      await check("!document.querySelector('input[name=networkPass]').value && !JSON.stringify(localStorage).includes('fixture-grant')","access pass not retained in the form or local storage");
      await read("document.querySelector('input[name=username]').value='fixture';document.querySelector('input[name=password]').value='fixture-pass'");
      await clickDialogText('Sign in');
      await wait(()=>read("spaceFixture.calls.some(c=>c.cmd==='vh_account'&&c.args.action==='login'&&c.args.username==='fixture'&&c.args.password==='fixture-pass')"));
    } else {
      await openMobileAccount();
      await wait(()=>read("spaceFixture.calls.some(c=>c.cmd==='vh_account'&&c.args.action==='restore')"));
    }
    await clickDialogText('Remote Mac');
    await clickDialogText('Files');
    await wait(()=>read("spaceFixture.calls.some(c=>c.cmd==='remote_directory'&&c.args.machineId==='vh:remote')"));
    await returnToPlugin();
    await openMobileAccount();
    await clickDialogText('Reconnect and refresh machines');
    await wait(()=>read("spaceFixture.calls.filter(c=>c.cmd==='vh_bind'&&c.args.ids.includes('remote')).length>=2"));
    await clickDialogText('Sign out and remove credentials');
    await wait(()=>read("!localStorage.getItem('happiest.veryHappy.enabled')&&spaceFixture.calls.some(c=>c.cmd==='vh_bind'&&!c.args.ids.length)&&!!document.querySelector('input[name=username]')"));
    console.log('PASS: unpaired '+layout+' Very Happy account, remote files, refresh and sign-out.');
    await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/index.html?layout='+layout});
    await wait(()=>read(`!!document.querySelector('.mobile-workbench.layout-${layout} .space-archive')`));
    await click('.space-picker');await click('.space-archive');
    await check("!!document.querySelector('.archive-list')&&!document.querySelector('.space-switcher [title=Archive]')",layout+': Archive remains separate');
    await click('.archive-entry');
    await wait(()=>read("document.querySelector('.archive-dashboard .archive-restore')?.getClientRects().length>0"));
    await screenshot('archive-android-'+layout);
    await read(`(()=>{const panel=document.querySelector('.archive-dashboard');const touch=x=>new Touch({identifier:3,target:panel,clientX:x,clientY:150});panel.dispatchEvent(new TouchEvent('touchstart',{touches:[touch(180)],bubbles:true}));panel.dispatchEvent(new TouchEvent('touchend',{changedTouches:[touch(50)],bubbles:true,cancelable:true}));})()`);
    await wait(()=>read("document.querySelector('.space-switcher [aria-current=true]')?.textContent.trim()==='Gamma'"));
    await space('Paper');
    const swipe=`(()=>{const panel=document.querySelector('.session-section');const touch=x=>new Touch({identifier:7,target:panel,clientX:x,clientY:150});panel.dispatchEvent(new TouchEvent('touchstart',{touches:[touch(180)],bubbles:true}));panel.dispatchEvent(new TouchEvent('touchend',{changedTouches:[touch(55)],bubbles:true,cancelable:true}));})()`;
    await read(swipe);
    await wait(()=>read("document.querySelector('.space-switcher [aria-current=true]')?.textContent.trim()==='Gamma'"));
    await read(swipe);
    await check("document.querySelector('.space-switcher [aria-current=true]').textContent.trim()==='Gamma'",layout+': swipe skips Archive at the final Space');
  }
  await cdp('Emulation.setDeviceMetricsOverride',{width:400,height:820,deviceScaleFactor:1,mobile:true});
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/index.html?layout=phone&tailscale=phone'});
  await wait(()=>read("!!document.querySelector('.settings-toggle')"));
  await settings();
  await click('[data-settings-page=machines]');
  await read("[...document.querySelectorAll('dialog[open] .machine-row')].find(e=>e.textContent.includes('Known Workstation')).click()");
  await wait(()=>read("!!document.querySelector('dialog[open] .connection-target')"));
  await read("[...document.querySelectorAll('dialog[open] button')].find(e=>e.getAttribute('aria-label')==='Verify host key').click()");
  await wait(()=>read("document.querySelector('dialog[open] .form-error')?.textContent.includes('Tailscale is connected on this phone')"));
  await check("!spaceFixture.calls.some(c=>c.cmd.startsWith('tailscale_'))",'Android uses the synced profile without reading the Tailscale client');
  await cdp('Page.navigate',{url:'http://127.0.0.1:'+server.address().port+'/index.html?layout=phone&experiments'});
  await wait(()=>read("!!document.querySelector('.brand .experiment-toggle')"));
  await click('.brand .experiment-toggle');
  await read("[...document.querySelectorAll('.experiment-popover:popover-open button')].find(e=>e.textContent.trim().startsWith('View experiments')).click()");
  await read("[...document.querySelectorAll('dialog[open] .experiment-board-controls button')].find(e=>e.textContent.trim()==='All').click()");
  await wait(()=>read("!!document.querySelector('dialog[open] .experiment-card')"));
  await check("!spaceFixture.calls.some(c=>c.cmd==='experiments_action')&&![...document.querySelectorAll('dialog[open] button')].some(e=>e.textContent.trim()==='Update now')",'Android only displays records supplied by its paired Mac');
  await screenshot('experiments-android');
  if(errors.length)throw Error(errors.join('\n'));
  console.log('PASS: retained attachments, terminal/split layout, docked details/input, TeX drafts/undo/find, PDF bitmap/zoom/layout, PDF notes and proposal delivery, ownership takeover, space deletion, swipe captions, terminal links, archive/restore and Tied creation.');
  console.log('Screenshots: '+artifacts);
  }
  completed=true;
} finally {ws?.close();chrome.kill();await new Promise(r=>server.close(r));if(completed&&artifacts!==root)await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:150});else console.log('Fixture: '+root);}
