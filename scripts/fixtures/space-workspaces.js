window.isTauri = true;
const query = new URLSearchParams(location.search);
const retained = query.has('keepSettings') ? ['happiest.android.terminalCorners','happiest.desktop.appearance','happiest.overview.idle.open']
  .map(key => [key,localStorage.getItem(key)]) : [];
localStorage.clear();
if (query.has('nativeSidebar')) localStorage.setItem('happiest.desktop.appearance', JSON.stringify({nativeList:true,terminal:'light'}));
for (const [key,value] of retained) if (value) localStorage.setItem(key,value);
const layout = query.get('layout');
if (query.has('vh') && query.get('vh') !== 'login') localStorage.setItem('happiest.veryHappy.enabled', '1');
if (layout) localStorage.setItem('happiest.mobileLayout', JSON.stringify(layout));
localStorage.setItem('happiest.language', query.get('language') || 'en');
localStorage.setItem('happiest.theme', JSON.stringify(query.get('theme') || 'dark'));
const ids = query.has('auditScroll') || query.has('projectStress') ? Array.from({length:query.has('projectStress')?20:60},(_,i)=>'codex-10000000-0000-4000-8000-'+String(i+1).padStart(12,'0')) : (query.has('overview') ? [1,2,3,4,5,6,7,8,9] : query.has('warm') ? [1,2,3,4,5,6] : [1,2,3]).map(i => 'codex-10000000-0000-4000-8000-00000000000' + i);
const overviewMachine = query.has('overview') && query.has('studio') ? JSON.stringify(['studio.example.test',22,'demo']) : 'local';
const keys = ids.map(id => JSON.stringify([overviewMachine, id]));
const sessions = ids.map((id, i) => ({ id, title: query.has('warm') ? 'Session '+i : ['Alpha CLI', 'Paper CLI', 'Gamma CLI'][i], agent: 'codex', cwd: '/fixture',
  instruction: i === 2 ? 'Check the PDF toolbar and 中文回归' : undefined,
  agentSessionId: query.has('rotate') ? '20000000-0000-4000-8000-00000000000'+(i+1) : undefined,
  createdAt: 1, attached: query.has('mirror'), windowCols: query.has('mirror') ? 132 : undefined, exited: false, activity: query.has('running') ? 'running' : 'idle', activitySource: 'cli' }));
if (query.has('meters')) {
  sessions[1].agent = 'claude';
  sessions[2].agent = 'antigravity';
}
const spaces = ['default', 'paper', 'last'];
if (query.has('many')) spaces.push(...Array.from({length: 13}, (_, i) => 'extra-' + i));
localStorage.setItem('happiest.activeSpace', 'default');
localStorage.setItem('happiest.spaces', JSON.stringify({ items: spaces.map((id, i) => ({id, name: ['Alpha', 'Paper', 'Gamma'][i] ?? 'Space ' + (i + 1),
    color: query.has('meters') ? [undefined, 'teal', 'orange'][i] : undefined})),
  active: 'default', updatedAt: 1, views: {}, ties: [], assignments: Object.fromEntries(keys.map((key, i) => [key, {space: query.has('warm') ? 'default' : spaces[i], session: {...sessions[i], machineId: 'local'}}])) }));
if (layout) {
  const saved = JSON.parse(localStorage.getItem('happiest.spaces'));
  saved.items.push({id: 'archive', name: 'Archive'});
  saved.assignments[keys[0]] = {...saved.assignments[keys[0]], space: 'archive',
    archive: {job: 'a1b90000-0000-4000-8000-000000000001', at: 1780000000000}};
  localStorage.setItem('happiest.spaces', JSON.stringify(saved));
}
const overviewData = {};
if (query.has('overview')) {
  const names = ['地图搜索', '论文修订', '移动工作台', '数据处理'];
  const summaries = ['地图缩放与地点搜索已经联通，等待确认搜索范围。','正在统一图表编号和引用格式，正文修订已合并。','后台同步已通过回归测试，正在检查弱网重连。','完成数据清洗，正在复核导出文件。'];
  const done = ['支持地图区域内检索', '完成摘要和引言的第一轮校对', '修复后台恢复时重复连接', '导出预处理后的样本'];
  const now = Math.floor(Date.now()/1000);
  const demo = JSON.parse(localStorage.getItem('happiest.spaces'));
  demo.items.forEach((item, i) => { item.name = ['开发','研究','个人'][i]; item.color=['indigo','teal','orange'][i]; });
  demo.ties = names.map((name, i) => {
    const id = 'tied-' + i;
    const indexes = [[0,1],[2,3],[4,5],[6,7]][i];
    const members = indexes.map((n,j) => {
      const role = [['交互设计','服务端'],['主笔','审校'],['Android','测试'],['数据','分析']][i][j];
      Object.assign(sessions[n],{title:name+' · '+role,agent:j?'claude':'codex',activity: query.has('allIdle')?'idle':query.has('manyNeeds')?'waiting':query.has('idleSome')&&i>=2?'idle':n===0?'waiting':n===3?'background':j?'idle':'running',
        instruction:n===0?'默认搜索当前地图区域，还是全部城市？':['优化检索接口','复核图表和引用','处理断线重连','检查导出结果'][i]});
      demo.assignments[keys[n]]={space:spaces[i%2],session:{...sessions[n],machineId:overviewMachine}};
      return {key:keys[n],role};
    });
    const monitor={enabled:true,provider:'codex',goal:name};
    overviewData[id] = { monitor, board: { version:2, updatedAt:now-130*(i+1),mainline:{line:summaries[i]},
      monitor:{...monitor,lastRunAt:now-130,calls:8,errors:0,lastError:''},
      members:indexes.map((n,j)=>({id:ids[n],role:members[j].role,state:sessions[n].activity,doing:sessions[n].instruction,todaySeconds:[5100,3700,2600,1350][i]*(j?1:2),turnStartedAt:now-300})),
      alerts:[],cards:[{id:'todo',member:ids[indexes[0]],text:['确认默认搜索范围','调小图注间距','测试离线启动','复核导出'][i],col:'todo',first:now-500,last:now-120},
        {id:'done',member:ids[indexes[1]],text:done[i],col:'done',first:now-1500,last:now-870*(i+1)},
        ...(query.has('dashboard') ? [1,2,3,4,5,6,7,8].map(k => ({id:'prior'+k,member:ids[indexes[1]],
          text:'完成阶段校验 '+k,col:'done',first:now-86400,last:now-3600*(1+(k*(i+2)+i*i)%23)})) : [])] } };
    if (query.has('autoReview') && i === 1) sessions[3].activity = 'idle';
    return {id,tags:[name],members,...(query.has('approval') && !query.has('autoReview') ? {autoMode:false} : {})};
  });
  // O1 overview states (T-5): the single sessions after the four groups, idle, running or waiting.
  for (const n of [8]) if (sessions[n]) sessions[n].activity = query.has('manyNeeds') ? 'waiting' : query.has('idleSome') ? 'running' : 'idle';
  // One five-member group with its Room, the last member selectable while idle (T-16 card inset).
  if (query.has('tiedFive')) {
    const five = [0,1,2,3,4], roles = ['Dev','Audit','UI Design','Git Sync','Dev2'];
    const titles = ['编写 Coding Agent 管理器','Dev agent 协作系统框架','Antigravity · happiest','Happiest Tied team','Happiest 的 Orca 五项新功能'];
    five.forEach((n,j) => {
      Object.assign(sessions[n], {title:titles[j], agent:['codex','claude','antigravity','claude','claude'][j], activity:j===1?'running':'idle',
        instruction:j===4?'上次：T-12 浅色模式验收':'处理 '+roles[j]});
      demo.assignments[keys[n]] = {space:spaces[0], session:{...sessions[n], machineId:overviewMachine}};
    });
    demo.ties[1].members = five.map((n,j) => ({key:keys[n], role:roles[j]}));
    overviewData['tied-1'].board.members = five.map((n,j) => ({id:ids[n], role:roles[j], state:sessions[n].activity, doing:sessions[n].instruction, todaySeconds:600, turnStartedAt:now-300}));
    demo.ties = [demo.ties[1], demo.ties[3]];
    delete overviewData['tied-0']; delete overviewData['tied-2'];
  }
  if (query.has('relay')) {
    demo.ties[0].external = {name:'Origin', description:'', liaison:keys[0], targets:['tied-1']};
    demo.ties[1].external = {name:'Recipient', description:'', liaison:keys[3], targets:[]};
  }
  // A coordinator group already chosen, for pages that cannot write the workspace themselves (the phone).
  if (query.has('coordinator')) demo.ties[0].council = {scope:{mode:'all',ids:[]}};
  sessions[8].title='日程助手';
  demo.assignments[keys[8]]={space:spaces[2],session:{...sessions[8],machineId:overviewMachine}};
  localStorage.setItem('happiest.spaces',JSON.stringify(demo));
  localStorage.setItem('happiest.todos.settings', JSON.stringify({enabled:!query.has('todosOff'),writer:keys[8],model:'off',scheduled:false,time:'09:00'}));
}
const listing = {sessions, agents: {codex: true, claude: true, antigravity: true}, tmuxInstall: null};
const source = query.has('pdfDesign')
  ? '\\documentclass{article}\n\\begin{document}\n\\section{Understanding visual attention}\nWe compare three methods for tracking visual attention.\nAccuracy increases with the size of the training set.\n\\end{document}\n'
  : '\\documentclass{article}\n\\begin{document}\n\\section{Retained workspace}\nA draft stays in its own space.\n\\end{document}\n';
const binding = {account: 'fixture', project: 'paper', name: 'Retained paper', writable: true, live: query.has('pdfDesign')};
if (query.has("paperReview")) binding.grantId = "1bc87939-3425-44d9-aed3-d1e19c9cb126";
const version = '1'.repeat(40);
function samplePdf(revised = false) {
  const stream = query.has('pdfDesign') ? [
    revised ? 'BT /F1 24 Tf 60 690 Td (Understanding visual attention in images) Tj ET' :
      'BT /F1 24 Tf 60 690 Td (Understanding visual attention) Tj ET',
    'BT /F1 14 Tf 60 650 Td (We compare three methods for tracking visual attention.) Tj ET',
    'BT /F1 14 Tf 60 628 Td (Accuracy increases with the size of the training set.) Tj ET',
    '0.91 g 60 433 475 156 re f 0.36 g 93 448 80 62 re f 230 448 80 90 re f 367 448 80 120 re f 0 g',
    'BT /F1 13 Tf 60 406 Td (Figure 1. Accuracy across the three methods.) Tj ET',
  ].join('\n') : 'BT /F1 16 Tf 60 700 Td (Retained workspace preview) Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  if (query.has("paperReview")) {
    const results = 'BT /F1 16 Tf 60 690 Td (Table 1. Accuracy: 84.2 percent on 300 samples.) Tj ET';
    objects[1] = '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>';
    objects.push(objects[2].replace('5 0 R', '7 0 R'), `<< /Length ${results.length} >>\nstream\n${results}\nendstream`);
  }
  let text = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, index) => { offsets.push(text.length); text += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const start = text.length;
  text += `xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map(n => String(n).padStart(10, '0')+' 00000 n \n').join('')}trailer\n<< /Root 1 0 R /Size ${offsets.length} >>\nstartxref\n${start}\n%%EOF\n`;
  return btoa(text);
}
const pdf = samplePdf();
const tailscalePeers = [
  {nodeId:'test-node',hostName:'Compute One',dnsName:'compute.example.ts.net',os:'linux',online:false,addresses:['100.64.0.11','fd7a:115c:a1e0::11'],lastSeen:'2026-12-15T03:00:00Z'},
  {nodeId:'test-phone',hostName:'Phone',dnsName:'phone.example.ts.net',os:'android',online:true,addresses:['100.64.0.12'],lastSeen:null},
  {nodeId:'test-known',hostName:'Known Workstation',dnsName:'known.example.ts.net',os:'macOS',online:true,addresses:['100.64.0.13'],lastSeen:null},
];
const savedTailscaleProfile = {name:'Known Workstation',host:'known.example.ts.net',port:'22',username:'fixture',
  tailscale:{nodeId:'test-known',dnsName:'known.example.ts.net'}};

const experimentSessions = {};
const expRecord = (index, phase) => ({
  machine: 'local', phase, history: [1.8, 1.3, 1.05], updated: 1, mark: null,
  meta: {id: 'aaff0010-0000-4000-8000-00000000000'+index, session: ids[0], name: index===1 ? 'Fixture training' : 'Fixture baseline',
    goal: 'Compare validation accuracy', expect: 'Accuracy above 0.70', watch: 'OOM', log: '/fixture/train.log', startedAt: 1780000000000,
    command: 'python train.py', language: 'en', cwd: '/fixture', commit: 'ac456d', dirty: false, config: 'lr: 0.001', configPath:'cfg.yaml', devices: '0', host:'', total:100, unit:'step'},
  events: [{at:1780000000100,kind:'result',metrics:{acc:index===1?0.75:0.70},artifacts:['out/ckpt']}],
  sample: {state:phase,log:'/fixture/train.log',lines:['step 75/100 loss=1.05','acc=0.75'],progress:{cur:75,total:100,unit:'step'},
    metrics:{loss:1.05},gpus:[{name:'Fixture GPU',utilization:60}],size:100,modified:1780000000000},
  exit: phase==='completed' ? {code:2,endedAt:1780000001000} : null,
  outcome: phase==='completed' ? {phase:'completed',reason:'Workload succeeded after the log follower exited.',at:1780000001200} : null,
});
const fixtureExperiments = [expRecord(1,'completed'), expRecord(2,'running')];
let callback = 0;
const handlers = new Map(), events = new Map();
window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {unregisterListener(event, id) {
  if (events.get(event) === id) events.delete(event);
  handlers.delete(id);
}};
if (query.has('room') && overviewData['tied-1']) {
  const now = Math.floor(Date.now()/1000);
  const task = (id, title, status, assignee, parent) => ({id, title, accept: '', parent, assignee, createdBy: ids[2], status, blockedBy: [], reviewBy: null,
    checkout: null, artifacts: [], note: '', gate: false, createdAt: now - 600, updatedAt: now - 60});
  overviewData['tied-1'].room = {version: 1, id: 'room-1', state: 'open', goal: '完成论文修订', deliverables: [], charter: ['投稿或对外分享'],
    budget: {wakes: 80, hours: 12, warn: 0.8, quotaFloor: 10}, lead: ids[2], pingPong: 6, template: null, pauseReason: null, openedAt: now - 3600, closedAt: null,
    usage: {wakes: 3, openSeconds: 3600, ratio: 0.08}, warn: false,
    tasks: [task('T-1', '完成论文修订', 'in_progress', ids[2], null), task('T-2', '统一图表编号', 'in_review', ids[3], 'T-1')],
    asks: [{id: 'A-1', task: 'T-2', kind: 'choose', title: '图表编号按章节还是全局？', body: '', why: '', recommend: 1, options: ['按章节', '全局连续'],
      ...(query.has('decisionPreview') ? {references:[{path:'/fixture/proof.pdf',label:'排版预览'}],canRequestReferences:true} : {}),
      questions: [], items: [], file: null, compare: null, then: 'wake', createdBy: ids[3], source: 'agent', gate: null, pair: null, state: 'pending',
      response: null, createdAt: now - 30, resolvedAt: null}],
    activity: [], notes: [], pairs: [], watchdog: {}, needs: [],
    members: {[ids[2]]: {queued: 0, waking: false, staged: false, awaiting: false, flag: null, task: 'T-1', lastWakeAt: null},
      [ids[3]]: {queued: 1, waking: true, staged: false, awaiting: false, flag: null, task: 'T-2', lastWakeAt: null}}};
}
if (query.has('projectStress')) {
  overviewData['tied-1'].room.activity=Array.from({length:1000},(_,i)=>({t:1700000000+i,by:ids[2],kind:'say',text:'Activity '+i}));
}
if (query.has('project')) {
  localStorage.setItem('happiest.sessionOutputs',JSON.stringify([
    {session:keys[2],target:'/fixture/results.md',openedAt:1780000000000,kind:'file'},
    {session:keys[2],target:'/unrelated/private',openedAt:1780000000000,kind:'file'},
    {session:keys[7],target:'/fixture/other-group.txt',openedAt:1780000000000,kind:'file'},
  ]));
  if (overviewData['tied-1']?.room) overviewData['tied-1'].room.deliverables=['论文附录'];
}
window.spaceFixture = {ids, keys, overviewData, tailscaleState: 'missing', tailscalePeers, archives: {}, calls: [], attachments: {}, writes: [], owners: {}, bindings: query.has("overview") ? {} : {[ids[1]]: {binding}},
  emit(event, payload) { const id = events.get(event); if (id) handlers.get(id)?.({event, id, payload}); },
  data(id, text) { this.attachments[id]?.events.onmessage({kind: 'data', data: btoa(text)}); },
};
window.__TAURI_INTERNALS__ = {metadata: {currentWindow: {label: 'main'}, currentWebview: {label: 'main'}},
  transformCallback(fn) { handlers.set(++callback, fn); return callback; }, unregisterCallback(id) { handlers.delete(id); },
  async invoke(cmd, args = {}) {
    const f = window.spaceFixture;
    f.calls.push({cmd, args});
    if (query.has('downloads') && cmd === 'remote_missing_paths') return [];
    if (query.has('downloads') && cmd === 'remote_download') return new Promise((resolve,reject)=>{
      (f.downloads??=[]).push({...args, resolve, reject});
    });
    if (cmd === 'cancel_download') {f.downloads.find(d=>d.id===args.id).resolve(null);return true;}
    if (cmd === 'reveal_download') {f.revealed=args.path;return;}
    if (cmd === 'menu_subscribe') {
      f.menu = args.events;
      f.menu.onmessage(['publish']);
      return;
    }
    if (cmd === 'menu_update') { f.snapshot = args.snapshot; return; }
    if (cmd === 'android_background_sync') return args.enabled ?? true;
    if (cmd === 'discover_macs') return f.nearbyMacs ?? [];
    if (cmd === 'lan_background_cache') {
      if (args.workspace) f.pending = args.workspace;
      else return f.background ?? null;
    }
    if (cmd === 'android_system_bars') return {radii:f.corners ?? (query.has('rounded') ? [32,36,40,30] : []),insets:f.insets ?? [2,20,4,10]};
    if (cmd === 'mac_form') return f.formResult ?? null;
    if (query.has('vh')) {
      if (cmd === 'vh_account' && f.vhBlocked) {
        if (args.action !== 'access' || args.accessPass !== 'fixture-grant') throw 'VH_NETWORK_RESTRICTED';
        f.vhBlocked = false;
        return null;
      }
      if (cmd === 'vh_account') return args.action === 'sessions' ? {sessions: []} : {token: 'fixture'};
      if (cmd === 'vh_bind') return;
      if (cmd === 'list_port_forwards') return f.forwards ?? [];
      if (cmd === 'start_port_forward') {
        const forward = {...args, id:'forward', localPort:41234, active:true};
        f.forwards = [forward];
        return forward;
      }
      if (cmd === 'list_sessions' && args.machineId === 'vh:remote') {
        if (f.rateLimited) throw {message: 'RPC rate limit reached'};
        if (!f.daemonReady) throw {message: 'Fixture daemon unavailable'};
        return {sessions: [], agents: {codex: true, claude: false, antigravity: false}, tmuxInstall: null};
      }
    }
    if (cmd === 'plugin:event|listen') { events.set(args.event, args.handler); return args.handler; }
    if (cmd === 'experiments_publish') { f.experimentMirror=args.snapshot; return; }
    if (cmd === 'experiments_action') {
      if (args.action === 'configure') return {sessions:experimentSessions};
      if (args.action === 'session') {experimentSessions[args.payload.session]=args.payload.enabled;return {sessions:experimentSessions};}
      if (args.action === 'list') return {sessions:experimentSessions,records:experimentSessions[ids[0]]?fixtureExperiments:[]};
      if (args.action === 'collect') {
        if (f.experimentCollectError) throw 'The fixture machine could not collect samples.';
        return {sessions:experimentSessions,records:fixtureExperiments.filter(row=>args.payload.ids.includes(row.meta.id))};
      }
      if (args.action === 'analyse') return {at:Date.now(),attemptedAt:Date.now(),result:{progress:null,eta:'30 s',metrics:{acc:.75},health:'warn',vsExpect:'偏离',note:'Fixture slower',evidence:[1],excerpts:[{line:1,text:'step 75/100 loss=1.05'}]}};
      if (args.action === 'mark') return {};
    }
    if (cmd === 'git_tools') {
      const op = args.operation, diff = 'diff --git a/src/app.ts b/src/app.ts\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -1,4 +1,5 @@\n import { start } from "./start";\n-const port = 3000;\n+const port = Number(process.env.PORT ?? 3000);\n+const host = "0.0.0.0";\n start(port);\n export {};\n';
      if (op === 'inspect') return {repo:true,root:'/fixture',mainRoot:'/fixture',linked:false,head:'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',branch:'main',branches:['main','feature/login'],remotes:['origin/main']};
      if (op === 'status') return {repo:true,branch:'main',dirty:2,ahead:1,behind:0,base:'origin/main'};
      if (op === 'review_summary') return {repo:true,root:'/fixture',base:'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',head:'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',branch:'main',truncated:false,branches:['main'],remotes:[],
        files:[{path:'src/app.ts',oldPath:null,added:2,removed:1,binary:false,status:'M',untracked:false,image:false},{path:'docs/notes.md',oldPath:null,added:3,removed:0,binary:false,status:'A',untracked:true,image:false}]};
      if (op === 'review_file') return {path:args.payload.path,truncated:false,diff:args.payload.path==='src/app.ts'?diff:'diff --git a/docs/notes.md b/docs/notes.md\n--- /dev/null\n+++ b/docs/notes.md\n@@ -0,0 +1,3 @@\n+# Notes\n+\n+Port comes from the environment.\n'};
      if (op === 'stage') { f.stagedContext=args.payload; return {folder:'/home/fixture/.local/share/happiest/reviews',files:Object.fromEntries(Object.keys(args.payload.files).map(name=>[name,'/home/fixture/.local/share/happiest/'+(args.payload.kind==='review'?'reviews/':'design/'+args.payload.id+'/')+name]))}; }
      throw 'Unsupported fixture git operation.';
    }
    if (cmd === 'dia_design_take') {
      if (!f.diaBatch || !args.targets.includes(f.diaBatch.target)) return [];
      const batch = f.diaBatch;
      delete f.diaBatch;
      return [batch];
    }
    if (cmd === 'terminal_auto_tied' && f.testingDia) return !f.diaBusy;
    if (cmd === 'web_preview_history') {
      if (!f.history || f.history.id !== args.id) return [false,false];
      if (args.direction === 'back') f.history.index = Math.max(0, f.history.index - 1);
      if (args.direction === 'forward') f.history.index = Math.min(1, f.history.index + 1);
      return [f.history.index === 1, f.history.index === 0];
    }
    if (cmd === 'terminal_clipboard_write') { f.clipboard=args.text;return; }
    if (query.has('resources')) {
      if (cmd === 'machine_store_load') return {profiles:['Studio','Lab'].map(name=>({
        name,host:name.toLowerCase()+'.example.test',username:'demo',port:'22',remembered:true})),pinnedHosts:[]};
      if (cmd === 'can_remember_credentials') return true;
      if (cmd === 'probe_machine') return false;
      if (cmd === 'connect' && args.host==='lab.example.test') throw 'offline';
      if (cmd === 'connect' || (cmd==='list_sessions' && args.machineId.includes('studio.example.test'))) return {
        ...listing,agents:{codex:true,claude:false,antigravity:false},sessions:[],remembered:true};
      if (cmd === 'machine_agent_usage' && args.machineId!=='local') return {
        codex:{state:'available',windows:[{minutes:300,usedPercent:88,resetsAt:Math.floor(Date.now()/1000)+7200},
          {minutes:10080,usedPercent:23,resetsAt:Math.floor(Date.now()/1000)+172800}]},
        claude:{state:'noData'}, antigravityInstalled:false};
    }
    if (cmd === 'machine_agent_usage' && (query.has('rotate') || query.has('meters'))) return {
      codex:{state:'available',windows:[{minutes:300,usedPercent:25,resetsAt:null},{minutes:10080,usedPercent:60,resetsAt:null}],
        credits:{hasCredits:!query.has('empty-credit'),unlimited:false,balance:query.has('empty-credit')?'0':'7500'},
        monthlyCreditLimit:{used:query.has('empty-credit')?10000:2500,limit:10000,remainingPercent:query.has('empty-credit')?0:75,resetsAt:null}},
      claude:{state:'available',quota:{source:'cli',observedAt:1,windows:[{minutes:300,usedPercent:10,resetsAt:null},{minutes:10080,usedPercent:23,resetsAt:null}]}},
      antigravity:{state:'available',windows:[{minutes:300,usedPercent:53,resetsAt:null},{minutes:10080,usedPercent:32,resetsAt:null}],
        groups:[
          {name:'Claude and GPT models',windows:[{minutes:300,usedPercent:53,resetsAt:null},{minutes:10080,usedPercent:32,resetsAt:null}]},
          {name:'Gemini Models',windows:[{minutes:300,usedPercent:16,resetsAt:query.has('expiredGemini')?1:null},{minutes:10080,usedPercent:8,resetsAt:null}]}
        ]},
      antigravityInstalled:true};
    if (cmd === 'rotation_context') return [{speaker:'user', text:'Review the layout'}, {speaker:'assistant', text:'Updated CSS'}];
    if (cmd === 'terminal_auto_tied' && query.has('rotate')) {
      if (!f.readyToPaste) throw 'Fixture prompt unavailable';
      f.staged = args;
      return true;
    }
    if (query.has('approval') && ['terminal_auto_tied','terminal_stage_tied'].includes(cmd)) {
      f.attempts = (f.attempts || 0) + 1;
      if (f.uncertain) throw 'Lost receipt';
      if (f.blocked || f.attempts === 1) return false;
      f.staged = args;
      return true;
    }
    if (cmd === 'terminal_stage_tied') {
      if (query.has("project") && f.loseReceipt) throw Error("Lost CLI receipt");
      if (query.has("paperReview") && f.loseReceipt) throw Error("Lost reply");
      if (f.rejectNextStage) { f.rejectNextStage=false; return false; }
      if (f.rejectStage) return false;
      f.staged=args;return true;
    }
    if (cmd === 'lan_phone_call' && args.request.op === 'read_experiments') return {enabled:query.has('experiments'),records:fixtureExperiments};
    if (query.has('studio')) {
      if (cmd === 'machine_store_load') return {profiles:[{host:'studio.example.test',name:'Studio',username:'demo',port:'22',remembered:true}],pinnedHosts:[]};
      if (cmd === 'can_remember_credentials') return true;
      if (cmd === 'connect') return {...listing, remembered:true};
    }
    if (cmd === 'machine_store_load') return {profiles: query.has('tailscale') ? [savedTailscaleProfile] : [], pinnedHosts: []};
    if (cmd === 'tailscale_status') return {state:f.tailscaleState, tailnet:'Fixture tailnet', account:'fixture@example.test',
      peers:f.tailscaleState==='running' ? f.tailscalePeers : []};
    if (cmd === 'tailscale_login') { f.tailscaleState='running'; return true; }
    if (cmd === 'verify_ssh_host' && query.get('tailscale') === 'phone') throw 'Fixture SSH is unreachable.';
    if (cmd === 'verify_ssh_host' && query.has('tailscale')) throw {kind:'hostKey', fingerprint:'SHA256:fixture', changed:false};
    if (cmd === 'session_removals') return [];
    if (cmd === 'local_machine') return {host: 'Fixture Mac', username: 'fixture', listing};
    if (cmd === 'list_sessions') return listing;
    if (cmd === 'ownership_snapshot') return f.owners;
    if (cmd === 'claim_session') { const owner = f.owners[args.sessionKey]; if (owner && !args.force) return owner; return f.owners[args.sessionKey] = {window: 'main', slot: args.slot}; }
    if (cmd === 'release_session') { const owner = f.owners[args.sessionKey]; if (owner?.window === 'main' && owner.slot === args.slot) delete f.owners[args.sessionKey]; return; }
    if (cmd === 'session_terminal_state') return {attached: query.has('mirror'), windowCols: query.has('mirror') ? 132 : 90};
    // The phone can attach before the first visible layout. Track the
    // actual resize RPC for this attachment, not just its initial 80 cols.
    if (cmd === 'terminal_resize' && query.has('mirror')) {
      const item = f.attachments[args.attachmentId];
      if (item) f.attachments[args.attachmentId] = { ...item, cols: args.cols, rows: args.rows };
      return;
    }
    if (cmd === 'set_terminal_parked') {
      const item = f.attachments[args.attachmentId];
      if (!item || item.slot !== args.slot || item.sessionId !== args.sessionId || item.machineId !== args.machineId) return false;
      item.parked = args.parked;
      if (!args.parked && f.replay) {
        f.data(args.attachmentId, f.replay);
        delete f.replay;
      }
      return true;
    }
    if (cmd === 'attach' && query.has('approval') && layout === 'phone') {
      f.attachments[args.attachmentId] = args;
      setTimeout(() => f.data(args.attachmentId, '\x1b[?2004hReady'), 10);
      return;
    }
    if (cmd === 'attach') { f.attachments[args.attachmentId] = args; setTimeout(() => f.data(args.attachmentId, 'Retained pane '+args.slot+'\r\n'), 10); return; }
    if (cmd === 'detach') { delete f.attachments[args.attachmentId]; return; }
    if (cmd === 'create_session') {
      const id = (args.agent === 'antigravity' ? 'agy' : args.agent) + '-10000000-0000-4000-8000-00000000000' + (sessions.length + 1);
      sessions.push({...sessions[0], id, agent: args.agent, cwd: args.cwd, title: null});
      return id;
    }
    if (cmd === 'archive_workspace') {
      if (args.operation === 'archive') {
        f.archives[args.payload.job] = args.payload;
        for (const item of args.payload.members) sessions.find(({id}) => id === item.id).exited = true;
        return {at: 1780000000000, members: args.payload.members.map(({id}) => ({id, nativeId: '20000000-0000-4000-8000-000000000001'}))};
      }
      if (args.operation === 'summary') return f.archives[args.payload.job]?.group ? {
        status: 'ready', text: 'Tied archive summary', collaboration: {monitor: {enabled: true, provider: 'claude'},
          project: 'Prepare the paper for review', mainline: 'Review underway',
          duties: [{id: ids[2], responsibility: 'Check the proof', activity: 'Reviewed the last draft'}],
          hosts: [{name: 'review-host', destination: 'fixture.test', note: 'Review machine'}]},
      } : {status: 'ready', text: 'Paper archived summary'};
      if (args.operation === 'restore') return {};
    }
    if (cmd === 'terminal_input') { f.writes.push(args); return; }
    if (query.has('pairedOverview') && cmd === 'lan_phone_call') {
      if (args.request.op === 'sync_workspace') return {profiles:[], pins:[], recent:[], sessionRemovals:[]};
      if (args.request.op === 'send_shared_todo') {
        f.plan=args.request.args; f.newPlan='更新后的计划'; f.schedule();
        return;
      }
    }
    if (cmd === 'lan_phone_edit' && query.has('pairedOverview')) {
      const pending = f.nextPhoneEdit;
      delete f.nextPhoneEdit;
      await pending;
      return {paired:true,address:args.address,displayName:args.displayName,sameMac:true};
    }
    if (cmd === 'lan_phone_status') return query.has('experiments') || query.has('pairedOverview') ? {paired:true,address:'127.0.0.1'} : {paired: false};
    if (cmd === 'lan_host_status') return {active: false, devices: 0, clients: []};
    if (query.has('overview') && (cmd === 'todos_watch' || cmd === 'todos_phone_watch')) {
      f.schedule = () => {
        const snapshot = {updatedAt:Date.now(),done:['a'],content:{version:2,
        date:new Date().toLocaleDateString('sv-SE'),items:[
          {id:'a',time:'09:00 – 10:00',title:'阅读昨日实验报告'},
          {id:'b',time:'10:00 – 11:30',title:'确认搜索交互',actions:[{text:'核对默认搜索范围',refs:['tied:地图搜索']}]},
          {id:'c',time:'14:00 – 15:30',title:'审阅论文排版'},
          {id:'d',time:'16:00 – 17:00',title:f.newPlan || '移动端回归测试'}]}};
        args.events.onmessage({kind:'snapshot', snapshot:cmd === 'todos_watch' ? snapshot :
          {enabled:true, writerKey:keys[8], acceptsInstructions:true, snapshot}});
      };
      f.schedule();
      return;
    }
    if (cmd === 'todos_action') {
      if (args.action.kind === 'requestUpdate') {
        if (f.failPlan) throw 'Writer is busy';
        f.plan=args; f.newPlan='更新后的计划'; f.schedule();
      }
      return;
    }
    if (cmd === 'overview_brief') {
      if (f.failBrief) throw 'Provider unavailable';
      return {summary:'移动端与论文修订都已进入复核阶段，地图搜索仍待确认范围。',next:'先确认搜索范围，再安排弱网重连测试。'};
    }
    if (cmd === 'todos_models') return {codex: 'missing', claude: 'missing'};
    if (cmd === 'autopilot_check') return {status:'ok', summary:'Checked fixture group'};
    if (query.has('relay')) {
      const request = f.approval ??= {id:'relay-1',sender:ids[0],target:ids[3],text:'Review ./demo.png',createdAt:1,
        bridge:{sourceGroup:'tied-0',targetGroup:'tied-1',targetKey:keys[3],relayKey:keys[3],chain:['Origin','Recipient']}};
      if (cmd === 'tied_claim_bridge_relay') return false;
      if (cmd === 'tied_read_bridges') return {pending:{'tied-0':f.finished?[]:[{...request}]},counts:{}};
      if (cmd === 'tied_exchange' && args.operation.startsWith('bridge_')) {
        const p = args.payload;
        if (args.operation === 'bridge_ack') {
          request.receipt=p.receipt;
          request.delivery='[Tied]\\nOrigin → Recipient\\n'+request.text;
          return {delivery:request.delivery};
        }
        if (args.operation === 'bridge_receive') return {};
        if (!request.receipt || p.receipt!==request.receipt) throw 'Wrong receipt';
        if (args.operation === 'bridge_relay') {
          if (f.failRelay || p.paths.join()!=='./demo.png' || p.targetKey!==keys[3]) throw 'Relay failed';
          request.delivery=request.delivery.replace('./demo.png','/tmp/happiest-tied-test/1-demo.png');
          return {delivery:request.delivery};
        }
        if (args.operation === 'bridge_finish') f.finished=true;
        if (args.operation === 'bridge_release') {delete request.receipt;delete request.delivery;}
        return {};
      }
    }
    if (cmd === 'tied_room_claim') return true;
    if (cmd === 'room_artifact_preview' && query.has('decisionPreview') && args.request.path === '/fixture/proof.pdf') {
      return Uint8Array.from(atob(pdf), c => c.charCodeAt(0)).buffer;
    }
    if (cmd === 'tied_publish_room_asks') { f.publishedAsks = args.asks; return null; }
    if (cmd === 'tied_room_wake') { (f.roomWakes ??= []).push(args); return f.roomOutcome ?? 'submitted'; }
    if (cmd === 'tied_exchange' && args.operation.startsWith('room_') && overviewData[args.group]?.room) {
      const room = overviewData[args.group].room;
      const op = args.operation, p = args.payload;
      if (op === 'room_queue') return {room: null, state: room.state, members: {[ids[2]]: {waking: false, staged: false}, [ids[3]]: {waking: f.roomWaking ?? true, staged: false}}};
      if (op === 'room_wake_begin') return {packet: '[Tied Room · 唤醒]\n房间目标：完成论文修订\nT-2 统一图表编号（待审，你负责）', receipt: '00000000-0000-4000-8000-0000000000aa', events: 1, room};
      if (op === 'room_wake_finish') { f.roomWaking = false; room.usage.wakes++; return {room}; }
      if (op === 'room_wake_release') return {room};
      if (op === 'room_answer') {
        const card = room.asks.find(item => item.id === p.ask);
        Object.assign(card, {state: 'answered', response: {choice: p.choice, text: p.text, note: p.note}, resolvedAt: Math.floor(Date.now()/1000)});
        return {room: structuredClone(room)};
      }
      return {room};
    }
    if (cmd === 'tied_exchange') {
      if (args.operation === 'coordinate' && overviewData[args.group]) {
        const g = overviewData[args.group];
        const data = g.coordination ?? {revision:0, marks:{}, proposal:{}, history:[], memory:{}, workflow:{mode:'free',steps:[],index:0}};
        const p = args.payload;
        if (p.kind === 'generate') data.proposal = {at:Date.now()/1000,draft:{mode:'sequence', index:0, steps:
          g.board.members.map((m,i)=>({member:m.id,text:i?'核对输出并记录验收证据':'实现调整并补充测试',gate:!!i}))}};
        else if (p.kind === 'mark') data.marks[p.key] = p.until;
        else {
          if (data.revision !== p.revision) throw Error('Conflict');
          data.revision++;
          if (p.workflow) data.workflow=p.workflow;
          if (p.kind==='advance') data.workflow.index++;
        }
        g.coordination=data;
        return structuredClone(data);
      }
      if (query.has('approval') && !query.has('relay') && args.group === 'tied-1') {
        const request = f.approval ??= {id:'manual-1',sender:ids[2],target:ids[3],text:'Review the figures',createdAt:1};
        if (args.operation === 'ack') {
          if (request.receipt) throw 'Already reserved';
          request.receipt=args.payload.receipt;
          request.delivery='[Tied from author]\n'+(args.payload.editedText ?? request.text);
          return {delivery:request.delivery};
        }
        if (['release','finish'].includes(args.operation)) {
          if (request.receipt !== args.payload.receipt) throw 'Wrong receipt';
          if (args.operation === 'finish') f.finished=true;
          else {delete request.receipt;delete request.delivery;}
          return {};
        }
        return {initialized:true,version:18,path:'/fixture/exchange.py',...overviewData[args.group],messages:f.finished?[]:[{...request}]};
      }
      // Monitor's route draft: the test plays Monitor by writing f.organize.proposal.
      const organized = () => ({revision:0, marks:{}, proposal:{}, history:[], memory:{}, workflow:{mode:'free',steps:[],index:0}, routesProposal:f.organize.proposal});
      if (f.organize && args.operation === 'coordinate') {
        f.organize.calls.push(args.payload.kind);
        f.organize.proposal = args.payload.kind === 'routes' ? {pending:true, at:Date.now()/1000} : {};
        return organized();
      }
      const state = f.tiedPolicy ??= {};
      if (args.operation === 'spawn_policy') {
        await new Promise((resolve) => setTimeout(resolve, 400));
        if (f.rejectTiedPolicy) throw 'Fixture rejected the policy.';
        const ids = new Set(state[args.group]);
        if (args.payload.enabled) ids.add(args.payload.member); else ids.delete(args.payload.member);
        state[args.group] = [...ids];
        return {spawnPolicy: state[args.group]};
      }
      const memberRequests = f.showSpawnRequest ? [{
        id: 'f1e20001-0000-4000-8000-000000000001', kind: 'spawn', sender: ids[2], role: 'Review assistant', agent: 'codex',
        worktree: 'current', name: null, text: 'Review the revised draft.', createdAt: Date.now(),
      }] : [];
      return {initialized: true, version: 15, path: '/fixture/exchange.py', ...overviewData[args.group], messages: [], memberRequests, spawnPolicy: state[args.group] ?? [],
        ...(f.organize ? {monitor:{enabled:true, provider:'claude'}, coordination:organized()} : {})};
    }
    if (cmd === 'overleaf_ui') {
      const op = args.operation;
      if (op.kind === 'bindings') return structuredClone(f.bindings);
      if (op.kind === 'preparePdfNotes') {
        if (f.grantChanged || op.grantId !== f.bindings[op.session]?.binding.grantId) throw Error('Grant changed');
        return true;
      }
      if (op.kind === 'pdfReply') {
        if (op.grantId !== f.bindings[op.session]?.binding.grantId || f.rejectAnswer) throw Error('Feedback unavailable');
        const answer = f.answers?.[op.id];
        if (f.delayAnswer) return new Promise(resolve => { f.finishAnswer = () => resolve(answer); });
        return answer;
      }
      if (op.kind === 'tree' && f.noTree) throw Error("Offline tree");
      if (op.kind === 'liveRead') return {version, text:source, writable:true, cursors:[]};
      if (op.kind === 'syncPdf') return [{path:'main.tex',line:3,column:1}];
      if (op.kind === 'inspect') {
        const item = f.bindings[op.session]?.suggestions?.find(row=>row.id===op.id);
        if (!item) throw Error("Unknown suggestion");
        if (f.paperBlock) return {...item, blocks:[f.paperBlock]};
        return {...item,blocks:[{id:0,line:3,status:'pending',before:'\\section{Understanding visual attention}',after:'\\section{Visual attention in image classification}'}]};
      }
      if (op.kind === 'tree') {
        const files = [{path: 'main.tex', text: true}];
        if (query.has('paperReview')) files.push({path:'refs.bib',text:true});
        return {version, files, suggestions: []};
      }
      if (op.kind === 'read' && op.path === 'refs.bib') return {version, text: '@article{original, title={Visual attention}}'};
      if (op.kind === 'read') return {version, text: source};
      if (op.kind === 'compile') {
        const pdfRevision = f.pdfRevision || 'pdf-1';
        return {version, sourceVersion: version, pdfRevision, stale: !!f.stalePaper, log: '', pdf: op.known === pdfRevision ? undefined : f.revised ? samplePdf(true) : pdf};
      }
      if (op.kind === 'exportPdf') { f.pdfExport = op; return true; }
      return null;
    }
    if (cmd === 'machine_status') return {os: 'Fixture OS', arch: 'arm64', cores: 8, uptime: 60, load: 0, memoryTotal: 17179869184, memoryUsed: 1073741824, gpus: []};
    if (query.has('slowDirectory') && cmd === 'remote_directory' && !f.directoryReleased) return new Promise((resolve, reject) => {
      (f.directories ??= []).push({...args, resolve, reject});
    });
    if (query.has("project") && ["remote_directory","remote_browse_path","remote_preview"].includes(cmd)) {
      const content = new TextEncoder().encode("# 训练结果\n\n第 8,400 步 · Top-1 为 75.8%\n距离最终采样还差 3,600 步。\n\n|Step|Top-1|\n|---|---|\n|8400|75.8%|\n");
      const entry = {name:"results.md",path:"/fixture/results.md",kind:"file",size:content.length,modifiedAt:f.fileTime || 1780000000};
      if (cmd === "remote_directory" && f.projectSearch) return {path:"/fixture",root:"/fixture",partial:false,
        entries:Array.from({length:1000},(_,i)=>({name:"match"+i,path:"/fixture/match"+i,kind:"file",size:1,modifiedAt:1}))};
      if(cmd === "remote_directory") return {path:"/fixture", root:"/fixture", partial:!args.cursor, next:args.cursor ? undefined : "second",
        entries:args.cursor ? [entry] : [{name:".hidden",path:"/fixture/.hidden",kind:"file",size:1,modifiedAt:1},
          {name:"other",path:"/fixture/other",kind:"symlink",size:1,modifiedAt:1}]};
      if(args.path !== entry.path || args.root !== "/fixture") throw Error("Outside project");
      return cmd === "remote_preview" ? [...content] : {kind:"file",value:entry};
    }
    if (cmd === 'remote_directory') return {path: '/fixture', partial: false, entries: [
      ...(query.has('downloads') ? [{name:'reports',path:'/fixture/reports',kind:'directory',size:null,modifiedAt:null}] : []),
      {name:'sample.py',path:'/fixture/sample.py',kind:'file',size:64,modifiedAt:null},
      ...(query.has('slowPreview') ? [{name:'photo.png',path:'/fixture/photo.png',kind:'file',size:4000000,modifiedAt:null},
        {name:'notes.md',path:'/fixture/notes.md',kind:'file',size:120,modifiedAt:null}] : []),
      {name:'中文 #.html',path:'/fixture/中文 #.html',kind:'file',size:100,modifiedAt:null},
    ]};
    if (cmd === 'remote_browse_path' && args.path === '/fixture/中文 #.html') return {
      kind:'file', value:{name:'中文 #.html',path:'/fixture/中文 #.html',kind:'file',size:100,modifiedAt:null},
    };
    if (cmd === 'open_web_preview_window') return {label:'web-preview-window-test-html',url:args.url,source:args.source,minimized:false};
    // T-10: previews the test answers by hand, with progress, cancellation and failures.
    if (query.has('slowPreview') && cmd === 'remote_preview' && args.path !== '/fixture/sample.py') return new Promise((resolve, reject) => {
      (f.previews ??= []).push({...args, resolve, reject});
    });
    if (cmd === 'cancel_preview') {
      (f.cancelled ??= []).push(args.id);
      f.previews?.find(p => p.id === args.id)?.reject('已取消预览。');
      return true;
    }
    if (cmd === 'remote_preview' && args.path === '/fixture/sample.py') {
      return [...new TextEncoder().encode('# fixtures\ndef greet():\n    return "hello"\n')];
    }
    if (cmd === 'can_remember_credentials') return true;
    return null;
  },
};

if (query.has('pdfDesign')) {
  window.spaceFixture.suggest = (id,description) => {
    const author=ids[1];
    const current=window.spaceFixture.bindings[author];
    current.suggestions=[...(current.suggestions||[]),{author,id,description,path:'main.tex',revision:id+'-1',status:'pending'}];
    current.pending=current.suggestions.length;
  };
}
