// Runs extensions/dia-browser/design-capture.js in headless Chrome on a page with filled form fields.
// Checks that form values never leave the page, password fields are masked, HTML is capped and selectors are unique.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';

const binary = process.env.HAPPIEST_TEST_BROWSER || join(homedir(), 'Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell');
const source = await readFile(new URL('../extensions/dia-browser/design-capture.js', import.meta.url), 'utf8');
const root = await mkdtemp(join(tmpdir(), 'happiest-capture-'));
const mode = await readFile(new URL('../extensions/dia-browser/design-mode.js', import.meta.url), 'utf8');
const artifacts = process.env.HAPPIEST_TEST_ARTIFACTS;
const chrome = spawn(binary, ['--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', '--user-data-dir=' + root, 'about:blank'], { stdio: 'ignore' });
const page = `<!doctype html><body><main id="app"><form class="login">
  <label for="u">User</label><input id="u" name="user" value="alice-secret-default">
  <input type="password" name="pw" placeholder="hint-secret">
  <textarea name="notes">textarea-secret</textarea>
  <select name="pick"><option selected>option-secret</option></select>
  <script>window.leak = 'script-secret'</script><button type="submit" onclick="steal()">Sign in</button>
</form><ul class="list">${'<li><span>item</span></li>'.repeat(3)}</ul><section id="big">${'<p class="row">' + 'x'.repeat(200) + '</p>'.repeat(1)}</section></main></body>`;
let ws;
try {
  let port;
  for (let i = 0; i < 200 && !port; i++) { try { port = (await readFile(root + '/DevToolsActivePort', 'utf8')).split('\n')[0]; } catch { await sleep(50); } }
  const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((item) => item.type === 'page');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => ws.addEventListener('open', resolve, { once: true }));
  let seq = 0; const waiting = new Map();
  ws.addEventListener('message', (event) => { const message = JSON.parse(event.data); waiting.get(message.id)?.(message); waiting.delete(message.id); });
  const cdp = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, (m) => m.error ? reject(Error(m.error.message)) : resolve(m.result)); ws.send(JSON.stringify({ id, method, params })); });
  const read = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, returnByValue: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description); return r.result.value; };
  await cdp('Page.navigate', { url: 'data:text/html;base64,' + Buffer.from(page.replace(/x{200}<\/p>/, 'x'.repeat(200) + '</p>'.repeat(1))).toString('base64') });
  for (let i = 0; i < 100 && !(await read('!!document.querySelector("#big")').catch(() => false)); i++) await sleep(50);
  // The user typed into the fields after the page loaded: live values differ from the HTML attributes.
  await read(`document.querySelector('#u').value='typed-secret'; document.querySelector('[name=pw]').value='password-secret'; document.querySelector('textarea').value='typed-notes-secret'; document.querySelector('#big').innerHTML='<p class="row">'+'y'.repeat(300)+'</p>'.repeat(1)+Array.from({length:120},(_, i)=>'<p class="row">row '+i+' '+'z'.repeat(80)+'</p>').join('')`);
  await read(source);
  const form = await read(`happiestDesignCapture.capture(document.querySelector('form'))`);
  for (const secret of ['alice-secret-default', 'typed-secret', 'password-secret', 'hint-secret', 'textarea-secret', 'typed-notes-secret', 'option-secret', 'script-secret', 'steal()'])
    assert.equal(form.html.includes(secret), false, 'captured HTML leaks ' + secret);
  assert.match(form.html, /<input type="password" name="pw" data-happiest="masked">/);
  assert.match(form.html, /<!-- inside: body > main#app -->/);
  assert.match(form.html, /<button type="submit">Sign in<\/button>/);
  const big = await read(`happiestDesignCapture.capture(document.querySelector('#big'))`);
  assert.equal(big.truncated, true);
  assert.ok(big.html.length <= 8192 + 80, 'HTML is capped near 8 KB, got ' + big.html.length);
  for (const expression of ["document.querySelectorAll('li')[1]", "document.querySelector('#big p:nth-of-type(7)')", "document.querySelector('label')"]) {
    const selector = await read(`happiestDesignCapture.selector(${expression})`);
    assert.equal(await read(`document.querySelectorAll(${JSON.stringify(selector)}).length === 1 && document.querySelector(${JSON.stringify(selector)}) === ${expression}`), true, selector);
  }
  assert.equal(form.styles.display, 'block');
  console.log('design capture: privacy, truncation and selectors ok');
  // Design mode tray with a stubbed extension runtime: pick two elements, write a request, check what is sent.
  await read(`window.sent = []; window.chrome = { runtime: { sendMessage: async (message) => { sent.push(message);
    if (message.type === 'design-targets') return { targets: [{ key: 'k1', title: 'Frontend', detail: 'Mac', focused: true }, { key: 'k2', title: 'Docs' }] };
    if (message.type === 'design-load') return { items: [] };
    if (message.type === 'design-send') return { ok: true };
    return null; } } }`);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1100, height: 700, deviceScaleFactor: 1, mobile: false });
  await read(mode);
  await sleep(150);
  const clickAt = async (selector) => {
    const { x, y } = await read(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.left + 5, y: r.top + 5 }; })()`);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await sleep(250);
  };
  await clickAt('button[type=submit]');
  await clickAt('label');
  await cdp('Input.insertText', { text: 'Make the label bold' });
  await sleep(400);
  const saved = await read(`sent.filter((m) => m.type === 'design-save').at(-1)`);
  assert.equal(saved.items.length, 2);
  assert.equal(saved.items[1].note, 'Make the label bold');
  assert.equal(await read(`document.querySelector('#u').value`), 'typed-secret', 'clicks in design mode do not reach the page');
  if (artifacts) {
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 60, y: 30 });
    await sleep(100);
    await writeFile(join(artifacts, 'dia-design-mode.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  }
  console.log('design mode: picks, notes and tray ok');
} finally {
  ws?.close(); chrome.kill(); await sleep(200); await rm(root, { recursive: true, force: true });
}
