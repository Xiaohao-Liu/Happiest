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
  host.style.cssText = 'all: initial; color-scheme: light dark; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;';
  const root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    :host { color-scheme: light dark; }
    * { box-sizing: border-box; font: 12px/1.4 -apple-system, system-ui, sans-serif; }
    .outline, .mark { position: fixed; pointer-events: none; border: 1px dashed light-dark(#5941aa, #c7b6ff);
      background: light-dark(#5941aa40, #c7b6ff40); border-radius: 7px; display: none; }
    .mark[data-active] { border-width: 2px; }
    .pin, .number { background: light-dark(#5941aa, #c7b6ff); color: light-dark(#fff, #20173a); border: 0; border-radius: 5px; text-align: center; font-weight: 650; }
    .pin { position: fixed; z-index: 1; display: none; pointer-events: auto; min-width: 22px; height: 22px; padding: 0 4px; box-shadow: 0 2px 7px #0004; }
    .number { display: inline-grid; place-items: center; min-width: 16px; height: 16px; padding: 0 2px; font-size: 10px; }
    .tray, .editor { position: fixed; display: flex; flex-direction: column; pointer-events: auto; z-index: 2;
      border: 1px solid light-dark(#e1dee9, #343441); border-radius: 9px; background: light-dark(#fff, #1c1c24);
      color: light-dark(#1d1b26, #efedf6); box-shadow: 0 8px 24px #0003; }
    .tray { top: 12px; left: 50%; translate: -50% 0; width: min(450px, calc(100vw - 24px)); max-height: min(48vh, 320px); overflow: auto; }
    .editor { padding: 6px; gap: 5px; z-index: 3; }
    .editor[hidden] { display: none; }
    .editor header { padding: 0; border: 0; gap: 5px; }
    .editor code { flex: 1; min-width: 0; }
    .editor header button { padding: 0 5px; }
    header, footer { display: flex; align-items: center; gap: 6px; padding: 8px 10px; }
    header { border-bottom: 1px solid light-dark(#e1dee9, #343441); }
    header strong { flex: 1; font-weight: 650; }
    footer { border-top: 1px solid light-dark(#e1dee9, #343441); flex-wrap: wrap; }
    button, select, textarea { color: inherit; font: inherit; }
    button { padding: 4px 9px; border: 1px solid light-dark(#e1dee9, #343441); border-radius: 7px; background: light-dark(#f8f7fb, #18171f); cursor: pointer; }
    button[aria-pressed=true], .primary { border-color: transparent; background: light-dark(#ece7ff, #322a4f); color: light-dark(#5b3fc4, #c4b2ff); font-weight: 650; }
    button:disabled { opacity: .5; cursor: default; }
    ol { list-style: none; margin: 0; padding: 3px 8px 7px; display: flex; gap: 5px; overflow-x: auto; flex: 0 0 auto; }
    li { min-width: 0; flex: 0 0 auto; max-width: 66%; }
    li button { display: flex; align-items: center; gap: 6px; max-width: 100%; padding: 3px 6px; text-align: left; font-size: 11px; }
    li button[aria-current=true] { background: light-dark(#ece7ff, #322a4f); }
    li button > span:last-child { max-width: 19ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    img { width: 28px; height: 20px; object-fit: contain; border-radius: 3px; background: light-dark(#f0eff6, #18171f); }
    code { display: block; color: light-dark(#5d5970, #b0adbf); font: 11px/1.3 ui-monospace, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    textarea { flex: 1; width: 100%; min-height: 0; resize: none; padding: 5px; border: 1px solid light-dark(#e1dee9, #343441); border-radius: 5px; background: transparent; }
    .targets { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
    .target { display: flex; gap: 6px; align-items: baseline; min-width: 0; text-align: start; }
    .target span, .option span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .context { color: light-dark(#5d5970, #b0adbf); font-size: 11px; min-width: 0; }
    .menu { border: 1px solid light-dark(#e1dee9, #343441); border-radius: 8px; overflow: hidden; }
    .menu[hidden] { display: none; }
    .search { width: 100%; padding: 5px 8px; border: 0; border-bottom: 1px solid light-dark(#e1dee9, #343441); background: transparent; color: inherit; outline: none; }
    .options { max-height: 200px; overflow: auto; padding: 3px; }
    .heading { padding: 5px 6px 1px; font-size: 11px; font-weight: 650; }
    .heading.group, .heading.tie { color: light-dark(#5d5970, #b0adbf); font-weight: 600; }
    .heading.tie { padding-left: 14px; }
    .option { display: flex; gap: 6px; align-items: baseline; padding: 4px 6px; border-radius: 5px; cursor: default; }
    .option.tied { padding-left: 18px; }
    .option[data-active] { background: light-dark(#f0eff6, #2d2b3a); }
    .option[aria-selected=true] { color: light-dark(#5b3fc4, #c4b2ff); font-weight: 650; }
    .empty, .status { margin: 0; padding: 8px 10px; color: light-dark(#5d5970, #b0adbf); font-size: 12px; }
    .choice { display: flex; gap: 6px; padding: 0 10px 8px; }
    .manual { margin: 0 10px 8px; padding: 4px; min-width: 0; }
    .comparison[hidden], .compare[hidden], .choice[hidden], .status:empty { display: none; }
    .tray.folded { flex-flow:row wrap; align-items:center; width:min(382px, calc(100vw - 16px)); gap:3px; padding:6px; }
    .tray.folded > :is(.brief,ol,.empty,.checks,.comparison) { display:none; }
    .tray.folded header, .tray.folded footer, .tray.folded .targets { display:contents; }
    .tray.folded header strong { flex:none; font-size:0; padding:3px 1px; }
    .tray.folded header strong::after { content:"⠿"; font-size:16px; }
    .tray.folded button, .editor .quick button { padding:0 7px; min-height:28px; white-space:nowrap; font-size:12px; }
    .tray.folded button:hover:not(:disabled), .editor button:hover:not(:disabled) { border-color:currentColor; }
    .tray.folded .target { min-width:0; flex:1 1 76px; align-items:center; }
    .tray.folded .target .context { display:none; }
    .tray.folded .target::after { content:"⌄"; margin-left:auto; }
    .tray.folded .menu, .tray.folded .status, .tray.folded .manual, .tray.folded .choice { order:3; flex:1 0 100%; min-width:0; margin:0; padding:4px; }
    .tray.folded .close { order:2; }
    .tray.folded .missing { order:3; flex:1 0 100%; border:0; text-align:left; background:transparent; }
    .tray:not(.folded) .missing { display:none; }
    .tray:not(.folded) .quick-retain { display:none; }
    .editor { height:144px; width:min(302px, calc(100vw - 12px)); }
    .quick { display:flex; gap:4px; align-items:center; }
    .quick .note-target { min-width:0; flex:1; text-overflow:ellipsis; overflow:hidden; text-align:left; }
    .quick .note-send, .tray.folded .send { background:light-dark(#5941aa,#c7b6ff); color:light-dark(#fff,#20173a); }
    @media (max-width:336px) { .tray.folded .target { order:-1; flex-basis:100%; } .tray.folded .send { margin-left:auto; } }
    @media (max-width:250px) { .editor .quick { flex-wrap:wrap; } .quick .note-target { flex-basis:100%; } .editor { height:178px; } }
    .tray header { cursor:default }
    .brief { display:flex; padding:4px 8px; gap:4px; align-items:center }
    .brief textarea { min-height:36px; font-size:12px }
    .comparison, .checks { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:4px 8px; }
    .comparison span { flex:1; min-width:0; text-align:center; }
    .comparison img { display:block; width:100%; height:auto; max-height:min(16vh,112px); object-fit:contain; border-radius:6px; }
    .checks { flex-wrap:wrap; flex:none; }
    .checks label { display:flex; align-items:center; gap:4px; white-space:nowrap; }
    .checks input { width:14px; height:14px; margin:0; accent-color:light-dark(#5941aa,#c7b6ff); }
    .checks button { min-height:24px; padding:2px 7px; }
    button.icon { display:inline-grid; place-items:center; flex:none; width:26px; height:28px; padding:0; border-color:transparent; background:transparent; }
    button.icon[aria-pressed=true] { background:light-dark(#ece7ff,#322a4f); }
    button.icon svg { pointer-events:none; }
    .quick-retain[aria-pressed=true] svg { fill:currentColor; }
    .tray.folded .pick { order:-2; }
    .tray.folded .fold { order:-1; }
    .tray.folded header strong { order:-3; cursor:grab; }
    .tray.folded .target { flex-basis:62px; }
    .quick .note-send, .tray .send { background:light-dark(#5941aa,#c7b6ff); color:light-dark(#fff,#20173a); }
    .tray.folded .icon, .editor .quick .icon { padding:0; }
    .brief button { padding:2px }
    .status { overflow-wrap:anywhere }
  </style>
  <div class="outline"></div><div class="marks"></div>
  <section class="editor" hidden><header><span class="number"></span><code></code>
    <button type="button" class="note-delete">×</button><button type="button" class="note-close">−</button></header>
    <textarea maxlength="600"></textarea>
    <div class="quick"><button class="note-target"></button><button class="note-copy"></button><button class="primary note-send"></button></div>
  </section>
  <section class="tray folded" role="dialog">
    <header><strong></strong><button class="fold" type="button">⌄</button><button type="button" class="pick" aria-pressed="true"></button><button type="button" class="close"></button></header>
    <div class="brief"><textarea maxlength="600"></textarea></div>
    <ol></ol><p class="empty"></p>
    <div class="checks"><label><input class="retain" type="checkbox"></label><button class="compare"></button></div>
    <div class="comparison" hidden></div>
    <footer><div class="targets"><button type="button" class="target" aria-expanded="false"></button>
      <div class="menu" hidden><input class="search" role="combobox" aria-expanded="true" aria-autocomplete="list"><div class="options" role="listbox"></div></div></div>
      <button type="button" class="quick-retain"></button><button type="button" class="copy"></button>
      <button type="button" class="primary send"></button></footer>
    <button type="button" class="missing" hidden></button>
    <p class="status" role="status" aria-live="polite"></p>
    <div class="choice" hidden><button type="button" class="keep"></button><button type="button" class="clear-copied"></button></div>
    <input class="manual" readonly hidden>
  </section>`;
  const $ = (selector) => root.querySelector(selector);
  const outline = $('.outline'), editor = $('.editor'), note = $('.editor textarea'), marks = $('.marks'), list = $('ol'), empty = $('.empty'), status = $('.status');
  const pickButton = $('.pick'), sendButton = $('.send'), targetButton = $('.target'), menu = $('.menu'), search = $('.search'), options = $('.options');
  $('header strong').textContent = t('设计模式', 'Design mode');
  $('.tray').setAttribute('aria-label', t('设计模式', 'Design mode'));
  $('.close').textContent = t('关闭', 'Close');
  $('.copy').title = $('.note-copy').title = t('复制指令', 'Copy instruction');
  // Mirror the compact Happiest note toolbar inside the isolated shadow root.
  const glyphs = {
    pick: '<circle cx="12" cy="12" r="9"/><path d="M2 12h5m10 0h5M12 2v5m0 10v5"/>',
    overview: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5"/>',
    retain: '<path d="M5 21V4q0-1 1-1h12q1 0 1 1v17l-7-4z"/>',
    copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V4q0-2-2-2H4Q2 2 2 4v9q0 2 2 2h1"/>',
    close: '<path d="M6 6l12 12M6 18L18 6"/>',
    up: '<path d="M6 15l6-6 6 6"/>',
  };
  function icon(button, name, label) {
    button.classList.add('icon');
    button.title = label;
    button.setAttribute('aria-label', label);
    if (button.dataset.glyph === name) return;
    button.dataset.glyph = name;
    button.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + glyphs[name] + '</svg>';
  }
  icon($('.copy'), 'copy', $('.copy').title);
  icon($('.note-copy'), 'copy', $('.note-copy').title);
  $('.quick-retain').title = t('发送后保留以对比', 'Keep after sending');
  icon($('.quick-retain'), 'retain', $('.quick-retain').title);
  $('.quick-retain').onclick = () => { $('.retain').click(); };
  $('.retain').onchange = () => $('.quick-retain').setAttribute('aria-pressed', String($('.retain').checked));
  $('.keep').textContent = t('保留批注', 'Keep notes');
  $('.clear-copied').textContent = t('清空已复制的批注', 'Clear copied notes');
  $('.manual').setAttribute('aria-label', t('批注指令', 'Annotation instruction'));
  note.placeholder = t('这里要怎么改？', 'What should change here?');
  note.setAttribute('aria-label', t('批注', 'Annotation'));
  $('.note-delete').setAttribute('aria-label', t('删除批注', 'Delete annotation'));
  $('.note-close').setAttribute('aria-label', t('收起便签', 'Collapse note'));
  search.placeholder = t('搜索会话、角色、空间或分组', 'Search sessions, roles, spaces or groups');
  search.setAttribute('aria-label', t('搜索目标会话', 'Search target sessions'));
  options.setAttribute('aria-label', t('会话', 'Sessions'));

  let prepared = null;
  function invalidate() {
    prepared = null;
    $('.choice').hidden = $('.manual').hidden = true;
    status.textContent = '';
  }
  const tray = $('.tray'), brief = $('.brief textarea');
  capture.draggable(tray, $('.tray strong'));
  const hint = t('点击或拖框，⌥ 滚轮切换层级', 'Click or drag a region · ⌥ scroll for parent/child');
  pickButton.title = hint;
  brief.placeholder = t('全局要求 · 拖入或 ⌘V 粘贴参考图', 'Global request · Drop or ⌘V');
  brief.setAttribute('aria-label', brief.placeholder);
  $('.fold').title = t('批注总览', 'Annotation overview');
  $('.fold').setAttribute('aria-label', $('.fold').title);
  $('.fold').setAttribute('aria-expanded', 'false');
  $('.fold').onclick = () => {
    const folded = tray.classList.toggle('folded');
    $('.fold').setAttribute('aria-expanded', String(!folded));
    render();
    if (folded) openMenu(false);
    else void loadTargets();
  };
  let references = [];
  const batch = () => [...(brief.value.trim() ? [capture.extra('@global', brief.value)] : []), ...references, ...items];
  brief.oninput = () => {
    globalThis.happiestDesignPending = batch().length;
    invalidate();
    updateSend();
    clearTimeout(render.pending);
    render.pending = setTimeout(() => { render.pending = 0; save(); }, 250);
  };
  $('.checks label').append(t('发送后保留以对比', 'Keep after sending'));
  $('.compare').textContent = t('对比当前效果', 'Compare now');
  function viewImage(item, after) {
    const box = $('.comparison');
    box.hidden = false;
    box.replaceChildren();
    function add(src, title) {
      const span = element('span', '', title);
      span.prepend(Object.assign(document.createElement('img'), { src, alt: title }));
      box.append(span);
    }
    add(item.shot, after ? t('修改前', 'Before') : t('参考图', 'Reference'));
    if (after) add(after, t('当前', 'Now'));
    const close = element('button', '', '×');
    close.onclick = () => box.hidden = true;
    box.append(close);
  }
  $('.compare').onclick = async () => {
    const item = selected ?? items[0];
    const target = item && locate(item);
    if (!item?.shot || !target || busy || pendingShots) {
      status.textContent = t('请重新选择原元素。', 'Pick the original element again.');
      return;
    }
    pendingShots++;
    updateSend();
    host.style.opacity = '0';
    try {
      target.scrollIntoView?.({ block: 'center', behavior: 'instant' });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const after = await send({ type: 'design-shot', rect: target.getBoundingClientRect().toJSON(), scale: devicePixelRatio });
      if (typeof after !== 'string' || !after.startsWith('data:image/')) throw Error();
      if (items.includes(item)) viewImage(item, after);
    } catch { status.textContent = t('无法获取当前效果。', 'Could not capture this element.'); }
    finally { pendingShots--; host.style.opacity = ''; render(); }
  };
  $('.brief').ondragover = event => event.preventDefault();
  $('.brief').ondrop = brief.onpaste = async event => {
    const images = Array.from((event.clipboardData ?? event.dataTransfer).files).filter(file => file.type.startsWith('image/'));
    if (!images.length || busy) return;
    event.preventDefault();
    invalidate();
    pendingShots++;
    updateSend();
    try {
      for (const file of images) {
        if (references.length >= 3 || batch().length >= 20) throw Error();
        references.push(capture.extra('@reference', '', await capture.reference(file)));
      }
    } catch { status.textContent = t('请使用较小的图片，最多 3 张，总计最多 20 项。', 'Use smaller images, up to 3 references and 20 items total.'); }
    finally { pendingShots--; render(); save(); }
  };
  function renderReferences() {
    $('.brief').querySelectorAll('button').forEach(button => button.remove());
    references.forEach(ref => {
      const remove = document.createElement('button');
      remove.disabled = busy;
      remove.title = t('移除参考图', 'Remove reference');
      const view = element('button', '', '');
      view.append(Object.assign(document.createElement('img'), { src: ref.shot, alt: t('查看参考图', 'View reference') }));
      view.onclick = () => viewImage(ref);
      $('.brief').append(view);
      remove.textContent = '×';
      remove.onclick = () => { $('.comparison').hidden = true; references = references.filter(r => r !== ref); invalidate(); save(); render(); };
      $('.brief').append(remove);
    });
  }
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

  const save = () => { const all = batch(); globalThis.happiestDesignPending = all.length; return send({ type: 'design-save', url: location.href, items: all }).catch(() => {}); };
  function updateSend() {
    const count = batch().length;
    const missing = items.findIndex(item => !item.note.trim());
    const pending = missing !== -1;
    $('.missing').hidden = !pending || items[missing] === editing;
    $('.missing').textContent = t('补写批注', 'Finish note') + ' #' + (missing + 1) + ' →';
    $('.note-copy').disabled = $('.note-send').disabled = $('.copy').disabled = sendButton.disabled =
      busy || !menu.hidden || pendingShots > 0 || !count || count > 20 || !chosen || pending;
    const label = t('发送全部', 'Send all') + (count ? ' · ' + count : '');
    sendButton.textContent = $('.note-send').textContent = label;
    sendButton.title = $('.note-send').title = pending ? t('请先填写所有批注', 'Finish all notes first')
      : pendingShots ? t('正在截图…', 'Capturing…') : !chosen ? t('请选择目标会话', 'Choose a target session') : label;
  }
  function render() {
    const folded = tray.classList.contains('folded');
    $('.quick-retain').setAttribute('aria-pressed', String($('.retain').checked));
    $('.quick-retain').disabled = $('.retain').disabled = busy;
    icon($('.fold'), folded ? 'overview' : 'up', folded ? t('批注总览', 'Overview') : t('收起', 'Collapse'));
    icon($('.close'), 'close', t('关闭设计模式', 'Close design mode'));
    $('.compare').hidden = !(selected ?? items[0])?.shot;
    brief.disabled = busy || (!brief.value && items.length + references.length >= 20);
    renderReferences();
    pickButton.disabled = note.disabled = $('.note-delete').disabled = $('.close').disabled = busy;
    icon(pickButton, 'pick', picking ? t('选择中', 'Picking') : t('选择元素', 'Pick element'));
    pickButton.setAttribute('aria-pressed', String(picking));
    $('header strong').textContent = t('批注', 'Annotations') + (items.length ? ' ' + items.length : '');
    empty.textContent = items.length ? '' : hint;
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
    if (item.tag === '@region') return capture.region(item.selector);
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
      pin.title = item.note || item.selector;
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
    const noteWidth = Math.min(width - 12, 302);
    const x = editingRect?.left ?? left;
    const right = editingRect?.right ?? left;
    const noteLeft = left + width - right >= noteWidth + 8 ? right + 8 : x - left >= noteWidth + 8 ? x - noteWidth - 8 : left + width - noteWidth - 6;
    editor.style.width = noteWidth + 'px';
    editor.style.left = Math.max(left + 4, noteLeft) + 'px';
    const bar = tray.getBoundingClientRect();
    let y = Math.max(top + 4, Math.min(editingRect?.top ?? bar.bottom + 8, top + height - editor.offsetHeight - 4));
    if (noteLeft < bar.right && noteLeft + noteWidth > bar.left && y < bar.bottom && y + editor.offsetHeight > bar.top) {
      if (bar.bottom + editor.offsetHeight + 12 < height + top) y = bar.bottom + 8;
      else if (bar.top - editor.offsetHeight > top + 12) y = bar.top - editor.offsetHeight - 8;
    }
    editor.style.top = y + 'px';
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
  function closeNote() { editing = null; updateSend(); positionAnnotations(); }
  $('.missing').onclick = () => {
    const item = items.find(item => !item.note.trim());
    if (!item) return;
    picking = false;
    highlight(null);
    openNote(item, true);
  };
  note.addEventListener('input', () => {
    if (!editing) return;
    invalidate();
    editing.note = note.value;
    updateSend();
    renderOverview();
    render.pending ||= setTimeout(() => { render.pending = 0; save(); }, 250);
  });
  note.addEventListener('keydown', (event) => { if (!event.isComposing && event.keyCode !== 229 && (event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey))) {
      event.preventDefault(); event.stopPropagation();
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void deliver(false);
      else { closeNote(); save(); }
    } });
  $('.note-close').addEventListener('click', closeNote);
  $('.note-delete').addEventListener('click', () => {
    invalidate();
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
    targetButton.disabled = $('.note-target').disabled = busy;
    $('.note-target').textContent = selected?.title || t('选择会话', 'Choose session');
    targetButton.title = $('.note-target').title = selected ? [selected.title, context(selected)].filter(Boolean).join(' · ') : t('选择会话', 'Choose session');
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
    updateSend();
    if (!open) return;
    search.value = '';
    active = Math.max(0, visibleTargets().findIndex((item) => item.key === chosen));
    renderOptions();
    search.focus();
  }
  function choose(key) { if (key !== chosen) invalidate(); chosen = key; openMenu(false); render(); }
  targetButton.addEventListener('click', () => { if (!targets.length) void loadTargets(); openMenu(menu.hidden); });
  $('.note-target').onclick = () => { closeNote(); targetButton.click(); };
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
    if (batch().length >= 20) { status.textContent = t('最多 20 项。', 'Up to 20 items.'); return; }
    const item = { ...captured, shot: null, note: '' };
    elements.set(item, target);
    invalidate();
    items.push(item);
    openNote(item);
    pendingShots++;
    save();
    shots = shots.then(async () => {
      host.style.opacity = '0';
      try {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const shot = await send({ type: 'design-shot', rect: target.getBoundingClientRect().toJSON(), scale: devicePixelRatio });
        item.shot = typeof shot === 'string' ? shot : null;
      } catch { /* A text note can still be sent on its own. */ }
      finally {
        host.style.opacity = '';
        pendingShots--;
        save();
        if (host.isConnected) render();
      }
    });
  }

  const gestures = capture.gestures(() => picking && host.isConnected, elementAt, highlight, element => {
    picking = false;
    highlight(null);
    pick(element);
    render();
  });
  const block = (event) => { if (picking && elementAt(event)) { event.preventDefault(); event.stopImmediatePropagation(); } };
  const onKey = (event) => { if (event.key === 'Escape' && picking && !inside(event.target)) { event.preventDefault(); picking = false; highlight(null); render(); } };
  // One listener per page, shared by later injections: it warns while unsent requests exist.
  const onUnload = (event) => { if (globalThis.happiestDesignPending > 0) { event.preventDefault(); event.returnValue = ''; } };
  gestures(true);

  for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick', 'dblclick']) document.addEventListener(type, block, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('scroll', scheduleAnnotations, true);
  window.addEventListener('resize', scheduleAnnotations);
  visualViewport?.addEventListener('resize', scheduleAnnotations);
  visualViewport?.addEventListener('scroll', scheduleAnnotations);
  if (!globalThis.happiestDesignUnload) { globalThis.happiestDesignUnload = true; window.addEventListener('beforeunload', onUnload); }

  pickButton.addEventListener('click', () => { picking = !picking; gestures(true); closeNote(); highlight(null); render(); });
  $('.close').addEventListener('click', () => stop());
  function clearNotes() {
    $('.comparison').hidden = true;
    items = []; references = []; brief.value = '';
    selected = editing = null;
    invalidate();
    save();
    render();
  }
  $('.keep').addEventListener('click', () => { $('.choice').hidden = true; });
  $('.clear-copied').addEventListener('click', () => {
    if (busy || $('.choice').hidden) return;
    clearNotes();
    status.textContent = t('已清空批注。', 'Notes cleared.');
  });
  $('.manual').addEventListener('focus', event => event.target.select());

  async function deliver(copy) {
    if (busy || sendButton.disabled) return;
    busy = true;
    picking = false;
    editing = null;
    openMenu(false);
    $('.choice').hidden = $('.manual').hidden = true;
    render();
    status.textContent = copy ? t('正在复制…', 'Copying…') : t('正在发送…', 'Sending…');
    try {
      const page = { url: location.href, title: document.title.slice(0, 200) };
      const target = chosen;
      const saved = prepared?.target === target && prepared.url === page.url ? prepared.result : null;
      const request = preparedId => send({ type: copy ? 'design-copy' : 'design-send', target, page,
        ...(preparedId ? { preparedId } : { items: batch() }) });
      let reply = copy && saved ? { ok: true, result: saved } : await request(saved?.preparedId);
      // Only retry an explicit cache miss, never an uncertain paste.
      if (reply?.result?.expired && saved) reply = await request();
      const result = reply?.result;
      if (result?.instruction && result.preparedId) prepared = { target, url: page.url, result };
      if (!reply?.ok && result?.instruction) {
        $('.manual').value = result.instruction;
        $('.manual').hidden = false;
      }
      if (!reply?.ok || result?.expired) throw new Error(reply?.error || t('交付失败，请重试。', 'Delivery failed. Please retry.'));
      const warning = result?.omittedShots ? t(' 部分截图过大，仅保留了文字。', ' Oversized screenshots were omitted.') : '';
      if (copy) {
        if (!result?.instruction) throw new Error(t('请更新 Happiest。', 'Update Happiest to copy instructions.'));
        try {
          await navigator.clipboard.writeText(result.instruction);
          $('.clear-copied').textContent = t('清空已复制的批注', 'Clear copied notes');
          $('.choice').hidden = false;
          status.textContent = t('已复制指令。', 'Instruction copied.') + warning;
        } catch {
          $('.manual').value = result.instruction;
          $('.manual').hidden = false;
          $('.manual').focus();
          status.textContent = t('请手动复制下方指令。', 'Copy the instruction below manually.') + warning;
        }
      } else {
        if (!$('.retain').checked) clearNotes();
        else {
          $('.clear-copied').textContent = t('清空已发送的批注', 'Clear sent notes');
          $('.choice').hidden = false;
        }
        status.textContent = t('已填入目标会话，在终端按回车提交。', 'Notes filled into the target terminal. Press Enter there to submit.') + warning;
      }
    } catch (error) {
      status.textContent = error.message || String(error);
    } finally {
      busy = false;
      render();
    }
  }
  $('.note-send').onclick = () => void deliver(false);
  $('.note-copy').onclick = () => void deliver(true);
  sendButton.addEventListener('click', () => void deliver(false));
  $('.copy').addEventListener('click', () => void deliver(true));

  async function loadTargets() {
    const reply = await send({ type: 'design-targets' }).catch(() => null);
    targets = Array.isArray(reply?.targets) ? reply.targets.filter((item) => typeof item?.key === 'string' && typeof item.title === 'string') : [];
    if (!targets.some((item) => item.key === chosen)) {
      if (chosen) invalidate();
      chosen = (targets.find((item) => item.key === reply?.source) ?? targets.find((item) => item.focused) ?? targets[0])?.key ?? '';
    }
    if (!targets.length) status.textContent = t('Happiest 尚未提供会话列表。请打开 Happiest 并连接插件。', 'Happiest has not shared its sessions yet. Open Happiest with the plugin connected.');
    render();
  }

  function stop() {
    if (busy) return;
    clearTimeout(render.pending);
    void save();
    gestures(false);

    for (const type of ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'auxclick', 'dblclick']) document.removeEventListener(type, block, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('scroll', scheduleAnnotations, true);
    window.removeEventListener('resize', scheduleAnnotations);
    visualViewport?.removeEventListener('resize', scheduleAnnotations);
    visualViewport?.removeEventListener('scroll', scheduleAnnotations);
    cancelAnimationFrame(frame);
    fitTray.disconnect();
    // Unsent requests stay saved for this tab, and the unload warning stays while any exist.
    host.remove();
    globalThis.happiestDesignMode = null;
  }
  function start() {
    (document.body ?? document.documentElement).append(host);
    globalThis.happiestDesignMode = { toggle: stop };
  }

  const fitTray = new ResizeObserver(() => {
    const rect = tray.getBoundingClientRect();
    if (rect.right > innerWidth || rect.bottom > innerHeight || rect.left < 0 || rect.top < 0)
      Object.assign(tray.style, { translate:'none', left: Math.max(0, Math.min(rect.left, innerWidth-rect.width))+'px', top: Math.max(0, Math.min(rect.top, innerHeight-rect.height))+'px' });
    scheduleAnnotations();
  });
  fitTray.observe(tray);
  start();
  void send({ type: 'design-load', url: location.href }).then((saved) => {
    if (Array.isArray(saved?.items) && saved.items.length && !batch().length) {
      brief.value = saved.items.find(item => item.tag === '@global')?.note || '';
      references = saved.items.filter(item => item.tag === '@reference' && item.shot);
      items = saved.items.filter(item => !['@global','@reference'].includes(item.tag));
      picking = false;
      globalThis.happiestDesignPending = batch().length;
    }
    render();
  }).catch(render);
  void loadTargets();
  render();
})();
