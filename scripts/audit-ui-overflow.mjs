// UI audit: scroll containers that overflow by only 1–40 px ("small"), or by more while the space around them could
// have held the content ("capped"). Uses the seeded fixture from test-space-workspaces.mjs (plus ui-overflow-overlay.js);
// made-up data, headless Chrome only, nothing opens on the desktop. It changes no product code.
//   node scripts/audit-ui-overflow.mjs [outDir]          full matrix: desktop, HD, phone × zh/en × dark/light
//   node scripts/audit-ui-overflow.mjs --check --quick   regression check (npm run check:overflow): desktop + phone,
//                                                         zh-dark and en-light; exits 1 on any finding or failed step
//   --src DIR (or HAPPIEST_OVERFLOW_SRC) audits DIR/src instead of ./src; fixtures still come from ./scripts.
//   HAPPIEST_OVERFLOW_ONLY=desktop,hd,phone limits the layouts; HAPPIEST_OVERFLOW_CLOCK=HH:MM sets the page clock (10:00).
// Intended scrolling is allowed explicitly, never by widening the thresholds: add an entry with a reason to
// scripts/ui-overflow-allow.json, or mark the element with data-overflow-allowed="reason".
// Writes findings.json and one PNG per scan with findings (containers outlined in red); --check writes to a temp folder
// unless outDir is given.
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const checkMode = flag('--check'), quick = flag('--quick') || !!process.env.HAPPIEST_OVERFLOW_QUICK;
const sourceDir = option('--src') || process.env.HAPPIEST_OVERFLOW_SRC;
const positional = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--src')[0];
const started = Date.now();
const clock = (process.env.HAPPIEST_OVERFLOW_CLOCK || '10:00').split(':').map(Number);
if (clock.length !== 2 || clock.some((n) => !Number.isInteger(n))) throw Error('HAPPIEST_OVERFLOW_CLOCK must be HH:MM');
// Allow-list entries: { "selector": CSS selector matched against the scroll container, "reason": why scrolling is
// intended, optional "pages": regex on the page id, optional "layouts": ["desktop","hd","phone"] }.
// HAPPIEST_OVERFLOW_ALLOW points at another allow-list file (used to test the allow-list itself).
const allowFile = process.env.HAPPIEST_OVERFLOW_ALLOW || 'scripts/ui-overflow-allow.json';
const allow = JSON.parse(await readFile(allowFile, 'utf8'));
for (const [i, entry] of allow.entries()) if (!entry.selector || !String(entry.reason || '').trim()) throw Error(`${allowFile} entry ${i} needs a selector and a reason`);
const out = resolve(positional || (checkMode ? join(tmpdir(), 'happiest-overflow-check') : 'dist-mobile/reviews/ui-overflow'));
if (checkMode && !positional) await rm(out, { recursive: true, force: true });
await mkdir(join(out, 'shots'), { recursive: true });
const root = await mkdtemp(join(tmpdir(), 'happiest-ui-overflow-'));
await cp('scripts/fixtures/space-workspaces.js', root + '/fixture.js');
await cp('scripts/fixtures/ui-coverage-overlay.js', root + '/coverage.js');
await cp('scripts/fixtures/ui-overflow-overlay.js', root + '/overflow.js');
await cp('public/happiest.svg', root + '/happiest.svg');
await cp('public/agents', root + '/agents', { recursive: true });
await cp('node_modules/pdfjs-dist/build/pdf.worker.min.mjs', root + '/pdf.worker.min.mjs');
await build({
  bundle: true, outfile: root + '/app.js', jsx: 'automatic', format: 'iife', logLevel: 'error',
  // HAPPIEST_OVERFLOW_SRC: a directory holding another src/ tree (e.g. `git archive HEAD src | tar -x -C dir`) to audit it instead.
  stdin: { contents: "import './src/main';", resolveDir: resolve(sourceDir || '.'), loader: 'tsx' }, nodePaths: [resolve('node_modules')],
  loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'dataurl', '.png': 'dataurl' },
  define: { 'import.meta.env.VITE_HAPPIEST_MOBILE_LAYOUT': '"phone"', 'process.env.NODE_ENV': '"production"' },
  plugins: [{ name: 'worker', setup(b) {
    b.onResolve({ filter: /\?url$/ }, () => ({ path: 'worker', namespace: 'worker' }));
    b.onLoad({ filter: /.*/, namespace: 'worker' }, () => ({ contents: "export default new URL('pdf.worker.min.mjs',location.href).href;" }));
  } }],
});
await writeFile(root + '/index.html', '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">'
  // Pin the page clock to 10:00 local today (HAPPIEST_OVERFLOW_CLOCK=HH:MM to change it): the Overview agenda expands
  // the item for the current time, so an unpinned clock makes its height (and the result) depend on when the check runs.
  + `<script>(()=>{const R=Date,d=new R();d.setHours(${clock[0]},${clock[1]},0,0);`
  + 'const off=d.getTime()-R.now();'
  + 'class D extends R{constructor(...a){a.length?super(...a):super(R.now()+off)}static now(){return R.now()+off}}window.Date=D})()</script>'
  + '<link rel="stylesheet" href="app.css"><div id="root"></div><script src="fixture.js"></script><script src="coverage.js"></script><script src="overflow.js"></script><script src="app.js"></script>');
const server = createServer(async (req, res) => { try {
  const path = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
  if (!path.startsWith(root + '/')) throw Error('outside');
  res.setHeader('Content-Type', { html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', svg: 'image/svg+xml' }[path.split('.').pop()] || 'application/octet-stream');
  res.end(await readFile(path));
} catch { res.writeHead(404); res.end(); } });
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/index.html?`;
const binary = process.env.HAPPIEST_TEST_BROWSER || join(homedir(), 'Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell');
const chrome = spawn(binary, ['--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=0', '--user-data-dir=' + root + '/profile', 'about:blank'], { stdio: 'ignore' });
const wait = async (fn, tries = 150) => { for (let i = 0; i < tries; i++) { try { const r = await fn(); if (r) return r; } catch {} await sleep(40); } throw Error('Timeout'); };

// In-page scan. For each visible element that scrolls vertically and overflows by 1–40 px, report how much, the
// authored CSS that sizes it, and whether an ancestor (or the viewport, for dialogs) still has free height.
const SCAN = `((allow) => {
  const name = (n) => { let s = n.tagName.toLowerCase(); if (n.id && !/^:r/.test(n.id)) s += '#' + n.id;
    const c = [...n.classList].slice(0, 3); if (c.length) s += '.' + c.join('.'); return s; };
  const path = (e) => { const p = []; for (let n = e; n && n !== document.body && p.length < 4; n = n.parentElement) p.unshift(name(n)); return p.join(' > '); };
  const px = (v) => parseFloat(v) || 0;
  const flow = (k) => { const s = getComputedStyle(k); return k.getClientRects().length && s.position !== 'absolute' && s.position !== 'fixed'; };
  // Authored sizing declarations from the style sheets that match this element.
  const authored = (e) => { const found = [];
    for (const sheet of document.styleSheets) { let rules; try { rules = sheet.cssRules; } catch { continue; }
      const walk = (list) => { for (const r of list) {
        if (r.cssRules && !r.selectorText) { if (!r.media || matchMedia(r.media.mediaText).matches) walk(r.cssRules); continue; }
        if (!r.selectorText || !r.style) continue; let hit = false; try { hit = e.matches(r.selectorText); } catch {}
        if (!hit) continue;
        for (const p of ['height', 'max-height', 'min-height', 'flex', 'flex-basis', 'grid-template-rows', 'margin', 'margin-top', 'margin-bottom', 'padding', 'padding-bottom'])
          if (r.style.getPropertyValue(p)) found.push(r.selectorText.slice(0, 90) + ' { ' + p + ': ' + r.style.getPropertyValue(p) + ' }');
      } };
      walk(rules); }
    if (e.style.cssText) found.push('style="' + e.style.cssText.slice(0, 120) + '"');
    return found.slice(-8); };
  const hits = [];
  for (const e of document.querySelectorAll('body *')) {
    if (!e.getClientRects().length || e.closest('.xterm, .cm-editor, canvas')) continue;
    const s = getComputedStyle(e);
    if (!/auto|scroll/.test(s.overflowY) || s.visibility === 'hidden') continue;
    const over = e.scrollHeight - e.clientHeight;
    if (over < 1) continue;
    const r = e.getBoundingClientRect();
    if (r.height < 8 || r.bottom < 0 || r.top > innerHeight) continue;
    // Free height: unused space inside an ancestor below its last in-flow child, before an ancestor that scrolls itself.
    let free = 0, freeAt = '';
    for (let p = e.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const ps = getComputedStyle(p), pr = p.getBoundingClientRect(), kids = [...p.children].filter(flow);
      if (kids.length) {
        const bottom = Math.max(...kids.map((k) => k.getBoundingClientRect().bottom + px(getComputedStyle(k).marginBottom)));
        const f = pr.bottom - px(ps.paddingBottom) - px(ps.borderBottomWidth) - bottom;
        if (f > free) { free = f; freeAt = path(p); }
        if (f >= over) break;
      }
      if (/auto|scroll/.test(ps.overflowY) && p.scrollHeight > p.clientHeight + 1) break;
      if (p.matches('dialog, .workspace, .sidebar, main')) break;
    }
    const dialog = e.closest('dialog[open]');
    const viewportFree = dialog ? Math.max(0, innerHeight - dialog.getBoundingClientRect().height - 48) : 0;
    // small: 1–40 px over. capped: more than that, yet the surroundings have at least 40 px it could grow into.
    const kind = over <= 40 ? 'small' : (free >= 40 || viewportFree >= 40) ? 'capped' : '';
    if (!kind) continue;
    const inFlow = [...e.children].filter(flow), first = inFlow[0], last = inFlow.at(-1);
    const span = first ? last.getBoundingClientRect().bottom + px(getComputedStyle(last).marginBottom) - first.getBoundingClientRect().top + px(getComputedStyle(first).marginTop) : 0;
    const pads = px(s.paddingTop) + px(s.paddingBottom);
    const hints = [];
    const declared = authored(e);
    if (s.maxHeight !== 'none' && Math.abs(r.height - px(s.maxHeight)) <= 1.5) hints.push('max-height cap (' + s.maxHeight + ')');
    if (declared.some((d) => /\\b\\d+(\\.\\d+)?d?vh\\b/.test(d))) hints.push('vh/dvh sizing');
    if (last && px(getComputedStyle(last).marginBottom) >= over - 1 && px(getComputedStyle(last).marginBottom) > 0) hints.push('last child margin-bottom ' + getComputedStyle(last).marginBottom);
    const contentBottom = last ? last.getBoundingClientRect().bottom + e.scrollTop - r.top : 0;
    if (kind === 'small' && px(s.paddingBottom) && over <= px(s.paddingBottom) + 0.5) hints.push('content fits; padding-bottom ' + s.paddingBottom + ' alone overflows');
    if (s.maxHeight !== 'none' && pads && Math.abs(span - e.clientHeight) <= 1.5 && Math.abs(over - pads) <= 1.5) hints.push('max-height fits the rows but not the padding (' + s.paddingTop + ' + ' + s.paddingBottom + ')');
    if (e.parentElement && /flex|grid/.test(getComputedStyle(e.parentElement).display) && s.minHeight === 'auto' && s.flexGrow === '0' && s.maxHeight === 'none') hints.push('fixed share in a flex/grid parent');
    const marked = e.closest('[data-overflow-allowed]')?.getAttribute('data-overflow-allowed')?.trim();
    const allowedBy = allow.flatMap((sel, i) => { try { return e.matches(sel) ? [i] : []; } catch { return []; } });
    hits.push({ kind, marked: marked || undefined, allowedBy, selector: path(e), over, span: Math.round(span), clientHeight: e.clientHeight, scrollHeight: e.scrollHeight, rect: [r.x, r.y, r.width, r.height].map(Math.round),
      free: Math.round(free), freeAt, viewportFree: Math.round(viewportFree), roomForIt: free >= over || viewportFree >= over,
      maxHeight: s.maxHeight, height: s.height, hints, authored: declared, contentBottom: Math.round(contentBottom),
      box: { padding: s.padding, border: s.borderTopWidth + '/' + s.borderBottomWidth, rowGap: s.rowGap, display: s.display, gridAutoRows: s.gridAutoRows },
      kids: [...e.children].filter(flow).slice(0, 8).map((k) => { const ks = getComputedStyle(k); return [name(k), Math.round(k.getBoundingClientRect().height * 10) / 10, ks.marginTop, ks.marginBottom, ks.boxSizing]; }) });
  }
  return hits;
})(${JSON.stringify(allow.map((a) => a.selector))})`;
const OUTLINE = `(rects) => { document.querySelectorAll('.overflow-audit-box').forEach((b) => b.remove());
  for (const [x, y, w, h] of rects) { const b = document.createElement('div'); b.className = 'overflow-audit-box';
    Object.assign(b.style, { position: 'fixed', left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px', outline: '3px solid #ff2d55', outlineOffset: '-2px', zIndex: 2147483647, pointerEvents: 'none' });
    document.body.append(b); } }`;

const layouts = {
  desktop: { width: 1280, height: 800, mobile: false, ua: ['MacIntel', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36'], q: '' },
  hd: { width: 1180, height: 820, mobile: true, ua: ['Linux armv8l', 'Mozilla/5.0 (Linux; Android 16) Chrome/149 Safari/537.36'], q: '&layout=hd&studio' },
  phone: { width: 400, height: 820, mobile: true, ua: ['Linux armv8l', 'Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile Safari/537.36'], q: '&layout=phone&studio' },
};
const only = process.env.HAPPIEST_OVERFLOW_ONLY?.split(',') || (quick ? ['desktop', 'phone'] : undefined);
const looks = quick ? [['zh', 'dark'], ['en', 'light']] : [['en', 'dark'], ['en', 'light'], ['zh', 'dark'], ['zh', 'light']];
// An allow-list entry applies when its selector matched in the page and its page/layout filters (if any) agree.
const allowedReason = (hit, layoutName, page) => {
  if (hit.marked) return hit.marked;
  const entry = hit.allowedBy.map((i) => allow[i]).find((a) => (!a.pages || new RegExp(a.pages).test(page)) && (!a.layouts || a.layouts.includes(layoutName)));
  if (entry) entry.used = true;
  return entry?.reason;
};
const scans = [], failures = [];
let ws;
try {
  const port = (await wait(() => readFile(root + '/profile/DevToolsActivePort', 'utf8'))).split('\n')[0];
  ws = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((p) => p.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let seq = 0; const pending = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const cdp = (method, params = {}) => new Promise((ok, no) => { const id = ++seq; pending.set(id, (m) => m.error ? no(Error(m.error.message)) : ok(m.result)); ws.send(JSON.stringify({ id, method, params })); });
  const read = async (x) => { const r = await cdp('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description?.slice(0, 160) || 'eval'); return r.result.value; };
  const visible = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.getClientRects().length)`;
  const click = async (sel) => { await wait(() => read(`!!${visible(sel)}`), 60).catch(() => { throw Error('missing ' + sel); }); await read(`${visible(sel)}.click()`); await sleep(250); };
  const clickText = async (sel, text) => { const ok = await read(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.getClientRects().length&&e.textContent.trim().includes(${JSON.stringify(text)}));if(e)e.click();return !!e})()`); if (!ok) throw Error(`missing ${sel} "${text}"`); await sleep(250); };
  await cdp('Runtime.enable');
  for (const [layoutName, layout] of Object.entries(layouts)) {
    if (only && !only.includes(layoutName)) continue;
    await cdp('Network.setUserAgentOverride', { platform: layout.ua[0], userAgent: layout.ua[1] });
    await cdp('Emulation.setDeviceMetricsOverride', { width: layout.width, height: layout.height, deviceScaleFactor: 1, mobile: layout.mobile });
    for (const [lang, theme] of looks) {
      const look = `&language=${lang}&theme=${theme}`;
      const go = async (q) => { await cdp('Page.navigate', { url: base + 'warm' + layout.q + look + q }); await wait(() => read("!!document.querySelector('.session-row, .overview, .workspace')")); await sleep(quick ? 300 : 500); };
      const tabSelector = layout.mobile ? '.mobile-settings-index [data-settings-page]' : '.settings-nav:not(.tied-settings-nav) button';
      const settings = async () => { await click('.toolbar-more'); await click('.tools-panel .settings-toggle'); await wait(() => read(`!!${visible(tabSelector)}`), 60); };
      const tabs = async () => read(`[...document.querySelectorAll('${tabSelector}')].map(e=>e.dataset.settingsPage||e.textContent.trim())`);
      const machines = async () => layout.mobile ? click('[data-settings-page=machines]') : clickText(tabSelector, lang === 'zh' ? '机器' : 'Machines');
      const scan = async (page) => {
        // Fonts loaded and two frames painted; the short pause lets transitions finish.
        await read('document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))).then(()=>true)');
        await sleep(quick ? 120 : 200);
        const found = (await read(SCAN)).map((hit) => ({ ...hit, allowed: allowedReason(hit, layoutName, page) }));
        const id = `${layoutName}-${lang}-${theme}-${page}`.replace(/[^\w.-]+/g, '_');
        let shot;
        const flagged = found.filter((f) => !f.allowed);
        if (flagged.length || (!checkMode && /machines|file-details/.test(page))) {
          await read(`(${OUTLINE})(${JSON.stringify(flagged.map((f) => f.rect))})`);
          const r = await cdp('Page.captureScreenshot', { format: 'png' });
          shot = `shots/${id}.png`;
          await writeFile(join(out, shot), Buffer.from(r.data, 'base64'));
          await read(`(${OUTLINE})([])`);
        }
        scans.push({ layout: layoutName, lang, theme, page, viewport: [layout.width, layout.height], found, shot });
      };
      const step = async (page, fn) => {
        try { await fn(); await scan(page); }
        catch (e) { failures.push({ layout: layoutName, lang, theme, page, error: String(e.message || e).slice(0, 200) }); }
      };
      // Workspace with a session open.
      await step('workspace', async () => { await go(''); await click('.session-row[data-session-key]'); await sleep(400); });
      // The sidebar Todos drawer opened (T-6): on the phone it is a sheet over the session list.
      await step('sidebar-todos', async () => {
        // HD and the phone show Todos synced from a paired Mac.
        await go('&overview' + (layoutName === 'desktop' ? '' : '&studio&pairedOverview'));
        if (layoutName !== 'phone') { await click('.session-row[data-session-key]'); await sleep(300); }
        await wait(() => read("!!document.querySelector('.sidebar-todos-toggle')"));
        await click('.sidebar-todos-toggle'); await sleep(400);
      });
      // Every Settings tab.
      await go('');
      let names = [];
      try {
        await settings();
        names = await tabs();
        if (names.length !== 8) throw Error('Expected all 8 settings categories, got ' + names.length);
        if (layout.mobile) await scan('settings-index');
      } catch (e) { failures.push({ layout: layoutName, lang, theme, page: 'settings', error: String(e.message || e) }); }
      for (let i = 0; i < names.length; i++) await step('settings-' + names[i], async () => {
        if (!await read(`!!${visible(tabSelector)}`)) await click('.settings-dialog .dialog-header-back');
        if (layout.mobile) {
          await click('[data-settings-page=' + names[i] + ']');
          await wait(() => read(`!!${visible('.settings-body[data-page=' + names[i] + ']')}`), 60);
        } else await clickText(tabSelector, names[i]);
      });
      // Settings → Machines with 2, 4 and 8 saved machines (the user's named case), and a machine group.
      for (const n of quick ? [2, 8] : [2, 4, 8]) await step(`settings-machines-${n}`, async () => {
        await go(`&machines=${n}`); await settings();
        await machines();
      });
      await step('settings-machines-group', async () => {
        await go('&cov=group'); await settings();
        await machines();
      });
      await step('machine-details', async () => { await click('.details-button'); await sleep(700); });
      // File details: the session details panel, Files list with 2, 12 and 40 entries (the other named case).
      for (const n of quick ? [13, 40] : [2, 12, 13, 40]) await step(`file-details-${n}`, async () => {
        await go(`&files=${n}`);
        await click('.session-row[data-session-key]'); await sleep(300);
        if (layout.mobile) { await click('.terminal-more'); await clickText('.terminal-menu button', lang === 'zh' ? '会话详情' : 'Session details'); }
        else await click(`[aria-label="${lang === 'zh' ? '打开当前会话详情' : 'Open current session details'}"]`);
        await sleep(600);
        await read(`(()=>{const b=[...document.querySelectorAll('button')].find(e=>e.getClientRects().length&&/^(Files|文件)$/.test(e.textContent.trim()));b?.click();return true})()`);
        await wait(() => read("!!document.querySelector('.file-entries .file-row')"), 75);
        await sleep(300);
      });
      // Dialogs: new session and resume history.
      await step('dialog-resume', async () => { await go('&cov=history-ok'); await click('.toolbar-create'); await sleep(500); });
      await step('dialog-new-session', async () => { await read(`[...document.querySelectorAll('button[aria-pressed]')].find(b=>/^(New session|新建会话)$/.test(b.textContent.trim()))?.click()`); await sleep(400); });
      // The compact layout uses header tabs. Follow the same path through the
      // visible controls on both surfaces and include the project inspector.
      await go('&overview&room&project' + (layoutName === 'desktop' ? '' : '&studio&pairedOverview'));
      await step('overview-all', async () => {
        if (!await read("!!document.querySelector('.pc-shell')")) await click('.overview-button');
        await click('[data-view=all]');
      });
      await step('overview-library', async () => { await click('.mm-toolbar button'); });
      await step('overview-project', async () => { await click('.pc-open'); });
      await step('overview-inspector', async () => { await click('.pc-node[data-kind=agent] .pc-caption'); });
      await step('overview-rooms', async () => {
        await click('.pc-back');
        await click('[data-view=rooms]');
      });
      // Room panel for the first Tied group.
      await step('room', async () => {
        await go('&overview&room');
        await click('.session-row[data-session-key]'); await sleep(300);
        await click('.room-header-button, .room-pill, .room-button'); await sleep(900);
      });
      // Tied settings, each tab.
      await go('&overview&approval');
      const tied = await read(`!!${visible('[aria-label="Tied 设置"], [aria-label="Tied settings"]')}`).catch(() => false);
      if (tied) for (let i = 0; i < 5; i++) await step('tied-settings-' + i, async () => {
        if (!await read("!!document.querySelector('.tied-settings-nav')")) await click('[aria-label="Tied 设置"], [aria-label="Tied settings"]');
        await read(`document.querySelectorAll('.tied-settings-nav button')[${i}]?.click()`); await sleep(300);
      });
      console.log(`${layoutName} ${lang}-${theme}: ${scans.filter((s) => s.layout === layoutName && s.lang === lang && s.theme === theme).length} scans`);
    }
  }
} finally {
  await writeFile(join(out, 'findings.json'), JSON.stringify({ scans, failures }, null, 1));
  ws?.close(); chrome.kill(); server.close();
  await rm(root, { recursive: true, force: true });
  const all = scans.flatMap((s) => s.found.map((f) => ({ ...f, at: `${s.layout}/${s.lang}-${s.theme}/${s.page}`, shot: s.shot })));
  const hits = all.filter((h) => !h.allowed), allowed = all.filter((h) => h.allowed);
  for (const h of hits) console.log(`${h.kind.toUpperCase().padEnd(6)} ${h.at}  ${h.selector}  +${h.over}px (free ${h.free}px${h.viewportFree ? `, viewport ${h.viewportFree}px` : ''})${h.hints.length ? '  · ' + h.hints.join('; ') : ''}${h.shot ? '  → ' + join(out, h.shot) : ''}`);
  for (const f of failures) console.log(`FAILED ${f.layout}/${f.lang}-${f.theme}/${f.page}  ${f.error}`);
  for (const a of allow.filter((a) => !a.used)) console.log(`note: allow-list entry "${a.selector}" matched nothing; remove it if it is stale`);
  console.log(`${scans.length} scans in ${Math.round((Date.now() - started) / 1000)}s: ${hits.filter((h) => h.kind === 'small').length} small overflows, ${hits.filter((h) => h.kind === 'capped').length} capped with free space, ${allowed.length} allowed, ${failures.length} steps failed. Details: ${join(out, 'findings.json')}`);
  if (checkMode && (hits.length || failures.length || !scans.length)) { console.log('check:overflow FAILED'); process.exitCode = 1; }
  else if (checkMode) console.log('check:overflow passed');
}
