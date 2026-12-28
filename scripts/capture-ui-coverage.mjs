// Review-only capture for docs/ui-design/screenshot-coverage.md (T-6).
// Uses the seeded fixture from test-space-workspaces.mjs; no real accounts or user data.
// Runs headless only; never focuses the desktop. Each step is recorded even when it fails.
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdtemp, mkdir, cp, rm } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const root = await mkdtemp(join(tmpdir(), 'happiest-ui-coverage-'));
const out = resolve(process.env.HAPPIEST_COVERAGE_OUT || 'dist-mobile/reviews/ui-audit-2026-12-26/coverage');
await mkdir(out, { recursive: true });
await cp('scripts/fixtures/space-workspaces.js', root + '/fixture.js');
await cp('scripts/fixtures/ui-coverage-overlay.js', root + '/overlay.js');
await cp('public/happiest.svg', root + '/happiest.svg');
await cp('public/agents', root + '/agents', { recursive: true });
await cp('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', root + '/pdf.worker.min.mjs');
await build({
  bundle: true,
  stdin: { contents: `import './src/main';
    import { VeryHappy } from './src/very-happy-client';
    if (new URLSearchParams(location.search).has('vh')) {
      VeryHappy.prototype.connect = async () => [{id:'remote', name:'Remote Mac', active:true}];
      VeryHappy.prototype.rpc = async () => ({terminals:[], sessions:[]});
    }`, resolveDir: process.cwd(), loader: 'tsx' },
  outfile: root + '/app.js',
  loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'dataurl', '.png': 'dataurl' },
  jsx: 'automatic', format: 'iife',
  define: { 'import.meta.env.VITE_HAPPIEST_MOBILE_LAYOUT': '"phone"', 'process.env.NODE_ENV': '"production"' },
  plugins: [{ name: 'worker', setup(b) {
    b.onResolve({ filter: /\?url$/ }, () => ({ path: 'worker', namespace: 'worker' }));
    b.onLoad({ filter: /.*/, namespace: 'worker' }, () => ({ contents: "export default new URL('pdf.worker.min.mjs',location.href).href;" }));
  } }],
});
await writeFile(root + '/index.html', '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><link rel="stylesheet" href="app.css"><div id="root"></div><script src="fixture.js"></script><script src="overlay.js"></script><script src="app.js"></script>');
const server = createServer(async (req, res) => { try {
  const path = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
  if (!path.startsWith(root + '/')) throw Error('Invalid path');
  const type = path.endsWith('.html') ? 'text/html' : path.endsWith('.css') ? 'text/css' : /\.m?js$/.test(path) ? 'text/javascript' : path.endsWith('.svg') ? 'image/svg+xml' : 'application/octet-stream';
  res.setHeader('Content-Type', type); res.end(await readFile(path));
} catch { res.writeHead(404); res.end('Not found'); } });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port + '/index.html?';
const binary = process.env.HAPPIEST_TEST_BROWSER || join(homedir(), 'Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell');
const profile = root + '/profile';
const chrome = spawn(binary, ['--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { stdio: 'ignore' });
const wait = async (fn, tries = 150) => { for (let i = 0; i < tries; i++) { try { const r = await fn(); if (r) return r; } catch {} await sleep(40); } throw Error('Timeout'); };
const manifest = [];
try {
  const port = (await wait(() => readFile(profile + '/DevToolsActivePort', 'utf8'))).split('\n')[0];
  const pages = await (await fetch('http://127.0.0.1:' + port + '/json')).json();
  const ws = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r, { once: true }));
  let seq = 0; const requests = new Map();
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (requests.has(m.id)) { requests.get(m.id)(m); requests.delete(m.id); } });
  const cdp = (method, params = {}) => new Promise((ok, no) => { const id = ++seq; requests.set(id, m => m.error ? no(Error(m.error.message)) : ok(m.result)); ws.send(JSON.stringify({ id, method, params })); });
  const read = async x => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || 'eval'); return r.result.value; };
  const visible = sel => `[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.getClientRects().length)`;
  const click = async sel => { if (!await read(`!!${visible(sel)}`)) throw Error('missing ' + sel); await read(`${visible(sel)}.click()`); await sleep(150); };
  const clickText = async (sel, text) => { const ok = await read(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.getClientRects().length&&e.textContent.trim().includes(${JSON.stringify(text)}));if(e)e.click();return !!e})()`); if (!ok) throw Error(`missing ${sel} "${text}"`); await sleep(150); };
  const viewport = async (width, height, mobile = false) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  const go = async (q, ready = "!!document.querySelector('.session-row, .overview, .workspace')") => { await cdp('Page.navigate', { url: base + q }); await wait(() => read(ready)); await sleep(300); };
  const settings = async () => { await click('.toolbar-more'); await click('.tools-panel .settings-toggle'); await wait(() => read("!!document.querySelector('.settings-nav')")); };
  const tab = async i => { await read(`document.querySelectorAll('main .settings-nav button, .settings-nav:not(.tied-settings-nav) button')[${i}].click()`); await sleep(250); };
  const meta = async () => read(`({theme:document.documentElement.dataset.theme||'', lang:document.documentElement.lang||'', w:innerWidth, h:innerHeight})`);
  // "captured" = a PNG was written. "verified" = the named on-screen check passed before capture.
  // A failed check skips the capture, so every PNG in the manifest matches its stated target.
  const text = t => `document.body.innerText.includes(${JSON.stringify(t)})`;
  const pressed = t => `[...document.querySelectorAll('.settings-nav:not(.tied-settings-nav) button[aria-pressed="true"]')].some(e=>e.textContent.trim()===${JSON.stringify(t)})`;
  const step = async (name, source, fn, check, checkLabel) => {
    try {
      await fn();
      if (check) await wait(() => read(check), 75).catch(() => { throw Error('check failed: ' + checkLabel); });
      const r = await cdp('Page.captureScreenshot', { format: 'png' }); await writeFile(join(out, name + '.png'), Buffer.from(r.data, 'base64'));
      manifest.push({ name, source, captured: true, verified: check ? checkLabel : 'none (no check)', ...await meta() });
    } catch (e) { manifest.push({ name, source, captured: false, error: String(e.message || e).slice(0, 200) }); }
  };
  const roomReview = async () => {
    const probe = async label => manifest.push({ name: 'probe:' + label, captured: false, probe: await read(`({
      panel: !!document.querySelector('.room-panel'), goal: document.querySelector('.room-panel')?.innerText.split('\\n').slice(0,3).join(' | ') || '',
      roomButtons: document.querySelectorAll('.room-button, .room-header-button').length,
      activeTie: document.querySelector('[data-active-tie]')?.innerText.split('\\n')[0] || '',
      wakes: (spaceFixture.roomWakes||[]).length, attaches: Object.keys(spaceFixture.attachments||{}).length,
      waking: document.body.innerText.includes('Waking') || document.body.innerText.includes('即将唤醒') })`) });
    const vis = `[...document.querySelectorAll('.room-panel')].find(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden')`;
    const goal = `(${vis})?.innerText.match(/Room of tied-\\d|完成论文修订/)?.[0]||''`;
    const rowOf = n => `[...document.querySelectorAll('.session-row[data-session-key]')].filter(e=>e.getClientRects().length)[${n}]`;
    const blockDoor = n => `[...document.querySelectorAll('.tied-session-block')].filter(e=>e.getClientRects().length)[${n}]?.querySelector('.room-button, [aria-label*=Room], [title*=Room]')`;
    await go('warm&overview&room&cov=two-rooms', "!!document.querySelector('.session-row')");
    await sleep(1200);
    const rec = async label => manifest.push({ name: 'probe:' + label, captured: false, probe: await read(`({ panel: !!(${vis}), panels: document.querySelectorAll('.room-panel').length, goal: ${goal},
      wakes: (spaceFixture.roomWakes||[]).length, attachCalls: spaceFixture.calls.filter(c=>c.cmd==='attach').length,
      sends: spaceFixture.calls.filter(c=>/terminal_input|terminal_stage_tied|terminal_auto_tied/.test(c.cmd)).length })`) });
    await rec('start');
    // A = first group in this Space; B = second group.
    await read(`${rowOf(0)}.click()`); await sleep(500);
    await read(`(${blockDoor(0)})?.click()`); await sleep(800); await rec('A opened');
    await step('room-A-open', 'tied-room-panel.tsx', async () => {}, `!!(${vis})`, 'visible Room panel for A');
    await read(`${rowOf(2)}.click()`); await sleep(600); await rec('switched to B session');
    await read(`if(!(${vis}) || !(${goal}).includes('tied-2')) (${blockDoor(1)})?.click()`); await sleep(800); await rec('B opened');
    await step('room-B-open', 'tied-room-panel.tsx', async () => {}, `(${goal})==='Room of tied-2'`, 'visible Room panel shows B');
    await read(`${rowOf(0)}.click()`); await sleep(800); await rec('back to A session');
    await step('room-back-to-A', 'tied-room-panel.tsx (T-10 Bug 2)', async () => {}, `(${goal})==='Room of tied-0'`, 'visible Room panel restored to A');
    // Explicit collapse of A, then B, then A again.
    await read(`(${blockDoor(0)})?.click()`); await sleep(600); await rec('A toggled');
    await read(`${rowOf(2)}.click()`); await sleep(600); await read(`${rowOf(0)}.click()`); await sleep(800); await rec('A after B round trip');
    // Wake stall: tied_room_wake never returns.
    await go('warm&overview&room&cov=wake-stall' + (process.env.STILL_WAKING ? ',still-waking' : ''), "!!document.querySelector('.session-row, .overview')");
    await wait(() => read("(spaceFixture.roomWakes||[]).length>0"), 300).catch(() => {});
    const stall = async label => manifest.push({ name: 'probe:' + label, captured: false, probe: await read(`({ wakes: (spaceFixture.roomWakes||[]).length,
      finishes: spaceFixture.calls.filter(c=>c.args?.operation==='room_wake_finish').map(c=>c.args.payload?.outcome),
      releases: spaceFixture.calls.filter(c=>c.args?.operation==='room_wake_release').map(c=>c.args.payload?.reason),
      begins: spaceFixture.calls.filter(c=>c.args?.operation==='room_wake_begin').length,
      waking: document.body.innerText.includes('Waking') || document.body.innerText.includes('即将唤醒') })`) });
    const t0 = Date.now();
    for (const at of (process.env.STILL_WAKING ? [0, 50, 70, 90] : [0, 20, 35, 50, 60])) { await sleep(Math.max(0, at * 1000 - (Date.now() - t0))); await stall('stall t+' + at + 's'); }
    await click('.overview-button').catch(() => {}); await sleep(300);
    await step('room-wake-stall-20s', 'tied-room-host.ts (T-10 Bug 1)', async () => {}, null, null);
  };
  await cdp('Runtime.enable');
  await cdp('Network.setUserAgentOverride', { platform: 'MacIntel', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36' });
  await viewport(1280, 900);
  main: { if (process.env.HAPPIEST_COVERAGE_ONLY === 'room') { await roomReview(); break main; }

  const tabs = [['general', 'main.tsx:4242 → workbench-settings.tsx', 'General', '通用'], ['sessions', 'session-management.tsx', 'Sessions', '会话'],
    ['machines', 'main.tsx:3336 (machineManagement)', 'Machines', '机器'], ['sync', 'lan-sync.tsx', 'LAN sync', '局域网同步'],
    ['plugins', 'plugin-settings.tsx', 'Plugins', '插件'], ['skills', 'skills-settings.tsx', 'Skills', 'Skills'],
    ['shortcuts', 'workbench-shortcuts.tsx', 'Shortcuts', '快捷键'], ['about', 'about-settings.tsx', 'About', '关于']];
  for (const q of ['warm', 'warm&language=zh&theme=light']) {
    const suffix = q === 'warm' ? 'en-dark' : 'zh-light';
    await go(q);
    for (let i = 0; i < tabs.length; i++) {
      await step(`settings-${tabs[i][0]}-${suffix}`, tabs[i][1], async () => {
        if (!await read("!!document.querySelector('.settings-nav')")) await settings();
        await tab(i);
      }, pressed(tabs[i][suffix === 'en-dark' ? 2 : 3]), `tab "${tabs[i][suffix === 'en-dark' ? 2 : 3]}" aria-pressed`);
    }
  }
  // Plugin detail pages.
  for (const [name, label, source] of [['todos', 'Todos', 'todos.tsx'], ['experiments', 'Experiments', 'experiments.tsx'], ['very-happy', 'Very Happy', 'very-happy.tsx']]) {
    await go('warm&vh');
    await step(`plugin-${name}`, source, async () => {
      await settings();
      await tab(4);
      await clickText('.plugin-entry-info', label);
    }, `${text('Back to plugins')} && ${text(label)}`, `"Back to plugins" + "${label}" detail`);
  }
  // Machine group settings and machine form.
  await go('warm&studio');
  await step('machines-studio', 'main.tsx:3336 (machineManagement)', async () => { await settings(); await tab(2); }, `${pressed('Machines')} && ${text('Studio')}`, 'Machines tab + Studio row');
  await step('machine-add-form', 'machine-connection-form.tsx', async () => { await read(`[...document.querySelectorAll('.settings-content button')].find(e=>e.textContent.trim()==='Add machine').click()`); await sleep(250); }, text('Verify host key'), 'Add machine form ("Verify host key")');
  await go('warm&studio');
  await step('machine-group-form', 'machine-group-settings.tsx', async () => { await settings(); await tab(2); await clickText('.settings-content button', 'Add machine group'); }, text('Group name'), 'Add machine group form ("Group name")');
  // Session dialogs.
  for (const [name, cov, check, label] of [
    ['session-resume-list', 'history-ok', text('Refactor terminal pool'), 'history rows listed'],
    ['session-resume-empty', 'history-empty', "!document.body.innerText.includes('Refactor terminal pool') && !document.querySelector('.error, .form-error, [role=alert]')", 'no rows, no error'],
    ['session-resume-failed', 'history-fail', text('Session history is unavailable'), 'fixture error text shown'],
    ['session-resume-loading', 'slow', "!!document.querySelector('.toolbar-create') && !document.body.innerText.includes('Refactor terminal pool')", 'request held open'],
  ]) {
    await go('warm&cov=' + cov);
    await step(name, 'session-dialogs.tsx, session-history.tsx', async () => { await click('.toolbar-create'); await sleep(400); }, check, label);
  }
  await go('warm&cov=history-ok');
  await step('session-new-form', 'session-dialogs.tsx', async () => { await click('.toolbar-create'); await read(`[...document.querySelectorAll('button[aria-pressed]')].find(b=>b.textContent.trim()==='New session').click()`); await sleep(300); }, `[...document.querySelectorAll('button[aria-pressed="true"]')].some(b=>b.textContent.trim()==='New session')`, '"New session" aria-pressed');
  // Overleaf plugin settings via overlay.
  for (const [name, cov, check, label] of [
    ['plugin-overleaf-connected', 'overleaf-ok', text('Lab account'), 'account row "Lab account"'],
    ['plugin-overleaf-none', 'overleaf-none', "document.querySelector('.settings-content')?.innerText.includes('Overleaf') && !document.body.innerText.includes('Lab account')", 'Overleaf detail, no accounts'],
    ['plugin-overleaf-failed', 'overleaf-fail', "!!document.querySelector('[role=alert].overleaf-error, .settings-content [role=alert]')", 'error alert block shown (raw text may sit in collapsed details)'],
    ['plugin-overleaf-loading', 'slow', `${text('Back to plugins')} && !document.body.innerText.includes('Lab account')`, 'accounts request held open'],
  ]) {
    await go('warm&cov=' + cov);
    await step(name, 'overleaf-settings.tsx', async () => { await settings(); await tab(4); await clickText('.plugin-entry-info', 'Overleaf'); await sleep(300); }, check, label);
  }
  // Machine group with members via overlay.
  await go('warm&studio&cov=group');
  await step('machines-group-list', 'main.tsx:3336, machine-groups.ts', async () => { await settings(); await tab(2); }, `${pressed('Machines')} && ${text('Studio')}`, 'Machines tab with group gateway Studio (members are listed in details, not here)');
  await step('machine-group-details', 'main.tsx:2472 → machine-group-settings.tsx', async () => {
    await click('.details-button[aria-label^="Studio "]'); await sleep(600);
  }, text('Lab GPU 1'), 'details listing member "Lab GPU 1"');
  // Tied settings, each tab.
  for (const q of ['warm&overview&approval']) {
    await go(q);
    const ok = await read(`!!${visible('[aria-label="Tied 设置"], [aria-label="Tied settings"]')}`).catch(() => false);
    if (!ok) { manifest.push({ name: `tied-settings (${q})`, source: 'tied-settings.tsx', ok: false, error: 'no Tied settings entry in this fixture' }); continue; }
    for (const [i, t] of ['collaboration', 'external', 'hosts', 'shared', 'inbox'].entries()) {
      await step(`tied-settings-${t}`, 'tied-settings.tsx', async () => {
        if (!await read("!!document.querySelector('.tied-settings-nav')")) await click('[aria-label="Tied 设置"], [aria-label="Tied settings"]');
        await read(`document.querySelectorAll('.tied-settings-nav button')[${i}].click()`); await sleep(250);
      }, `document.querySelectorAll('.tied-settings-nav button')[${i}].getAttribute('aria-pressed')==='true'`, `Tied tab ${i} aria-pressed`);
    }
    break;
  }
  // Empty state: Space with no sessions, and a narrow window.
  await go('warm&overview&approval&language=zh&theme=light');
  for (const [i, t] of ['collaboration', 'inbox'].entries()) await step(`tied-settings-${t}-zh-light`, 'tied-settings.tsx', async () => {
    if (!await read("!!document.querySelector('.tied-settings-nav')")) await click('[aria-label="Tied 设置"], [aria-label="Tied settings"]');
    await read(`document.querySelectorAll('.tied-settings-nav button')[${i ? 4 : 0}].click()`); await sleep(250);
  }, `document.querySelectorAll('.tied-settings-nav button')[${i ? 4 : 0}].getAttribute('aria-pressed')==='true'`, `Tied tab ${i ? 4 : 0} aria-pressed`);
  await go('warm&vh&language=zh&theme=light');
  await step('plugin-very-happy-zh-light', 'very-happy.tsx', async () => { await settings(); await tab(4); await clickText('.plugin-entry-info', 'Very Happy'); }, `${text('返回插件')} || ${text('Back to plugins')}`, 'Very Happy detail');
  await go('warm&empty-credit');
  await step('state-empty-credit', 'agent-usage.tsx', async () => {}, null, null);
  await viewport(760, 900);
  await go('warm');
  await step('settings-general-narrow', 'main.tsx:4242 → workbench-settings.tsx', async () => { await settings(); await tab(0); }, pressed('General'), 'tab "General" aria-pressed');
  await viewport(1280, 900);
  }
} finally {
  await writeFile(join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
  chrome.kill(); server.close(); await rm(root, { recursive: true, force: true });
  console.log(manifest.map(m => `${m.captured ? 'CAP ' : 'SKIP'} ${m.name}${m.captured ? ` [${m.verified}] ${m.theme}/${m.lang} ${m.w}x${m.h}` : ' — ' + m.error}`).join('\n'));
}
