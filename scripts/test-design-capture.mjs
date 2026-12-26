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
const targetsScript = await readFile(new URL('../extensions/dia-browser/design-targets.js', import.meta.url), 'utf8');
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
  await writeFile(join(root, 'demo local.html'), page);
  await cdp('Page.navigate', { url: new URL('file://' + join(root, 'demo local.html')).href });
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
  const previewPicker = await readFile(new URL('../src-tauri/src/web-preview-design.js', import.meta.url), 'utf8');
  // A page can consume click in capture before it reaches the document.
  await read("window.blockClick = event => { event.preventDefault(); event.stopImmediatePropagation(); }; window.addEventListener('click', blockClick, true)");
  await read(previewPicker + "\n;happiestPreviewDesign.resume()");
  const point = await read("(() => { const r = document.querySelector('#u').getBoundingClientRect(); return { x: r.left + 5, y: r.top + 5 }; })()");
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
  assert.equal(await read("!!document.querySelector('happiest-preview-design')"), true);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
  }
  const first = await read("happiestPreviewDesign.read()");
  assert.equal(JSON.parse(first).items[0]?.selector, '#u');
  assert.equal(JSON.parse(first).picking, false, 'native picker stops after the first click');
  await read("window.removeEventListener('click', blockClick, true); window.pageClicks = 0; document.querySelector('#u').addEventListener('click', () => pageClicks++)");
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
  }
  assert.equal(await read("pageClicks"), 1, 'the next click is available to the page');
  assert.equal(await read("JSON.parse(happiestPreviewDesign.read()).items.length"), 0, 'the next click adds no annotation');
  await read("happiestPreviewDesign.resume()");
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
  }
  assert.equal(await read("pageClicks"), 1, 'the selection click cannot also activate the page');
  assert.equal(await read("JSON.parse(happiestPreviewDesign.read()).items.length"), 1, 'rearming allows one further selection');


  for (const deltas of [[-100], [-100, 100]]) {
    await read('happiestPreviewDesign.resume()');
    for (const deltaY of deltas) {
      await cdp('Input.dispatchMouseEvent', { type:'mouseWheel', ...point, modifiers: 1, deltaX:0, deltaY });
      await sleep(165);
    }
    for (const type of ['mousePressed','mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, ...point, button:'left', clickCount:1 });
    assert.equal(await read("JSON.parse(happiestPreviewDesign.read()).items[0].tag"), deltas.length === 1 ? 'form' : 'input');
  }
  await read('happiestPreviewDesign.resume()');
  await cdp('Input.dispatchMouseEvent', { type:'mousePressed', ...point, button:'left', clickCount:1 });
  for (const type of ['mouseMoved','mouseReleased'])
    await cdp('Input.dispatchMouseEvent', { type, x:point.x+80, y:point.y+60, button:'left', clickCount:1 });
  const area = await read("JSON.parse(happiestPreviewDesign.read()).items[0]");
  assert.equal(area.tag, '@region');
  const measured = JSON.parse(await read('happiestPreviewDesign.measure(' + area.id + ')'));
  assert.deepEqual([measured.width, measured.height], [80,60]);
  await read("happiestPreviewDesign.finishShot()");
  await read("happiestPreviewDesign.annotations({ marks:[{key:'first',selector:'#u',number:1}],selected:'first',dark:true })");
  await cdp('DOM.enable');
  const annotationTree = (await cdp('DOM.getDocument', { depth: -1, pierce: true })).root;
  const findAnnotationHost = (node) => node.nodeName === 'HAPPIEST-PREVIEW-DESIGN' ? node : (node.children ?? []).map(findAnnotationHost).find(Boolean);
  const { nodeId: annotationBox } = await cdp('DOM.querySelector', {
    nodeId: findAnnotationHost(annotationTree).shadowRoots[0].nodeId, selector: 'div > div',
  });
  const { attributes } = await cdp('DOM.getAttributes', { nodeId: annotationBox });
  assert.match(attributes[attributes.indexOf('style') + 1], /dashed/);
  assert.match(attributes[attributes.indexOf('style') + 1], /border-radius: 7px/);
  assert.match(attributes[attributes.indexOf('style') + 1], /background: var\(--annotation-fill\)/);

  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  assert.equal(await read("!!document.querySelector('happiest-preview-design') && !happiestPreviewDesign.picking"), true, 'Escape preserves existing annotations');
  await read("happiestPreviewDesign.clear()");
  assert.equal(await read("!!document.querySelector('happiest-preview-design')"), false, 'closing design mode removes annotations');
  await read("window.removeEventListener('click', blockClick, true)");
  console.log('web preview picker: trusted pointer selection and Escape cleanup ok');
  // Design mode tray with a stubbed extension runtime: pick two elements, write a request, check what is sent.
  await read(`Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{if(window.deny)throw Error();window.copied=text;}}});
    window.sent = []; window.chrome = { runtime: { sendMessage: async (message) => { sent.push(message);
    if (message.type === 'design-targets') return { targets: [{ key: 'k1', title: 'Frontend', detail: 'Mac', focused: true, space: 'Work', group: 'Pinned' },
      { key: 'k2', title: 'Planner', detail: 'GPU box', space: 'Work', group: 'Paper', tie: 'Planner · Reviewer' },
      { key: 'k3', title: 'Reviewer', detail: 'GPU box', space: 'Work', group: 'Paper', tie: 'Planner · Reviewer' },
      { key: 'k4', title: 'Docs', detail: 'Mac', space: 'Personal', group: '' }] };
    if (message.type === 'design-shot') return document.createElement('canvas').toDataURL();
    if (message.type === 'design-load') return { items: [] };
    if (message.type === 'design-copy') return {ok:true,result:{instruction:'Read saved/request.md',preparedId:'saved'}};
    if (message.type === 'design-send') return { ok: sent.filter(m=>m.type==='design-send').length>1, error: 'CLI busy' };
    return null; } } }`);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1100, height: 700, deviceScaleFactor: 1, mobile: false });
  await read(targetsScript);
  await read("document.body.style.paddingTop = '160px'");
  await read(mode);
  await sleep(150);
  const clickAt = async (selector) => {
    const { x, y } = await read(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.left + 5, y: r.top + 5 }; })()`);
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await sleep(250);
  };
  await read("document.querySelector('form').onsubmit=e=>{e.preventDefault();window.submitted=true;}");
  await clickAt('button[type=submit]');
  assert.equal(await read('!!window.submitted'), false, 'picking a submit button must not submit the local page');
  await clickAt('label');
  assert.equal(await read(`sent.filter((m) => m.type === 'design-save').at(-1)?.items.length`), 1, 'Dia ignores other elements as annotations until rearmed');
  assert.equal(await read(`sent.filter((m) => m.type === 'design-save').at(-1)?.items.every((item) => !item.note)`), true, 'picking adds an empty note');
  assert.equal(await read(`document.querySelector('#u').value`), 'typed-secret', 'clicks in design mode do not reach the page');
  // Focus follows the pick without a second click.
  const shadowBox = async (selector) => {
    const { root: tree } = await cdp('DOM.getDocument', { depth: -1, pierce: true });
    const find = (node) => node.nodeName === 'HAPPIEST-DESIGN' ? node : (node.children ?? []).map(find).find(Boolean);
    const { nodeId } = await cdp('DOM.querySelector', { nodeId: find(tree).shadowRoots[0].nodeId, selector });
    const quad = (await cdp('DOM.getBoxModel', { nodeId })).model.content;
    return { x: (quad[0] + quad[4]) / 2, y: (quad[1] + quad[5]) / 2 };
  };
  const clickShadow = async (selector) => {
    const { x, y } = await shadowBox(selector);
    for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    await sleep(150);
  };
  await clickShadow('.pick');
  await clickAt('label');
  await cdp('Input.insertText', { text: 'Make the label bold' });
  await sleep(400);
  const saved = await read(`sent.filter((message) => message.type === 'design-save').at(-1)`);
  assert.equal(saved.items[1].note, 'Make the label bold');
  if (artifacts) await writeFile(join(artifacts, 'dia-floating-note.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'));

  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await clickShadow('.fold');
  await clickShadow('li:first-child button');
  await cdp('Input.insertText', { text: 'Add more contrast' });
  await sleep(400);
  assert.equal(await read(`sent.filter((message) => message.type === 'design-save').at(-1).items[0].note`), 'Add more contrast');
  await clickShadow('.note-close');
  await clickShadow('.compare');
  await shadowBox('.comparison span:nth-child(2) img');
  await clickShadow('.comparison button');
  await clickShadow('.target');
  await cdp('Input.insertText', { text: 'paper review' });
  await sleep(100);
  if (artifacts) await writeFile(join(artifacts, 'dia-design-targets.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await sleep(100);
  await clickShadow('.copy');
  assert.equal(await read('window.copied'),'Read saved/request.md');
  assert.equal(await read('globalThis.happiestDesignPending'),2);
  await clickShadow('.keep');
  await clickShadow('.send');
  await sleep(200);
  assert.equal(await read("globalThis.happiestDesignPending"), 2, 'delivery failure keeps the notes');
  await clickShadow('.send');
  await sleep(200);
  assert.equal(await read("globalThis.happiestDesignPending"), 0, 'confirmed delivery clears the notes');
  const delivered = await read(`sent.filter((m) => m.type === 'design-send').at(-1)`);
  assert.match(delivered.page.url, /^file:.*demo%20local\.html$/);
  assert.equal(delivered.target, 'k3', 'searching by group and role picks the Tied reviewer');
  assert.equal(delivered.preparedId, 'saved');
  assert.equal(delivered.items, undefined, 'no screenshot reupload');
  assert.equal(await read("sent.find(m=>m.type==='design-copy').items.length"), 2);
  await clickShadow('.fold');
  await clickShadow('.pick');
  await clickAt('label');
  await cdp('Input.insertText',{text:'Fresh note'});
  await clickShadow('.note-close');
  await clickShadow('.fold');
  await clickShadow('.brief textarea');
  await cdp('Input.insertText',{text:'Use consistent spacing'});
  await read('window.deny=true');
  await clickShadow('.copy');
  assert.equal(await read('globalThis.happiestDesignPending'),2);
  assert.equal(await read("sent.filter(m=>m.type==='design-copy').at(-1).items[0].note"),'Use consistent spacing');
  await clickShadow('.retain');
  await clickShadow('.send');
  assert.equal(await read('globalThis.happiestDesignPending'),2, 'optional retention after success');
  await read('window.deny=false');
  await clickShadow('.copy');
  await clickShadow('.clear-copied');
  assert.equal(await read('globalThis.happiestDesignPending'),0);
  assert.equal(await read("sent.filter(m=>m.type==='design-send').length"),3);
  // The floating tray and the note editor can deliver without opening the overview.
  await clickShadow('.fold');
  await clickShadow('.pick');
  await clickAt('label');
  await cdp('Input.insertText',{text:'First quick edit'});
  await clickShadow('.pick');
  await clickAt('button[type=submit]');
  await cdp('Input.insertText',{text:'Second quick edit'});
  await sleep(150);
  await shadowBox('.tray.folded .target');
  if (artifacts) await writeFile(join(artifacts,'dia-quick.png'),Buffer.from((await cdp('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await clickShadow('.note-copy');
  assert.deepEqual(await read("sent.filter(m=>m.type==='design-copy').at(-1).items.map(i=>i.note)"),['First quick edit','Second quick edit']);
  await clickShadow('.tray.folded .keep');
  await clickShadow('.tray.folded .quick-retain');
  await clickShadow('.tray.folded .send');
  assert.equal(await read("sent.filter(m=>m.type==='design-send').length"),4);
  assert.equal(await read("globalThis.happiestDesignPending"),0);
  await clickShadow('.pick');
  await clickAt('label');
  await cdp('Input.insertText',{text:'Quick note send'});
  await clickShadow('.note-send');
  assert.equal(await read("sent.filter(m=>m.type==='design-send').at(-1).items[0].note"),'Quick note send');
  assert.equal(await read("globalThis.happiestDesignPending"),0);
  console.log('design mode: target search by space, group and role ok');
  if (artifacts) {
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 60, y: 30 });
    await sleep(100);
    await writeFile(join(artifacts, 'dia-design-mode.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  }
  console.log('design mode: picks, notes and tray ok');
} finally {
  ws?.close(); chrome.kill(); await sleep(200); await rm(root, { recursive: true, force: true });
}
