// Overview → Rooms in headless Chrome with seeded data (scripts/fixtures/overview-rooms-harness.tsx), then the same view
// inside the real app. Checks test-plan P0 cases that a browser can show: the list and org chart for S0, filters, search,
// same-name groups, offline machines, the phone outline, and P0-16 (50 groups, 300 members) with
// open, expand and zoom timings. The chart must stay still when idle, keep members of collapsed groups out of the DOM
// and leave the chart's DOM alone while zooming. Screenshots go to dist-mobile/reviews/council-room-t11 or $HAPPIEST_ROOMS_SHOTS.
// node scripts/test-overview-rooms.mjs [--json path]
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const jsonPath = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const shots = resolve(process.env.HAPPIEST_ROOMS_SHOTS || 'dist-mobile/reviews/council-room-t11');
await mkdir(shots, { recursive: true });
const root = await mkdtemp(join(tmpdir(), 'happiest-overview-rooms-'));
await cp('scripts/fixtures/space-workspaces.js', root + '/fixture.js');
await cp('public/happiest.svg', root + '/happiest.svg');
await cp('public/agents', root + '/agents', { recursive: true });
await cp('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', root + '/pdf.worker.min.mjs');
const options = { bundle: true, loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'dataurl', '.png': 'dataurl' }, jsx: 'automatic',
  format: 'iife', logLevel: 'silent', define: { 'import.meta.env.VITE_HAPPIEST_MOBILE_LAYOUT': '"phone"', 'process.env.NODE_ENV': '"production"' },
  plugins: [{ name: 'worker', setup(builder) {
    builder.onResolve({ filter: /\?url$/ }, () => ({ path: 'worker', namespace: 'worker' }));
    builder.onLoad({ filter: /.*/, namespace: 'worker' }, () => ({ contents: "export default new URL('pdf.worker.min.mjs',location.href).href;" }));
  } }] };
await build({ ...options, entryPoints: ['scripts/fixtures/overview-rooms-harness.tsx'], outfile: root + '/rooms.js' });
await build({ ...options, stdin: { contents: "import './src/main';", resolveDir: process.cwd(), loader: 'tsx' }, outfile: root + '/app.js' });
const head = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">';
await writeFile(root + '/rooms.html', head + '<script>const q=new URLSearchParams(location.search);localStorage.setItem("happiest.language",q.get("lang")||"zh");' +
  'if(q.get("theme")==="light")document.documentElement.dataset.theme="light";</script><link rel="stylesheet" href="rooms.css"><div id="root"></div><script src="rooms.js"></script>');
await writeFile(root + '/index.html', head + '<link rel="stylesheet" href="app.css"><div id="root"></div><script src="fixture.js"></script><script src="app.js"></script>');
const server = createServer(async (req, res) => {
  try {
    const path = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!path.startsWith(root + '/')) throw Error('Invalid path');
    res.setHeader('Content-Type', path.endsWith('.html') ? 'text/html' : path.endsWith('.css') ? 'text/css' : /\.m?js$/.test(path) ? 'text/javascript'
      : path.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream');
    res.end(await readFile(path));
  } catch { res.writeHead(404); res.end('Not found'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const binary = process.env.HAPPIEST_TEST_BROWSER || join(homedir(), 'Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell');
const profile = root + '/profile';
const chrome = spawn(binary, ['--no-sandbox', '--hide-scrollbars', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' });
const wait = async (fn, label = String(fn)) => { for (let i = 0; i < 250; i++) { try { const r = await fn(); if (r) return r; } catch {} await sleep(40); } throw Error('Timeout: ' + label); };
const failures = [];
const report = {};
const check = (ok, text) => { if (!ok) failures.push(text); };
let ws;
try {
  const port = (await wait(() => readFile(profile + '/DevToolsActivePort', 'utf8'))).split('\n')[0];
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  ws = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  let seq = 0; const requests = new Map(); const errors = [];
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (requests.has(message.id)) { requests.get(message.id)(message); requests.delete(message.id); }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args.map(a => a.value ?? a.description).join(' '));
  });
  const cdp = (method, params = {}) => new Promise((ok, fail) => { const id = ++seq; requests.set(id, m => m.error ? fail(Error(m.error.message)) : ok(m.result)); ws.send(JSON.stringify({ id, method, params })); });
  const read = async expression => { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const q = text => JSON.stringify(text);
  // Clicks the first visible element matching the selector whose text includes `text`.
  const click = async (selector, text = '') => { await read(`(() => { const e = [...document.querySelectorAll(${q(selector)})].find(e => e.getClientRects().length && e.textContent.includes(${q(text)})); if (!e) throw Error('missing ' + ${q(selector + ' ' + text)}); e.click(); })()`); await sleep(120); };
  const texts = selector => read(`[...document.querySelectorAll(${q(selector)})].filter(e => e.getClientRects().length).map(e => e.textContent.replace(/\\s+/g, ' ').trim())`);
  const count = selector => read(`document.querySelectorAll(${q(selector)}).length`);
  const shot = async name => { const { data } = await cdp('Page.captureScreenshot', { format: 'png' }); await writeFile(join(shots, name + '.png'), Buffer.from(data, 'base64')); };
  const viewport = (width, height, mobile = false) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
  const open = async (params, width = 1440, height = 900, mobile = false) => {
    await viewport(width, height, mobile);
    await cdp('Page.navigate', { url: `${base}/rooms.html?${params}` });
    await wait(() => read("document.readyState === 'complete' && !!document.querySelector('.rooms')"), 'rooms view ' + params);
    await sleep(150);
  };
  const calls = () => read('JSON.parse(JSON.stringify(window.__rooms))');
  // Visible cards whose role capsule pokes out of the card or whose sync time is cut short.
  const fits = () => read(`[...[...document.querySelectorAll('.org-member')].filter(m => { const role = m.querySelector('.org-role');
      const k = m.getBoundingClientRect().width / m.offsetWidth; // the chart may be zoomed out; keep the 6 px margin in card pixels
      return role.scrollWidth > role.clientWidth + 1 || [...m.querySelectorAll('.org-tags em')].some(e => e.getBoundingClientRect().right > m.getBoundingClientRect().right - 6 * k); })
    .map(m => 'member ' + m.textContent), ...[...document.querySelectorAll('.org-group footer time')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => 'time ' + e.textContent)]`);
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  await cdp('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Singapore' });

  for (const lang of ["zh","en"]) for (const theme of ["dark","light"]) {
    await open("seed=14&offline=R&org&lang="+lang+"&theme="+theme);
    const size = () => read("document.querySelector('.org-canvas .room-canvas-layer').style.transform");
    console.log(lang,theme,await size(),await count(".org-group"));
    await shot("r1-"+lang+"-"+theme);
    check(await count(".org-group") === 4, "14 groups show coordinator, open, paused and running only");
  }
  const bridgeCount = () => count('.org-edges path[data-kind=bridge]:not(.org-hit)');
  check(await bridgeCount() === 1 && await count('.org-idle-summary button') === 3, 'only visible bridges and three idle spaces');
  check(await read("document.querySelector('.org-idle-tail small').textContent === '1'"), 'bridge count on hidden group');
  check(await read("document.querySelector('.org-idle-tail button').offsetWidth===260 && document.querySelector('.org-idle-tail button').offsetHeight===32"),'natural pill size');
  await click('.org-idle-tail button');
  check(await bridgeCount() === 2 && await count('.org-group') === 5,'bridge restored');
  await click('.org-idle-tail button');
  await click('.org-idle-summary button');
  check(await count('.org-group') === 7,'idle space expands');
  await click('.org-density button','Show all');
  await open('seed=14&org');
  check(await count('.org-group') === 14, 'remembers all idle locally');
  await click('.org-density button','活跃优先');
  const queryIdle = async term => {
    await read(`(() => { const input = document.querySelector('.rooms-search input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${q(term)}); input.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await sleep(150);
  };
  await click('.room-canvas-tools button');
  await queryIdle("Personal");
  check((await texts(".org-group-name")).join() === "Personal","search reveals idle group");
  await queryIdle("");
  check(await count(".org-group") === 4,"clearing search restores folds");
  await click('.rooms-chips button','全部');
  check(await count(".org-group") === 14,"All shows all groups");
  await open('seed=14&org&lang=en',390,844,true);
  check(await count('.org-outline-group')===4, 'outline also defaults to active');
  await click('.org-outline .org-idle-pill');
  check(await count('.org-outline-group')===5, 'outline can open an idle group');
  await shot('r1-outline');
  // P0-01: S0 list, then the org chart.
  await open('seed=s0');
  check(await count('.rooms-idle-row') === 0,'idle rows start folded');
  await click('.rooms-idle-toggle');
  check(await read("document.querySelector('.rooms-idle-row').offsetHeight") === 44,'compact idle list');
  const names = await texts('.rooms-row-title strong');
  check(JSON.stringify(names.slice(0, 4)) === JSON.stringify(['FusionA', 'FusionB', 'KBL', 'ModelCollapse']), 'S0 list rows: ' + names.join(', '));
  check(names.at(-1) === 'Sandbox', 'E (no room) is listed apart: ' + names.join(', '));
  const rowA = (await texts('.rooms-row'))[0];
  for (const part of ['论文 · MacBook Pro', '进行中', '1 阻塞', '待决策 1', '投稿核查', '负责人 Write', '对接人 Liaison-A', '任务 2/4', '下一交付物 核查表', '阻塞原因：缺图 3', '同步于 刚刚'])
    check(rowA.includes(part), `row A shows "${part}": ${rowA}`);
  const rowB = (await texts('.rooms-row'))[1];
  check(rowB.includes('已暂停') && rowB.includes('实验 · lab-r') && rowB.includes('任务 1/3'), 'row B: ' + rowB);
  check((await texts('.rooms-row'))[3].includes('无监控数据'), 'D shows that Monitor is off');
  check((await texts('.rooms-row')).at(-1).includes('空闲 · 未开任务'), 'E shows no room');
  check((await texts('.rooms-coordinator'))[0]?.includes('可联系 2 个项目组'), 'coordinator P reaches A and C');
  check((await texts('.rooms-chips button')).join('|') === '当前4|进行中3|阻塞1|待我决策3|暂停1|已结束1|全部6', 'chip counts: ' + (await texts('.rooms-chips button')).join('|'));
  await shot('rooms-list-zh-dark');
  await click('.rooms-row .compact', '打开房间');
  check(JSON.stringify((await calls()).room.at(-1)) === JSON.stringify(['a', 'a2a2c0de-0000-4000-8000-000000000002']), 'open room goes to A/R2 by id');
  // The lead meeting is the coordinator's own room: the launcher opens it (the start form when no round is open).
  await click('.rooms-bar .rooms-launch', '开启负责人会议');
  // T-13: the meeting opens in place beside the overview; ordinary rows still go to their room.
  check(JSON.stringify((await calls()).room.at(-1)) === JSON.stringify(['p', null, 'in-place']), 'launcher opens the coordinator room in place: ' + JSON.stringify((await calls()).room.at(-1)));
  await click('.rooms-coordinator .rooms-host-start', '开启负责人会议');
  check(JSON.stringify((await calls()).room.at(-1)) === JSON.stringify(['p', null, 'in-place']), 'coordinator card opens the same room in place');
  // T-13: the coordinator's state follows its sessions: idle members read Online.
  check((await texts('.rooms-coordinator .org-host-state'))[0] === '在线', 'idle coordinator reads Online: ' + (await texts('.rooms-coordinator .org-host-state')).join('|'));
  check((await texts('.rooms-coordinator'))[0]?.includes('疑似密钥自动遮蔽，每次读取留记录'), 'coordinator card states the read scope');
  check(await count('.rooms input[type=checkbox], .rooms-selection, .rooms-meeting, .rooms-records') === 0, 'no selection, meeting banner or records entry without records');
  check(!(await read('document.body.innerText')).match(/邀请|批量检查对接人|设置对接人后可/), 'no invitation or liaison gate');

  await click('.rooms-mode button', '组织架构');
  await click('.org-idle-pill');
  await wait(() => read("document.querySelectorAll('.org-group').length >= 6"), 'org chart');
  await sleep(200);
  check((await texts('.org-user'))[0]?.includes('3 项待决定'), 'you: 3 decisions: ' + (await texts('.org-user'))[0]);
  check((await texts('.org-group[data-kind=coordinator] .org-group-name'))[0] === 'Profiler', 'coordinator node');
  check((await texts('.org-group[data-kind=coordinator] .org-host-state'))[0] === '在线', 'coordinator node reads Online while idle');
  // Nodes keep jumping as before: the coordinator's name opens its room the ordinary way, not in place.
  await click('.org-group[data-kind=coordinator] .org-group-name', 'Profiler');
  check(JSON.stringify((await calls()).room.at(-1)) === JSON.stringify(['p', null]), 'org node opens the room as before: ' + JSON.stringify((await calls()).room.at(-1)));
  check(JSON.stringify(await texts('.org-column span')) === JSON.stringify(['论文2', '实验3']), 'space columns: ' + (await texts('.org-column span')).join(', '));
  // Role, then its tags: "Review 负责 · 对接".
  const members = () => read(`[...document.querySelectorAll('.org-member')].filter(e => e.getClientRects().length)
    .map(e => [e.querySelector('strong').textContent, ...[...e.querySelectorAll('.org-tags em')].map(tag => tag.textContent)].join(' '))`);
  check(JSON.stringify((await members()).sort()) === JSON.stringify(['Build', 'Check', 'Liaison-A 对接', 'Reader', 'Review 负责 · 对接', 'Write 负责'].sort()),
    'only A and C (blocked or waiting on you) are open: ' + (await members()).join(', '));
  const edges = () => read(`[...document.querySelectorAll('.org-edges path:not(.org-hit)')].map(p => p.dataset.kind)`);
  const kinds = await edges();
  check(kinds.filter(kind => kind === 'bridge').length === 3 && kinds.filter(kind => kind === 'coordination').length === 2 && kinds.includes('cross'),
    'edges: 3 bridges (P→A, P→C, A→C), 2 coordination lines and A\'s off-tree route: ' + kinds.join(','));
  check((await fits()).length === 0, 'nothing clipped (zh dark): ' + (await fits()).join(', '));
  // The legend's samples are drawn by the canvas's own rules.
  const key = await read(`['tree', 'bridge', 'coordination'].map(kind => { const a = document.querySelector('.org-key path[data-kind=' + kind + ']');
    const b = document.querySelector('.org-edges path[data-kind=' + kind + ']:not(.org-hit)') ?? a; const s = e => { const c = getComputedStyle(e); return [c.stroke, c.strokeDasharray, c.strokeWidth].join('/'); };
    return kind + ':' + (a && s(a) === s(b)); })`);
  check(key.every(item => item.endsWith('true')), 'legend matches the canvas: ' + key.join(', '));
  const animations = await read("document.getAnimations().filter(a => a.playState === 'running' && a.effect.getTiming().iterations === Infinity).length");
  check(animations === 0, `${animations} infinite animations in the org chart`);
  await shot('org-chart-zh-dark');
  await click('.org-member', 'Write');
  check((await calls()).member.at(-1) === '["local","a-0"]', 'member click opens that session');
  await read(`[...document.querySelectorAll('.org-group')].find(e => e.textContent.includes('FusionB')).querySelector('[data-act=settings]').click()`);
  check((await calls()).settings.at(-1) === 'b', 'edit in settings goes to B');
  await click('.org-user');
  check((await calls()).you.length === 1, 'you node opens decisions');
  const transform = () => read("document.querySelector('.org-canvas .room-canvas-layer').style.transform");
  const view = await transform();
  await read(`[...document.querySelectorAll('.org-group')].find(e => e.textContent.includes('ModelCollapse')).querySelector('[data-act=toggle]').click()`);
  await sleep(150);
  check((await members()).some(name => name.startsWith('Figure')), 'expanding D shows its members');
  check(await transform() === view, 'expanding one group keeps the view: ' + view + ' → ' + await transform());
  check((await texts('.org-member')).find(text => text.startsWith('Figure'))?.includes('已退出'), 'an exited member reads as exited');
  await read(`[...document.querySelectorAll('.org-group')].find(e => e.textContent.includes('FusionA')).querySelector('[data-act=toggle]').click()`);
  await sleep(150);
  check(!(await members()).some(name => name.startsWith('Write')), 'collapsing A removes its members from the DOM');
  const tip = await read(`(() => { const hit = [...document.querySelectorAll('.org-hit')].find(p => p.dataset.tip.startsWith('bridge:a>c')); hit.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); return new Promise(r => setTimeout(() => r(document.querySelector('.org-tip')?.textContent), 100)); })()`);
  check(tip?.includes('跨组允许发送') && tip.includes('FusionA') && tip.includes('KBL'), 'hovering the A → C line explains it: ' + tip);
  // Hovering cards and lines only updates the note; the chart's DOM stays as it is.
  const hovered = await read(`(async () => { const layer = document.querySelector('.org-canvas .room-canvas-layer'); let changes = 0;
    const observer = new MutationObserver(list => { changes += list.filter(m => !(m.target === layer && m.attributeName === 'style')).length; });
    observer.observe(layer, { subtree: true, childList: true, attributes: true, characterData: true });
    for (const element of [...layer.querySelectorAll('[data-tip]')].slice(0, 24)) { element.dispatchEvent(new PointerEvent('pointerover', { bubbles: true })); await new Promise(r => requestAnimationFrame(r)); }
    observer.disconnect(); return { changes, tip: document.querySelector('.org-tip')?.textContent ?? '' }; })()`);
  check(hovered.changes === 0 && hovered.tip, `hovering changed the chart's DOM ${hovered.changes} times`);

  // The chart has no selection or meeting nodes: a lead meeting is the coordinator's room.
  check(await count('.org-chart input[type=checkbox], .org-meeting, .org-legend [data-kind=meeting]') === 0, 'no selection or meeting in the chart');
  await click('.rooms-mode button', '列表');
  const search = async text => { await read(`(() => { const input = document.querySelector('.rooms-search input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(input, ${q(text)}); input.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(150); return texts('.rooms-row-title strong'); };
  check(JSON.stringify(await search('Fusion Gap')) === JSON.stringify(['FusionA', 'FusionB']), 'search Fusion Gap → A, B');
  check(JSON.stringify(await search('重跑消融')) === JSON.stringify(['FusionB']), 'search 重跑消融 → B');
  check(JSON.stringify(await search('没有这个')) === '[]' && (await texts('.rooms-empty button'))[0] === '清除筛选', 'no match offers clearing');
  await click('.rooms-empty button');
  check((await texts('.rooms-row-title strong')).length === 5, 'clearing restores the list');
  await click('.rooms-chips button', '已结束');
  const closed = await texts('.rooms-row');
  check(closed.length === 1 && closed[0].includes('#a1a1') && closed[0].includes('只读'), 'closed shows A/R1 read-only: ' + closed.join(' / '));
  await click('.rooms-chips button', '当前');

  // P0-03: same display label without public names; P0-14: machine R offline after a good read at 09:00.
  await open('seed=s0&samename');
  const twins = await texts('.rooms-where[data-ambiguous]');
  check(twins.length === 2 && twins[0].includes('论文 · MacBook Pro') && twins[1].includes('实验 · lab-r'), 'same-name groups are told apart: ' + twins.join(' / '));
  await shot('rooms-list-same-name');
  await open('seed=s0&offline=R');
  const cached = (await texts('.rooms-row')).filter(text => text.includes('lab-r'));
  check(cached.length === 2 && cached.every(text => text.includes('当前离线 · 最后成功同步 09:00') && text.includes('缓存于 09:00')), 'offline rows keep 09:00: ' + cached.join(' / '));
  check(JSON.stringify(await read(`[...document.querySelectorAll('.rooms-row[data-offline]')].map(row => row.querySelector('.rooms-row-title .org-state')).map(e => e.dataset.tone + ':' + e.textContent)`))
    === JSON.stringify(['cached:已暂停 · 缓存', 'cached:进行中 · 缓存']), 'offline rooms show their cached state in a neutral tone');
  await shot('rooms-list-offline');
  await click('.rooms-mode button', '组织架构');
  await wait(() => read("document.querySelectorAll('.org-group[data-offline]').length === 2"), 'offline cards');
  check((await texts('.org-member')).filter(text => text.includes('Review') || text.includes('Reader')).every(text => text.includes('状态未知')), 'offline members are unknown');
  const kbl = await read(`(() => { const card = [...document.querySelectorAll('.org-group')].find(e => e.querySelector('.org-group-name').textContent === 'KBL');
    return [card.querySelector('header .org-state').textContent, card.querySelector('footer time').textContent]; })()`);
  check(kbl[0] === '机器离线' && kbl[1] === '缓存于 09:00', 'offline KBL leads with the machine state and keeps the whole time: ' + kbl.join(' / '));
  check((await fits()).length === 0, 'nothing clipped (offline): ' + (await fits()).join(', '));
  await shot('org-chart-offline');
  await open('seed=s0&nocoord');
  await click('.rooms-mode button', '组织架构');
  await sleep(200);
  await click('.org-density button','展开全部');
  check(await count('.org-group[data-kind=coordinator]') === 0 && await count('.org-group') === 6, 'without a coordinator P is an ordinary group and the chart still draws');

  await click('.org-density button','活跃优先');
  // Records of meetings held with the old invitation flow sit on the coordinator card, read-only.
  await open('seed=s0&records');
  check((await texts('.rooms-coordinator .rooms-records'))[0] === '旧会议记录（2）', 'records entry on the coordinator card: ' + (await texts('.rooms-coordinator .rooms-records')).join('|'));
  await click('.rooms-coordinator .rooms-records');
  check((await calls()).records.length === 1, 'records entry opens the records');
  check((await texts('.rooms-chips button')).find(text => text.startsWith('待我决策')) === '待我决策3', 'old meetings add nothing to decide');
  await shot('rooms-list-records-zh-dark');

  // English and light theme, desktop and phone.
  await open('seed=s0&lang=en&theme=light');
  await shot('rooms-list-en-light');
  await click('.rooms-mode button', 'Org chart');
  await sleep(250);
  check((await texts('.org-user'))[0]?.includes('3 to decide'), 'English you node: ' + (await texts('.org-user'))[0]);
  check((await fits()).length === 0, 'nothing clipped (en light): ' + (await fits()).join(', '));
  await shot('org-chart-en-light');
  for (const [params, name] of [['seed=s0', 'phone-org-zh-dark'], ['seed=s0&lang=en&theme=light', 'phone-org-en-light']]) {
    await open(params, 390, 844, true);
    await click('.rooms-mode button', name.includes('en') ? 'Org chart' : '组织架构');
    await wait(() => read("!!document.querySelector('.org-outline')"), 'phone outline');
    check(await count('.org-canvas') === 0, 'the phone gets the outline, not the canvas');
    check(await count('.org-outline-member') === 6, 'phone: members of A and C only');
    const overflow = await read('document.documentElement.scrollWidth - document.documentElement.clientWidth');
    check(overflow <= 0, `phone outline overflows by ${overflow}px`);
    await shot(name);
  }
  await open('seed=s0', 390, 844, true);
  const buttons = await read(`[...document.querySelectorAll('.rooms-coordinator .rooms-actions .compact')].map(e => Math.round(e.getBoundingClientRect().top))`);
  check(buttons.length >= 2 && buttons.every(top => top === buttons[0]), 'phone: the coordinator buttons share a row: ' + buttons.join(','));
  // M-01: each row's sync time and buttons wrap under its text and stay inside the screen.
  const clipped = await read(`[...document.querySelectorAll('.rooms-row')].flatMap(row => [row, ...row.querySelectorAll('.rooms-row-side > *')])
    .filter(e => e.getBoundingClientRect().right > innerWidth + 0.5 || e.scrollWidth > e.clientWidth + 1).map(e => e.className || e.tagName)`);
  check(clipped.length === 0, 'phone rows clip at the right edge: ' + clipped.join(', '));
  const sides = await read(`[...document.querySelectorAll('.rooms-row')].map(row => row.querySelector('.rooms-row-side').getBoundingClientRect().top >= row.querySelector('.rooms-row-info').getBoundingClientRect().bottom - 1)`);
  check(sides.length > 0 && sides.every(Boolean), 'phone: sync time and actions sit under the row text');
  await shot('phone-list-zh-dark');
  // T-28: a narrow Rooms column on a wide window (beside the meeting panel) keeps the coordinator's buttons under its text.
  for (const [params, tag] of [['seed=s0', 'zh-dark'], ['seed=s0&lang=en&theme=light', 'en-light']]) {
    // The harness gives Rooms the whole window, so hold its column at 420px the way the meeting panel does.
    await open(params, 1000, 800);
    await read("document.querySelector('.rooms').parentElement.style.width = '420px', true");
    await wait(() => read("document.querySelector('.rooms').hasAttribute('data-narrow')"), 'narrow rooms column');
    await sleep(150);
    const layout = await read(`(() => {
      const card = document.querySelector('.rooms-coordinator'), r = (e) => e.getBoundingClientRect();
      const text = [...card.querySelectorAll(':scope > span > *')], buttons = [...card.querySelectorAll('.rooms-actions > *')];
      const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
      return { narrow: document.querySelector('.rooms').hasAttribute('data-narrow'), below: buttons.every((b) => r(b).top >= r(card.querySelector(':scope > span')).bottom - 1),
        overlaps: text.flatMap((t) => buttons.filter((b) => hit(r(t), r(b))).map((b) => b.textContent.trim())),
        clipped: [...card.querySelectorAll('*')].filter((e) => r(e).right > r(card).right + 0.5).length };
    })()`);
        check(!layout.overlaps.length && layout.below && !layout.clipped, `narrow coordinator card (${tag}): buttons under the text, no overlap: ` + JSON.stringify(layout));
    await shot('narrow-coordinator-' + tag);
  }
  // T-13: a coordinator member mid-turn makes the coordinator read Running everywhere, never Online.
  for (const [params, tag, zh] of [['seed=s0&coordrun', 'zh-dark', true], ['seed=s0&coordrun&lang=en&theme=light', 'en-light', false]]) {
    await open(params);
    check((await texts('.rooms-coordinator .org-host-state'))[0] === (zh ? '运行中' : 'Running'), 'running coordinator card: ' + (await texts('.rooms-coordinator .org-host-state')).join('|'));
    await shot('coordinator-running-list-' + tag);
    await click('.rooms-mode button', zh ? '组织架构' : 'Org chart');
    await wait(() => read("document.querySelectorAll('.org-group').length === 5"), 'org chart');
    await sleep(200);
    check((await texts('.org-group[data-kind=coordinator] .org-host-state'))[0] === (zh ? '运行中' : 'Running'), 'running coordinator node');
    await shot('coordinator-running-org-' + tag);
    await open(params, 390, 844, true);
    await click('.rooms-mode button', zh ? '组织架构' : 'Org chart');
    await wait(() => read("!!document.querySelector('.org-outline')"), 'phone outline');
    check((await texts('.org-outline-group[data-kind=coordinator] .org-host-state'))[0] === (zh ? '运行中' : 'Running'), 'running coordinator in the phone outline');
    await shot('coordinator-running-phone-' + tag);
  }
  await open('seed=s0', 390, 844, true);
  await open('seed=s0', 360, 480, true);
  await click('.rooms-mode button', '组织架构');
  await read(`[...document.querySelectorAll('.org-outline-card .icon-button')][0].click()`);
  await sleep(120);
  check(await count('.org-outline-member') === 2, 'short screen: collapsing A leaves C');
  await shot('phone-short-org');

  // P0-16: 50 groups, 300 members.
  await open('seed=50');
  check(await count('.rooms-row') === 50, '50 rows in the list');
  const opened = await read(`(async () => { const button = [...document.querySelectorAll('.rooms-mode button')][1]; const start = performance.now(); button.click();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return performance.now() - start; })()`);
  await sleep(300);
  check(await count('.org-group') === 50, '50 group cards');
  const open3 = [...new Set(await read(`[...document.querySelectorAll('.org-member')].map(e => e.dataset.key)`))].map(key => JSON.parse(key)[1]);
  check(JSON.stringify(open3) === JSON.stringify(['G01', 'G25', 'G50']), 'default: only G01, G25, G50 open: ' + open3.join(','));
  check((await texts('.org-user'))[0]?.includes('2 项待决定'), 'you: 2 decisions');
  await shot('org-chart-50-groups');
  const zoom = await read(`(async () => {
    const element = document.querySelector('.org-canvas'), layer = element.querySelector('.room-canvas-layer'), box = element.getBoundingClientRect();
    const changes = []; const observer = new MutationObserver(list => list.forEach(m => { if (!(m.target === layer && m.attributeName === 'style')) changes.push(m.type); }));
    observer.observe(layer, { subtree: true, childList: true, attributes: true, characterData: true });
    const handler = [], frames = []; let last = performance.now();
    for (let i = 0; i < 60; i++) {
      const start = performance.now();
      element.dispatchEvent(new WheelEvent('wheel', { deltaY: i < 30 ? -12 : 12, ctrlKey: true, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2, bubbles: true, cancelable: true }));
      handler.push(performance.now() - start);
      await new Promise(r => requestAnimationFrame(r)); const now = performance.now(); frames.push(now - last); last = now;
    }
    for (let i = 0; i < 30; i++) { element.dispatchEvent(new WheelEvent('wheel', { deltaX: 8, deltaY: 5, bubbles: true, cancelable: true })); await new Promise(r => requestAnimationFrame(r)); }
    observer.disconnect();
    const sorted = list => [...list].sort((a, b) => a - b), at = (list, p) => sorted(list)[Math.min(list.length - 1, Math.floor(list.length * p))];
    return { mutations: changes.length, handlerP50: at(handler, .5), handlerMax: Math.max(...handler), frameP50: at(frames, .5), frameP95: at(frames, .95), frameMax: Math.max(...frames.slice(1)) };
  })()`);
  check(zoom.mutations === 0, `zooming and panning changed the chart's DOM ${zoom.mutations} times`);
  const expanded = await read(`(async () => { const button = document.querySelector('.org-canvas .room-canvas-tools button:last-child'); const start = performance.now(); button.click();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return { ms: performance.now() - start, members: document.querySelectorAll('.org-member').length }; })()`);
  check(expanded.members === 300, `expand all reaches ${expanded.members} members`);
  await sleep(300);
  const overlap = await read(`(() => { const boxes = [...document.querySelectorAll('.org-group, .org-member')].map(e => [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight]); let n = 0;
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) { const [a, b] = [boxes[i], boxes[j]]; if (a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]) n++; } return n; })()`);
  check(overlap === 0, `${overlap} overlapping cards with every group open`);
  const fit = await read(`(async () => { const button = document.querySelectorAll('.org-canvas .room-canvas-tools button')[2]; const start = performance.now(); button.click();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return performance.now() - start; })()`);
  await shot('org-chart-50-groups-expanded');
  // Members that appear while running pulse twice (3.6 s); after that nothing may move.
  const idle = await read("new Promise(r => setTimeout(() => r(document.getAnimations().filter(a => a.playState === 'running').length), 4500))");
  check(idle === 0, `${idle} animations still running in the 50-group chart`);
  await open('seed=50', 390, 844, true);
  const phoneOpen = await read(`(async () => { const button = [...document.querySelectorAll('.rooms-mode button')][1]; const start = performance.now(); button.click();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return performance.now() - start; })()`);
  check(await count('.org-outline-group') === 50 && await count('.org-outline-member') === 18, 'phone outline: 50 groups, 3 open');
  // Each item keeps its words together: no "同步于 刚" / "刚" split.
  const lines = await read(`[...document.querySelectorAll('.org-outline-main small .org-item')].filter(e => e.textContent === '同步于 刚刚')
    .map(e => getComputedStyle(e).whiteSpace + ':' + e.getClientRects().length)`);
  check(lines.length >= 50 && lines.every(line => line === 'nowrap:1'), 'phone: the sync phrase stays on one line: ' + [...new Set(lines)].join(','));
  await read("document.querySelector('.org-outline-group:last-child').scrollIntoView()");
  await shot('phone-org-50-groups-end');
  report.p016 = { openOrgMs: +opened.toFixed(1), zoom: Object.fromEntries(Object.entries(zoom).map(([k, v]) => [k, +(+v).toFixed(2)])),
    expandAllMs: +expanded.ms.toFixed(1), fitMs: +fit.toFixed(1), phoneOpenMs: +phoneOpen.toFixed(1) };
  console.log('P0-16 timings: ' + JSON.stringify(report.p016));

  // The real app: Overview → Rooms → Org chart with the workspace fixture.
  await viewport(1440, 900);
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await cdp('Page.navigate', { url: `${base}/index.html?warm&overview&room&running` });
  await wait(() => read("document.readyState === 'complete' && !!document.querySelector('.overview-button')"), 'app');
  await sleep(400);
  await click('.overview-button');
  await wait(() => read("!!document.querySelector('.ov-index [data-view=rooms]')"), 'Rooms in the overview');
  await click('.ov-index [data-view=rooms]');
  await wait(() => read("document.querySelectorAll('.rooms-row').length > 0"), 'app rooms list');
  report.app = { rows: await texts('.rooms-row-title strong'), nav: (await texts('.ov-index [data-view=rooms]'))[0] };
  check(report.app.rows.includes('论文修订'), 'app lists the seeded room: ' + report.app.rows.join(', '));
  await shot('app-rooms-list');
  await read("document.querySelectorAll('.rooms-mode button')[1].click()");
  await wait(() => read("document.querySelectorAll('.org-group').length > 0"), 'app org chart');
  await sleep(250);
  report.app.groups = await count('.org-group');
  await shot('app-org-chart');
  check(!errors.length, 'page errors: ' + errors.join(' | '));
} catch (error) {
  failures.push(error.stack || String(error));
} finally {
  ws?.close();
  chrome.kill();
  server.close();
}
report.failures = failures;
report.screenshots = shots;
if (jsonPath) await writeFile(jsonPath, JSON.stringify(report, null, 2));
if (failures.length) { console.error('FAIL:\n' + failures.join('\n')); process.exit(1); }
console.log('PASS: Rooms list, org chart, filters, records entry, same-name, offline, phone outline and 50-group timings. Screenshots: ' + shots);
