// Review-only (T-24): floating panel surface probe.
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
const out = resolve(process.env.OUT);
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
  const viewport = async (width, height, mobile = false) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  if (process.env.PHONE_DIFF) {
    await viewport(400, 860, true);
    for (const theme of ['dark','light']) {
      await cdp('Page.navigate', { url: base + 'language=en&theme=' + theme });
      await wait(() => read("!!document.querySelector('.session-row')")); await sleep(900);
      const snap = async c => { await read(`document.querySelector('main.app').dataset.spaceColor=${JSON.stringify(c)}`); await sleep(150);
        return read(`[...document.querySelectorAll('main.app, main.app *')].filter(e=>e.getClientRects().length).map(e=>{const r=e.getBoundingClientRect();return [e.tagName.toLowerCase()+'.'+[...e.classList].slice(0,2).join('.'),getComputedStyle(e).backgroundColor,Math.round(r.width)+'x'+Math.round(r.height)]})`); };
      const a = await snap('default'), b = await snap('red');
      const diff = a.map((x,i)=>[x[0],x[2],x[1],b[i]?.[1]]).filter(x=>x[2]!==x[3]);
      console.log(theme, 'tinted-by-space:', JSON.stringify(diff.slice(0,12)));
    }
    process.exitCode = 0;
  } else {
  const colors = ["default","indigo","blue","cyan","teal","green","lime","amber","orange","red","rose","slate"];
  const [W, H] = (process.env.SIZE || '1280x800').split('x').map(Number);
  await viewport(W, H, W < 700);
  const results = [];
  for (const theme of ["dark", "light"]) {
    await cdp('Page.navigate', { url: base + 'language=en&theme=' + theme });
    await wait(() => read("!!document.querySelector('.workspace .xterm-viewport')"));
    await sleep(900);
    for (const color of colors) {
      await read(`document.querySelector('main.app').dataset.spaceColor=${JSON.stringify(color)}`);
      await sleep(120);
      const pts = await read(`(()=>{const r=s=>{const e=[...document.querySelectorAll(s)].find(e=>e.getClientRects().length);return e&&e.getBoundingClientRect()};
        const ws=r('.workspace'),hd=r('.terminal-header'),xv=r('.workspace .xterm-viewport'),sb=ws&&{x:4,y:ws.y+ws.height-60,width:Math.max(1,ws.x-12)};
        return {sidebar:sb&&[sb.x+sb.width/2,sb.y],workspace:ws&&[ws.x+6,ws.y+ws.height-6],header:hd&&[hd.x+hd.width-40,hd.y+hd.height/2],xterm:xv&&[xv.x+xv.width-30,xv.y+xv.height-30]}})()`);
      const shot = (await cdp('Page.captureScreenshot', { format: 'png' })).data;
      const px = await read(`(async()=>{const i=new Image();i.src='data:image/png;base64,${shot}';await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const g=c.getContext('2d');g.drawImage(i,0,0);
        const P=${JSON.stringify(pts)};const o={};for(const[k,v] of Object.entries(P)){if(!v){o[k]=null;continue}const d=g.getImageData(Math.round(v[0]),Math.round(v[1]),1,1).data;o[k]='#'+[d[0],d[1],d[2]].map(n=>n.toString(16).padStart(2,'0')).join('')}return o})()`);
      if (color === 'red' || color === 'teal' || color === 'default') await writeFile(join(out, `${W}x${H}-${theme}-${color}.png`), Buffer.from(shot, 'base64'));
      results.push({ theme, color, ...px });
    }
  }
  await writeFile(join(out, `matrix-${W}x${H}.json`), JSON.stringify(results, null, 1));
  for (const r of results) console.log(r.theme.padEnd(5), r.color.padEnd(7), 'sidebar', r.sidebar, 'workspace', r.workspace, 'header', r.header, 'xterm', r.xterm);
  }
} finally { chrome.kill(); server.close(); await rm(root, { recursive: true, force: true }); }
