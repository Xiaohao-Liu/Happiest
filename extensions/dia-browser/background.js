import { extractPage, fetchInPage } from './page.js';

const HOST = 'dev.happiest.dia_browser';
const VERSION = chrome.runtime.getManifest().version;
const GRANT_MINUTES = 10;
const APPROVAL_TIMEOUT = 120_000;
const READ_LIMIT = 2_000_000;
const FETCH_LIMIT = 40 * 1024 * 1024;
const RECENT = 40;

let port = null;
let lastError = '';
const approvals = new Map();
const sharedApprovals = new Map();

function failure(code, message) {
  return Object.assign(new Error(message), { code });
}

// Connection to the Happiest host program. An open native port keeps this service worker alive;
// the alarm reconnects after Dia restarts or the host exits.
function connect() {
  if (port) return;
  const next = chrome.runtime.connectNative(HOST);
  port = next;
  next.onMessage.addListener(message => { if (message?.type === 'design-reply') designReply(message); else void respond(next, message); });
  next.onDisconnect.addListener(() => {
    lastError = chrome.runtime.lastError?.message ?? '';
    if (port === next) port = null;
  });
  next.postMessage({ type: 'hello', version: VERSION });
  lastError = '';
}

chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === 'reconnect') connect(); });
chrome.alarms.create('reconnect', { periodInMinutes: 0.5 });
connect();

function cleanCaller(caller) {
  const text = value => typeof value === 'string' ? value.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 80) : '';
  const session = text(caller?.session) || 'terminal';
  return { session, label: text(caller?.label) || session };
}

async function respond(origin, message) {
  if (!message || typeof message.id !== 'number') return;
  const caller = cleanCaller(message.caller);
  const args = message.args && typeof message.args === 'object' ? message.args : {};
  let reply;
  try {
    const handler = Object.hasOwn(handlers, message.command) ? handlers[message.command] : null;
    if (!handler) throw failure('unknown', `Unknown command: ${message.command}`);
    reply = { id: message.id, ok: true, result: await handler(args, caller) };
  } catch (error) {
    reply = { id: message.id, ok: false, code: error.code ?? 'error', error: error.message || String(error) };
  }
  if (!['status', 'tabs'].includes(message.command)) await remember(message.command, args, caller, reply);
  try {
    origin.postMessage(reply);
  } catch {
    // The host exited while the request was running; the agent already received a timeout.
  }
}

async function remember(command, args, caller, reply) {
  const target = typeof args.url === 'string' ? hostOf(args.url) || args.url.slice(0, 120)
    : typeof args.target === 'string' && !/^\d+$/.test(args.target) ? hostOf(args.target) || args.target.slice(0, 120)
    : reply.result?.title ?? (args.tab ?? args.target ?? args.host ?? '');
  const { recent = [] } = await chrome.storage.session.get('recent');
  recent.unshift({ at: Date.now(), caller: caller.label, command, target: String(target).slice(0, 120), ok: reply.ok, code: reply.code ?? '' });
  await chrome.storage.session.set({ recent: recent.slice(0, RECENT) });
}

function hostOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function webUrl(value) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    throw failure('invalid', `Not a valid URL: ${value}`);
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw failure('invalid', 'Only http and https pages are available.');
  return url;
}

// Site authorization: always-allowed sites persist, 10-minute grants belong to one session.
async function authorize(value, caller, action) {
  const url = webUrl(value);
  const host = url.hostname;
  const { allowAll = false, sites = {} } = await chrome.storage.local.get(['allowAll', 'sites']);
  if (allowAll || sites[host]) return url;
  const key = caller.session + '|' + host;
  const { grants = {} } = await chrome.storage.session.get('grants');
  if (grants[key] > Date.now()) return url;
  const decision = await ask({ kind: 'site', host, url: url.href, action, caller });
  if (decision === 'always') {
    const { sites: latest = {} } = await chrome.storage.local.get('sites');
    latest[host] = { grantedAt: new Date().toISOString(), by: caller.label };
    await chrome.storage.local.set({ sites: latest });
  } else if (decision === 'temporary') {
    const { grants: latest = {} } = await chrome.storage.session.get('grants');
    latest[key] = Date.now() + GRANT_MINUTES * 60_000;
    await chrome.storage.session.set({ grants: latest });
  } else {
    throw failure('denied', decision === 'timeout'
      ? `The user did not answer the Dia approval for ${host} within 2 minutes.`
      : `The user did not allow access to ${host}.`);
  }
  return url;
}

function ask(request) {
  const key = [request.kind, request.caller.session, request.host ?? request.tab?.id].join('|');
  if (sharedApprovals.has(key)) return sharedApprovals.get(key);
  const id = crypto.randomUUID();
  const promise = new Promise(resolve => {
    const timer = setTimeout(() => finish(id, 'timeout'), APPROVAL_TIMEOUT);
    approvals.set(id, { request: { ...request, minutes: GRANT_MINUTES }, resolve, timer, windowId: null, tabId: null });
  }).finally(() => sharedApprovals.delete(key));
  sharedApprovals.set(key, promise);
  void showApproval(id);
  return promise;
}

async function showApproval(id) {
  const url = chrome.runtime.getURL('approve.html?id=' + id);
  let windowId = null;
  let tabId = null;
  try {
    const created = await chrome.windows.create({ url, type: 'popup', width: 440, height: 360, focused: true });
    windowId = created.id;
  } catch {
    tabId = (await chrome.tabs.create({ url, active: true })).id;
  }
  const entry = approvals.get(id);
  if (entry) Object.assign(entry, { windowId, tabId });
  else closeApproval({ windowId, tabId });
}

function closeApproval({ windowId, tabId }) {
  if (windowId != null) chrome.windows.remove(windowId).catch(() => {});
  if (tabId != null) chrome.tabs.remove(tabId).catch(() => {});
}

function finish(id, decision) {
  const entry = approvals.get(id);
  if (!entry) return;
  approvals.delete(id);
  clearTimeout(entry.timer);
  entry.resolve(decision);
  closeApproval(entry);
}

chrome.windows.onRemoved.addListener(windowId => {
  for (const [id, entry] of approvals) if (entry.windowId === windowId) finish(id, 'deny');
});

// Tabs.
async function agentTabs() {
  const { agentTabs: ids = [] } = await chrome.storage.session.get('agentTabs');
  return new Set(ids);
}

async function markAgentTab(id, opened) {
  const ids = await agentTabs();
  if (opened) ids.add(id); else ids.delete(id);
  await chrome.storage.session.set({ agentTabs: [...ids] });
}

chrome.tabs.onRemoved.addListener(tabId => {
  void markAgentTab(tabId, false);
  for (const [id, entry] of approvals) if (entry.tabId === tabId) finish(id, 'deny');
});

function tabInfo(tab, agent) {
  return {
    id: tab.id, windowId: tab.windowId, index: tab.index, title: tab.title ?? '', url: tab.url || tab.pendingUrl || '',
    pinned: tab.pinned, active: tab.active, openedByAgent: agent.has(tab.id),
  };
}

async function getTab(value) {
  const id = Number(value);
  if (!Number.isInteger(id)) throw failure('invalid', `Not a tab id: ${value}`);
  try {
    return await chrome.tabs.get(id);
  } catch {
    throw failure('missing', `Tab ${id} is not open.`);
  }
}

async function createTab(url, active) {
  const focused = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
  if (focused?.id != null) return chrome.tabs.create({ url, active, windowId: focused.id });
  const created = await chrome.windows.create({ url, focused: active });
  return created.tabs[0];
}

function loaded(tabId, timeout = 30_000) {
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    };
    const listener = (id, info) => { if (id === tabId && info.status === 'complete') done(); };
    const timer = setTimeout(done, timeout);
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.get(tabId).then(tab => {
      if (tab.status === 'complete' && !tab.pendingUrl && tab.url && tab.url !== 'about:blank') done();
    }, done);
  });
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const clamp = (value, low, high, fallback) => Number.isFinite(Number(value)) ? Math.min(high, Math.max(low, Number(value))) : fallback;

async function inject(tabId, func, args) {
  try {
    const [injection] = await chrome.scripting.executeScript({ target: { tabId }, func, args });
    return injection?.result;
  } catch (error) {
    throw failure('unreadable', `Dia could not run in this page: ${error.message || error}`);
  }
}

async function opened(url) {
  const tab = await createTab(url, false);
  await markAgentTab(tab.id, true);
  await loaded(tab.id);
  return chrome.tabs.get(tab.id);
}

async function closeOpened(tab) {
  if (tab) await chrome.tabs.remove(tab.id).catch(() => {});
}

const handlers = {
  async status() {
    return state();
  },

  async tabs({ query = '' }) {
    const agent = await agentTabs();
    const needle = String(query).toLocaleLowerCase();
    const tabs = await chrome.tabs.query({});
    return tabs
      .filter(tab => !needle || `${tab.title} ${tab.url}`.toLocaleLowerCase().includes(needle))
      .sort((a, b) => a.windowId - b.windowId || a.index - b.index)
      .map(tab => tabInfo(tab, agent));
  },

  async open({ url, active = false, wait = true }, caller) {
    const target = await authorize(url, caller, 'open');
    const tab = await createTab(target.href, Boolean(active));
    await markAgentTab(tab.id, true);
    if (wait) await loaded(tab.id);
    return tabInfo(await chrome.tabs.get(tab.id), await agentTabs());
  },

  async read({ target, format = 'markdown', selector = '', max = 200_000, wait }, caller) {
    if (!['markdown', 'text', 'html'].includes(format)) throw failure('invalid', 'Format must be markdown, text or html.');
    const limit = clamp(max, 1_000, READ_LIMIT, 200_000);
    const byId = /^\d+$/.test(String(target));
    let temporary = null;
    let tab;
    if (byId) {
      tab = await getTab(target);
      await authorize(tab.url || tab.pendingUrl, caller, 'read');
    } else {
      const url = await authorize(target, caller, 'read');
      tab = temporary = await opened(url.href);
    }
    try {
      if (tab.discarded) {
        await chrome.tabs.reload(tab.id);
        await loaded(tab.id);
      }
      await delay(clamp(wait, 0, 30_000, temporary ? 1_000 : 0));
      const current = await chrome.tabs.get(tab.id);
      await authorize(current.url, caller, 'read');
      const page = await inject(tab.id, extractPage, [format, String(selector || ''), limit]);
      if (!page) throw failure('unreadable', 'Dia returned no content for this page.');
      if (page.error === 'selector') throw failure('missing', `No element matches ${selector}.`);
      return { tab: temporary ? null : tab.id, format, ...page };
    } finally {
      await closeOpened(temporary);
    }
  },

  async fetch({ url, max = FETCH_LIMIT }, caller) {
    const target = await authorize(url, caller, 'fetch');
    const limit = clamp(max, 1, FETCH_LIMIT, FETCH_LIMIT);
    const tabs = await chrome.tabs.query({});
    let tab = tabs.find(candidate => !candidate.discarded && candidate.status === 'complete'
      && candidate.url && webOrigin(candidate.url) === target.origin);
    let temporary = null;
    if (!tab) {
      tab = temporary = await opened(target.origin + '/');
      if (webOrigin(tab.url) !== target.origin) {
        await closeOpened(temporary);
        throw failure('redirected', `${target.origin} redirected to ${tab.url}. Sign in to the site in Dia, then try again.`);
      }
    }
    try {
      const result = await inject(tab.id, fetchInPage, [target.href, limit]);
      if (!result) throw failure('unreadable', 'Dia returned no response.');
      if (result.error === 'too-large') throw failure('too-large', `The response is larger than ${limit} bytes.`);
      if (result.error) throw failure('network', result.message || 'The request failed.');
      if (hostOf(result.url) && hostOf(result.url) !== target.hostname) await authorize(result.url, caller, 'fetch');
      return result;
    } finally {
      await closeOpened(temporary);
    }
  },

  async focus({ tab }) {
    const current = await getTab(tab);
    await chrome.tabs.update(current.id, { active: true });
    await chrome.windows.update(current.windowId, { focused: true });
    return tabInfo(await chrome.tabs.get(current.id), await agentTabs());
  },

  async pin({ tab, pinned = true }) {
    const current = await getTab(tab);
    return tabInfo(await chrome.tabs.update(current.id, { pinned: Boolean(pinned) }), await agentTabs());
  },

  async move({ tab, window, index = -1 }) {
    const current = await getTab(tab);
    const windowId = window == null ? current.windowId : Number(window);
    await chrome.tabs.move(current.id, { windowId, index: Number(index) });
    return tabInfo(await chrome.tabs.get(current.id), await agentTabs());
  },

  async close({ tab }, caller) {
    const current = await getTab(tab);
    if (!(await agentTabs()).has(current.id)) {
      const decision = await ask({ kind: 'close', tab: { id: current.id, title: current.title ?? '', url: current.url ?? '' }, caller });
      if (decision !== 'allow') throw failure('denied', 'The user kept this tab open.');
    }
    await chrome.tabs.remove(current.id);
    return { closed: current.id };
  },

  // Permissions can only be narrowed from outside Dia; granting happens in Dia's own windows.
  async revoke({ host }) {
    await revokeSite(String(host ?? ''));
    return state();
  },

  async restrict() {
    await chrome.storage.local.set({ allowAll: false });
    return state();
  },
};

function webOrigin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

async function revokeSite(host) {
  const { sites = {} } = await chrome.storage.local.get('sites');
  delete sites[host];
  const { grants = {} } = await chrome.storage.session.get('grants');
  for (const key of Object.keys(grants)) if (key.endsWith('|' + host)) delete grants[key];
  await chrome.storage.local.set({ sites });
  await chrome.storage.session.set({ grants });
}

async function state() {
  const { allowAll = false, sites = {} } = await chrome.storage.local.get(['allowAll', 'sites']);
  const { recent = [] } = await chrome.storage.session.get('recent');
  return {
    version: VERSION, connected: Boolean(port), lastError, allowAll,
    sites: Object.entries(sites).map(([host, value]) => ({ host, grantedAt: value.grantedAt ?? '', by: value.by ?? '' }))
      .sort((a, b) => a.host.localeCompare(b.host)),
    recent,
  };
}

// Messages from this extension's own pages (popup and approval window). Web pages cannot reach them.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(''))) return false;
  const run = async () => {
    switch (message?.type) {
      case 'approval': return approvals.get(message.id)?.request ?? null;
      case 'decide': finish(message.id, message.decision); return true;
      case 'state': connect(); return state();
      case 'allow-all': await chrome.storage.local.set({ allowAll: Boolean(message.enabled) }); return state();
      case 'revoke': await revokeSite(String(message.host ?? '')); return state();
      case 'design-toggle': return toggleDesign();
      default: return null;
    }
  };
  run().then(reply, () => reply(null));
  return true;
});

// Design mode ------------------------------------------------------------------------------
// The user points at elements and writes requests; Happiest fills them into a session terminal.
// Unsent requests are kept per tab and restored after a reload. Only the clicked element is captured.
const DESIGN_FILES = ['design-capture.js', 'design-targets.js', 'design-mode.js'];
const designWaiters = new Map();
let designCounter = 0;

function designReply(message) {
  const waiter = designWaiters.get(message.ref);
  if (!waiter) return;
  designWaiters.delete(message.ref);
  waiter(message);
}

function designRequest(payload, timeout = 15_000) {
  connect();
  if (!port) return Promise.resolve({ ok: false, error: 'Happiest is not connected.' });
  const ref = ++designCounter;
  return new Promise(resolve => {
    const timer = setTimeout(() => { designWaiters.delete(ref); resolve({ ok: false, error: 'Happiest did not answer.' }); }, timeout);
    designWaiters.set(ref, message => { clearTimeout(timer); resolve(message); });
    try {
      port.postMessage({ type: 'design', ref, ...payload });
    } catch (error) {
      designWaiters.delete(ref);
      clearTimeout(timer);
      resolve({ ok: false, error: error.message });
    }
  });
}

// Only a user-initiated design session may annotate local HTML. Agent tab
// operations still go through the HTTP(S)-only URL guard above.
function designPage(value) {
  try {
    const url = new URL(value);
    if (/^https?:$/.test(url.protocol)) return url;
    if (url.protocol === 'file:' && !url.host && !url.pathname.startsWith('//') &&
        /\.x?html?$/i.test(url.pathname)) return url;
  } catch { /* unavailable page */ }
}

async function toggleDesign(tabId) {
  const tab = tabId ? await chrome.tabs.get(tabId) : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  const page = designPage(tab?.url);
  if (!tab?.id || !page) return { ok: false, error: 'unsupported-design-page' };
  if (page.protocol === 'file:' && !await chrome.extension.isAllowedFileSchemeAccess()) {
    return { ok: false, error: 'allow-file-access' };
  }
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: DESIGN_FILES });
  return { ok: true };
}

chrome.commands?.onCommand.addListener(command => { if (command === 'toggle-design-mode') void toggleDesign().catch(() => {}); });

const designKey = tabId => 'design:' + tabId;
const samePage = (a, b) => { try { const x = new URL(a), y = new URL(b); return x.protocol === y.protocol && x.host === y.host && x.pathname === y.pathname; } catch { return false; } };

function base64(buffer) {
  const bytes = new Uint8Array(buffer);
  let text = '';
  for (let index = 0; index < bytes.length; index += 0x8000) text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(text);
}

async function designShot(tab, rect, scale) {
  const current = async () => (await chrome.tabs.query({ active: true, windowId: tab.windowId }))[0]?.id === tab.id;
  if (!await current()) return null;
  const image = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  if (!await current()) return null;
  const bitmap = await createImageBitmap(await (await fetch(image)).blob());
  const factor = Number(scale) > 0 && Number(scale) < 8 ? Number(scale) : 1;
  const sx = Math.max(0, Math.round(rect.x * factor)), sy = Math.max(0, Math.round(rect.y * factor));
  const sw = Math.min(bitmap.width - sx, Math.round((rect.width + Math.min(0, rect.x)) * factor));
  const sh = Math.min(bitmap.height - sy, Math.round((rect.height + Math.min(0, rect.y)) * factor));
  if (sw < 2 || sh < 2) { bitmap.close(); return null; }
  const shrink = Math.min(1, 1600 / Math.max(sw, sh));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(sw * shrink)), Math.max(1, Math.round(sh * shrink)));
  canvas.getContext('2d').drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return 'data:image/png;base64,' + base64(await blob.arrayBuffer());
}

function cleanItems(items) {
  const text = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : '';
  return (Array.isArray(items) ? items : []).slice(0, 20).map(item => ({
    selector: text(item?.selector, 600), html: text(item?.html, 9000), truncated: Boolean(item?.truncated), tag: text(item?.tag, 40),
    styles: Object.fromEntries(Object.entries(item?.styles && typeof item.styles === 'object' ? item.styles : {}).slice(0, 40)
      .map(([key, value]) => [text(key, 40), text(value, 160)])),
    rect: { x: Number(item?.rect?.x) || 0, y: Number(item?.rect?.y) || 0, width: Number(item?.rect?.width) || 0, height: Number(item?.rect?.height) || 0 },
    shot: typeof item?.shot === 'string' && item.shot.startsWith('data:image/png;base64,') && item.shot.length < 4_000_000 ? item.shot : null,
    note: text(item?.note, 600),
  }));
}

// Messages from the design mode script running in a page tab.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.tab?.id || !String(message?.type).startsWith('design-')) return false;
  const tab = sender.tab;
  if (!designPage(tab.url) || sender.frameId !== 0 || !samePage(sender.url, tab.url)) return false;
  const run = async () => {
    switch (message.type) {
      case 'design-shot': return designShot(tab, message.rect ?? {}, message.scale);
      case 'design-save': {
        const items = cleanItems(message.items);
        if (items.length) await chrome.storage.local.set({ [designKey(tab.id)]: { url: String(message.url ?? tab.url), items } });
        else await chrome.storage.local.remove(designKey(tab.id));
        return true;
      }
      case 'design-load': {
        const saved = (await chrome.storage.local.get(designKey(tab.id)))[designKey(tab.id)];
        return saved && samePage(saved.url, String(message.url ?? tab.url)) ? { items: saved.items } : { items: [] };
      }
      case 'design-targets': {
        const url = new URL(tab.url);
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url.origin + url.pathname));
        const page = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
        const answer = await designRequest({ op: 'targets', page });
        return { source: answer.source, targets: answer.ok && Array.isArray(answer.result) ? answer.result : [] };
      }
      case 'design-copy':
      case 'design-send': {
        const items = cleanItems(message.items);
        let remaining = 18 * 1024 * 1024, omitted = 0;
        items.forEach((item, index) => {
          if (item.shot && item.shot.length > remaining) item.shot = null;
          if (item.shot) remaining -= item.shot.length;
          else if (message.items[index]?.shot) omitted++;
        });
        const preparedId = typeof message.preparedId === 'string' ? message.preparedId.slice(0, 64) : '';
        if ((!items.length && !preparedId) || typeof message.target !== 'string' || !message.target) return { ok: false, error: 'Nothing to send.' };
        const page = { url: tab.url.slice(0, 2000), title: String(message.page?.title ?? '').slice(0, 200) };
        const answer = await designRequest({ op: message.type === 'design-copy' ? 'copy-confirmed' : 'send-confirmed', batch: { target: message.target.slice(0, 300), page, items, preparedId } }, 115_000);
        if (answer.error === 'Unknown design request.') return { ok: false, error: 'Reload the Happiest Dia extension to reconnect its updated host.' };
        if (omitted && answer.result) answer.result.omittedShots = (answer.result.omittedShots || 0) + omitted;
        return { ok: Boolean(answer.ok), error: answer.error, result: answer.result };
      }
      default: return null;
    }
  };
  run().then(reply, error => reply({ ok: false, error: error.message }));
  return true;
});

chrome.tabs.onRemoved.addListener(tabId => { void chrome.storage.local.remove(designKey(tabId)); });
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status !== 'complete') return;
  void chrome.storage.local.get(designKey(tabId)).then(stored => {
    const saved = stored[designKey(tabId)];
    if (saved?.items?.length && samePage(saved.url, tab.url ?? '')) void toggleDesign(tabId).catch(() => {});
  });
});
