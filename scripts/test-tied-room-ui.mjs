// Renders the real Room panel in headless Chrome with seeded room data and a stubbed exchange: the org chart with
// member states and the route that just carried a message, a node click that switches the terminal, decision cards
// answered by the user, a task thread, tabs, the composer, pan and zoom, the open form and the phone sheet.
// Screenshots in Chinese and English, light and dark, go to HAPPIEST_TEST_ARTIFACTS.
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';

const root = await mkdtemp(join(tmpdir(), 'happiest-room-ui-'));
const artifacts = resolve(process.env.HAPPIEST_TEST_ARTIFACTS || root);
await mkdir(artifacts, { recursive: true });
await cp('node_modules/pdfjs-dist/build/pdf.worker.min.mjs',root+'/pdf.worker.min.mjs');
await build({ bundle: true, outfile: root + '/app.js', format: 'iife', jsx: 'automatic', logLevel: 'silent',
  loader: { '.woff2': 'empty', '.woff': 'empty', '.ttf': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.VITE_HAPPIEST_MOBILE_LAYOUT': '"phone"' },
  plugins: [{name:'worker',setup(builder){
    builder.onResolve({filter:/\?url$/},()=>({path:'worker',namespace:'worker'}));
    builder.onLoad({filter:/.*/,namespace:'worker'},()=>({contents:"export default new URL('pdf.worker.min.mjs',location.href).href;"}));
  }}],
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import { ArtifactSource } from './src/room-artifacts';
    import './src/style.css';
    import './src/desktop.css';
    import './src/coordination.css';
    import { createRoot } from 'react-dom/client';
    import { useRef, useState } from 'react';
    import { setUiLanguage } from './src/ui-language';
    import { RoomPanel, useRoomPanel } from './src/tied-room-panel';
    import { targetCouncilTask } from './src/council-task-target';
    window.followReceipt = (group,roomId,task) => targetCouncilTask({group,roomId,task});
    import * as roomUi from './src/tied-room-panel';
    import { TiedSettings } from './src/tied-settings';
    import './src/tied-room.css';
    const query = new URLSearchParams(location.search);
    setUiLanguage(query.get('language') === 'zh' ? 'zh' : 'en');
    document.documentElement.dataset.theme = query.get('theme') || 'dark';
    document.documentElement.dataset.desktop = '';
    const ids = { lead: 'claude-11111111-1111-4111-8111-111111111111', dev: 'codex-22222222-2222-4222-8222-222222222222', review: 'claude-33333333-3333-4333-8333-333333333333' };
    const member = (key, role, agent, running) => ({ role, running, session: { key: 'local:' + ids[key], id: ids[key], agent, title: role, machine: 'This Mac' } });
    const project = (id, name, withRoutes) => ({ id, name, line: '写完论文初稿', spaceName: 'Work', members: [member('lead', 'Lead', 'claude', false), member('dev', 'Experiments', 'codex', true), member('review', 'Review', 'claude', false)],
      group: { id, tags: [name], members: Object.values(ids).map(id => ({ key: 'local:' + id, role: '' })), pinned: false,
        routes: withRoutes ? [{ from: 'local:' + ids.lead, to: 'local:' + ids.dev }, { from: 'local:' + ids.dev, to: 'local:' + ids.review }, { from: 'local:' + ids.lead, to: 'local:' + ids.review }] : null } });
    const now = 1800000000;
    const task = (id, title, status, assignee, parent, extra = {}) => ({ id, title, accept: '说明完成情况', parent, assignee, createdBy: ids.lead, status, blockedBy: [], reviewBy: null, checkout: null, artifacts: [], note: '', gate: false, createdAt: now - 3000, updatedAt: now - 60, ...extra });
    const card = (id, kind, title, extra = {}) => ({ id, task: 'T-2', kind, title, body: '', why: '', recommend: null, options: [], questions: [], items: [], file: null, compare: null, then: 'wake', createdBy: ids.dev, source: 'agent', gate: null, pair: null, state: 'pending', response: null, createdAt: now - 100, resolvedAt: null, ...extra });
    window.seed = () => ({ version: 1, id: 'r1', state: 'open', goal: '写完论文初稿，实验可复现，审阅后交给用户定稿', deliverables: ['论文 PDF 与 LaTeX 源文件', '实验结果表'], charter: ['改变目标、范围或交付物', '投稿或对外分享'],
      budget: { wakes: 80, hours: 12, warn: 0.8, quotaFloor: 10 }, lead: ids.lead, pingPong: 6, template: 'paper-company', pauseReason: null, openedAt: now - 7200, closedAt: null,
      usage: { wakes: 52, openSeconds: 7200, ratio: 0.65 }, warn: false,
      tasks: [task('T-1', '写完论文初稿', 'in_progress', ids.lead, null), task('T-2', '跑主实验并整理结果表', 'in_review', ids.dev, 'T-1', { artifacts: ['/data/paper/results.csv'] }),
        task('T-3', '写方法与实验章节', 'todo', ids.lead, 'T-1'), task('T-4', '审阅初稿', 'blocked', ids.review, 'T-1', { blockedBy: ['T-2', 'T-3'] }), task('T-5', '整理数据集', 'done', ids.dev, 'T-2')],
      asks: [card('A-1', 'choose', '主实验用哪种数据划分？', { options: ['按时间划分（更接近部署）', '随机划分（与基线论文一致）'], recommend: 0, why: '时间划分更难，但审稿人更可能认可。' }),
        card('A-2', 'questions', '投稿前确认两件事', { questions: ['目标会议？', '页数上限按 8 页算吗？'] }),
        card('A-3', 'verdicts', '审阅意见逐条裁定', { items: ['补充消融实验', '把图 3 换成表格'], source: 'watchdog', createdBy: 'watchdog' }),
        card('A-4', 'questions', 'Experiments 的提问', { questions: ['请确认一下你的意图：'], source: 'monitor' }),
        card('A-0', 'confirm', '删除旧的中间结果', { state: 'accepted', response: { note: '' }, resolvedAt: now - 500 })],
      activity: [{ t: now - 900, by: ids.lead, kind: 'task', text: '创建 T-2 跑主实验并整理结果表 → Experiments', task: 'T-2' },
        { t: now - 600, by: 'room', kind: 'wake', text: '唤醒 Experiments（2 条事件）', member: ids.dev },
        { t: now - 30, by: ids.dev, kind: 'message', text: 'Experiments → Review：请复核实验设置', to: ids.review },
        { t: now - 100, by: ids.dev, kind: 'ask', text: 'A-1 主实验用哪种数据划分？', ask: 'A-1', task: 'T-2' }],
      notes: [{ t: now - 200, by: ids.review, text: '数据在 /data/paper', artifact: null }],
      members: { [ids.lead]: { queued: 0, waking: false, staged: false, awaiting: false, flag: null, task: 'T-1', lastWakeAt: now - 900 },
        [ids.dev]: { queued: 1, waking: true, staged: false, awaiting: true, flag: null, task: 'T-2', lastWakeAt: now - 600 },
        [ids.review]: { queued: 0, waking: false, staged: false, awaiting: false, flag: 'stalled', task: 'T-4', lastWakeAt: now - 300 } },
      pairs: [], watchdog: { status: 'done', at: now - 400, actions: [{ task: 'T-3', verdict: 'reopen', comment: '没有进展，请先写提纲' }], error: '' }, needs: [{ kind: 'stalled', member: ids.review }] });
    window.calls = [];
    const group = (id, name, withRoutes) => ({ id, tags: [name], pinned: false, members: Object.entries(ids).map(([key, id]) => ({ key: 'local:' + id, role: { lead: 'Lead', dev: 'Experiments', review: 'Review' }[key] })),
      routes: withRoutes ? [{ from: 'local:' + ids.lead, to: 'local:' + ids.dev }, { from: 'local:' + ids.dev, to: 'local:' + ids.review }, { from: 'local:' + ids.lead, to: 'local:' + ids.review }] : undefined });
    const sessions = [{ id: ids.lead, agent: 'claude', activity: 'idle', title: 'paper-lead' }, { id: ids.dev, agent: 'codex', activity: 'running', title: 'paper-exp' },
      { id: ids.review, agent: 'claude', activity: 'idle', title: 'paper-review' }];
    const lookup = { sessions, keyOf: s => 'local:' + s.id, titleOf: s => s.title };
    function App({ id, routes }) {
      const [inboxes, setInboxes] = useState({ g1: { path: '', messages: [], room: window.seed() }, g2: { path: '', messages: [] } });
      const [current, setCurrent] = useState('local:' + ids.dev);
      const ref = useRef(null);
      const call = async (group, operation, payload) => {
        window.calls.push({ group, operation, payload });
        if (window.interceptRoom) {
          const reply = window.interceptRoom(group, operation, payload);
          if (reply !== undefined) return reply;
        }
        if (operation === 'room_user' && payload.attachments) {
          if (window.refuse) throw Error('offline');
          if (payload.task) window.comment={ t:now,by:'user',kind:'comment',text:payload.text,attachments:['/room/attachments/uuid/1-Figure.png'] };
          return { messageId:payload.messageId };
        }
        if (operation === 'room_view' && payload.task) return { thread: [{ t: now - 900, by: ids.lead, kind: 'system', text: window.longRoomText || 'Lead 创建任务，负责人 Experiments' }, { t: now - 300, by: ids.dev, kind: 'comment', text: '小规模实验已跑通' }, ...(window.comment?[window.comment]:[])] };
        if (operation === 'room_answer') {
          const room = structuredClone(inboxes[group].room);
          const item = room.asks.find(card => card.id === payload.ask);
          Object.assign(item, payload.action === 'dismiss' ? { state: 'withdrawn', response: { reason: '用户已忽略', dismissed: true }, resolvedAt: now }
            : { state: payload.action === 'accept' ? 'accepted' : payload.action === 'reject' ? 'rejected' : 'answered', response: payload, resolvedAt: now });
          setInboxes({ ...inboxes, [group]: { ...inboxes[group], room } });
          return { room };
        }
        return {};
      };
      return <main className="app with-inspector" style={{ height: '100vh', '--layout-height': '100vh', display: 'grid', gridTemplateColumns: '0px minmax(0, 1fr) var(--inspector-width)' }}>
        <div style={{ gridArea: '1 / 2', padding: 20, color: 'var(--muted)' }} className="fake-terminal">{current}</div>
        <ArtifactSource.Provider value={{machineId:"local", label:"Mac",anchor:ids.lead,relay:false}}>
        <RoomPanel group={group(id, id === 'g1' ? 'Paper' : 'Tooling', routes)} lookup={lookup} inbox={inboxes[id]} call={call} current={current}
          open={key => { window.calls.push({ open: key }); setCurrent(key); }} close={() => window.calls.push({ close: true })} panelRef={ref} /></ArtifactSource.Provider>
      </main>;
    }
    function RetentionApp() {
      const [round,setRound]=useState('r1');
      const [overlap,setOverlap]=useState(false);
      const groups=[group('g1','Paper',true),{...group('g2','Tooling',true),members:[{key:'local:'+ids.review,role:'Review'}]}];
      groups[0]={...groups[0],members:groups[0].members.slice(0,2)};
      if(overlap) groups[1]={...groups[1],members:[...groups[1].members,groups[0].members[0]]};
      const [current,setCurrent]=useState('local:'+ids.lead);
      const panel=useRoomPanel(groups,{},lookup,setCurrent);
      const active=panel.visible(current,true);
      window.retention={show:(id,roomId)=>panel.show(id,current,false,roomId),select:setCurrent,close:()=>panel.close(active?.id),newRound:()=>setRound('r-new'),overlap:()=>setOverlap(true),resize:panel.resize,width:panel.width,visible:active?.id??null};
      const props={lookup,rounds:panel.rounds,inboxes:{g1:{room:{...window.seed(),id:round}},g2:{room:{...window.seed(),id:'r2'}}},call:async(g,op,p)=>p.snapshot&&p.roomId==='r-old'
        ? {archiveRoom:{...window.seed(),id:'r-old',state:'closed',goal:'Archive only',asks:[]}} : {thread:[]},current,open:setCurrent,close:panel.close,panelRef:panel.ref};
      const Host=roomUi.RoomPanels;
      return <main className="app with-inspector" style={{height:'100vh',display:'grid',gridTemplateColumns:'0 minmax(0,1fr) 430px'}}>
        {Host?<Host groups={groups} active={active?.id} {...props}/>:active&&<RoomPanel key={active.id} group={active} inbox={props.inboxes[active.id]} {...props}/>}
      </main>;
    }
    const host = createRoot(document.getElementById('root'));
    window.mount = (id, routes = true) => { host.render(null); setTimeout(() => host.render(<App key={id + routes} id={id} routes={routes} />)); };
    window.now = now;
    window.mountRetention=()=>host.render(<RetentionApp/>);
    window.mountCouncil=()=>{
      const g={...group('project','Research',true), external:{name:'Profiler',description:'',targets:[],liaison:lookup.keyOf(sessions[0])}};
      const peers=[{id:'p1',name:'FusionA',role:'Lead',liaison:'other',description:''}];
      host.render(<main className="app"><TiedSettings group={g} members={g.members.map(m=>({...m,title:m.role,tags:[]}))}
        candidates={[]} peers={peers} groupNames={['fusiona']} initialTab="external" otherInboxes={[]} pending={[]} busy={false}
        error="" close={()=>{}} save={async value=>{window.savedCouncil=value}}
        councilOptions={{groups:[g,{id:'p1',members:[{key:'other',role:'Lead'}],tags:['FusionA']}],spaces:[{id:'default',name:'Main'}],space:'default'}} /></main>);
    };
  ` } });
await writeFile(root + '/fixture.js', `window.__TAURI_INTERNALS__ = { metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } }, invoke: async () => null, transformCallback: () => 0 };`);
await writeFile(root + '/index.html', '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="app.css"><body style="margin:0;background:var(--canvas);color:var(--fg)"><div id="root"></div><script src="fixture.js"></script><script src="app.js"></script>');
const binary = process.env.HAPPIEST_TEST_BROWSER || join(homedir(), 'Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell');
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
  const wait = async (expression, label) => { for (let i = 0; i < 150; i++) { if (await read(expression).catch(() => false)) return; await sleep(40); } throw Error('Timeout: ' + label); };
  const click = (selector) => read(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const clickText = (selector, text) => read(`[...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.textContent.includes(${JSON.stringify(text)})).click()`);
  const shoot = async (name, width, height) => writeFile(join(artifacts, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 } })).data, 'base64'));
  await cdp('Runtime.enable');
  if (process.argv.includes('--references')) {
    const { checkReferences } = await import('./room-reference-checks.mjs');
    await checkReferences({ cdp, read, wait, click, clickText, root, shoot });
    assert.deepEqual(errors, []);
  }
  if (process.argv.includes('--attachments')) {
    for (const language of ['zh','en']) for (const theme of ['dark','light']) {
      for (const [layout,width,height] of [['desktop',1280,900],['phone',390,844]]) {
        const phone = layout === 'phone';
        await cdp('Network.setUserAgentOverride',{platform:phone?'Linux armv8l':'MacIntel',userAgent:phone?'Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile Safari/537.36':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36'});
        await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:phone});
        await cdp('Page.navigate',{url:'file://'+root+'/index.html?'+new URLSearchParams({language,theme})});
        await wait('typeof mount === "function"','file fixture');
        await read(`(()=>{
          const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
          ctx.fillStyle = '#579'; ctx.fillRect(0,0,300,150); ctx.fillStyle = '#fff'; ctx.font='26px sans-serif'; ctx.fillText('Figure 1', 75, 80);
          const bytes=Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), c=>c.charCodeAt(0));
          const image = new File([bytes],'Figure.png',{type:'image/png'});
          const file = new File(['# report'],'report.md',{type:'text/markdown'});
          window.isTauri=!navigator.userAgent.includes('Android');
          const handlers=[];
          window.__TAURI_INTERNALS__.transformCallback=fn=>handlers.push(fn)-1;
          window.__TAURI_INTERNALS__.invoke=async (op,args)=>{
            if(op==='room_artifact_preview')return bytes.buffer;
            if(op==='plugin:event|listen'&&args.event==='happiest-file-drag')window.nativeDrop=handlers[args.handler];
            if(op==='room_drop_files'&&args.dropId==='fixture')return [{name:'report.md',data:btoa('# report')}];
            return null;
          };
          window.attach=(mode)=>{
            const box=document.querySelector('.room-thread, .room-composer:not([hidden])');
            const dt=new DataTransfer();
            dt.items.add(mode==='large'?new File([new Uint8Array(4194305)],'large'):mode==='paste'?image:file);
            if(mode==='paste')box.querySelector('textarea').dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}));
            else if(mode==='drop' && window.isTauri){
              const rect=box.querySelector('textarea').getBoundingClientRect();
              window.nativeDrop({payload:{kind:'drop',id:'fixture',names:[file.name],position:{x:rect.left+8,y:rect.top+8}}});
            }
            else if(mode==='drop')box.querySelector('textarea').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
            else {const el=box.querySelector('input[type=file]');el.files=dt.files;el.dispatchEvent(new Event('change',{bubbles:true}));}
          };
          const original = window.seed;
          window.seed=()=>{
            const room=original();
            room.notes[0].attachments=['/room/attachments/uuid/1-report.md'];
            room.activity.at(-1).attachments=['/room/attachments/uuid/1-Figure.png'];
            return room;
          };
          mount('g1');
        })()`);
        await wait("!!document.querySelector('.room-attach')",'file button');
        await read("document.querySelector('.room-compose-toggle[aria-expanded=false]')?.click()");
        await read("attach('large')");
        await wait("document.body.textContent.includes('4 MiB')",'size limit');
        if (!phone) await wait("typeof window.nativeDrop==='function'",'desktop drop registration');
        await read("attach('drop')");
        await wait("!!document.querySelector('.room-file-tray button')",'drop');
        await click('.room-file-tray button');
        await wait("!document.querySelector('.room-file-tray')",'removed');
        await read("attach('picker')");
        await wait("!!document.querySelector('.room-file-tray button')",'picker');
        await read("attach('paste')");
        await wait("document.querySelector('.room-file-tray img')?.naturalWidth===300",'paste');
        await read("document.querySelector('.room-composer textarea').focus()");
        await cdp('Input.insertText',{text:language==='zh'?'复核图表与报告':'Review the figure and report'});
        await shoot(`files-${layout}-${language}-${theme}`,width,height);
        await read("window.refuse=true");
        await click('.room-composer .room-send');
        await wait("document.querySelector('.room-composer [role=alert]')?.textContent.includes('offline')",'failure');
        assert.ok(await read("document.querySelector('.room-composer textarea').value && document.querySelectorAll('.room-file-tray button').length===2"));
        await read("window.refuse=false");
        await click('.room-composer .room-send');
        await wait("!document.querySelector('.room-file-tray')",'sent');
        assert.ok(await read("(()=>{const [a,b]=calls.filter(c=>c.payload?.attachments); return a.payload.messageId===b.payload.messageId && b.payload.attachments[0].data===btoa('# report')})()"));
        await clickText('.room-tabs button',language==='zh'?'动态':'Activity');
        await wait("!!document.querySelector('.room-feed .room-thumb')",'feed attachment');
        await read("document.querySelector('.room-feed .room-thumb').scrollIntoView({block:'center'})");
        await wait("document.querySelector('.room-feed .room-thumb img')?.naturalWidth===300",'feed image');
        await clickText('.room-tabs button',language==='zh'?'白板':'Whiteboard');
        await wait("document.querySelector('.room-notes .room-artifact-open strong')?.textContent==='report.md'",'whiteboard file');
        await read("attach('picker')");
        await wait("!!document.querySelector('.room-file-tray button')",'note draft');
        await clickText('.room-composer .room-seg button',language==='zh'?'白板':'Note');
        await click('.room-composer .room-send');
        await wait("calls.some(c=>c.payload?.kind==='note' && c.payload.attachments.length===1)",'note send');
        await clickText('.room-tabs button',language==='zh'?'任务':'Tasks');
        await clickText('.room-task-row','T-2');
        await wait("!!document.querySelector('.room-thread textarea')",'reply');
        await read("attach('paste')");
        await wait("!!document.querySelector('.room-thread .room-file-tray img')",'thread image');
        await click('.room-thread .room-send');
        await wait("!!document.querySelector('.room-thumb')",'photo received');
        await read("document.querySelector('.room-thumb').scrollIntoView({block:'center'})");
        await wait("document.querySelector('.room-thumb img')?.naturalWidth===300",'loaded');
        await shoot(`thread-${layout}-${language}-${theme}`,width,height);
        await click('.room-thumb');
        await wait("!!document.querySelector('.room-artifact-preview img')",'open image');
        console.log('PASS attachments',layout,language,theme);
      }
    }
  }
  if (process.argv.includes('--width') || process.argv.includes('--width-only')) {
    for (const [language, theme] of [['zh','dark'],['zh','light'],['en','dark'],['en','light']]) {
      for (const [layout,width,height] of [['desktop',1280,900],['hd',760,900],['phone',390,844],['short',360,480]]) {
        const phone = layout==='phone' || layout==='short';
        await cdp('Network.setUserAgentOverride',{platform:phone?'Linux armv8l':'MacIntel',userAgent:phone?'Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile Safari/537.36':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36'});
        await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:phone});
        await cdp('Page.navigate',{url:'file://'+root+'/index.html?'+new URLSearchParams({language,theme})});
        await wait('typeof mount === "function"','width fixture');
        await read(`(()=>{const original=window.seed;window.seed=()=>{const room=original();const task=room.tasks.find(t=>t.id==='T-2');
          task.status='done';task.title='交付物 / Deliverables';
          task.artifacts=['/Users/fixture/Projects/paper_handoffs/'+('PNAS_Writing_Plan_Long_Name_'.repeat(20))+'.md'];
          task.accept='Review_'+('acceptance_'.repeat(65));
          room.goal='完成论文并检查每个交付物。'+task.artifacts[0];room.asks=[];room.needs=[];return room;};
          window.longRoomText='Writer · 进行中 → 完成：已交付原生带批注 PDF，完整保留审阅内容。'+('本次原稿和交付物路径都可核对/Review notes retained. '.repeat(12));})()`);
        await read("mount('g1')");
        await wait("document.querySelectorAll('.room-task-row').length===5",'long task rows');
        await clickText('.room-task-row','T-2');
        await wait("!!document.querySelector('.room-msg-system span')",'long task thread');
        await read("document.querySelector('.room-thread').scrollIntoView({block:'start'})");
        const measured=await read(`(()=>{const selectors=['.room-panel-scroll','.room-thread','.room-thread > header','.room-callout','.room-files','.room-messages','.room-msg-system','.room-msg-system span','.room-compose-shell'];
          const scroll=document.querySelector('.room-panel-scroll'),bound=scroll.getBoundingClientRect();
          return {overflow:scroll.scrollWidth-scroll.clientWidth,rows:selectors.flatMap(sel=>[...document.querySelectorAll(sel)].filter(e=>e.getClientRects().length).map(e=>{const r=e.getBoundingClientRect();return {sel,width:r.width,right:r.right,max:bound.right,overflow:e.scrollWidth-e.clientWidth}}))};})()`);
        await shoot(`room-long-thread-${layout}-${language}-${theme}`,width,height);
        await read("document.querySelector('.room-files')?.scrollIntoView({block:'center'})");
        await shoot(`room-long-path-${layout}-${language}-${theme}`,width,height);
        await read("document.querySelector('.room-msg-system')?.scrollIntoView({block:'center'})");
        await shoot(`room-long-message-${layout}-${language}-${theme}`,width,height);
        await writeFile(join(artifacts,`room-long-thread-${layout}-${language}-${theme}.json`),JSON.stringify(measured,null,2));
        assert.ok(measured.overflow<=1,layout+' horizontal scroll: '+JSON.stringify(measured));
        assert.deepEqual(measured.rows.filter(r=>r.right>r.max+1 || r.overflow>1),[],layout+' long content stays in the task width');
      }
    }
    console.log('PASS: long artifact path, acceptance, system message and task reply fit desktop/HD/phone/short panels in both languages and themes.');
  }
  if (!process.argv.includes('--width-only') && !process.argv.includes('--references')) {
  await cdp('Network.setUserAgentOverride',{userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36',platform:'MacIntel'});
  for (const [language, theme] of [['zh', 'dark'], ['en', 'light']]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp('Page.navigate', { url: 'file://' + root + '/index.html?' + new URLSearchParams({ language, theme }) });
    await wait('typeof mount === "function"', 'bundle loaded');
    await read('Date.now = () => now * 1000');
    const zh = language === 'zh';
    await read("mount('g1')");
    await wait("document.querySelectorAll('.room-node').length === 4", 'org chart');
    const nodes = await read(`[...document.querySelectorAll('.room-node')].map(b => ({ text: b.textContent, status: b.dataset.status ?? null, current: b.getAttribute('aria-current'), lead: !!b.dataset.lead, r: b.getBoundingClientRect().toJSON() }))`);
    const at = (name) => nodes.find((node) => node.text.includes(name));
    assert.match(nodes[0].text, zh ? /你.*4 项待决定/ : /You.*4 to decide/, 'the user sits on top with pending decisions');
    assert.ok(at('Lead').lead && at('Lead').r.top > nodes[0].r.top && at('Experiments').r.top > at('Lead').r.top && at('Review').r.top > at('Experiments').r.top);
    assert.equal(at('Experiments').status, 'running');
    assert.equal(at('Experiments').current, 'true', 'the terminal session is highlighted');
    assert.equal(at('Review').status, 'attention');
    assert.match(at('Review').text, zh ? /连续无进展/ : /No progress/);
    assert.match(at('Lead').text, /T-1/);
    // Three routes plus the user's line; lead → review is outside the tree. The message a moment ago flows.
    assert.equal(await read("document.querySelectorAll('.room-edges path[data-kind=tree]').length"), 2);
    assert.equal(await read("document.querySelectorAll('.room-edges path[data-kind=cross]').length"), 1);
    assert.equal(await read("document.querySelectorAll('.room-edges path[data-kind=flow]').length"), 1);
    // The chart fits the canvas.
    const canvas = await read("document.querySelector('.room-canvas').getBoundingClientRect().toJSON()");
    assert.ok(nodes.every((node) => node.r.left >= canvas.left && node.r.right <= canvas.right && node.r.bottom <= canvas.bottom), 'chart fits');
    await shoot(`room-panel-${language}-${theme}`, 1280, 900);
    // T-4 IX-06: one line above the chart says what waits for the user; the budget sits on its right, secondary.
    const brief = await read(`(()=>{const b=document.querySelector('.room-brief');const items=[...b.querySelectorAll('.room-brief-item')].map(e=>({text:e.textContent,active:!!e.dataset.active,tone:e.dataset.tone,button:e.tagName==='BUTTON'}));
      return {items,budget:b.querySelector('.room-brief-budget').textContent,bottom:b.getBoundingClientRect().bottom,canvas:document.querySelector('.room-canvas').getBoundingClientRect().top,
        lines:(()=>{const first=b.children[0].getBoundingClientRect();return [...b.children].every(e=>{const r=e.getBoundingClientRect();return r.top<first.bottom&&r.bottom>first.top})?1:2})(),old:document.querySelectorAll('.room-stats,.room-stat').length}})()`);
    assert.deepEqual(brief.items.map(i => [i.text, i.active, i.button]), zh ? [['待你决定4', true, true], ['告警1', true, true], ['运行中1', true, false]]
      : [['To decide4', true, true], ['Alerts1', true, true], ['Running1', true, false]], 'decisions, alerts and running members lead the panel');
    assert.equal(brief.budget, '52/802/12h', 'wakes and hours stay, compact, on the right');
    assert.ok(brief.bottom <= brief.canvas && brief.lines === 1 && brief.old === 0, 'the summary is one line above the chart: ' + JSON.stringify(brief));
    await read("document.querySelector('.room-panel-scroll').scrollTop = 0");
    await read("document.querySelector('.room-brief-item[data-tone=decide]').click()");
    await wait("document.querySelector('.room-panel-scroll').scrollTop > 0 && Math.abs(document.querySelector('.room-decisions').getBoundingClientRect().top - document.querySelector('.room-panel-scroll').getBoundingClientRect().top) < 16 && document.activeElement === document.querySelector('.room-decisions')", 'the decisions jump to the top of the list');
    await read("document.querySelector('.room-panel-scroll').scrollTop = 0");
    // A member node switches the terminal.
    await clickText('.room-node', 'Lead');
    assert.deepEqual(await read('calls.at(-1)'), { open: 'local:claude-11111111-1111-4111-8111-111111111111' });
    await wait("document.querySelector('.room-node[aria-current=true]').textContent.includes('Lead')", 'current follows the terminal');
    // Zoom buttons and a two-finger scroll move the chart; fit brings it back.
    const before = await read("document.querySelector('.room-canvas-layer').style.transform");
    await click('.room-canvas-tools button');
    await wait(`document.querySelector('.room-canvas-layer').style.transform !== ${JSON.stringify(before)}`, 'zoomed');
    await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: canvas.left + 40, y: canvas.top + 40, deltaX: 0, deltaY: 60 });
    await read("document.querySelectorAll('.room-canvas-tools button')[2].click()");
    await wait(`document.querySelector('.room-canvas-layer').style.transform === ${JSON.stringify(before)}`, 'fit restores the view');
    // Collapsed, the chart is a strip of avatars that still switches the terminal; the choice is remembered.
    await read("document.querySelectorAll('.room-canvas-tools button')[3].click()");
    await wait("document.querySelectorAll('.room-strip-node').length === 3 && !document.querySelector('.room-node')", 'collapsed strip');
    assert.ok(await read("document.querySelector('.room-canvas').getBoundingClientRect().height < 60"), 'the strip is short');
    await clickText('.room-strip-node', 'Review');
    assert.deepEqual(await read('calls.at(-1)'), { open: 'local:claude-33333333-3333-4333-8333-333333333333' });
    assert.equal(await read("localStorage.getItem('happiest.room.compactChart.'+document.querySelector('.room-panel').dataset.roomGroup)"), '1');
    await click('.room-strip-tools button');
    await wait("document.querySelectorAll('.room-node').length === 4", 'chart expands again');
    // The recommended option is preselected; the user picks the other one and submits.
    assert.equal(await read("document.querySelectorAll('.room-decisions > [data-menu-card] > .room-card').length"), 4);
    // Only Monitor's card offers Ignore; it explains that the task keeps going.
    assert.equal(await read("document.querySelectorAll('.room-decisions .room-dismiss').length"), 1);
    assert.ok(await read("!!document.querySelector('.room-card[data-source=monitor] .room-card-hint')"));
    assert.equal(await read("document.querySelector('.room-card input[type=radio]:checked').closest('label').dataset.recommended"), 'true');
    await read("document.querySelectorAll('.room-card')[0].querySelectorAll('input[type=radio]')[1].click()");
    await read("document.querySelectorAll('.room-card')[0].querySelector('.room-primary').click()");
    await wait("calls.some(c => c.operation === 'room_answer')", 'answer sent');
    assert.deepEqual(await read("calls.find(c => c.operation === 'room_answer').payload"), { roomId: 'r1', ask: 'A-1', action: 'answer', note: '', choice: 1, text: '' });
    await wait("document.querySelectorAll('.room-decisions > [data-menu-card] > .room-card').length === 3", 'answered card leaves');
    await read("document.querySelector('.room-card[data-source=monitor]').scrollIntoView({ block: 'center' })");
    await shoot(`room-monitor-card-${language}-${theme}`, 1280, 900);
    await read("document.querySelector('.room-card[data-source=monitor] .room-dismiss').click()");
    await wait("calls.some(c => c.operation === 'room_answer' && c.payload.action === 'dismiss')", 'ignore sent');
    assert.deepEqual(await read("calls.find(c => c.operation === 'room_answer' && c.payload.action === 'dismiss').payload"), { roomId: 'r1', ask: 'A-4', action: 'dismiss' });
    await wait("document.querySelectorAll('.room-decisions > [data-menu-card] > .room-card').length === 2 && !document.querySelector('.room-decisions [data-source=monitor]')", 'ignored card leaves');
    // Questions need every answer before submit.
    const questions = "document.querySelectorAll('.room-decisions > [data-menu-card] > .room-card')[0]";
    assert.equal(await read(questions + ".querySelector('.room-primary').disabled"), true);
    await read(questions + ".querySelectorAll('.room-field textarea')[0].focus()");
    await cdp('Input.insertText', { text: 'NeurIPS' });
    await read(questions + ".querySelectorAll('.room-field textarea')[1].focus()");
    await cdp('Input.insertText', { text: zh ? '是' : 'Yes' });
    await wait(questions + ".querySelector('.room-primary').disabled === false", 'all questions answered');
    // Tasks list as a tree; a task opens its thread and takes a comment.
    assert.deepEqual(await read("[...document.querySelectorAll('.room-task-list .room-mono')].map(e => e.textContent)"), ['T-1', 'T-2', 'T-5', 'T-3', 'T-4']);
    assert.deepEqual(await read("[...document.querySelectorAll('.room-task-row')].map(e => e.style.getPropertyValue('--depth'))"), ['0', '1', '2', '1', '1'], 'subtasks indent under their parents');
    assert.equal(await read("document.querySelector('.room-task-row[data-status=blocked] .room-task-mark').getAttribute('aria-label')"), zh ? '阻塞' : 'Blocked');
    await clickText('.room-task-list button', 'T-2');
    await wait("document.querySelectorAll('.room-messages > .room-msg, .room-messages > .room-msg-system').length === 2", 'thread loaded');
    assert.equal(await read("document.querySelectorAll('.room-files code').length"), 1, 'artifacts show as file chips');
    await read("document.querySelector('.room-thread textarea').focus()");
    await cdp('Input.insertText', { text: zh ? '先用时间划分' : 'Use the time split first' });
    await click('.room-thread .room-send');
    await wait("calls.some(c => c.operation === 'room_user' && c.payload.roomId === 'r1' && c.payload.kind === 'say' && c.payload.task === 'T-2')", 'comment sent');
    assert.equal(await read("document.querySelectorAll('.room-composer:not([hidden])').length"), 0, 'the thread has its own reply box instead of the composer');
    await read("document.querySelector('.room-panel-scroll').scrollTop = 0");
    await shoot(`room-thread-${language}-${theme}`, 1280, 900);
    await click('.room-thread header button');
    await read("followReceipt('g2','r1','T-3')");
    await wait("!!document.querySelector('.room-task-list')", 'other group ignored');
    await read("followReceipt('g1','r2','T-3')");
    await read("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
    assert.equal(await read("!!document.querySelector('.room-thread')"),false,'different round cannot open task');
    await read("document.querySelector('.room-panel-scroll').scrollTop=0;followReceipt('g1','r1','T-3')");
    await wait("document.querySelector('.room-thread')?.getAttribute('aria-label')==='T-3'", 'receipt opened the exact Room task');
    await wait("(()=>{const r=document.querySelector('.room-thread-title').getBoundingClientRect(),p=document.querySelector('.room-panel-scroll').getBoundingClientRect();return r.top>=p.top && r.bottom<=p.bottom})()", 'receipt target visible below decisions');
    await shoot(`room-receipt-${language}-${theme}`, 1280, 900);
    await click('.room-thread header button');
    await wait("!!document.querySelector('.room-task-list')", 'receipt target consumed once');
    const scrollTabs = "document.querySelector('.room-panel-scroll').scrollTop = document.querySelector('.room-tabs').offsetTop - 12";
    await read(scrollTabs);
    await shoot(`room-tasks-${language}-${theme}`, 1280, 900);
    await clickText('.room-tabs button', zh ? '动态' : 'Activity');
    await wait("document.querySelectorAll('.room-feed > li .room-avatar').length === 4", 'feed rows with avatars');
    await read(scrollTabs);
    await shoot(`room-feed-${language}-${theme}`, 1280, 900);
    await clickText('.room-tabs button', zh ? '设置' : 'Settings');
    await wait("!!document.querySelector('.room-settings .room-danger')", 'settings');
    await read(scrollTabs);
    await shoot(`room-settings-${language}-${theme}`, 1280, 900);
    await click('.room-deliveries h4 button');
    await wait("document.querySelectorAll('.room-delivery').length===2",'edit legacy list');
    await click('.room-delivery button:not(:disabled)');
    await wait("document.querySelector('.room-delivery strong').textContent==='实验结果表'",'reorder deliveries');
    await read("document.querySelector('.room-deliveries').scrollIntoView({block:'center'})");
    await shoot(`room-deliveries-${language}-${theme}`,1280,900);
    await click('.room-deliveries .room-primary');
    await wait("calls.some(c=>c.operation==='room_settings' && c.payload.roomId==='r1' && c.payload.deliverables?.[0].order===0)",'save to the correct round');
    // Radio keyboard navigation has one Tab stop; IME events never change its selection.
    await read("document.querySelector('.room-composer .room-seg [aria-checked=true]').focus()");
    assert.equal(await read("document.querySelectorAll('.room-composer .room-seg button[tabindex=\"0\"]').length"),1);
    await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
    await wait("document.querySelector('.room-composer').dataset.mode==='say'",'arrow selects comment');
    await read("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',keyCode:229,isComposing:true,bubbles:true}))");
    assert.equal(await read("document.querySelector('.room-composer').dataset.mode"),'say');
    await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Home',code:'Home',windowsVirtualKeyCode:36});
    await wait("document.querySelector('.room-composer').dataset.mode==='task'",'Home restores first choice');
    // New task from the composer: pick the member from the avatar list, add acceptance, send with Ctrl+Enter.
    assert.match(await read("document.querySelector('.room-composer .room-pick .select-trigger').textContent"), /Lead/, 'the lead is the default assignee');
    await click('.room-composer .room-pick .select-trigger');
    await wait("!!document.querySelector('.room-composer .select-menu:popover-open')", 'member picker opens');
    assert.equal(await read("document.querySelectorAll('.room-composer .select-menu li .room-avatar[data-status]').length"), 3, 'members show avatars with status');
    await clickText('.room-composer .select-menu li', 'Review');
    await wait("document.querySelector('.room-composer .room-pick .select-trigger').textContent.includes('Review')", 'assignee chosen');
    await click('.room-composer .room-ghost');
    await wait("!!document.querySelector('.room-compose-accept')", 'acceptance field');
    await cdp('Input.insertText', { text: zh ? '提交表格路径' : 'Table path submitted' });
    await read("document.querySelector('.room-composer textarea').focus()");
    await cdp('Input.insertText', { text: zh ? '补一张消融表' : 'Add an ablation table' });
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 2 });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 2 });
    await wait("calls.some(c => c.operation === 'room_user' && c.payload.kind === 'task')", 'task sent');
    assert.deepEqual(await read("(({ to, title, accept }) => ({ to, title, accept }))(calls.find(c => c.operation === 'room_user' && c.payload.kind === 'task').payload)"),
      { to: 'claude-33333333-3333-4333-8333-333333333333', title: zh ? '补一张消融表' : 'Add an ablation table', accept: zh ? '提交表格路径' : 'Table path submitted' });
    await clickText('.room-composer .room-seg button', zh ? '留言' : 'Comment');
    assert.match(await read("document.querySelector('.room-composer textarea').placeholder"), /T-1/, 'comment mode names its task');
    // A free group without a room: a flat chart under the user and the open form.
    await read("mount('g2', false)");
    await wait("!!document.querySelector('.room-open') && document.querySelectorAll('.room-node').length === 4", 'open form');
    assert.equal(await read("document.querySelectorAll('.room-edges path[data-kind=user]').length"), 3);
    assert.ok(await read("!!document.querySelector('.room-canvas-note')"));
    assert.equal(await read("document.querySelectorAll('.room-open select').length"), 0, 'no native selects');
    assert.equal(await read("document.querySelectorAll('.room-template:not([tabindex=\"-1\"])').length"),1,'template radio group has one Tab stop');
    await read("document.querySelector('.room-template[aria-checked=true]').focus()");
    await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
    await wait("document.querySelector('.room-template[aria-checked=true]')?.textContent.includes("+JSON.stringify(zh?'论文写作公司':'Paper studio')+")",'template arrow selection');
    await read("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',keyCode:229,isComposing:true,bubbles:true}))");
    assert.ok(await read("document.querySelector('.room-template[aria-checked=true]')?.textContent.includes("+JSON.stringify(zh?'论文写作公司':'Paper studio')+")"),'template ignores IME arrow');
    await clickText('.room-template', zh ? '论文写作公司' : 'Paper studio');
    await wait("document.querySelectorAll('.room-preview li').length === 3 && document.querySelectorAll('.room-role-row').length === 4", 'template tasks preview');
    await shoot(`room-open-${language}-${theme}`, 1280, 900);
    await click('.room-open .room-primary');
    await wait("calls.some(c => c.operation === 'room_open')", 'open sent');
    const open = await read("calls.find(c => c.operation === 'room_open').payload");
    assert.equal(open.template, 'paper-company');
    assert.equal(open.tasks.length, 3);
    assert.deepEqual(open.tasks[2].after, [0, 1]);
    await read("mountCouncil()");
    const fields='.tied-settings-content:not([hidden]) section:nth-of-type(2) input[role=switch]';
    await wait("!!document.querySelector("+JSON.stringify(fields)+")",'coordination switch');
    await click(fields);
    const scopeSelector='.tied-settings-content:not([hidden]) section:nth-of-type(2) .select-trigger';
    await wait("!!document.querySelector("+JSON.stringify(scopeSelector)+")",'scope selector');
    assert.match(await read("document.querySelector("+JSON.stringify(scopeSelector)+").textContent"),/全部 Tied 组|All Tied groups/);
    await click(scopeSelector);
    await wait("!!document.querySelector('.select-menu:popover-open li')",'available scopes');
    await clickText('.select-menu:popover-open li',zh?'逐组':'Selected groups');
    await wait("document.querySelectorAll("+JSON.stringify(fields)+").length===2",'explicit scope');
    await read("document.querySelectorAll("+JSON.stringify(fields)+")[1].click()");
    await sleep(100);
    await shoot(`council-settings-${language}-${theme}`,1280,900);
    await click('.tied-settings-footer button[type=submit]');
    await wait('!!window.savedCouncil','council saved');
    assert.deepEqual(await read('savedCouncil.council'),{scope:{mode:'groups',ids:['p1']}});
    assert.deepEqual(await read('savedCouncil.external.targets'),[]);
    assert.equal(open.lead, 'claude-11111111-1111-4111-8111-111111111111');
    assert.deepEqual(errors, []);
    console.log(`PASS: room panel, ${language}, ${theme}`);
  }
  // Phone: the panel opens as a sheet with the same chart and cards.
  await cdp('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149 Mobile Safari/537.36' });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 412, height: 900, deviceScaleFactor: 2, mobile: true });
  await cdp('Page.navigate', { url: 'file://' + root + '/index.html?' + new URLSearchParams({ language: 'zh', theme: 'dark' }) });
  await wait('typeof mount === "function"', 'phone bundle');
  await read('Date.now = () => now * 1000');
  // The desktop steps above stored an explicit choice for g1; a phone that never chose starts collapsed.
  await read("Object.keys(localStorage).filter(k => k.startsWith('happiest.room.compactChart.')).forEach(k => localStorage.removeItem(k))");
  await read("mount('g1')");
  // T-4 IX-06: a phone starts with the avatar strip, so the summary, the alert and the first decision card are on the first screen.
  await wait("document.querySelectorAll('dialog[open] .room-sheet .room-strip-node').length === 3 && !document.querySelector('.room-sheet .room-node')", 'phone sheet with the avatar strip');
  assert.ok(await read("!document.querySelector('.room-open') && !document.querySelector('.room-settings .room-danger')"));
  const fold = await read("(()=>{const r=e=>e.getBoundingClientRect();const card=document.querySelector('.room-sheet .room-decisions > [data-menu-card] > .room-card');return {brief:r(document.querySelector('.room-sheet .room-brief')).bottom,need:r(document.querySelector('.room-sheet .room-need')).bottom,card:r(card).top+Math.min(r(card).height,160),choice:r(card.querySelector('label')).bottom,height:innerHeight}})()");
  assert.ok(fold.brief < fold.height && fold.need < fold.height && fold.choice < fold.height, 'summary, alert and the first card are above the fold: ' + JSON.stringify(fold));
  // S-04: the strip fades before the expand button, and scrolled to its end the last node clears the fade.
  const edge = await read(`(()=>{const s=document.querySelector('.room-sheet .room-strip');s.scrollLeft=s.scrollWidth;const last=[...s.children].at(-1).getBoundingClientRect(),box=s.getBoundingClientRect();
    const out={mask:getComputedStyle(s).maskImage||getComputedStyle(s).webkitMaskImage,gap:box.right-last.right};s.scrollLeft=0;return out})()`);
  assert.ok(/gradient/.test(edge.mask) && edge.gap >= 16, 'the strip fades out before the expand button: ' + JSON.stringify(edge));
  await shoot('room-phone-zh-dark', 412, 900);
  await click('.room-sheet .room-strip-tools button');
  await wait("document.querySelectorAll('dialog[open] .room-sheet .room-node').length === 4", 'the phone chart expands on request');
  assert.equal(await read("localStorage.getItem('happiest.room.compactChart.g1')"), '0', 'the choice to expand sticks');
  await read("localStorage.removeItem('happiest.room.compactChart.g1')");
  for (const [language, theme] of [['zh', 'light'], ['en', 'dark'], ['en', 'light']]) {
    await cdp('Page.navigate', { url: 'file://' + root + '/index.html?' + new URLSearchParams({ language, theme }) });
    await wait('typeof mount === "function"', 'phone bundle');
    await read('Date.now = () => now * 1000');
    await read("mount('g1')");
    await wait("document.querySelectorAll('dialog[open] .room-sheet .room-strip-node').length === 3", 'phone strip ' + language + ' ' + theme);
    assert.ok(await read("document.querySelector('.room-sheet .room-brief').scrollWidth <= document.querySelector('.room-sheet .room-brief').clientWidth + 1"), 'the phone summary fits');
    await shoot(`room-phone-${language}-${theme}`, 412, 900);
  }
  await cdp('Page.navigate', { url: 'file://' + root + '/index.html?' + new URLSearchParams({ language: 'zh', theme: 'dark' }) });
  await wait('typeof mount === "function"', 'phone bundle');
  assert.deepEqual(errors, []);
  await read('mountCouncil()');
  await wait("!!document.querySelector('.tied-settings-content:not([hidden]) section:nth-of-type(2) input[role=switch]')",'phone settings');
  await click('.tied-settings-content:not([hidden]) section:nth-of-type(2) input[role=switch]');
  await sleep(120);
  assert.ok(await read("Array.from(document.querySelectorAll('.tied-settings-content:not([hidden]) .settings-row')).every(r=>r.scrollWidth<=r.clientWidth+1)"),'phone field width');
  await shoot('council-settings-phone',412,900);
  console.log('PASS: room panel phone sheet and coordination settings');
  await cdp('Emulation.setDeviceMetricsOverride', {width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await cdp('Network.setUserAgentOverride',{userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36',platform:'MacIntel'});
  await cdp('Page.navigate',{url:'file://'+root+'/index.html?language=en&theme=light'});
  await wait('typeof mountRetention === "function"','retention bundle');
  await read("window.mountRetention()");
  await wait("!!window.retention",'retained host');
  await read("retention.show('g1')");await wait("retention.visible==='g1'",'A open');
  await read("window.aComposer=document.querySelector('[data-room-group=g1] .room-compose-text');aComposer.focus()");
  await cdp('Input.insertText',{text:'draft A'});
  await clickText('[data-room-group=g1] .room-tabs button','Activity');
  await read("retention.show('g2')");await wait("retention.visible==='g2'",'B open');
  await read("retention.select('local:claude-11111111-1111-4111-8111-111111111111')");
  await wait("retention.visible==='g1'",'return restores A without reopening');
  assert.ok(await read("document.querySelector('[data-room-group=g1] .room-compose-text')===aComposer"),'same composer DOM');
  assert.equal(await read("aComposer.value"),'draft A');
  assert.equal(await read("document.querySelector('[data-room-group=g1] .room-tabs [aria-pressed=true]').textContent.trim()"),'Activity');
  await click('[data-room-group=g1] [aria-label="Hide room"]');await wait("retention.visible===null",'explicit A close');
  await read("retention.select('local:claude-33333333-3333-4333-8333-333333333333')");await wait("retention.visible==='g2'",'B remains open');
  await read("retention.select('local:claude-11111111-1111-4111-8111-111111111111')");await wait("retention.visible===null",'A stays closed');
  await read("retention.show('g1')");await wait("retention.visible==='g1'",'reopen A');
  await read("retention.newRound()");await wait("document.querySelector('[data-room-group=g1] .room-compose-text').value===''",'new Room round has fresh draft');
  await read("retention.show('g1','r-old')");
  await wait("document.querySelector('.room-panel:not([hidden]) .room-goal')?.textContent==='Archive only'",'archive pinned by round');
  assert.equal(await read("document.querySelectorAll('.room-panel:not([hidden]) .room-composer').length"),0);
  await read("retention.show('g1','expired')");
  await wait("document.querySelector('.room-panel:not([hidden]) [role=status]')?.textContent.includes('unavailable')",'no fallback to latest');
  await read("retention.show('g1')");
  await wait("!!document.querySelector('.room-panel:not([hidden]) .room-composer')",'back to live room');
  await read("retention.overlap()");
  await read("retention.show('g2')");await wait("retention.visible==='g2'",'explicit second group wins for overlapping member');
  await read("retention.show('g1')");await wait("retention.visible==='g1'",'explicit first group wins for overlapping member');
  await read("retention.resize('g1',460);retention.resize('g2',520)");
  await wait("retention.width('g1')===460 && retention.width('g2')===520",'widths isolated by group');
  await read("retention.resize('g1',undefined)");
  await wait("retention.width('g1')===undefined && retention.width('g2')===520",'reset one width leaves other intact');
  console.log('PASS: per-group Room opening intent, draft DOM, tab, widths, overlapping members and new-round isolation survive switching.');

  }
  console.log('Screenshots: ' + artifacts);
} finally {
  ws?.close(); chrome.kill(); await sleep(200); await rm(root, { recursive: true, force: true });
}
