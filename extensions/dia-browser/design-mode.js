// Dia design mode: point at elements on the page, write one request per element, and send them to a Happiest session.
// Injected by background.js only when the user turns design mode on (popup or shortcut). Requires design-capture.js
// and design-targets.js (the target list, grouped and searched like the Happiest sidebar).
(() => {
  if (globalThis.happiestDesignMode) { globalThis.happiestDesignMode.toggle(); return; }
  const capture = globalThis.happiestDesignCapture;
  const targetSections = globalThis.happiestDesignTargets.sections;
  const chinese = navigator.language.toLowerCase().startsWith('zh');
  const t = (zh, en) => chinese ? zh : en;
  const send = (message) => chrome.runtime.sendMessage(message);

  const host = document.createElement('happiest-design');
  host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    :host { color-scheme: light dark; }
    * { box-sizing: border-box; font: 13px/1.4 system-ui, sans-serif; }
    .outline, .mark { position: fixed; pointer-events: none; border: 1px dashed light-dark(#5941aa, #c7b6ff);
      background: light-dark(#5941aa40, #c7b6ff40); border-radius: 7px; display: none; }
    .mark[data-active] { border-width: 2px; }
    .pin, .number { background: light-dark(#5941aa, #c7b6ff); color: light-dark(#fff, #20173a); border: 0; border-radius: 5px; text-align: center; font-weight: 650; }
    .pin { position: fixed; z-index: 1; display: none; pointer-events: auto; min-width: 22px; height: 22px; padding: 0 4px; box-shadow: 0 2px 7px #0004; }
    .number { display: inline-grid; place-items: center; min-width: 16px; height: 16px; padding: 0 2px; font-size: 10px; }
    .tray, .editor { position: fixed; display: flex; flex-direction: column; pointer-events: auto; z-index: 2;
      border: 1px solid light-dark(#e1dee9, #36344a); border-radius: 9px; background: light-dark(#fff, #22212c);
      color: light-dark(#1d1b26, #ece9f6); box-shadow: 0 8px 24px #0003; }
    .tray { top: 12px; left: 50%; translate: -50% 0; width: min(450px, calc(100vw - 24px)); max-height: min(48vh, 320px); overflow: auto; }
    .editor { width: min(220px, calc(100vw - 12px)); height: 113px; padding: 6px; gap: 5px; z-index: 3; }
    .editor[hidden] { display: none; }
    .editor header { padding: 0; border: 0; gap: 5px; }
    .editor code { flex: 1; min-width: 0; }
    .editor header button { padding: 0 5px; }
    header, footer { display: flex; align-items: center; gap: 6px; padding: 8px 10px; }
    header { border-bottom: 1px solid light-dark(#e1dee9, #36344a); }
    header strong { flex: 1; font-weight: 650; }
    footer { border-top: 1px solid light-dark(#e1dee9, #36344a); flex-wrap: wrap; }
    button, select, textarea { color: inherit; font: inherit; }
    button { padding: 4px 9px; border: 1px solid light-dark(#e1dee9, #36344a); border-radius: 7px; background: light-dark(#f8f7fb, #18171f); cursor: pointer; }
    button[aria-pressed=true], .primary { border-color: transparent; background: light-dark(#ece7ff, #322a4f); color: light-dark(#5b3fc4, #c4b2ff); font-weight: 650; }
    button:disabled { opacity: .5; cursor: default; }
    ol { list-style: none; margin: 0; padding: 3px 8px 7px; display: flex; gap: 5px; overflow-x: auto; flex: 0 0 auto; }
    li { min-width: 0; flex: 0 0 auto; max-width: 66%; }
    li button { display: flex; align-items: center; gap: 6px; max-width: 100%; padding: 3px 6px; text-align: left; font-size: 11px; }
    li button[aria-current=true] { background: light-dark(#ece7ff, #322a4f); }
    li button > span:last-child { max-width: 19ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    img { width: 28px; height: 20px; object-fit: contain; border-radius: 3px; background: light-dark(#f0eff6, #18171f); }
    code { display: block; color: light-dark(#5d5970, #a9a4bd); font: 11px/1.3 ui-monospace, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    textarea { flex: 1; width: 100%; min-height: 0; resize: none; padding: 5px; border: 1px solid light-dark(#e1dee9, #36344a); border-radius: 5px; background: transparent; }
    .targets { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
    .target { display: flex; gap: 6px; align-items: baseline; min-width: 0; text-align: start; }
    .target span, .option span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .context { color: light-dark(#5d5970, #a9a4bd); font-size: 11px; min-width: 0; }
    .menu { border: 1px solid light-dark(#e1dee9, #36344a); border-radius: 8px; overflow: hidden; }
    .menu[hidden] { display: none; }
    .search { width: 100%; padding: 5px 8px; border: 0; border-bottom: 1px solid light-dark(#e1dee9, #36344a); background: transparent; color: inherit; outline: none; }
    .options { max-height: 200px; overflow: auto; padding: 3px; }
    .heading { padding: 5px 6px 1px; font-size: 11px; font-weight: 650; }
    .heading.group, .heading.tie { color: light-dark(#5d5970, #a9a4bd); font-weight: 600; }
    .heading.tie { padding-left: 14px; }
    .option { display: flex; gap: 6px; align-items: baseline; padding: 4px 6px; border-radius: 5px; cursor: default; }
    .option.tied { padding-left: 18px; }
    .option[data-active] { background: light-dark(#f0eff6, #2d2b3a); }
    .option[aria-selected=true] { color: light-dark(#5b3fc4, #c4b2ff); font-weight: 650; }
    .empty, .status { margin: 0; padding: 8px 10px; color: light-dark(#5d5970, #a9a4bd); font-size: 12px; }
    .status:empty { display: none; }
  </style>
  <div class="outline"></div><div class="marks"></div>
  <section class="editor" hidden><header><span class="number"></span><code></code>
    <button type="button" class="note-delete">×</button><button type="button" class="note-close">−</button></header>
    <textarea maxlength="600"></textarea>
  </section>
  <section class="tray" role="dialog">
    <header><strong></strong><button type="button" class="pick" aria-pressed="true"></button><button type="button" class="close"></button></header>
    <ol></ol><p class="empty"></p>
    <footer><div class="targets"><button type="button" class="target" aria-expanded="false"></button>
      <div class="menu" hidden><input class="search" role="combobox" aria-expanded="true" aria-autocomplete="list"><div class="options" role="listbox"></div></div></div>
      <button type="button" class="primary send"></button></footer>
    <p class="status" role="status" aria-live="polite"></p>
  </section>`;
  const $ = (selector) => root.querySelector(selector);
  const outline = $('.outline'), editor = $('.editor'), note = $('.editor textarea'), marks = $('.marks'), list = $('ol'), empty = $('.empty'), status = $('.status');
  const pickButton = $('.pick'), sendButton = $('.send'), targetButton = $('.target'), menu = $('.menu'), search = $('.search'), options = $('.options');
  $('header strong').textContent = t('设计模式', 'Design mode');
  $('.tray').setAttribute('aria-label', t('设计模式', 'Design mode'));
  $('.close').textContent = t('关闭', 'Close');
  sendButton.textContent = t('发送批注', 'Send notes');
  note.placeholder = t('这里要怎么改？', 'What should change here?');
  note.setAttribute('aria-label', t('批注', 'Annotation'));
  $('.note-delete').setAttribute('aria-label', t('删除批注', 'Delete annotation'));
  $('.note-close').setAttribute('aria-label', t('收起便签', 'Collapse note'));
  search.placeholder = t('搜索会话、角色、空间或分组', 'Search sessions, roles, spaces or groups');
  search.setAttribute('aria-label', t('搜索目标会话', 'Search target sessions'));
  options.setAttribute('aria-label', t('会话', 'Sessions'));

  let items = [];
  let picking = true;
  let editing = null;
  let selected = null;
  let pendingShots = 0;
  let frame = 0;
  const markerViews = new Map();
  const elements = new WeakMap();
  let busy = false;
  let targets = [];
  let chosen = '';
  let active = 0;

  const save = () => { globalThis.happiestDesignPending = items.length; return send({ type: 'design-save', url: location.href, items }).catch(() => {}); };
  function updateSend() {
    sendButton.disabled = busy || pendingShots > 0 || !items.length || !chosen || items.some((item) => !item.note.trim());
  }
  function render() {
    pickButton.disabled = note.disabled = $('.note-delete').disabled = $('.close').disabled = busy;
    pickButton.textContent = picking ? t('选择中', 'Picking') : t('选择元素', 'Pick element');
    pickButton.setAttribute('aria-pressed', String(picking));
    $('header strong').textContent = t('批注', 'Annotations') + (items.length ? ' ' + items.length : '');
    empty.textContent = items.length ? '' : t('点击网页元素添加批注。', 'Click an element to add a note.');
    empty.hidden = items.length > 0;
    updateSend();
    renderTarget();
    renderOverview();
    positionAnnotations();
  }

  function renderOverview() {
    list.replaceChildren(...items.map((item, index) => {
      const row = document.createElement('li');
      const button = element('button', '');
      button.type = 'button';
      if (item === selected) button.setAttribute('aria-current', 'true');
      button.title = item.note || item.selector;
      button.setAttribute('aria-label', t('跳转到批注 ', 'Jump to annotation ') + (index + 1));
      button.append(element('span', 'number', String(index + 1)));
      if (item.shot) button.append(Object.assign(document.createElement('img'), { src: item.shot, alt: '' }));
      button.append(element('span', '', item.note.trim() || item.selector));
      button.addEventListener('click', () => openNote(item, true));
      row.append(button);
      return row;
    }));
  }

  function locate(item) {
    const original = elements.get(item);
    if (original?.isConnected) return original;
    try {
      const results = document.querySelectorAll(item.selector);
      return results.length === 1 ? results[0] : null;
    } catch { return null; }
  }

  function place(box, rect) {
    Object.assign(box.style, { display: 'block', left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px' });
  }

  function positionAnnotations() {
    for (const [item, { box, pin }] of markerViews) {
      if (items.includes(item)) continue;
      box.remove();
      pin.remove();
      markerViews.delete(item);
    }
    const vp = visualViewport;
    const left = vp?.offsetLeft ?? 0, top = vp?.offsetTop ?? 0;
    const width = vp?.width ?? innerWidth, height = vp?.height ?? innerHeight;
    const viewport = { width, height, offsetLeft: left, offsetTop: top, scale: vp?.scale ?? 1 };
    let editingRect = null;
    let foundEditorTarget = false;
    items.forEach((item, index) => {
      if (!markerViews.has(item)) {
        const box = element('div', 'mark');
        const pin = element('button', 'pin');
        pin.type = 'button';
        pin.addEventListener('click', (event) => { if (event.isTrusted) openNote(item); });
        marks.append(box, pin);
        markerViews.set(item, { box, pin });
      }
      const { box, pin } = markerViews.get(item);
      box.toggleAttribute('data-active', item === selected);
      pin.textContent = String(index + 1);
      pin.setAttribute('aria-label', t('打开批注 ', 'Open annotation ') + (index + 1));
      box.style.display = pin.style.display = 'none';
      const rect = locate(item)?.getBoundingClientRect();
      if (item === editing) foundEditorTarget = Boolean(rect);
      if (!rect || !capture.viewRect(rect, viewport)) return;
      place(box, rect);
      if (item === editing) editingRect = rect;
      else Object.assign(pin.style, { display: 'block', left: Math.max(left + 2, Math.min(left + width - 26, rect.right + 4)) + 'px',
        top: Math.max(top + 2, Math.min(top + height - 26, rect.top)) + 'px' });
    });
    editor.hidden = !editing || (foundEditorTarget && !editingRect);
    if (editor.hidden) return;
    const noteWidth = Math.min(width - 12, 220);
    const x = editingRect?.left ?? left;
    const right = editingRect?.right ?? left;
    const noteLeft = left + width - right >= noteWidth + 8 ? right + 8 : x - left >= noteWidth + 8 ? x - noteWidth - 8 : left + width - noteWidth - 6;
    editor.style.width = noteWidth + 'px';
    editor.style.left = Math.max(left + 4, noteLeft) + 'px';
    editor.style.top = Math.max(top + 4, Math.min(editingRect?.top ?? $('.tray').getBoundingClientRect().bottom + 8, top + height - 117)) + 'px';
  }

  function scheduleAnnotations() {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; positionAnnotations(); });
  }

  function openNote(item, jump = false) {
    if (busy) return;
    selected = editing = item;
    if (jump) locate(item)?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    $('.editor .number').textContent = String(items.indexOf(item) + 1);
    const code = $('.editor code');
    code.textContent = code.title = item.selector;
    note.value = item.note;
    render();
    note.focus({ preventScroll: true });
  }
  function closeNote() { editing = null; positionAnnotations(); }
  note.addEventListener('input', () => {
    if (!editing) return;
    editing.note = note.value;
    updateSend();
    renderOverview();
    render.pending ||= setTimeout(() => { render.pending = 0; save(); }, 250);
  });
  note.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !event.isComposing) closeNote(); });
  $('.note-close').addEventListener('click', closeNote);
  $('.note-delete').addEventListener('click', () => {
    items = items.filter((item) => item !== editing);
    selected = editing = null;
    save();
    render();
  });

  const element = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text ?? '' });
  const context = (item) => [item.space, item.group, item.tie ? '' : item.detail].filter(Boolean).join(' › ');
  function renderTarget() {
    const selected = targets.find((item) => item.key === chosen);
    targetButton.replaceChildren(element('span', '', selected ? selected.title : t('选择会话', 'Choose a session')), ...(selected ? [element('span', 'context', context(selected))] : []));
    targetButton.setAttribute('aria-label', t('目标会话', 'Target session') + (selected ? ': ' + selected.title : ''));
    targetButton.disabled = busy;
  }
  function visibleTargets() { return targetSections(targets, search.value).flatMap((space) => space.groups.flatMap((group) => group.items)); }
  function renderOptions() {
    const rows = [];
    let index = -1;
    const flat = visibleTargets();
    active = Math.max(0, Math.min(active, flat.length - 1));
    for (const space of targetSections(targets, search.value)) {
      if (space.space) rows.push(element('div', 'heading', space.space));
      for (const group of space.groups) {
        if (group.group) rows.push(element('div', 'heading group', group.group));
        group.items.forEach((item, position) => {
          if (item.tie && group.items[position - 1]?.tie !== item.tie) rows.push(element('div', 'heading tie', 'Tied · ' + item.tie));
          const current = ++index;
          const row = element('div', 'option' + (item.tie ? ' tied' : ''));
          row.id = 'target-' + current;
          row.setAttribute('role', 'option');
          row.setAttribute('aria-selected', String(item.key === chosen));
          if (current === active) row.dataset.active = '';
          row.append(element('span', '', item.title), element('span', 'context', (item.detail || '') + (item.focused ? ' · ' + t('正在看', 'Viewing') : '')));
          row.addEventListener('pointermove', () => { if (active !== current) { active = current; renderOptions(); } });
          row.addEventListener('click', () => choose(item.key));
          rows.push(row);
        });
      }
    }
    if (!flat.length) rows.push(element('p', 'empty', targets.length ? t('没有匹配的会话。', 'No matching sessions.') : t('还没有可发送的会话。', 'No sessions to send to yet.')));
    options.replaceChildren(...rows);
    if (flat.length) search.setAttribute('aria-activedescendant', 'target-' + active); else search.removeAttribute('aria-activedescendant');
    options.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' });
  }
  function openMenu(open) {
    menu.hidden = !open;
    targetButton.setAttribute('aria-expanded', String(open));
    if (!open) return;
    search.value = '';
    active = Math.max(0, visibleTargets().findIndex((item) => item.key === chosen));
    renderOptions();
    search.focus();
  }
  function choose(key) { chosen = key; openMenu(false); render(); }
  targetButton.addEventListener('click', () => openMenu(menu.hidden));
  search.addEventListener('input', () => { active = 0; renderOptions(); });
  search.addEventListener('keydown', (event) => {
    event.stopPropagation();
    const flat = visibleTargets();
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (flat.length) active = (active + (event.key === 'ArrowDown' ? 1 : flat.length - 1)) % flat.length;
      renderOptions();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (flat[active]) choose(flat[active].key);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      openMenu(false);
      targetButton.focus();
    }
  });

  function inside(element) { return element === host || host.contains(element); }
  function elementAt(event) {
    const element = event.composedPath().find((node) => node instanceof Element);
    return element && !inside(element) && element !== document.documentElement ? element : null;
  }
  function highlight(target) {
    if (!target || items.some((item) => locate(item) === target)) { outline.style.display = 'none'; return; }
    place(outline, target.getBoundingClientRect());
  }

  let shots = Promise.resolve();
  function pick(target) {
    const captured = capture.capture(target);
    const existing = items.find((item) => item.selector === captured.selector);
    if (existing) { openNote(existing); return; }
    if (items.length >= 20) return;
    const item = { ...captured, shot: null, note: '' };
    elements.set(item, target);
    items.push(item);
    selected = item;
    editing = null;
    pendingShots++;
    save();
    shots = shots.then(async () => {
      host.style.visibility = 'hidden';
      try {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const shot = await send({ type: 'design-shot', rect: target.getBoundingClientRect().toJSON(), scale: devicePixelRatio });
        item.shot = typeof shot === 'string' ? shot : null;
      } catch { /* A text note can still be sent on its own. */ }
      finally {
        host.style.visibility = '';
        pendingShots--;
        save();
        if (host.isConnected) render();
      }
    });
  }

  const onMove = (event) => { if (picking) highlight(elementAt(event)); };
  const onClick = (event) => {
    if (!picking || !event.isTrusted || event.button !== 0) return;
    const element = elementAt(event);
    if (!element) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    picking = false;
    highlight(null);
    pick(element);
    render();
  };
  const block = (event) => { if (picking && elementAt(event)) { event.preventDefault(); event.stopImmediatePropagation(); } };
  const onKey = (event) => { if (event.key === 'Escape' && picking && !inside(event.target)) { event.preventDefault(); picking = false; highlight(null); render(); } };
  // One listener per page, shared by later injections: it warns while unsent requests exist.
  const onUnload = (event) => { if (globalThis.happiestDesignPending > 0) { event.preventDefault(); event.returnValue = ''; } };
  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('click', onClick, true);
  for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick', 'dblclick']) document.addEventListener(type, block, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('scroll', scheduleAnnotations, true);
  window.addEventListener('resize', scheduleAnnotations);
  visualViewport?.addEventListener('resize', scheduleAnnotations);
  visualViewport?.addEventListener('scroll', scheduleAnnotations);
  if (!globalThis.happiestDesignUnload) { globalThis.happiestDesignUnload = true; window.addEventListener('beforeunload', onUnload); }

  pickButton.addEventListener('click', () => { picking = !picking; highlight(null); render(); });
  $('.close').addEventListener('click', () => stop());
  sendButton.addEventListener('click', async () => {
    if (busy || !items.length) return;
    busy = true;
    picking = false;
    render();
    status.textContent = t('正在发送…', 'Sending…');
    try {
      const page = { url: location.href, title: document.title.slice(0, 200) };
      const reply = await send({ type: 'design-send', target: chosen, page, items });
      if (!reply?.ok) throw new Error(reply?.error || t('发送失败。', 'Could not send.'));
      items = [];
      selected = null;
      save();
      globalThis.happiestDesignPending = 0;
      status.textContent = t('已填入目标会话，在终端按回车提交。', 'Notes filled into the target terminal. Press Enter there to submit.');
    } catch (error) {
      status.textContent = error.message || String(error);
    } finally {
      busy = false;
      render();
    }
  });

  async function loadTargets() {
    const reply = await send({ type: 'design-targets' }).catch(() => null);
    targets = Array.isArray(reply?.targets) ? reply.targets.filter((item) => typeof item?.key === 'string' && typeof item.title === 'string') : [];
    if (!targets.some((item) => item.key === chosen)) chosen = (targets.find((item) => item.focused) ?? targets[0])?.key ?? '';
    if (!targets.length) status.textContent = t('Happiest 尚未提供会话列表。请打开 Happiest 并连接插件。', 'Happiest has not shared its sessions yet. Open Happiest with the plugin connected.');
    render();
  }

  function stop() {
    if (busy) return;
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('click', onClick, true);
    for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick', 'dblclick']) document.removeEventListener(type, block, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', scheduleAnnotations, true);
    window.removeEventListener('resize', scheduleAnnotations);
    visualViewport?.removeEventListener('resize', scheduleAnnotations);
    visualViewport?.removeEventListener('scroll', scheduleAnnotations);
    cancelAnimationFrame(frame);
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
