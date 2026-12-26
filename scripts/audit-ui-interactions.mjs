// Optional, read-only UI audit. Run from the repository root with node scripts/audit-ui-interactions.mjs.
// Exit 1 for product regressions (all checks run), 2 for broken fixtures. No terminal or external service.
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const root = await mkdtemp(join(tmpdir(), 'happiest-ui-audit-'));
const output = process.env.HAPPIEST_TEST_ARTIFACTS && resolve(process.env.HAPPIEST_TEST_ARTIFACTS);
const binary = process.env.HAPPIEST_TEST_BROWSER || join(homedir(),
  'Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell');
const results = [];
let chrome, socket;
const fixture = `
  import './src/style.css';
  import './src/desktop.css';
  import './src/phone-workbench.css';
  import './src/coordination.css';
  import './src/preview-design.css';
  import { createRoot } from 'react-dom/client';
  import { useState } from 'react';
  import { DesignTargetPicker } from './src/design-target-picker';
  import { RoomPanel } from './src/tied-room-panel';
  const params = new URLSearchParams(location.search);
  const targets = [
    {key:'source', title:'Frontend polish', group:'Pinned', space:'Work'},
    {key:'review', title:'Reviewer', group:'Paper', space:'Work'}
  ];
  window.changes = [];
  function Picker() {
    const [target,setTarget] = useState('source');
    const [items,update] = useState(targets);
    window.updateTargets = keys => update(keys.map(id => targets.find(t => t.key === id)));
    return <DesignTargetPicker targets={items} value={target} onChange={key => {
      window.changes.push(key);
      setTarget(key);
    }} />;
  }
  function Room() {
    const {ids,overviewData} = window.spaceFixture;
    const sessions = ids.slice(2,4).map((id,i) => ({id,agent:'codex',activity:'idle',title:i?'Review':'Lead'}));
    const lookup = {sessions,keyOf:s=>'local:'+s.id,titleOf:s=>s.title};
    const group = {id:'tied-1',tags:['Paper'],members:sessions.map(s=>({key:lookup.keyOf(s),role:s.title}))};
    return <RoomPanel group={group} lookup={lookup} inbox={overviewData[group.id]} current={lookup.keyOf(sessions[0])}
      call={async()=>{ throw Error('unexpected write'); }} open={()=>{}} close={()=>{}} panelRef={{current:null}} />;
  }
  const html = document.documentElement;
  html.dataset.theme = params.get('theme') || 'dark';
  html.dataset[params.has('room')?'mobile':'desktop'] = '';
  createRoot(document.querySelector('#root')).render(params.has('room') ? <Room/> : <Picker/>);
`;

async function compile() {
  await copyFile('scripts/fixtures/space-workspaces.js', join(root,'seed.js'));
  if (process.argv.includes('--surfaces') || process.argv.includes('--artifacts')) {
    const { seedSurfaces } = await import('./fixtures/audit-panel-surfaces.mjs');
    const { seedArtifacts } = await import('./fixtures/audit-room-artifacts.mjs');
    const seed = join(root,'seed.js');
    await writeFile(seed, await readFile(seed,'utf8') + '\n;(' + seedSurfaces + ')();');
    if (process.argv.includes('--artifacts')) await writeFile(seed, await readFile(seed,'utf8') + '\n;(' + seedArtifacts + ')();');
    await copyFile('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', join(root,'pdf.worker.min.mjs'));
  }
  if (process.argv.includes('--spawn')) {
    const { seedSpawn } = await import('./fixtures/audit-spawn.mjs');
    const seed = join(root,'seed.js');
    await writeFile(seed, await readFile(seed,'utf8') + '\n;(' + seedSpawn + ')();');
  }
  await copyFile('scripts/fixtures/ui-coverage-overlay.js', join(root,'overlay.js'));
  await copyFile('public/happiest.svg', join(root,'happiest.svg'));
  await cp('public/agents', join(root,'agents'), {recursive:true});
  for (const name of ['components','settings']) {
    const contents = name === 'settings' ? "import './src/main'" : fixture;
    await build({
      stdin: {contents, loader:'tsx', resolveDir:process.cwd()}, outfile:join(root,name+'.js'),
      bundle:true, jsx:'automatic', format:'iife', logLevel:'error',
      define:{'process.env.NODE_ENV':'"production"','import.meta.env.VITE_HAPPIEST_MOBILE_LAYOUT':'"phone"'},
      loader:{'.woff2':'empty','.woff':'empty','.ttf':'empty','.svg':'dataurl','.png':'dataurl'},
      plugins:[{name:'no-pdf-worker',setup(b) {
        b.onResolve({filter:/\?url$/},()=>({path:'empty',namespace:'worker'}));
        b.onLoad({filter:/.*/,namespace:'worker'},()=>({contents:process.argv.includes('--surfaces') || process.argv.includes('--artifacts')
          ? "export default './pdf.worker.min.mjs'" : "export default ''"}));
      }}],
    });
    // file:// has no server root. Resolve production image URLs inside this isolated fixture.
    const bundle = join(root,name+'.js');
    await writeFile(bundle,(await readFile(bundle,'utf8')).replaceAll('"/happiest.svg"', '"./happiest.svg"').replaceAll('/agents/${agent}.svg','./agents/${agent}.svg'));
    await writeFile(join(root,name+'.html'), `<!doctype html><meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <link rel="stylesheet" href="${name}.css"><div id="root"></div>
      <script src="seed.js"></script><script src="overlay.js"></script><script src="${name}.js"></script>`);
  }
}

async function waitFor(fn, label) {
  for (let i=0; i<160; i++) {
    const result = await fn();
    if (result) return result;
    await sleep(40);
  }
  throw Error('Timed out waiting for '+label);
}

async function browser() {
  const profile = join(root,'profile');
  chrome = spawn(binary, ['--headless','--disable-gpu','--allow-file-access-from-files','--remote-debugging-port=0',
    '--user-data-dir='+profile,'about:blank'], {stdio:'ignore'});
  await once(chrome,'spawn');
  const port = (await waitFor(()=>readFile(join(profile,'DevToolsActivePort'),'utf8').catch(()=>null),'headless port')).split('\n')[0];
  const pages = await (await fetch('http://127.0.0.1:'+port+'/json')).json();
  socket = new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
  await once(socket,'open');
  let seq = 0;
  const pending = new Map();
  socket.addEventListener('message',event=>{
    const message = JSON.parse(event.data);
    pending.get(message.id)?.(message);
  });
  return (method,params={})=>new Promise((ok,fail)=>{
    const id = ++seq;
    const timer = setTimeout(()=>{pending.delete(id);fail(Error(method+' timeout'));},10000);
    pending.set(id,m=>{
      clearTimeout(timer);
      pending.delete(id);
      if (m.error) fail(Error(m.error.message)); else ok(m.result);
    });
    socket.send(JSON.stringify({id,method,params}));
  });
}

try {
  if (output) await mkdir(output,{recursive:true});
  await compile();
  const cdp = await browser();
  const read = async expression=>{
    const r = await cdp('Runtime.evaluate',{expression,returnByValue:true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const visible = selector=>waitFor(()=>read(`!!document.querySelector(${JSON.stringify(selector)})?.getClientRects().length`),selector);
  async function click(selector) {
    await visible(selector);
    await read(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await sleep(90);
  }
  async function page(name, query, width, height, mobile=false) {
    await cdp('Network.setUserAgentOverride',mobile ?
      {platform:'Linux armv8l',userAgent:'Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile Safari/537.36'} :
      {platform:'MacIntel',userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36'});
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
    const url = pathToFileURL(join(root,name+'.html')).href+'?'+query;
    await cdp('Page.navigate',{url});
    await waitFor(()=>read(`location.href===${JSON.stringify(url)} && document.readyState==="complete"`),'page load');
  }
  async function record(name, pass, observed) {
    console.log(pass?'PASS':'FAIL',name,JSON.stringify(observed));
    results.push({name,pass,observed});
    if (output) {
      const shot = await cdp('Page.captureScreenshot',{format:'png'});
      await writeFile(join(output,name+'.png'),Buffer.from(shot.data,'base64'));
    }
  }
  const enter = async (isComposing,keyCode)=>{
    await read(`document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{
      key:"Enter",code:"Enter",bubbles:true,cancelable:true,isComposing:${isComposing},keyCode:${keyCode}}))`);
    await sleep(80);
    return read(`({changes:window.changes,active:document.activeElement.className,
      searching:document.activeElement.matches('.design-target-search input'),open:!!document.querySelector('.design-target-menu')})`);
  };
  // Test both composition signals separately. A genuine Enter after composition must still work.
  for (const [isComposing,code] of [[true,13],[false,229],[false,13]]) {
    const composing = isComposing || code===229;
    await page('components','language=zh&theme=dark&test='+code+isComposing,520,620);
    await click('.design-target-button');
    await waitFor(()=>read("document.activeElement?.matches('.design-target-search input')"),'target focus');
    await cdp('Input.insertText',{text:'paper rev'});
    await waitFor(()=>read("document.querySelectorAll('.design-target-option').length===1"),'one target');
    const r = await enter(isComposing,code);
    const passed = composing ? r.searching && r.open && !r.changes.length : !r.open && r.changes.join()==='review';
    await record('target-'+(isComposing?'composing':code),passed,r);
  }
  for (const [width,height] of [[412,900],[360,463]]) {
    await page('components','overview&room&layout=phone&language=zh&size='+width,width,height,true);
    await visible('dialog[open] .room-composer');
    await sleep(80);
    await read("document.querySelector('.room-compose-toggle[aria-expanded=false]')?.click()");
    await visible('dialog[open] .room-composer textarea');
    await sleep(240);
    const boxes = await read(`(() => {
      const rect = s=>document.querySelector(s).getBoundingClientRect();
      const dialog=document.querySelector('dialog[open]');
      return {viewport:innerHeight,drawerBottom:rect('dialog[open]').bottom,overflow:dialog.scrollHeight-dialog.clientHeight,
        bodyHeight:rect('.room-panel-scroll').height,composerBottom:rect('.room-composer').bottom};
    })()`);
    await record('room-'+width,boxes.overflow<=1 && boxes.bodyHeight>=120 &&
      boxes.composerBottom<=Math.min(boxes.drawerBottom,boxes.viewport)+1,boxes);
  }

  await page('settings','warm&language=en',1030,535);
  await click('.toolbar-more');
  await click('.tools-panel .settings-toggle');
  await click('dialog[open] .select-trigger');
  await visible('.select-menu:popover-open');
  const measure=()=>read(`(() => {
    const trigger=document.querySelector('dialog[open] .select-trigger').getBoundingClientRect();
    const menu=document.querySelector('.select-menu:popover-open')?.getBoundingClientRect();
    return {trigger:trigger.y,top:menu?.top,bottom:menu?.bottom,
      gap:menu?Math.min(Math.abs(menu.bottom-trigger.top),Math.abs(menu.top-trigger.bottom)):null};
  })()`);
  const before=await measure();
  // Scroll the nearest scrollable ancestor, not the popover's own list.
  await read(`(() => {
    let node=document.querySelector('dialog[open] .select-trigger').parentElement;
    while (node && !(node.scrollHeight>node.clientHeight+1 && /auto|scroll/.test(getComputedStyle(node).overflowY))) node=node.parentElement;
    if (!node) throw Error("Settings fixture must have a scrollable ancestor");
    node.scrollTop=140;
  })()`);
  await sleep(220);
  const after=await measure();
  if (Math.abs(before.trigger-after.trigger)<10) throw Error('Settings fixture did not move the anchor');
  await record('select-scroll',before.gap<=8 && (after.gap===null || after.gap<=8),{before,after});
  if (process.argv.includes('--shared')) {
    const { auditSharedControls } = await import('./fixtures/audit-shared-controls.mjs');
    await auditSharedControls({page, click, read, record, visible, waitFor, cdp, enter});
  }
  if (process.argv.includes('--rotation')) {
    const { auditRotationFocus } = await import('./fixtures/audit-rotation-focus.mjs');
    await auditRotationFocus({page, click, read, record, visible, waitFor, cdp});
  }
  if (process.argv.includes('--spawn')) {
    const { auditSpawn } = await import('./fixtures/audit-spawn.mjs');
    await auditSpawn({page, click, read, record, visible, waitFor});
  }
  if (process.argv.includes('--surfaces')) {
    const { auditSurfaces } = await import('./fixtures/audit-panel-surfaces.mjs');
    await auditSurfaces({page, click, read, record, visible, waitFor, cdp});
  }
  if (process.argv.includes('--artifacts')) {
    const { auditArtifacts } = await import('./fixtures/audit-room-artifacts.mjs');
    await auditArtifacts({page, click, read, record, visible, waitFor, cdp});
  }
  if (results.some(r=>!r.pass)) process.exitCode=1;
} catch (error) {
  console.error('FIXTURE ERROR',error);
  process.exitCode=2;
} finally {
  socket?.close();
  if (chrome?.pid && chrome.exitCode===null && chrome.signalCode===null) {
    const exited=once(chrome,'exit');
    chrome.kill();
    await exited;
  }
  if (output) await writeFile(join(output,'measurements.json'), JSON.stringify(results,null,2)+'\n');
  await rm(root,{recursive:true,force:true,maxRetries:4});
}
