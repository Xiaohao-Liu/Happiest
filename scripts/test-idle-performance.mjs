// Idle cost of the real app in headless Chrome with seeded data, and the performance budget in DEVELOPMENT.md.
// Scenes: several retained terminals with the focused one being read, the window blurred and hidden, the Room panel,
// the Tied route canvas (also with reduced motion), the Overview and its Rooms org chart, and the Android layout with its session list and
// WebGL terminals. Each scene settles first, so animations started by a state change can finish, then the page is
// left alone for a window that spans at least one poll. Per scene it reports running animations
// (document.getAnimations()), requestAnimationFrame and timer callbacks per second, main-thread task time, style
// recalculations, renderer and GPU process CPU (SwiftShader, so compositing shows up as GPU-process CPU) and live
// WebGL contexts.
// The budget fails the run: once settled no animation runs (infinite or not) and requestAnimationFrame does not loop;
// live terminal WebGL contexts never outnumber visible terminals; a blurred or hidden window does not restyle; state
// changes still animate when a scene opens, and nothing animates with reduced motion.
// node scripts/test-idle-performance.mjs [--report-only] [--json path]
// HAPPIEST_PERF_SCENES=a,b runs some scenes; HAPPIEST_PERF_TIMERS=1 adds the busiest timer callbacks to each row.
import { build } from 'esbuild';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const reportOnly = process.argv.includes('--report-only');
const jsonPath = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null;
const settle = Number(process.env.HAPPIEST_PERF_SETTLE || 7000);
const window_ = Number(process.env.HAPPIEST_PERF_WINDOW || 9000);
const only = process.env.HAPPIEST_PERF_SCENES?.split(',');

const root = await mkdtemp(join(tmpdir(), 'happiest-idle-performance-'));
await cp('scripts/fixtures/space-workspaces.js', root + '/fixture.js');
await cp('public/happiest.svg', root + '/happiest.svg');
await cp('public/agents', root + '/agents', { recursive: true });
await cp('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', root + '/pdf.worker.min.mjs');
const bundle = (layout, outfile) => build({ bundle: true, stdin: { contents: "import './src/main';", resolveDir: process.cwd(), loader: 'tsx' },
  outfile, loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'dataurl', '.png': 'dataurl' }, jsx: 'automatic', format: 'iife', logLevel: 'silent',
  define: { 'import.meta.env.VITE_HAPPIEST_MOBILE_LAYOUT': JSON.stringify(layout), 'process.env.NODE_ENV': '"production"' },
  plugins: [{ name: 'worker', setup(builder) {
    builder.onResolve({ filter: /\?url$/ }, () => ({ path: 'worker', namespace: 'worker' }));
    builder.onLoad({ filter: /.*/, namespace: 'worker' }, () => ({ contents: "export default new URL('pdf.worker.min.mjs',location.href).href;" }));
  } }] });
await bundle('phone', root + '/app.js');
for (const name of ['index', 'android']) {
  await writeFile(`${root}/${name}.html`, '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">' +
    '<link rel="stylesheet" href="app.css"><div id="root"></div><script src="fixture.js"></script><script src="app.js"></script>');
}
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

// Counts callbacks and WebGL contexts from the first script on.
const instrument = `(() => {
  const stats = window.__perf = { raf: 0, timers: 0, contexts: [] };
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = callback => raf(time => { stats.raf++; callback(time); });
  for (const name of ['setTimeout', 'setInterval']) {
    const original = window[name].bind(window);
    window[name] = (callback, ...rest) => {
      const label = name + ' ' + (rest[0] ?? 0) + ' ' + String(callback).replace(/\s+/g, ' ').slice(0, 90);
      return original(typeof callback === 'function' ? (...args) => { stats.timers++; (stats.by ??= {})[label] = (stats.by[label] ?? 0) + 1; callback(...args); } : callback, ...rest);
    };
  }
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    const context = getContext.call(this, type, ...rest);
    if (context && /webgl/.test(type) && !stats.contexts.some(item => item.context === context)) stats.contexts.push({ context, canvas: this });
    return context;
  };
  // ?routes gives every seeded Tied group directed routes, so the route canvas has edges.
  if (new URLSearchParams(location.search).has('routes')) {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'happiest.spaces') {
        const saved = JSON.parse(value);
        for (const tie of saved.ties ?? []) {
          const keys = tie.members.map(member => member.key);
          tie.routes = keys.slice(1).map(to => ({ from: keys[0], to }));
        }
        value = JSON.stringify(saved);
      }
      return setItem.call(this, key, value);
    };
  }
  const shown = element => element.isConnected && element.getClientRects().length > 0 && !element.closest('[hidden]');
  window.__perfSnapshot = () => {
    const animations = document.getAnimations().filter(item => item.playState === 'running');
    const live = stats.contexts.filter(item => !item.context.isContextLost() && item.canvas.isConnected);
    return { menu: window.spaceFixture?.calls.filter(c => c.cmd === "menu_update").length ?? 0, by: { ...stats.by }, raf: stats.raf, timers: stats.timers, idle: document.documentElement.hasAttribute('data-idle'),
      paused: document.getAnimations().filter(item => item.playState === 'paused').length,
      edges: document.querySelectorAll('.tied-graph-edge, .room-edges path').length,
      animations: animations.map(item => ({ name: item.animationName || item.constructor.name,
        infinite: item.effect?.getTiming().iterations === Infinity,
        target: (item.effect?.target?.className?.baseVal ?? item.effect?.target?.className ?? '').toString().slice(0, 60) })),
      webgl: live.length, terminalWebgl: live.filter(item => item.canvas.closest('.xterm')).length,
      visibleTerminals: [...document.querySelectorAll('.xterm')].filter(shown).length,
      terminals: document.querySelectorAll('.xterm').length };
  };
})();`;

const binary = process.env.HAPPIEST_TEST_BROWSER || join(homedir(), 'Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell');
const profile = root + '/profile';
// SwiftShader keeps WebGL and the GPU process available without a display, so compositing work shows up as GPU-process CPU.
const chrome = spawn(binary, ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--remote-debugging-port=0',
  '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' });
const wait = async (fn, label = String(fn)) => { for (let i = 0; i < 300; i++) { try { const r = await fn(); if (r) return r; } catch {} await sleep(40); } throw Error('Timeout: ' + label); };

// Process CPU seconds by Chrome process type.
function cpu() {
  const rows = execFileSync('ps', ['-axo', 'pid=,ppid=,time=,command='], { encoding: 'utf8', maxBuffer: 64 << 20 }).split('\n');
  const children = rows.map(row => row.trim().match(/^(\d+)\s+(\d+)\s+([\d:.]+)\s+(.*)$/)).filter(Boolean)
    .filter(match => Number(match[2]) === chrome.pid);
  const seconds = time => time.split(':').reduce((total, part) => total * 60 + Number(part), 0);
  const total = type => children.filter(match => match[4].includes(`--type=${type}`)).reduce((sum, match) => sum + seconds(match[3]), 0);
  return { renderer: total('renderer'), gpu: total('gpu-process') };
}

const results = [];
const failures = [];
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
  });
  const cdp = (method, params = {}) => new Promise((ok, fail) => { const id = ++seq; requests.set(id, m => m.error ? fail(Error(m.error.message)) : ok(m.result)); ws.send(JSON.stringify({ id, method, params })); });
  const read = async expression => { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description); return r.result.value; };
  const click = async selector => { await read(`[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.getClientRects().length).click()`); await sleep(80); };
  const clickText = async (selector, text) => { await read(`[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.getClientRects().length&&e.textContent.includes(${JSON.stringify(text)})).click()`); await sleep(80); };
  await cdp('Runtime.enable');
  await cdp('Performance.enable');
  await cdp('Page.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: instrument });
  const desktop = async () => {
    await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp('Network.setUserAgentOverride', { platform: 'MacIntel', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36' });
  };
  const android = async () => {
    await cdp('Emulation.setDeviceMetricsOverride', { width: 412, height: 860, deviceScaleFactor: 1, mobile: true });
    await cdp('Network.setUserAgentOverride', { platform: 'Linux armv8l', userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149 Mobile Safari/537.36' });
  };
  // Focus emulation keeps document.hasFocus() true in the headless page, as for a focused window.
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  const navigate = async url => { await cdp('Emulation.setFocusEmulationEnabled', { enabled: true }); await cdp('Page.navigate', { url: base + url }); await wait(() => read("document.readyState==='complete'&&!!document.querySelector('#root>*')"), url); };
  const space = async name => {
    if (await read("!!document.querySelector('.space-picker')")) await click('.space-picker');
    await read(`[...document.querySelectorAll('.space-switcher button')].find(e=>e.getClientRects().length&&e.textContent.trim()===${JSON.stringify(name)}).click()`);
    await sleep(150);
  };
  const openSession = async () => { await click('.session-row[data-session-key]'); await wait(() => read("[...document.querySelectorAll('.terminal-pane[data-link=live] .xterm')].some(e=>e.getClientRects().length)"), 'terminal'); };
  const metrics = async () => Object.fromEntries((await cdp('Performance.getMetrics')).metrics.map(item => [item.name, item.value]));

  async function measure(name, prepare, options = {}) {
    if (only && !only.includes(name)) return null;
    await prepare();
    // State changes still animate once: right after the scene opens, the expected animations run (or none with reduced motion).
    const opened = (await read('__perfSnapshot()')).animations.map(item => item.name);
    await sleep(options.settle ?? settle);
    const before = { page: await read('__perfSnapshot()'), metrics: await metrics(), cpu: cpu(), at: performance.now() };
    await sleep(window_);
    const after = { page: await read('__perfSnapshot()'), metrics: await metrics(), cpu: cpu(), at: performance.now() };
    const seconds = (after.at - before.at) / 1000;
    const delta = key => after.metrics[key] - before.metrics[key];
    const running = after.page.animations;
    const row = { scene: name, menuUpdates: after.page.menu - before.page.menu, seconds: +seconds.toFixed(1),
      animations: running.length, infinite: running.filter(item => item.infinite).length,
      names: [...new Set(running.map(item => `${item.name}${item.infinite ? '∞' : ''} ${item.target}`.trim()))].slice(0, 8),
      rafPerSecond: +((after.page.raf - before.page.raf) / seconds).toFixed(1),
      timersPerSecond: +((after.page.timers - before.page.timers) / seconds).toFixed(1),
      taskMsPerSecond: +(delta('TaskDuration') * 1000 / seconds).toFixed(1),
      styleRecalcsPerSecond: +(delta('RecalcStyleCount') / seconds).toFixed(1),
      layoutsPerSecond: +(delta('LayoutCount') / seconds).toFixed(1),
      rendererCpuPercent: +((after.cpu.renderer - before.cpu.renderer) * 100 / seconds).toFixed(1),
      gpuCpuPercent: +((after.cpu.gpu - before.cpu.gpu) * 100 / seconds).toFixed(1),
      idle: after.page.idle, paused: after.page.paused, edges: after.page.edges,
      webgl: after.page.webgl, terminalWebgl: after.page.terminalWebgl, visibleTerminals: after.page.visibleTerminals, terminals: after.page.terminals };
    if (process.env.HAPPIEST_PERF_TIMERS) row.timerSources = Object.entries(after.page.by).map(([key, count]) => [key, count - (before.page.by[key] ?? 0)]).filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1]).slice(0, 6);
    results.push(row);
    console.log(`${name}: ${JSON.stringify(row)}`);
    const fail = text => failures.push(`${name}: ${text}`);
    row.onOpen = [...new Set(opened)];
    for (const expected of options.onOpen ?? []) if (!opened.includes(expected)) fail(`${expected} did not play when the scene opened (${opened.join(', ') || 'none'})`);
    if (options.reduced && opened.length) fail(`animations ran with reduced motion: ${opened.join(', ')}`);
    if (row.menuUpdates) fail("menu rebuilt while idle");
    if (row.infinite) fail(`${row.infinite} infinite animation(s) running while idle: ${row.names.join(', ')}`);
    if (row.animations) fail(`${row.animations} animation(s) still running after ${settle} ms: ${row.names.join(', ')}`);
    if (row.rafPerSecond > 2) fail(`requestAnimationFrame runs ${row.rafPerSecond}/s while idle`);
    if (row.terminalWebgl > row.visibleTerminals) fail(`${row.terminalWebgl} live terminal WebGL contexts for ${row.visibleTerminals} visible terminal(s)`);
    // Background schedulers (Room wakes, Tied delivery, relay) keep running; the window itself must not render.
    if (options.background && row.styleRecalcsPerSecond > 1) fail(`${row.styleRecalcsPerSecond} style recalculations/s while the window is in the background`);
    return row;
  }
  // The page really loses focus (so the browser stops the text caret, as for a window in the background), then the
  // window events the app listens to are delivered.
  const blur = async hidden => { await cdp('Emulation.setFocusEmulationEnabled', { enabled: false }); await read(`(() => {
    document.hasFocus = () => false;
    ${hidden ? "Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange'));" : ''}
    window.dispatchEvent(new Event('blur'));
  })()`); };

  await measure('sidebar-web', async () => {
    await navigate('/index.html?warm&auditScroll&running');
    await wait(() => read("document.querySelectorAll('.session-row').length===60"), 'long list');
    await openSession();
    await sleep(1000);
  });
  // 1. Three spaces, each with a running session open: three retained terminals, one visible.
  await desktop();
  await measure('terminals', async () => {
    await navigate('/index.html?running');
    await wait(() => read("!!document.querySelector('.session-row[data-session-key]')"), 'sessions');
    for (const name of ['Paper', 'Gamma', 'Alpha']) { await space(name); await openSession(); }
    // The user clicks into the terminal and reads: the focused cursor may blink for a while, then rests.
    await read("[...document.querySelectorAll('.terminal-pane[data-link=live] .xterm textarea')].find(e=>e.closest('.xterm').getClientRects().length).focus()");
  }, { settle: 12000 });
  // 2. The window loses focus, then is hidden, with the same terminals.
  await measure('terminals-blurred', () => blur(false), { background: true, settle: 1500 });
  await measure('terminals-hidden', () => blur(true), { background: true, settle: 1500 });
  // 3. Overview with a Tied Room: Needs me opens the Room panel beside the lead's terminal.
  await measure('room-panel', async () => {
    await navigate('/index.html?warm&overview&room&running');
    await wait(() => read("spaceFixture.calls.some(c=>c.cmd==='tied_room_claim')"), 'room');
    await click('.overview-button');
    await click('.pc-inbox');
    await wait(() => read("[...document.querySelectorAll('.ov-attention button')].some(b=>b.textContent.includes('图表编号'))"), 'attention');
    await clickText('.ov-attention button', '图表编号');
    await wait(() => read("document.querySelectorAll('.room-panel .room-node').length===3"), 'room panel');
  }, { onOpen: ['room-live', 'room-pulse'] });
  // 4. Tied settings with the route canvas of a directed group.
  await measure('tied-canvas', async () => {
    await navigate('/index.html?warm&overview&running&routes');
    await wait(() => read("!!document.querySelector('button[aria-label=\"Tied settings\"]')"), 'tied');
    await click('button[aria-label="Tied settings"]');
    await read("[...document.querySelectorAll('dialog[open] .settings-nav button')].find(e=>e.textContent.trim().startsWith('Collaboration')).click()");
    await sleep(100);
    await wait(() => read("document.querySelectorAll('dialog[open] .tied-graph-edge').length>0"), 'graph edges');
  }, { onOpen: ['tied-route-flow'] });
  // 4b. The same canvas with reduced motion: nothing animates, not even when it opens.
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await measure('tied-canvas-reduced-motion', async () => {
    await navigate('/index.html?warm&overview&running&routes');
    await wait(() => read("!!document.querySelector('button[aria-label=\"Tied settings\"]')"), 'tied');
    await click('button[aria-label="Tied settings"]');
    await read("[...document.querySelectorAll('dialog[open] .settings-nav button')].find(e=>e.textContent.trim().startsWith('Collaboration')).click()");
    await wait(() => read("document.querySelectorAll('dialog[open] .tied-graph-edge').length>0"), 'graph edges');
  }, { reduced: true, settle: 1000 });
  await cdp('Emulation.setEmulatedMedia', { features: [] });
  // 5. Overview page alone (the default page of the app).
  await measure('overview', async () => {
    await navigate('/index.html?warm&overview&room&running');
    await wait(() => read("spaceFixture.calls.some(c=>c.cmd==='tied_room_claim')"), 'room');
    await click('.overview-button');
  });
  // Additional nodes are outside the viewport and must not attach terminals,
  // perform file I/O or schedule a render loop.
  await measure('project-canvas', async () => {
    await navigate('/index.html?warm&overview&room&running&project');
    await wait(() => read("!!document.querySelector('.overview-button')"), 'projects');
    await click('.overview-button');
    if (await read("!!document.querySelector('.mm-toolbar')")) await click('.mm-toolbar button');
    await click('[data-project="group:tied-1"] .pc-open');
    await wait(() => read("!!document.querySelector('.pc-viewport')"), 'project canvas');
    await read(`(()=>{
      const key='happiest.projects.v1.group:tied-1',doc=JSON.parse(localStorage.getItem(key));
      doc.notes=Array.from({length:100},(_,i)=>({id:String(i),text:'Observation '+i,at:1700000000+i,done:false}));
      localStorage.setItem(key,JSON.stringify(doc));
      window.dispatchEvent(new StorageEvent('storage',{key}));
    })()`);
    await wait(() => read("Object.keys(JSON.parse(localStorage.getItem('happiest.projects.v1.group:tied-1')).layout.frames).length>=100"), 'large project');
    if (await read("document.querySelectorAll('.pc-node').length>=50")) throw Error('offscreen project nodes rendered');
  });
  // 5b. Overview → Rooms → org chart: a pannable canvas that must stay still once drawn.
  await measure('rooms-org', async () => {
    await navigate('/index.html?warm&overview&room&running');
    await wait(() => read("spaceFixture.calls.some(c=>c.cmd==='tied_room_claim')"), 'room');
    await click('.overview-button');
    await click('.ov-index [data-view=rooms]');
    await read("document.querySelectorAll('.rooms-mode button')[1].click()");
    await wait(() => read("document.querySelectorAll('.org-group').length > 0"), 'org chart');
  });
  // 6. Android: the session list of a space with running and waiting sessions.
  await android();
  const phone = '/android.html?overview&studio&running&layout=phone';
  await measure('android-list', async () => {
    await navigate(phone);
    await wait(() => read("[...document.querySelectorAll('.session-row[data-session-key]')].some(e=>e.getClientRects().length)"), 'sessions');
  });
  // 7. Android: WebGL terminals in three retained spaces, one visible.
  await measure('android-terminals', async () => {
    await navigate(phone);
    for (const name of ['研究', '个人', '开发']) {
      await space(name);
      await wait(() => read("[...document.querySelectorAll('.session-row[data-session-key]')].some(e=>e.getClientRects().length)"), 'rows in ' + name);
      await click('.session-row[data-session-key]');
      await wait(() => read("[...document.querySelectorAll('.xterm canvas')].some(e=>e.getClientRects().length)"), 'webgl canvas in ' + name);
      await sleep(400);
      if (name !== '开发') await click('button[aria-label="Back to sessions"]');
    }
  });
  if (errors.length) failures.push('page errors: ' + errors.slice(0, 3).join(' | '));
} finally {
  ws?.close();
  chrome.kill('SIGKILL');
  server.close();
}
console.table(results.map(({ names, ...row }) => row));
if (jsonPath) await writeFile(jsonPath, JSON.stringify(results, null, 2));
if (failures.length) {
  console.log((reportOnly ? 'BUDGET (report only):\n' : 'FAIL:\n') + failures.join('\n'));
  if (!reportOnly) process.exit(1);
} else console.log('PASS: idle performance budget');
