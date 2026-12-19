// Renders the real WebPreview in headless Chrome with a stubbed native side and drives design mode:
// picked elements with screenshots, one request each, the sidebar-shaped target search, sending, the close warning
// and restoring an unsent list. Screenshots in Chinese and English, light and dark, go to HAPPIEST_TEST_ARTIFACTS.
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';

const root = await mkdtemp(join(tmpdir(), 'happiest-preview-design-'));
const artifacts = resolve(process.env.HAPPIEST_TEST_ARTIFACTS || root);
await mkdir(artifacts, { recursive: true });
await build({ bundle: true, outfile: root + '/app.js', format: 'iife', jsx: 'automatic', logLevel: 'silent',
  loader: { '.woff2': 'empty', '.woff': 'empty', '.ttf': 'empty', '.svg': 'dataurl', '.png': 'dataurl' },
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.VITE_HAPPIEST_MOBILE_LAYOUT': '"phone"' },
  stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
    import './src/style.css';
    import { createRoot } from 'react-dom/client';
    import { setUiLanguage } from './src/ui-language';
    import { PortLinkPrompt, loopbackLink } from './src/port-links';
    import { WebPreview } from './src/web-preview';
    import { AnnotationEditor } from './src/preview-annotation-notes';
    const floating = document.createElement('div');
    document.body.append(floating);
    const noteRoot = createRoot(floating);
    window.placeNote = (bounds) => {
      if (!bounds) { noteRoot.render(null); return; }
      Object.assign(floating.style, { position: "fixed", zIndex: 2000, left: bounds.x+'px', top: bounds.y+'px', width: bounds.width+'px', height: bounds.height+'px' });
      noteRoot.render(<AnnotationEditor />);
    };
    const query = new URLSearchParams(location.search);
    setUiLanguage(query.get('language') === 'zh' ? 'zh' : 'en');
    document.documentElement.dataset.theme = query.get('theme') || 'dark';
    const host = document.getElementById('root');
    const root = createRoot(host);
    window.mount = (key, standalone = false, width = 520, url = "http://localhost:5173/") => root.render(<aside className="detail-docked web-preview-docked" style={{ width, height: 760 }}>
      <WebPreview url={url} storageKey={key} standalone={standalone} close={() => window.closeCount = (window.closeCount || 0) + 1} /></aside>);
    window.mountLink = () => root.render(<PortLinkPrompt machineId="remote" machineName="Fixture" link={loopbackLink("http://localhost:3000/mistake")}
      onBusy={()=>{}} close={()=>{}} onOpen={async (url, destination, source)=>{native.opened={url, destination, source}}} onOpened={url=>native.remembered=url}/>);
    window.unmount = () => root.render(null);
    window.mount('tab-1');` } });
const fixture = `
  window.isTauri = true;
  const shot = (() => { const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d');
    g.fillStyle = '#4f7cff'; g.fillRect(0, 0, 128, 64); g.fillStyle = '#fff'; g.font = 'bold 20px sans-serif'; g.fillText('Sign in', 24, 40); return c.toDataURL('image/png'); });
  const picked = [
    { id: 1, selector: 'main > form > button.primary', html: '<button class="primary">Sign in</button>', tag: 'button', truncated: false, styles: { color: 'rgb(255, 255, 255)' }, rect: { x: 40, y: 220, width: 128, height: 64 } },
    { id: 2, selector: '#hero > h1', html: '<h1>Welcome back</h1>', tag: 'h1', truncated: false, styles: { 'font-size': '32px' }, rect: { x: 40, y: 80, width: 420, height: 48 } } ];
  let callback = 0; const handlers = new Map(), events = new Map();
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener(event, id) { events.delete(event); handlers.delete(id); } };
  window.native = { calls: [], queue: [], sent: [], picking:false, pick(item) {
    if (!this.picking) return;
    this.picking = false;
    this.queue.push(item);
  }, emit(event, payload) { const id = events.get(event); if (id) handlers.get(id)?.({ event, id, payload }); } };
  window.__TAURI_INTERNALS__ = { metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback(fn) { handlers.set(++callback, fn); return callback; }, unregisterCallback(id) { handlers.delete(id); },
    async invoke(cmd, args = {}) {
      native.calls.push({ cmd, args });
      if (cmd === 'plugin:event|listen') { events.set(args.event, args.handler); return args.handler; }
      if (cmd === 'plugin:event|unlisten') return;
      if (cmd === 'list_port_forwards') return [{id:'old',active:true,remoteHost:'localhost',remotePort:3000,localPort:4000}];
      if (cmd === 'start_port_forward') return {...args, id:'new', active:true, localPort:4321};
      if (cmd === 'terminal_clipboard_write') {
        if (native.clipboardFailure) throw 'Clipboard unavailable';
        native.clipboard = args.text;
        return null;
      }
      if (cmd === 'web_preview_layout' || cmd === 'web_preview_action') return null;
      if (cmd === 'web_preview_design') {
        if (args.action === 'targets') return [
          { key: 'k-front', title: 'Frontend polish', detail: 'This Mac', space: 'Work', group: 'Pinned', focused: true },
          { key: 'k-plan', title: 'Planner', detail: 'gpu-box', space: 'Work', group: 'Paper', tie: 'Planner · Reviewer' },
          { key: 'k-review', title: 'Reviewer', detail: 'gpu-box', space: 'Work', group: 'Paper', tie: 'Planner · Reviewer' },
          { key: 'k-notes', title: 'Notes', detail: 'This Mac', space: 'Personal', group: '' } ];
        if (args.action === 'start') native.picking = true;
        if (args.action === 'stop' || args.action === 'clear') native.picking = false;
        if (args.action === 'read') {
          if (native.holdRead) return new Promise((resolve) => { native.releaseRead = resolve; });
          return { items: native.queue.splice(0), picking: native.picking };
        }
        if (args.action === 'annotations') native.markers = args.annotations.marks.map(({key,selector}) => ({
          key, found: true, x: 20, y: selector.includes('button') ? 218 : 70, width: 100,
        }));
        if (args.action === 'annotations' || args.action === 'anchors') {
          const clicked = native.pin ?? null; native.pin = null;
          return native.markers ? { anchors: native.markers, clicked } : null;
        }
        if (args.action === 'note_layout') {
          native.noteLayout = args;
          native.note = args.noteInput;
          window.placeNote(args.noteBounds);
          if (native.note) native.emit('preview-note-state', native.note);
          return null;
        }
        if (args.action === 'note_state') return native.note;
        if (args.action.startsWith('note_')) {
          native.emit('preview-note-change', { id:native.noteLayout.id, key:args.noteKey, action:args.action, note:args.noteText });
          return null;
        }
        if (args.action === 'shot') {
          if (native.holdShot) await new Promise((resolve) => { native.releaseShot = resolve; });
          return shot();
        }
        if (args.action === 'send' || args.action === 'copy') {
          if (args.batch.preparedId) {
            if (args.batch.preparedId !== 'fixture-id' || args.batch.items) throw 'Unexpected upload';
          } else native.saved = args.batch;
          if (args.action === 'send') native.sent.push(native.saved);
          return { preparedId: 'fixture-id', filled: args.action === 'send' && !native.fillFailure, omittedShots: 0,
            instruction: 'Apply the request in /fixture/.local/share/happiest/design/saved/request.md' };
        }
        return null;
      }
      throw 'unexpected ' + cmd;
    } };`;
await writeFile(root + '/fixture.js', fixture);
await writeFile(root + '/index.html', '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="app.css"><body style="margin:0"><div id="root"></div><script src="fixture.js"></script><script src="app.js"></script>');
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
  const shoot = async (name) => writeFile(join(artifacts, name + '.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 520, height: 760, scale: 1 } })).data, 'base64'));
  await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 540, height: 780, deviceScaleFactor: 1, mobile: false });
  await cdp('Network.enable');
  for (const [language, theme] of [['en', 'dark'], ['en', 'light'], ['zh', 'dark'], ['zh', 'light']]) {
    await cdp('Page.navigate', { url: 'file://' + root + '/index.html?' + new URLSearchParams({ language, theme }) });
    await wait("!!document.querySelector('.preview-design-toggle:not(:disabled)')", 'preview ready');
    await read('localStorage.clear()');
    if (language === 'en' && theme === 'dark') {
      const editAddress = async (value,key) => {
        await read("document.querySelector('input.web-preview-address').focus()");
        await cdp('Input.insertText',{text:value});
        await cdp('Input.dispatchKeyEvent',{type:'keyDown',key,code:key,windowsVirtualKeyCode:key==='Enter'?13:27});
      };
      await editAddress('https://example.test/typo','Escape');
      assert.equal(await read("document.querySelector('input.web-preview-address').value"), 'http://localhost:5173/');
      await editAddress('https://example.test/fixed?q=1#part','Enter');
      await wait("native.calls.some(c=>c.cmd==='web_preview_action'&&c.args.action==='navigate'&&c.args.url==='https://example.test/fixed?q=1#part')", 'corrected preview URL');
      await read('native.holdRead = true');
      await click('.preview-design-toggle');
      await wait('!!native.releaseRead', 'waiting on a page read');
      await click('.preview-design-toggle');
      await wait("native.calls.some(c => c.args.action === 'stop')", 'picker stopped');
      await read('native.holdRead = false; native.releaseRead(null)');
      await sleep(350);
      assert.equal(await read("native.calls.filter(c => c.args.action === 'start').length"), 1, 'stale read cannot rearm a stopped picker');
    }
    await click('.preview-design-toggle');
    await wait("native.picking", 'picking starts when design mode opens');
    await read('native.holdShot = true; native.pick(picked[0])');
    await wait('!!native.releaseShot', 'first screenshot is pending');
    await wait("document.querySelector('.preview-annotation-pick').getAttribute('aria-pressed') === 'false'", 'picker stops while screenshot is pending');
    await read('native.pick(picked[1])');
    assert.equal(await read("document.querySelectorAll('.preview-design li').length"), 1, 'an unarmed click adds no annotation');
    await click('.preview-annotation-pick');
    await wait('native.picking', 'pick again explicitly');

    await read('native.pick(picked[1])');
    await wait("document.querySelectorAll('.preview-design li').length === 2", 'second pick appears before the first screenshot finishes');
    await read('native.holdShot = false; native.releaseShot()');
    await wait("document.querySelectorAll('.preview-design li').length === 2 && document.querySelectorAll('.preview-design li img').length === 2", 'two items with screenshots');
    assert.deepEqual(await read("native.calls.filter((c) => c.args.action === 'shot').map((c) => c.args.item)"), [1, 2], 'each pick is captured by id');
    const notes = language === 'zh' ? ['按钮改成圆角并加深颜色', '标题字号再大一点'] : ['Round the button and darken it', 'Make the heading larger'];
    for (const [index, note] of notes.entries()) {
      if (index === 0) {
        await wait("native.markers?.length === 2", 'both pins available');
        await read("native.pin = native.markers[0].key");
      } else {
        await read(`document.querySelectorAll('.preview-design li button')[${index}].click()`);
        await wait(`native.calls.some(c => c.args.action === 'annotations' && c.args.annotations.jump &&
          c.args.annotations.marks[${index}].key === c.args.annotations.jump)`, 'jump reaches the native preview');
      }
      await wait(`document.activeElement?.matches('.preview-annotation-editor textarea') && native.note?.number === ${index+1}`, 'opens the floating note editor');
      await cdp('Input.insertText', { text: note });
    }
    await wait("document.querySelector('.preview-design-target, .design-target-button')?.textContent.includes('Frontend polish')", 'defaults to the session being viewed');
    assert.equal(await read("document.querySelectorAll('.preview-annotation-editor').length"), 1);
    await shoot(`preview-floating-editor-${language}-${theme}`);
    assert.ok(await read("document.querySelector('.preview-annotation-editor').getBoundingClientRect().right <= document.querySelector('.web-preview-surface').getBoundingClientRect().right"), 'floating editor fits inside the page');
    assert.equal(await read("native.calls.some(c => c.args.action === 'annotations' && JSON.stringify(c.args.annotations).includes(" + JSON.stringify(notes[0]) + "))"), false, 'notes never enter the webpage');
    await click('.preview-annotation-pick');
    await wait('native.picking', 'picker rearmed for existing note');
    await read("native.pick({...picked[0], id: 3})");
    await wait(`document.querySelector('.preview-annotation-editor textarea').value === ${JSON.stringify(notes[0])}`, 'clicking the same element reopens its note');
    assert.equal(await read("document.querySelectorAll('.preview-design li').length"), 2, 'reselecting does not duplicate a note');
    await shoot(`preview-design-${language}-${theme}`);
    await click('.design-target-button');
    await wait("document.activeElement?.matches('.design-target-search input')", 'search focused');
    await cdp('Input.insertText', { text: 'paper rev' });
    await wait("document.querySelectorAll('.design-target-option').length === 1", 'search by group and role');
    await shoot(`preview-design-targets-${language}-${theme}`);
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await wait("document.querySelector('.design-target-button').textContent.includes('Reviewer')", 'Tied member shown by role');
    // Closing with unsent requests warns first, then discards.
    await click('.web-preview-controls button[aria-label="' + (language === 'zh' ? '关闭网页预览' : 'Close web preview') + '"]');
    await wait("!!document.querySelector('.preview-design-warning')", 'close warning');
    assert.equal(await read('window.closeCount ?? 0'), 0, 'the first close only warns');
    // Unsent lists survive remounting (switching sessions) for the same preview tab.
    await read('unmount()'); await sleep(50); await read("mount('tab-1')");
    await wait("!!document.querySelector('.preview-design-toggle[data-count=\"2\"]')", 'restored count badge');
    await click('.preview-design-toggle');
    await wait(`document.querySelectorAll('.preview-design li button')[1]?.title === ${JSON.stringify(notes[1])}`, 'restored notes');
    await click('.design-target-button');
    await wait("document.activeElement?.matches('.design-target-search input')", 'search focused again');
    await cdp('Input.insertText', { text: 'reviewer' });
    await wait("document.querySelectorAll('.design-target-option').length === 1", 'one reviewer');
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    if (language === 'en' && theme === 'dark') {
      await read('native.fillFailure = true');
      await click('.preview-design footer .primary');
      await wait("document.querySelector('.preview-design-status')?.textContent.includes('Notes saved')", 'fill failure keeps a saved request');
      assert.equal(await read("document.querySelectorAll('.preview-design li').length"), 2);
      await click('.preview-design-copy');
      await wait("native.clipboard?.endsWith('/saved/request.md')", 'copies the saved pointer');
      assert.equal(await read("native.calls.filter(c => c.args.action === 'copy').length"), 0, 'does not save the same draft twice');
      await read('native.clipboardFailure = true');
      await click('.preview-design-copy');
      await wait("document.querySelector('.preview-design-instruction')?.value === native.clipboard", 'clipboard failure exposes a selectable pointer');
      await read('native.fillFailure = false; native.clipboardFailure = false; native.sent = []');
    } else {
      await click('.preview-design-copy');
      await wait("native.clipboard?.endsWith('/saved/request.md')", 'copy-only prepares the request before trying to fill');
      assert.equal(await read("native.sent.length"), 0);
      assert.equal(await read("document.querySelectorAll('.preview-design li').length"), 2);
    }
    if (!(language === 'en' && theme === 'dark')) await wait("!!document.querySelector('.preview-design-keep')", 'copy choices ready');
    if (language === 'zh' && theme === 'light') {
      await shoot('preview-design-copied');
      await click('.preview-design-clear-copied');
      await wait("!document.querySelector('.preview-design li')", 'clear copied notes on request');
      assert.equal(await read("native.sent.length"), 0);
      assert.deepEqual(errors, []);
      continue;
    }
    if (language === 'en' && theme === 'dark') {
      assert.equal(await read("!!document.querySelector('.preview-design-clear-copied')"), false, 'failed copy keeps drafts');
    } else await click('.preview-design-keep');
    await wait("!!document.querySelector('.preview-design footer .primary:not(:disabled)')", 'copy is finished');
    await click('.preview-design footer .primary');
    await wait("native.sent.length === 1 && !document.querySelector('.preview-design li')", 'sent and cleared');
    assert.equal(await read("native.calls.filter(c=>c.args.action==='send').at(-1).args.batch.preparedId"), 'fixture-id', 'reuse saved screenshots');
    const batch = await read('native.sent[0]');
    assert.equal(batch.target, 'k-review');
    assert.deepEqual(batch.items.map((item) => item.note), notes);
    assert.ok(batch.items.every((item) => item.shot.startsWith('data:image/png;base64,') && !('uid' in item)));
    assert.equal(batch.page.url, 'http://localhost:5173/');
    assert.equal(await read("localStorage.getItem('happiest.previewDesign.tab-1')"), null, 'nothing left to restore after sending');
    await shoot(`preview-design-sent-${language}-${theme}`);
    await click('.web-preview-controls button[aria-label="' + (language === 'zh' ? '关闭网页预览' : 'Close web preview') + '"]');
    assert.equal(await read('window.closeCount ?? 0'), 1, 'closes without a warning once everything is sent');
    if (language === 'en' && theme === 'dark') {
      await read("unmount();");
      await sleep(50);
      await read("mount('standalone', true, 320, 'happiest-html://file/?machine=local&path=%2Ftmp%2Freport.html')");
      await wait("!!document.querySelector('.preview-design-toggle:not(:disabled)')", 'standalone preview ready');
      await wait("document.querySelector('.web-preview-address').textContent === 'report.html' && !!document.querySelector('button[aria-label=\"Download file\"]')", 'standalone HTML keeps the shared toolbar');
      await click('.preview-design-toggle');
      await wait("!!document.querySelector('.preview-design header button[aria-pressed=true]')", 'standalone picker active');
      await read('native.pick(picked[0])');
      await wait("native.markers?.length === 1", 'narrow preview has a pin');
      await read("native.pin = native.markers[0].key");
      await wait("!!document.querySelector('.preview-annotation-editor textarea')", 'note fits a narrow preview');
      assert.ok(await read("document.querySelector('.web-preview-surface').getBoundingClientRect().width > 150"));
      assert.ok(await read("document.querySelector('.preview-design footer .primary').getBoundingClientRect().right <= document.querySelector('.preview-design').getBoundingClientRect().right"));
      await shoot('preview-design-narrow');
      await click('.preview-annotation-pick');
      await wait('native.picking', 'picker rearmed to test Escape');
      await read("native.stops = native.calls.filter(c => c.args.action === 'stop').length; document.querySelector('.preview-design-toggle').focus()");
      await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await wait("!!document.querySelector('.preview-design header button[aria-pressed=false]') && native.calls.filter(c => c.args.action === 'stop').length > native.stops", 'Escape in the app clears standalone selection');
    }
    if (language === 'en' && theme === 'dark') {
      await read('mountLink()');
      await wait("document.querySelector('form')?.textContent.includes('4000')", 'existing forward found');
      const replaceUrl = async text => {
        await read("document.querySelector('.forward-link-address').select()");
        await cdp('Input.insertText',{text});
      };
      await replaceUrl('https://example.test');
      await wait("document.querySelector('form .primary').disabled", 'prevent non-loopback forwarding');
      await replaceUrl('http://localhost:3001/fixed?q=1#part');
      await wait("!document.querySelector('form .primary').disabled && !document.querySelector('form').textContent.includes('4000')", 'match corrected port');
      await click('form .primary');
      await wait("native.remembered==='http://localhost:3001/fixed?q=1#part'", 'save corrected original URL');
      assert.equal(await read('native.opened.url'),'http://localhost:4321/fixed?q=1#part');
      assert.equal(await read('native.opened.source.forward.remotePort'),3001);
    }
    assert.deepEqual(errors, []);
    console.log(`preview design ${language}/${theme}: pick, notes, target search, close warning, restore and send ok`);
  }
  console.log('Screenshots: ' + artifacts);
} finally {
  ws?.close(); chrome.kill(); await sleep(200); await rm(root, { recursive: true, force: true });
}
