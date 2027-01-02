// Exercise the Android WebView -> RoomCall payloads against the actual helper, in a throwaway HOME.
import { execFileSync } from 'node:child_process';
const seed = String.raw`
import runpy, sys, json, uuid, shutil
from pathlib import Path
r=runpy.run_path('scripts/test-tied-room.py')['Room']()
r.setUp()
r.open()
r.artifact=Path(sys.argv[1]+'.md')
r.artifact.write_text('Draft')
task=r.new_task(r.lead,r.dev)
r.ok(r.dev,'task','take',task)
for kind,title,args in [
 ('confirm','继续整理报告？',[]), ('choose','选择报告格式',['--option','PDF','--option','HTML',
    '--ref-text','报告摘要','**摘要**\n\n|方案|页数|\n|---|---|\n|PDF|12|','--item-ref','1',str(r.artifact),'排版说明']),
 ('questions','确认目标',['--question','报告给谁看？']), ('checklist','选择章节',['--item','引言','--item','结论']),
 ('verdicts','逐项核对',['--item','保留附录']),('compare','选用哪个版本？',['--left',str(r.artifact),'--right',str(r.artifact)])]:
    r.ok(r.dev,'ask','--task',task,'--kind',kind,'--title',title,*args)
target=str(uuid.uuid4())
r.app('bridge_sync',{'name':'','targets':{},'issuedAt':1,'coord':{'grants':{target:'scope'},
 'updates':[{'id':target,'name':'Review','roomId':'','lead':r.dev,'grant':'scope','members':[{'id':r.dev}]}]}})
r.ok(r.lead,'coord','open-room','--group',target,'--goal','复核报告')
print(json.dumps(dict(group=r.group,room=r.room())))
shutil.copytree(r.home,sys.argv[1],dirs_exist_ok=True)
r.tearDown()
`;
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';

const root = await mkdtemp(join(tmpdir(), 'happiest-meeting-ui-'));
const artifacts = resolve(process.env.HAPPIEST_TEST_ARTIFACTS || root);
await mkdir(artifacts, { recursive: true });
await build({ bundle: true, outfile: root + '/app.js', format: 'iife', jsx: 'automatic', logLevel: 'silent',
  loader: { '.woff2': 'empty', '.woff': 'empty', '.ttf': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.VITE_HAPPIEST_MOBILE_LAYOUT': '"phone"' },
  plugins: [{ name: 'worker', setup(builder) {
    builder.onResolve({ filter: /\?url$/ }, () => ({ path: 'worker', namespace: 'worker' }));
    builder.onLoad({ filter: /.*/, namespace: 'worker' }, () => ({ contents: "export default '';" }));
  } }],
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import './src/style.css';
    import './src/desktop.css';
    import './src/tied-room.css';
    import { createRoot } from 'react-dom/client';
    import { useRef, useState } from 'react';
    import { setUiLanguage } from './src/ui-language';

    import { tiedEndpoint, useTiedRooms } from './src/tied-room-host';
    import { ArtifactSource } from './src/room-artifacts';
    import { RoomCardView } from './src/tied-room-cards';
    setUiLanguage('zh');
    const hd = location.search.includes('hd');
    document.documentElement.dataset.theme = hd ? 'dark' : 'light';
    window.calls = [];
    window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
      if (cmd === 'android_room_notifications') return;
      calls.push({cmd,args});
      if (window.fail) throw {kind:'message',message:'连接暂时中断，请重试。'};
      return new Promise((resolve,reject) => { window.reply=resolve; window.deny=reject; });
    };
    const machine = {host:'example.test',port:22,username:'dev'};
    const machineId = JSON.stringify([machine.host,22,machine.username]);
    function App({group,room}) {
      const [inboxes,setInboxes] = useState({[group]:{room}});
      window.pollCard = detail => setInboxes(prev=>({[group]:{room:{...prev[group].room,asks:prev[group].room.asks.map(c=>c.id===detail.id?detail:c)}}}));
      const [index,setIndex] = useState(0);
      window.select = setIndex;
      const ties=[{id:group,members:[{key:'k'}]}], assignments={k:{session:{id:'owner',machineId}}}, connected=hd?[machine]:[];
      const call = useTiedRooms({ties, assignments, profiles:[machine], connected, useMacRelay:true, scheduler:false,revision:useRef(0),inboxes,setInboxes});
      const source=tiedEndpoint(ties[0],assignments,[machine],connected,true);
      const card = inboxes[group].room.asks.find(item=>item.id===room.asks[index].id);
      return <div className={'mobile-workbench layout-'+(hd?'hd':'phone')}>
        <section className="room-panel" style={{width:hd?440:'100%',height:'100vh',margin:'auto',position:'relative'}}>
          <div className="room-panel-scroll" style={{padding:12}}>
          <ArtifactSource.Provider value={{...source,relay:source.throughMac,label:"Research"}}>
            <RoomCardView key={card.id} group={group} roomId={room.id} card={card} name={()=>'Review'} call={call}/>
          </ArtifactSource.Provider>
          </div></section></div>;
    }
    window.start = data => createRoot(document.querySelector('#root')).render(<App {...data}/>);
  ` } });
await writeFile(root + '/fixture.js', `window.__TAURI_INTERNALS__ = { metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } }, invoke: async () => null, transformCallback: () => 0 };`);
await writeFile(root + '/index.html', '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="app.css"><body style="margin:0;background:var(--canvas);color:var(--fg)"><div id="root"></div><script src="fixture.js"></script><script src="app.js"></script>');
const binary = process.env.HAPPIEST_TEST_BROWSER || process.env.HAPPIEST_TEST_CHROME || join(homedir(), 'Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell');
const chrome = spawn(binary, ['--no-sandbox', '--disable-gpu', '--allow-file-access-from-files', '--remote-debugging-port=0', '--user-data-dir=' + root + '/profile', 'about:blank'], { stdio: 'ignore' });
let ws;
try {
  let port;
  for (let i = 0; i < 200 && !port; i++) { try { port = (await readFile(root + '/profile/DevToolsActivePort', 'utf8')).split('\n')[0]; } catch { await sleep(50); } }
  ws = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((p) => p.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0; const waiting = new Map(), errors = [];
  ws.addEventListener('message', (event) => { const m = JSON.parse(event.data); waiting.get(m.id)?.(m); waiting.delete(m.id);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description); });
  const cdp = (method, params = {}) => new Promise((ok, fail) => { const id = ++seq; waiting.set(id, (m) => m.error ? fail(Error(m.error.message)) : ok(m.result)); ws.send(JSON.stringify({ id, method, params })); });
  const read = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description); return r.result.value; };
  const wait = async (expression, label) => { for (let i = 0; i < 150; i++) { if (await read('!!('+expression+')').catch(() => false)) return; await sleep(40); } throw Error('Timeout: ' + label + errors + await read('document.body.innerText')); };
  const shoot = async (name, width, height) => writeFile(join(artifacts, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 } })).data, 'base64'));
  await cdp('Runtime.enable');
  await cdp('Emulation.setUserAgentOverride',{userAgent:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/146 Mobile'});
  for (const [layout,width,height] of [['phone',390,844],['hd',1024,720]]) {
    const home = join(root,layout);
    const env = {...process.env, HOME:home, TMUX_TMPDIR:root,HAPPIEST_ROOM_INLINE_WATCHDOG:'1'};
    const data = JSON.parse(execFileSync('python3',['-c',seed,home],{env}));
    const {group,room} = data;
    assert.equal(room.asks.length,7);
    const request = async (operation,ask) => {
      await wait('!!window.reply',operation);
      const {cmd,args} = await read('calls.at(-1)');
      const viaMac = layout === 'phone' || ask === room.asks[6].id && operation === 'room_answer';
      assert.equal(cmd,viaMac?'lan_phone_call':'tied_exchange');
      if (viaMac) assert.equal(args.request.op,'tied_settings');
      const packet = viaMac ? args.request.args : args;
      assert.equal(packet.group,group);
      assert.equal(packet.operation,operation);
      const payload = packet.payload;
      assert.equal(payload.ask,ask);
      assert.equal(payload.roomId,room.id);
      if (operation==='room_answer' && ask===room.asks[6].id) assert.equal(payload.coordCard,room.asks[6].body);
      const response = JSON.parse(execFileSync('python3',['src-tauri/src/ssh/tied-exchange.py','app',operation,group],
        {input:JSON.stringify(payload),env}));
      if (response.room && ask !== room.asks[6].id)
        Object.assign(response.room.asks.find(a=>a.id===room.asks[6].id),{short:true, body:'Happiest · coord\n{…'});
      await read(`window.reply(`+JSON.stringify(response)+`);window.reply=null`);
      return response;
    };
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
    await cdp('Emulation.setTouchEmulationEnabled',{enabled:true});
    await cdp('Page.navigate',{url:'file://'+root+'/index.html?'+layout});
    await wait('!!window.start','fixture');
    const cards = structuredClone(data);
    cards.room.asks[6].short=true;
    cards.room.asks[6].body='Happiest · coord\n{…';
    await read('window.start('+JSON.stringify(cards)+')');
    const click = selector => read(`document.querySelector('`+selector+`').click()`);
    for(const [i,card] of room.asks.entries()) {
      const name=i===6?'coord':card.kind;
      console.log(layout,name);
      if(i===6) await read('window.fail=true');
      await read('select('+i+')');
      if(i===6) {
        await wait('document.querySelector("[role=alert]")','failed detail');
        assert.equal(await read('!!document.querySelector(".room-primary")'),false);
        await read('window.fail=false');
        await click('.room-card button');
        await request('room_view',card.id);
        await wait('document.querySelector(".meeting-card")','full action');
      }
      await wait(`document.querySelector('[data-kind="`+card.kind+`"] .room-primary')`,'card');
      if(name==='compare') {
        assert.equal(await read('!!window.reply'),false, 'do not read either version on mount');
        await click('.room-diff-toggle');
        await request('room_view',card.id);
        await wait('document.querySelector(".room-diff")','requested diff');
      }
      if(name==='choose') {
        assert.equal(await read('!!window.reply'),false);
        await click('.room-ref-excerpt button');
        await wait('document.querySelector(".room-ref-excerpt table")','excerpt table');
        assert.equal(await read('!!window.reply'),false);
        await shoot(layout+'-refs',width,height);
        await click('.room-ref-open');
        await wait('!!window.reply','on-demand preview');
        const {cmd,args} = await read('calls.at(-1)');
        assert.equal(cmd,'room_artifact_preview');
        assert.equal(args.relay,layout==='phone');
        const {anchor,task,path,roomId,machineId}=args.request;
        assert.equal(anchor,'owner');
        assert.equal(machineId,JSON.stringify(['example.test',22,'dev']));
        assert.deepEqual(task,{id:card.task,ask:card.id});
        assert.equal(path,home+'.md');
        assert.equal(roomId,room.id);
        const match=JSON.parse(execFileSync('python3',['src-tauri/src/ssh/tied-exchange.py','app','room_view',group],
          {input:JSON.stringify({task:task.id,ask:task.ask,roomId,artifact:path}),env}));
        assert.equal(match.ask,card.id);
        await read('window.reply('+JSON.stringify([...(await readFile(path))])+');window.reply=null');
        await wait('document.querySelector(".room-artifact-preview .preview-markdown")?.innerText.includes("Draft")','Markdown content');
        await shoot(layout+'-preview',width,height);
        await click('[data-file-preview-close]');
        await wait('!document.querySelector(".room-artifact-preview")','back to decision');
        assert.equal(await read('!!document.querySelector(".room-option input:checked")'),false,'preview does not vote');
        const setText = (selector, text) => read('(()=>{const element=document.querySelector('+JSON.stringify(selector)+');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(element,'+JSON.stringify(text)+');element.dispatchEvent(new Event("input",{bubbles:true}));})()');
        await setText('.room-note-input','保留我的回复');
        await click('.room-request-open');
        await wait('document.querySelector(".room-ref-request textarea")','ask member for evidence');
        assert.equal(await read('!!window.reply'),false,'opening the request form sends nothing');
        await setText('.room-ref-request textarea','给我 HTML 方案的约束');
        await shoot(layout+'-request',width,height);
        await read('window.fail=true');
        await click('.room-ref-request .primary');
        await wait('document.querySelector(".room-ref-request [role=alert]")','refused request');
        assert.equal(await read('document.querySelector(".room-ref-request textarea").value'),'给我 HTML 方案的约束');
        const idempotency = await read('JSON.stringify(calls.at(-1).args).match(/[0-9a-f]{8}-[0-9a-f-]{27}/g)');
        await read('window.fail=false;const send=document.querySelector(".room-ref-request .primary");send.click();send.click()');
        const supplied = await request('room_user',card.id);
        assert.ok(idempotency.includes(supplied.messageId),'retry keeps the request id');
        assert.equal(await read('calls.filter(c=>JSON.stringify(c.args).includes("requestReferences")).length'),2,'one refusal and one delivery');
        await wait('document.querySelector(".room-request-wait")','pending request');
        assert.equal(await read('document.querySelector(".room-note-input").value'),'保留我的回复');
        await click('.room-request-wait');
        await wait('document.querySelector(".room-ref-request [role=note]")?.textContent==="给我 HTML 方案的约束"','review own request');
        await shoot(layout+'-requested',width,height);
        await click('.room-ref-request footer button');
        assert.equal(await read('!!window.reply'),false,'reviewing the request sends nothing');
        const creator = card.createdBy;
        const cli = join(home,'.local/share/happiest/tied',group,'exchange.approval.py');
        const delivered = JSON.parse(execFileSync('python3',[cli,'--as',creator,'--json','ask','--supply',card.id,supplied.messageId,
          '--ref-text','HTML 约束','不适用于纸质签字。'],{env}));
        assert.equal(delivered.result.added,1);
        const detail = JSON.parse(execFileSync('python3',['src-tauri/src/ssh/tied-exchange.py','app','room_view',group],
          {input:JSON.stringify({roomId,ask:card.id}),env})).card;
        if (layout === 'phone') {
          // A busy Room can switch to an abbreviated summary while a reply is being drafted.
          const {references, ...summary} = detail;
          await read('pollCard('+JSON.stringify({...summary,short:true})+')');
          await wait('!!window.reply','refresh shortened decision');
          assert.equal(await read('calls.at(-1).args.request.args.payload.includeDiff'),false);
          assert.equal(await read('document.querySelector(".room-note-input")?.value'),'保留我的回复');
          assert.equal(await read('document.querySelector(".room-primary")?.disabled'),true);
          const wrong = {...detail,referenceVersion:0};
          await read('window.reply('+JSON.stringify({card:wrong})+');window.reply=null');
          await wait('document.querySelector("[role=alert]")','reject outdated detail');
          assert.equal(await read('document.querySelector(".room-primary")?.disabled'),true);
          await click('[role=alert] + button');
          await request('room_view',card.id);
        } else await read('pollCard('+JSON.stringify(detail)+')');
        await wait('document.querySelectorAll(".room-ref-excerpt").length===2','appended reference');
        assert.equal(await read('document.querySelectorAll(".room-ref-new").length'),1);
        assert.equal(await read('document.querySelector(".room-note-input").value'),'保留我的回复');
        assert.equal(await read('!!document.querySelector(".room-request-wait")'),false);
      }
      if(name==='choose' && layout==='phone') {
        await read(`(() => { const e=document.querySelector('.room-note-input');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'两种都要');e.dispatchEvent(new Event('input',{bubbles:true})); })()`);
      } else if(['choose','checklist','compare'].includes(name)) await click('.room-option input');
      if(name==='verdicts') await click('[data-verdict=accept]');
      if(name==='questions') await read(`(() => {const e=document.querySelector('.room-field textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(e,'负责人');e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      await wait('document.querySelector(".room-primary:not(:disabled)")','enabled');
      await wait("document.querySelector('.room-primary').getBoundingClientRect().width>0",'visible');
      await shoot(layout+'-'+name,width,height);
      if(i===0) {
        await read('window.fail=true');
        await click('.room-primary');
        await wait('document.querySelector("[role=alert]")','alert');
        assert.match(await read('document.querySelector("[role=alert]").textContent'),/连接暂时中断/);
        await read('window.fail=false');
      }
      const point = await read(`(() => { const button=document.querySelector('.room-primary');
        const {x,y,width,height}=button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(x+width/2,y+height/2)) ? {x:x+width/2,y:y+height/2} : null;
      })()`);
      assert.ok(point,'unobscured submit button');
      await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
      await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      const response=await request('room_answer',card.id);
      if(name==='choose' && layout==='phone') assert.equal(response.room.asks.find(a=>a.id===card.id).response.text,'两种都要');
      assert.ok(['answered','accepted'].includes(response.room.asks.find(a=>a.id===card.id)?.state));
      await wait('document.querySelector(".room-resolved")','receipt');
      if(name==='questions') assert.equal(await read('document.querySelector(".room-field textarea").value'),'负责人');
      if(name==='checklist') assert.equal(await read('document.querySelector(".room-check input").checked'),true);
      if(name==='verdicts') assert.equal(await read('document.querySelector("[data-verdict=accept]").getAttribute("aria-pressed")'),'true');
      if(name==='compare' || (name==='choose' && layout==='hd')) assert.equal(await read('document.querySelector(".room-option input").checked'),true);
      assert.doesNotMatch(await read('document.body.innerText'),/\[object Object\]/);
    }
    await shoot(layout+'-result',width,height);
  }
  assert.deepEqual(errors, [], 'no page exceptions');
} finally {
  ws?.close();
  chrome.kill();
  await new Promise(done => chrome.exitCode !== null ? done() : chrome.once('exit', done));
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
}
