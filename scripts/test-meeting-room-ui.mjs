// Renders the real Room panel as the lead meeting (the coordinator group's room) in headless Chrome with seeded data:
// the lead nodes in six states with their one-click fixes, one card per downward action (dissolving and creating a
// group need their own tick), task receipts that open the target room or retry, a coordinator report with source
// chips, masked secrets and the read bar, the meeting entry form and the phone strip. Screenshots in Chinese and
// English, light and dark, desktop and phone, go to HAPPIEST_TEST_ARTIFACTS.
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
    import { RoomPanel } from './src/tied-room-panel';
    import { publishCoordinator } from './src/coordinator';
    const query = new URLSearchParams(location.search);
    setUiLanguage(query.get('language') === 'zh' ? 'zh' : 'en');
    document.documentElement.dataset.theme = query.get('theme') || 'dark';
    document.documentElement.dataset.desktop = '';
    const now = 1800000000;
    const id = (n, agent = 'claude') => agent + '-' + String(n).repeat(8) + '-' + String(n).repeat(4) + '-4' + String(n).repeat(3) + '-8' + String(n).repeat(3) + '-' + String(n).repeat(12);
    const host = id(1), scribe = id(2, 'codex');
    const names = ['FusionA', 'ModelCollapse', 'KBL', 'Relay', 'Eval Bench', 'Paper'];
    const leadIds = names.map((_, i) => id(i + 3, i % 2 ? 'codex' : 'claude'));
    const groups = [{ id: 'coord', tags: ['Profiler'], pinned: false, council: { scope: { mode: 'all', ids: [] } },
        members: [{ key: 'local:' + host, role: 'Coordinator' }, { key: 'local:' + scribe, role: 'Scribe' }] },
      ...names.map((name, i) => ({ id: 'g' + i, tags: [name], pinned: false, members: [{ key: 'm' + i + ':' + leadIds[i], role: 'Lead' }, { key: 'm' + i + ':x', role: 'Dev' }] }))];
    const sessions = [{ id: host, agent: 'claude', activity: 'running', title: 'profiler-coord', cwd: '/Users/me/profiler' }, { id: scribe, agent: 'codex', activity: 'idle', title: 'profiler-scribe' },
      ...leadIds.map((lead, i) => ({ id: lead, agent: lead.split('-')[0], activity: ['idle', 'running', 'idle', 'waiting', 'idle', 'idle'][i], exited: i === 4, title: names[i].toLowerCase() + '-lead', machine: i }))];
    const keyOf = s => s.machine === undefined ? 'local:' + s.id : 'm' + s.machine + ':' + s.id;
    const lookup = { sessions, keyOf, titleOf: s => s.title, place: g => g.id === 'coord' ? { machine: 'MacBook Pro', spaceName: 'Papers' } : {} };
    window.leadStates = () => ({
      g0: { state: 'idle', lead: leadIds[0], syncedAt: now - 60, space: 'Papers', machine: 'MacBook Pro' },
      // T-13: the coordinator's last snapshot still says idle, but the session list shows the lead mid-turn.
      g1: { state: 'idle', lead: leadIds[1], syncedAt: now - 60, space: 'Papers', machine: 'MacBook Pro' },
      g2: { state: 'recovering', lead: leadIds[2], syncedAt: now - 60, space: 'Experiments', machine: 'MacBook Pro' },
      g3: { state: 'running', lead: leadIds[3], syncedAt: now - 60, space: 'Infra', machine: 'MacBook Pro' },
      g4: { state: 'unrecoverable', lead: leadIds[4], syncedAt: now - 60, reason: '缺少原对话 ID，请打开会话选择历史记录', space: 'Infra', machine: 'MacBook Pro' },
      g5: { state: 'offline', lead: leadIds[5], syncedAt: now - 2400, reason: '机器离线', space: 'Papers', machine: 'Mac 6' } });
    const body = (action) => 'Happiest · coord\\n' + JSON.stringify(action, null, 2);
    const action = (n, op, group, params) => ({ id: 'act-' + n, op, group, grant: 'grant-' + group, lead: leadIds[+group.slice(1)] ?? '', roomId: group === 'g0' ? 'room-g0' : '', params });
    const card = (n, title, act, why, task) => ({ id: 'A-' + n, task, kind: 'confirm', title, body: body(act), why, recommend: null, options: [], questions: [], items: [],
      file: null, compare: null, then: 'wake', createdBy: host, source: 'agent', gate: null, pair: null, state: 'pending', response: null, createdAt: now - 100, resolvedAt: null });
    const task = (n, title, status, note = '', extra = {}) => ({ id: 'T-' + n, title, accept: '由用户单独确认后执行', parent: n === 1 ? null : 'T-1', assignee: n === 1 ? host : null,
      createdBy: host, status, blockedBy: [], reviewBy: null, checkout: null, artifacts: [], note, gate: false, createdAt: now - 3000, updatedAt: now - 60 + n, ...extra });
    const receipt = (label, value) => label + ' · ' + JSON.stringify(value);
    window.seed = () => ({ version: 1, id: 'meeting-1', state: 'open', goal: '统筹本周论文投稿、KBL 消融实验与闲置组清理', deliverables: [], charter: ['改变目标、范围或交付物'],
      budget: { wakes: 80, hours: 4, warn: 0.8, quotaFloor: 10 }, lead: host, pingPong: 6, template: null, pauseReason: null, openedAt: now - 1500, closedAt: null,
      usage: { wakes: 12, openSeconds: 1500, ratio: 0.15 }, warn: false,
      tasks: [task(1, '统筹本周论文投稿、KBL 消融实验与闲置组清理', 'in_progress'),
        task(2, '派任务 · FusionA', 'in_progress'), task(3, '开启 Room · KBL', 'in_progress'), task(4, '解散 Tied 组 · Eval Bench', 'in_progress'), task(5, '新建 Tied 组 · Ablation Squad', 'in_progress'),
        task(6, '派任务 · ModelCollapse', 'done', receipt('已送达', { id: 'act-6', group: 'g1', roomId: 'room-g1', task: 'T-15' })),
        task(7, '开启 Room · Relay', 'in_progress', receipt('排队中', { id: 'act-7', group: 'g3' })),
        task(8, '派任务 · Paper', 'blocked', receipt('失败', { id: 'act-8', group: 'g5', error: '机器离线' }))],
      asks: [card(1, '派任务 · FusionA', action(1, 'assign', 'g0', { title: '补齐表 2 的 B3 基线并冻结初稿', accept: '3 次随机种子均值±方差写进表 2', body: '' }),
          'Writing 2 分钟前在终端询问是否补 B3 基线。', 'T-2'),
        card(2, '开启 Room · KBL', action(2, 'open-room', 'g2', { goal: '自主完成 3 项消融实验并汇总到 PNAS 附录' }), 'Monitor 显示 3 项消融积压。', 'T-3'),
        card(3, '解散 Tied 组 · Eval Bench', action(3, 'propose-end', 'g4', {}), '6 天无活动且没有未提交改动。\\n解散后停止协作，未完成任务不再推进，保留各会话。\\n' + leadIds[4], 'T-4'),
        card(4, '新建 Tied 组 · Ablation Squad', { ...action(4, 'propose-group', 'act-4', { name: 'Ablation Squad', members: ['claude:Lead', 'codex:Runner'] }), group: 'act-4', lead: '', grant: '' },
          '承接 PNAS 审稿新增的消融。\\n在协调组所在机器和空间创建新会话，可能占用模型额度。', 'T-5')],
      activity: [{ t: now - 300, by: host, kind: 'note', text: 'coord groups · g0, g1, g2, g3, g4, g5' },
        { t: now - 200, by: host, kind: 'comment', text: 'T-1 已汇报', task: 'T-1' }],
      notes: ['coord groups · g0, g1, g2, g3, g4, g5', 'coord show · g0', 'coord show · g2', 'coord show · g4', 'coord tail · g0 · ' + leadIds[0] + ' · 200 行', 'coord show · g5']
        .map((text, i) => ({ t: now - 400 + i, by: host, text, artifact: null })),
      members: { [host]: { queued: 0, waking: false, staged: false, awaiting: false, flag: null, task: 'T-1', lastWakeAt: now - 300 },
        [scribe]: { queued: 0, waking: false, staged: false, awaiting: false, flag: null, task: null, lastWakeAt: null } },
      pairs: [], watchdog: {}, needs: [] });
    window.report = '1) FusionA 等你确认是否补表 2 的 B3 基线 [来源: FusionA · 终端 · 21:42]；今天 15:00 前有 2 小时评审窗口 [来源: Todos · 今日计划]。\\n2) KBL 的 Monitor 显示 3 项消融积压，建议开自主 Room [来源: KBL · Monitor]；Eval Bench 6 天无活动，建议解散。\\n终端摘录：Table 1 verified. Token=[redacted] · Ask: include baseline B3 before freezing?';
    window.calls = [];
    function App({ empty }) {
      const [inboxes, setInboxes] = useState({ coord: { path: '', messages: [], room: empty ? undefined : window.seed() } });
      const [current, setCurrent] = useState('local:' + host);
      const ref = useRef(null);
      const call = async (group, operation, payload) => {
        window.calls.push({ group, operation, payload });
        if (operation === 'coord_archive_view') return {
          rounds: ['Final round', 'First round'], meta: {goal:'Final round'}, members:{dev:'Dev'},
          items:[{kind:'task',data:{id:'T-1',title:'Review camera-ready text',status:'done'}},
            {kind:'thread',task:'T-1',data:{by:'dev',text:'Checked the final draft.'}},
            {kind:'card',data:{id:'A-1',title:'Publish?',state:'rejected',response:{note:'Keep private'}}}]};
        if (operation === 'room_view' && payload.task === 'T-4') return {thread:[],task:{
          ...window.seed().tasks[3],status:'done',note:receipt('已送达',{group:'g4',id:'act-4',archive:'archive-1'})}};
        if (operation === 'room_view' && payload.task) return { thread: [{ t: now - 600, by: 'user', kind: 'system', text: '用户开启负责人会议' },
          { t: now - 200, by: host, kind: 'comment', text: window.report }, { t: now - 100, by: 'user', kind: 'comment', text: 'KBL 那边先别开太大预算 [来源: x]' }] };
        if (operation === 'room_answer') {
          const room = structuredClone(inboxes[group].room);
          Object.assign(room.asks.find(c => c.id === payload.ask), { state: payload.action === 'accept' ? 'accepted' : 'rejected', response: payload, resolvedAt: now });
          setInboxes({ ...inboxes, [group]: { ...inboxes[group], room } });
          return { room };
        }
        return {};
      };
      return <main className="app with-inspector" style={{ height: '100vh', display: 'grid', gridTemplateColumns: '0px minmax(0, 1fr) var(--meeting-width, 600px)' }}>
        <div style={{ gridArea: '1 / 2', padding: 20, color: 'var(--muted)' }}>{current}</div>
        <RoomPanel group={groups[0]} groups={groups} lookup={lookup} inbox={inboxes.coord} call={call} current={current}
          open={key => { window.calls.push({ open: key }); setCurrent(key); }} openRoom={(group, roomId) => window.calls.push({ openRoom: group, roomId })}
          close={() => window.calls.push({ close: true })} panelRef={ref} />
      </main>;
    }
    const root = createRoot(document.getElementById('root'));
    window.mount = (empty = false) => { publishCoordinator(window.leadStates()); root.render(null); setTimeout(() => root.render(<App key={String(empty)} empty={empty} />)); };
    window.now = now;
    window.leadIds = leadIds;
    window.host = host;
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
  const wait = async (expression, label) => { for (let i = 0; i < 150; i++) { if (await read(expression).catch(() => false)) return; await sleep(40); } throw Error('Timeout: ' + label); };
  const clickText = (selector, text) => read(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.textContent.includes(${JSON.stringify(text)})); if (!e) throw Error('missing ' + ${JSON.stringify(selector + ' ' + text)}); e.click(); })()`);
  const shoot = async (name, width, height) => writeFile(join(artifacts, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width, height, scale: 1 } })).data, 'base64'));
  const scrollTo = (selector) => read(`(() => { const s = document.querySelector('.room-panel-scroll'), e = document.querySelector(${JSON.stringify(selector)}); s.scrollTop += e.getBoundingClientRect().top - s.getBoundingClientRect().top - 8; })()`);
  await cdp('Runtime.enable');
  const desktop = async (language, theme) => {
    await cdp('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36', platform: 'MacIntel' });
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1000, deviceScaleFactor: 1, mobile: false });
    await cdp('Page.navigate', { url: 'file://' + root + '/index.html?' + new URLSearchParams({ language, theme }) });
    await wait('typeof mount === "function"', 'bundle loaded');
    await read('Date.now = () => now * 1000; localStorage.clear()');
    await read('mount()');
    await wait("document.querySelectorAll('.meeting-lead').length === 6", 'lead nodes');
  };
  for (const [language, theme] of [['zh', 'dark'], ['en', 'light'], ['zh', 'light'], ['en', 'dark']]) {
    const zh = language === 'zh', tag = `${language}-${theme}`;
    await desktop(language, theme);
    const head = await read("document.querySelector('.room-panel-head').textContent");
    assert.match(head, zh ? /Room · Profiler负责人会议/ : /Room · ProfilerLead meeting/, 'the meeting is the coordinator room with one badge');
    const leads = await read(`[...document.querySelectorAll('.meeting-lead')].map(e => ({ tone: e.dataset.tone, text: e.textContent, fix: e.querySelector('.meeting-fix')?.textContent ?? '' }))`);
    assert.deepEqual(leads.map(l => l.tone), ['idle', 'running', 'recovering', 'waiting', 'unrecoverable', 'offline'], 'six lead states plus a CLI prompt');
    assert.match(leads[0].text, zh ? /FusionA在线Papers · MacBook Pro · fusiona-lead空闲就绪/ : /FusionAOnlinePapers · MacBook Pro · fusiona-leadIdle and ready/);
    assert.match(leads[1].text, zh ? /ModelCollapse运行中/ : /ModelCollapseRunning/, 'a lead whose session is running shows Running, not Online');
    assert.match(leads[1].text, zh ? /不打断/ : /Not interrupted/);
    assert.equal(leads[1].fix, '', 'a running lead offers nothing that would interrupt it');
    assert.match(leads[2].text, zh ? /恢复中.*静默续接，不发指令/ : /Recovering.*no input sent/);
    assert.equal(leads[3].fix, zh ? '去处理' : 'Handle');
    assert.match(leads[4].text, zh ? /缺少原对话 ID/ : /Missing conversation ID/);
    assert.equal(leads[4].fix, zh ? '打开会话' : 'Open session');
    assert.match(leads[5].text, zh ? /离线.*缓存 \d\d:\d\d/ : /Offline.*Cached \d\d:\d\d/);
    assert.equal(leads[5].fix, zh ? '重连' : 'Reconnect');
    assert.match(await read("document.querySelector('.meeting-you').textContent"), zh ? /你4 项待决定/ : /You4 to decide/);
    assert.match(await read("document.querySelector('.meeting-host').textContent"), zh ? /Coordinator协调主持运行中只读/ : /CoordinatorHostRunningRead-only/, 'the running coordinator shows Running, not Online');
    assert.equal(await read("document.querySelector('.meeting-host .room-avatar').dataset.status"), 'running');
    assert.equal(await read("document.querySelector('[data-tone=read] b').textContent"), '6', 'reads logged on the whiteboard are counted');
    await shoot(`meeting-top-${tag}`, 1280, 1000);
    if (language === 'zh' && theme === 'dark') {
      await read("calls.length = 0");
      await read("document.querySelectorAll('.meeting-lead')[5].querySelector('.meeting-fix').click()");
      assert.deepEqual(await read('calls'), [{ open: 'm5:' + (await read('leadIds[5]')) }], 'reconnect opens the lead session and nothing else');
    }
    // Cards: one per action; the risky two need their own tick.
    const cards = await read(`[...document.querySelectorAll('.meeting-card')].map(c => ({ op: c.dataset.op, title: c.querySelector('.room-card-title').textContent,
      confirm: c.querySelector('.room-primary')?.disabled, tick: !!c.querySelector('.meeting-tick'), risk: c.querySelector('.meeting-risk')?.textContent ?? '' }))`);
    assert.deepEqual(cards.map(c => c.op), ['assign', 'open-room', 'propose-end', 'propose-group']);
    assert.deepEqual(cards.map(c => c.confirm), [false, false, true, true], 'dissolve and create stay locked until ticked');
    assert.deepEqual(cards.map(c => c.tick), [false, false, true, true]);
    assert.equal(cards[0].title, '补齐表 2 的 B3 基线并冻结初稿');
    assert.match(cards[2].risk, /保留各会话/);
    assert.match(cards[3].risk, /可能占用模型额度/);
    // P-02: one affected session is singular; P-05: the new group's machine and folder are spelled out.
    assert.match(cards[2].risk, zh ? /影响 1 个会话/ : /1 session affected/);
    assert.equal(await read("document.querySelector('.meeting-card[data-op=propose-group] .meeting-place')?.textContent"), zh ? '创建位置 MacBook Pro · Papers · /Users/me/profiler' : 'Starts in MacBook Pro · Papers · /Users/me/profiler');
    assert.equal(await read("document.querySelector('.meeting-card[data-op=propose-group] .meeting-where')?.textContent"), zh ? '将在 MacBook Pro · Papers 创建' : 'Will be created on MacBook Pro · Papers');
    // P-01: a lead's reason and cache time read whole (two lines at most), and the cache time is 24-hour.
    const cut = await read(`[...document.querySelectorAll('.meeting-lead-foot small')].filter(e => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1).map(e => e.textContent)`);
    assert.deepEqual(cut, [], 'lead notes cut off: ' + cut.join(' | '));
    assert.doesNotMatch(await read("document.querySelector('.meeting-chart').innerText"), /\b(AM|PM)\b/);
    assert.equal(await read("document.querySelectorAll('.room-decisions .room-card:not(.meeting-card)').length"), 0, 'no card falls back to raw JSON');
    await scrollTo('.meeting-card[data-op=propose-end]');
    await shoot(`meeting-cards-${tag}`, 1280, 1000);
    if (language === 'zh' && theme === 'dark') {
      await read("document.querySelector('.meeting-card[data-op=propose-end] .meeting-tick input').click()");
      await wait("!document.querySelector('.meeting-card[data-op=propose-end] .room-primary').disabled", 'tick unlocks dissolve');
      await read("calls.length = 0");
      await read("document.querySelector('.meeting-card[data-op=assign] .room-primary').click()");
      await wait("calls.some(c => c.operation === 'room_answer')", 'assign answered');
      const answer = await read("calls.find(c => c.operation === 'room_answer')");
      assert.deepEqual([answer.group, answer.payload.ask, answer.payload.action, answer.payload.roomId], ['coord', 'A-1', 'accept', 'meeting-1'], 'one card, one answer');
      assert.equal(await read("calls.filter(c => c.operation === 'room_answer').length"), 1);
      assert.ok(await read("document.querySelector('.meeting-card[data-op=propose-end] .room-primary').disabled === false && document.querySelector('.meeting-card[data-op=propose-end]').dataset.state === 'pending'"),
        'confirming one card leaves the others pending');
    }
    // Receipts in the task list.
    await scrollTo('.room-tabs');
    const receipts = await read(`[...document.querySelectorAll('.meeting-receipt')].map(r => ({ status: r.dataset.status, text: r.textContent }))`);
    assert.deepEqual(receipts.map(r => r.status), ['delivered', 'queued', 'failed']);
    assert.match(receipts[0].text, zh ? /已送达（Room T-15）打开 ModelCollapse 房间 T-15/ : /Delivered \(room T-15\)Open ModelCollapse T-15/);
    assert.match(receipts[1].text, zh ? /排队中 · 负责人恢复后送达复制指令/ : /Queued · sent once the lead is backCopy instruction/);
    assert.match(receipts[2].text, zh ? /失败 · 机器离线重试复制指令/ : /Failed · 机器离线RetryCopy instruction/);
    await shoot(`meeting-receipts-${tag}`, 1280, 1000);
    if (language === 'zh' && theme === 'dark') {
      await read("calls.length = 0");
      await clickText('.meeting-receipt button', '打开 ModelCollapse');
      await clickText('.meeting-receipt button', '重试');
      await wait("calls.some(c => c.operation === 'coord_retry')", 'retry');
      assert.deepEqual(await read("calls.map(c => c.openRoom ? ['open', c.openRoom, c.roomId] : [c.operation, c.payload.id])"), [['open', 'g1', 'room-g1'], ['coord_retry', 'act-8']]);
    }
    await clickText('.room-task-row','T-4');
    await wait("!!document.querySelector('.coord-archive-open')",'archive receipt');
    await read("document.querySelector('.coord-archive-open').click()");
    await wait("!!document.querySelector('.coord-archive-list')",'read-only snapshot');
    assert.match(await read("document.querySelector('.coord-archive-list').textContent"),/Checked the final draft.*Publish.*Keep private/s);
    assert.equal(await read("document.querySelectorAll('.coord-archive textarea,.coord-archive a,.coord-archive [contenteditable],.coord-archive .room-primary').length"),0);
    await shoot('archive-'+tag,1280,1000);
    await read("document.querySelector('.coord-archive').closest('dialog').querySelector('.dialog-header-actions button').click()");
    await wait("!document.querySelector('.coord-archive')",'archive closed');
    await read("document.querySelector('.room-thread header button').click()");
    await wait("!!document.querySelector('.room-task-row')",'task list');
    // The coordinator's report in the goal thread.
    await clickText('.room-task-row', 'T-1');
    await wait("!!document.querySelector('.meeting-readbar')", 'report');
    const report = await read(`(() => { const m = [...document.querySelectorAll('.room-msg')].find(e => e.querySelector('.meeting-readbar'));
      return { bar: m.querySelector('.meeting-readbar').textContent, chips: [...m.querySelectorAll('.meeting-source')].map(b => b.textContent), masked: m.querySelectorAll('.meeting-masked').length,
        raw: m.textContent.includes('[redacted]') || m.textContent.includes('[来源'), user: [...document.querySelectorAll('.room-msg[data-own] .meeting-source')].length }; })()`);
    assert.equal(report.bar, zh ? '只读 · 已读 5/6 组 · Paper 用缓存 · 自动遮蔽 1 处疑似密钥 · 已留 6 条读取记录' : 'Read-only · 5/6 groups read · Paper from cache · 1 likely secret masked · 6 reads logged');
    assert.deepEqual(report.chips, ['FusionA · 终端 · 21:42', 'Todos · 今日计划', 'KBL · Monitor']);
    assert.equal(report.masked, 1);
    assert.equal(report.raw, false, 'no raw markers are shown');
    assert.equal(report.user, 0, "the user's own text is not turned into chips");
    await clickText('.meeting-source', 'FusionA');
    await wait("!!document.querySelector('.meeting-source-detail')", 'source detail');
    assert.match(await read("document.querySelector('.meeting-source-detail').textContent"), zh ? /FusionA · 终端 · 21:42 · 在线 · 空闲就绪打开原会话打开该组 Room/ : /FusionA · 终端 · 21:42 · Online · Idle and readyOpen sessionOpen its room/);
    await scrollTo('.meeting-readbar');
    await shoot(`meeting-report-${tag}`, 1280, 1000);
    if (language === 'zh' && theme === 'dark') {
      await read("calls.length = 0");
      await clickText('.meeting-source-detail button', '打开原会话');
      assert.deepEqual(await read('calls.filter(c => c.open || c.openRoom || c.operation !== "room_view")'), [{ open: 'm0:' + (await read('leadIds[0]')) }]);
    }
    // The entry: a meeting round starts from the coordinator's room with a topic.
    await read('mount(true)');
    await wait("!!document.querySelector('.room-open[data-meeting]')", 'meeting open form');
    assert.match(await read("document.querySelector('.room-open[data-meeting]').textContent"), zh ? /开启负责人会议.*会议议题.*主持/ : /Start a lead meeting.*Meeting topic.*Host/);
    assert.equal(await read("document.querySelectorAll('.room-open[data-meeting] .room-template').length"), 0, 'no templates or wizard');
    await shoot(`meeting-open-${tag}`, 1280, 1000);
    if (language === 'zh' && theme === 'dark') {
      await read(`(() => { const area = document.querySelector('.room-open[data-meeting] textarea'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
        set.call(area, '统筹本周投稿'); area.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await read("calls.length = 0; document.querySelector('.room-open[data-meeting] .room-primary').click()");
      await wait("calls.some(c => c.operation === 'room_open')", 'room_open');
      const open = await read("calls.find(c => c.operation === 'room_open').payload");
      assert.equal(open.goal, '统筹本周投稿');
      assert.equal(open.lead, await read('host'));
      assert.deepEqual(open.tasks, []);
    }
    await sleep(600);
    const moving = await read('document.getAnimations().filter(a => a.playState === "running").map(a => [a.constructor.name, a.animationName || a.transitionProperty, a.effect?.target?.className, a.effect?.getTiming().iterations])');
    assert.deepEqual(moving, [], 'nothing animates at rest');
  }
  console.log('PASS: meeting room desktop — six lead states and fixes, per-card confirmation with ticks, receipts, report chips and masking, entry form (zh/en, dark/light).');
  // Phone: the chart starts as a strip; the first decision card is on the first screen.
  for (const [language, theme] of [['zh', 'dark'], ['en', 'light']]) {
    await cdp('Network.setUserAgentOverride', { platform: 'Linux armv8l', userAgent: 'Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile Safari/537.36' });
    await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await cdp('Page.navigate', { url: 'file://' + root + '/index.html?' + new URLSearchParams({ language, theme }) });
    await wait('typeof mount === "function"', 'phone bundle');
    await read('Date.now = () => now * 1000; localStorage.clear(); mount()');
    await wait("document.querySelectorAll('.meeting-strip-lead').length === 6", 'phone strip');
    const strip = await read(`[...document.querySelectorAll('.meeting-strip-lead')].map(b => b.dataset.tone)`);
    assert.deepEqual(strip, ['idle', 'running', 'recovering', 'waiting', 'unrecoverable', 'offline']);
    const first = await read("document.querySelector('.meeting-card').getBoundingClientRect().top");
    assert.ok(first < 844, 'the first action card is on the first phone screen: ' + first);
    const overflow = await read("(() => { const s = document.querySelector('.room-panel-scroll'); return s.scrollWidth - s.clientWidth; })()");
    assert.ok(overflow <= 1, 'no horizontal scroll on the phone');
    // P-03: on a phone the card's note has its own line and the two buttons share the next one.
    const row = await read(`(() => { const c = document.querySelector('.meeting-card .room-actions'); const r = e => e.getBoundingClientRect();
      const [note, no, yes] = [c.querySelector('.meeting-where'), c.querySelector('.room-secondary'), c.querySelector('.room-primary')].map(r);
      return { below: no.top >= note.bottom - 1, together: Math.abs(no.top - yes.top) < 2 }; })()`);
    assert.deepEqual(row, { below: true, together: true }, 'phone card footer: ' + JSON.stringify(row));
    // P-04: the strip fades out over 30 px before the expand button.
    assert.match(await read("getComputedStyle(document.querySelector('.room-strip')).maskImage"), /calc\(100% - 30px\)|30px/);
    await shoot(`meeting-phone-${language}-${theme}`, 390, 844);
    await scrollTo('.meeting-card[data-op=propose-end]');
    await shoot(`meeting-phone-cards-${language}-${theme}`, 390, 844);
  }
  console.log('PASS: meeting room phone — avatar strip with lead states, first card on the first screen, no horizontal scroll.');
  assert.deepEqual(errors, [], 'no page exceptions');
} finally {
  ws?.close();
  chrome.kill();
  await new Promise(done => chrome.exitCode !== null ? done() : chrome.once('exit', done));
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
}
