// Dia design mode: point at elements on the page, write one request per element, and send them to a Happiest session.
// Injected by background.js only when the user turns design mode on (popup or shortcut). Requires design-capture.js.
(() => {
  if (globalThis.happiestDesignMode) { globalThis.happiestDesignMode.toggle(); return; }
  const capture = globalThis.happiestDesignCapture;
  const chinese = navigator.language.toLowerCase().startsWith('zh');
  const t = (zh, en) => chinese ? zh : en;
  const send = (message) => chrome.runtime.sendMessage(message);

  const host = document.createElement('happiest-design');
  host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    :host { color-scheme: light dark; }
    * { box-sizing: border-box; font: 13px/1.4 system-ui, sans-serif; }
    .outline { position: fixed; pointer-events: none; border: 2px solid #7b5cff; background: #7b5cff1f; border-radius: 3px; display: none; }
    .label { position: fixed; pointer-events: none; padding: 2px 6px; border-radius: 4px; background: #5b3fc4; color: #fff; font: 11px/1.4 ui-monospace, monospace; display: none; max-width: 60vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tray { position: fixed; right: 16px; bottom: 16px; width: min(360px, calc(100vw - 32px)); max-height: min(70vh, 560px); display: flex; flex-direction: column;
      pointer-events: auto; border: 1px solid light-dark(#e1dee9, #36344a); border-radius: 12px; background: light-dark(#fff, #22212c); color: light-dark(#1d1b26, #ece9f6);
      box-shadow: 0 12px 40px #0004; overflow: hidden; }
    header, footer { display: flex; align-items: center; gap: 6px; padding: 8px 10px; }
    header { border-bottom: 1px solid light-dark(#e1dee9, #36344a); }
    header strong { flex: 1; font-weight: 650; }
    footer { border-top: 1px solid light-dark(#e1dee9, #36344a); flex-wrap: wrap; }
    button, select, textarea { color: inherit; font: inherit; }
    button { padding: 4px 9px; border: 1px solid light-dark(#e1dee9, #36344a); border-radius: 7px; background: light-dark(#f8f7fb, #18171f); cursor: pointer; }
    button[aria-pressed=true], .primary { border-color: transparent; background: light-dark(#ece7ff, #322a4f); color: light-dark(#5b3fc4, #c4b2ff); font-weight: 650; }
    button:disabled { opacity: .5; cursor: default; }
    ol { list-style: none; margin: 0; padding: 6px 10px; overflow: auto; display: grid; gap: 8px; }
    li { display: grid; grid-template-columns: 56px 1fr auto; gap: 8px; align-items: start; }
    img, .shot { width: 56px; height: 42px; object-fit: contain; border-radius: 4px; background: light-dark(#f0eff6, #18171f); }
    code { display: block; color: light-dark(#5d5970, #a9a4bd); font: 11px/1.3 ui-monospace, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    textarea { width: 100%; min-height: 36px; resize: vertical; padding: 4px 6px; border: 1px solid light-dark(#e1dee9, #36344a); border-radius: 6px; background: transparent; }
    select { flex: 1; min-width: 0; padding: 4px; border: 1px solid light-dark(#e1dee9, #36344a); border-radius: 7px; background: transparent; }
    .empty, .status { margin: 0; padding: 8px 10px; color: light-dark(#5d5970, #a9a4bd); font-size: 12px; }
    .status:empty { display: none; }
  </style>
  <div class="outline"></div><div class="label"></div>
  <section class="tray" role="dialog">
    <header><strong></strong><button type="button" class="pick" aria-pressed="true"></button><button type="button" class="close"></button></header>
    <ol></ol><p class="empty"></p>
    <footer><select class="target"></select><button type="button" class="primary send"></button></footer>
    <p class="status" role="status" aria-live="polite"></p>
  </section>`;
  const $ = (selector) => root.querySelector(selector);
  const outline = $('.outline'), label = $('.label'), list = $('ol'), empty = $('.empty'), status = $('.status');
  const pickButton = $('.pick'), sendButton = $('.send'), target = $('.target');
  $('header strong').textContent = t('设计模式', 'Design mode');
  $('.tray').setAttribute('aria-label', t('设计模式', 'Design mode'));
  $('.close').textContent = t('关闭', 'Close');
  sendButton.textContent = t('发送到会话', 'Send to session');
  target.setAttribute('aria-label', t('目标会话', 'Target session'));

  let items = [];
  let picking = true;
  let hovered = null;
  let busy = false;

  const save = () => { globalThis.happiestDesignPending = items.length; return send({ type: 'design-save', url: location.href, items }).catch(() => {}); };
  function render() {
    pickButton.textContent = picking ? t('选择中（Esc 停止）', 'Picking (Esc stops)') : t('选择元素', 'Pick element');
    pickButton.setAttribute('aria-pressed', String(picking));
    empty.textContent = items.length ? '' : t('点击页面上的元素，为每个元素写一句要求。', 'Click elements on the page and write one request for each.');
    empty.hidden = items.length > 0;
    sendButton.disabled = busy || !items.length || !target.value;
    list.replaceChildren(...items.map((item, index) => {
      const row = document.createElement('li');
      const shot = item.shot ? Object.assign(document.createElement('img'), { src: item.shot, alt: '' }) : Object.assign(document.createElement('div'), { className: 'shot' });
      const body = document.createElement('div');
      const code = Object.assign(document.createElement('code'), { textContent: item.selector, title: item.selector });
      const note = Object.assign(document.createElement('textarea'), { value: item.note, placeholder: t('要怎么改？', 'What should change?'), rows: 2 });
      note.setAttribute('aria-label', t('要求 ', 'Request ') + (index + 1));
      note.addEventListener('input', () => { item.note = note.value.slice(0, 600); render.pending ||= setTimeout(() => { render.pending = 0; save(); }, 300); });
      note.addEventListener('keydown', (event) => event.stopPropagation());
      body.append(code, note);
      const remove = Object.assign(document.createElement('button'), { type: 'button', textContent: '×', title: t('删除', 'Delete') });
      remove.setAttribute('aria-label', t('删除', 'Delete'));
      remove.addEventListener('click', () => { items = items.filter((other) => other !== item); save(); render(); });
      row.append(shot, body, remove);
      return row;
    }));
  }

  function inside(element) { return element === host || host.contains(element); }
  function elementAt(event) {
    const element = event.composedPath().find((node) => node instanceof Element);
    return element && !inside(element) && element !== document.documentElement ? element : null;
  }
  function highlight(element) {
    hovered = element;
    if (!element) { outline.style.display = label.style.display = 'none'; return; }
    const rect = element.getBoundingClientRect();
    Object.assign(outline.style, { display: 'block', left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px' });
    label.textContent = element.localName + (element.id ? '#' + element.id : '') + ' ' + Math.round(rect.width) + '×' + Math.round(rect.height);
    Object.assign(label.style, { display: 'block', left: Math.max(0, rect.left) + 'px', top: Math.max(0, rect.top - 22) + 'px' });
  }

  async function pick(element) {
    const captured = capture.capture(element);
    highlight(null);
    host.style.visibility = 'hidden';
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    let shot = null;
    try {
      shot = await send({ type: 'design-shot', rect: captured.rect, scale: devicePixelRatio });
    } catch { /* The request text still works without a screenshot. */ }
    host.style.visibility = '';
    items.push({ ...captured, shot: typeof shot === 'string' ? shot : null, note: '' });
    save();
    render();
    list.querySelector('li:last-child textarea')?.focus();
  }

  const onMove = (event) => { if (picking) highlight(elementAt(event)); };
  const onClick = (event) => {
    if (!picking || !event.isTrusted) return;
    const element = elementAt(event);
    if (!element) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    void pick(element);
  };
  const block = (event) => { if (picking && elementAt(event)) { event.preventDefault(); event.stopImmediatePropagation(); } };
  const onKey = (event) => { if (event.key === 'Escape' && picking) { event.preventDefault(); picking = false; highlight(null); render(); } };
  // One listener per page, shared by later injections: it warns while unsent requests exist.
  const onUnload = (event) => { if (globalThis.happiestDesignPending > 0) { event.preventDefault(); event.returnValue = ''; } };
  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('click', onClick, true);
  for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick', 'dblclick']) document.addEventListener(type, block, true);
  document.addEventListener('keydown', onKey, true);
  if (!globalThis.happiestDesignUnload) { globalThis.happiestDesignUnload = true; window.addEventListener('beforeunload', onUnload); }

  pickButton.addEventListener('click', () => { picking = !picking; highlight(null); render(); });
  $('.close').addEventListener('click', () => stop());
  target.addEventListener('change', render);
  sendButton.addEventListener('click', async () => {
    if (busy || !items.length) return;
    busy = true;
    render();
    status.textContent = t('正在发送…', 'Sending…');
    try {
      const page = { url: location.href, title: document.title.slice(0, 200) };
      const reply = await send({ type: 'design-send', target: target.value, page, items });
      if (!reply?.ok) throw new Error(reply?.error || t('发送失败。', 'Could not send.'));
      items = [];
      globalThis.happiestDesignPending = 0;
      status.textContent = t('已交给 Happiest。要求会填入目标会话的终端，按回车后提交。', 'Sent to Happiest. It fills the request into the session terminal; press Enter there to submit.');
    } catch (error) {
      status.textContent = error.message || String(error);
    } finally {
      busy = false;
      render();
    }
  });

  async function loadTargets() {
    const reply = await send({ type: 'design-targets' }).catch(() => null);
    const targets = Array.isArray(reply?.targets) ? reply.targets : [];
    target.replaceChildren(...targets.map((item) => Object.assign(document.createElement('option'), {
      value: item.key, textContent: item.title + (item.detail ? ' · ' + item.detail : ''), selected: Boolean(item.focused) })));
    if (!targets.length) status.textContent = t('Happiest 尚未提供会话列表。请打开 Happiest 并连接插件。', 'Happiest has not shared its sessions yet. Open Happiest with the plugin connected.');
    render();
  }

  function stop() {
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('click', onClick, true);
    for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick', 'dblclick']) document.removeEventListener(type, block, true);
    document.removeEventListener('keydown', onKey, true);
    // Unsent requests stay saved for this tab, and the unload warning stays while any exist.
    host.remove();
    globalThis.happiestDesignMode = null;
  }
  function start() {
    (document.body ?? document.documentElement).append(host);
    globalThis.happiestDesignMode = { toggle: stop };
  }

  start();
  void send({ type: 'design-load', url: location.href }).then((saved) => {
    if (Array.isArray(saved?.items) && saved.items.length) { items = saved.items; picking = false; globalThis.happiestDesignPending = items.length; }
    render();
  }).catch(render);
  void loadTargets();
  render();
})();
