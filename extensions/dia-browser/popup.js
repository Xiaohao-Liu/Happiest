import { t, chinese } from './i18n.js';

const byId = id => document.getElementById(id);
const search = byId('search');
const items = byId('items');
const status = byId('status');
const modes = [...document.querySelectorAll('[data-mode]')];
let mode = 'tabs';
let tabs = [];
let state = null;

modes[0].textContent = t('标签页', 'Tabs');
modes[1].textContent = t('授权', 'Access');
byId('allow-all-label').textContent = t('允许 Agent 访问所有网站', 'Let agents access every site');
byId('allow-all-note').textContent = t('关闭时，Agent 第一次访问某个网站会弹出授权窗口。打开后不再逐个确认，Agent 能读取你登录过的所有网站。',
  'When off, Dia asks you the first time an agent visits a site. When on, agents can read every site you are signed in to without asking.');
byId('sites-heading').textContent = t('始终允许的网站', 'Always allowed sites');
byId('recent-heading').textContent = t('最近的 Agent 操作', 'Recent agent activity');

function button(text, handler, className = '') {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = text;
  if (className) element.className = className;
  element.addEventListener('click', () => handle(handler));
  return element;
}

function entry(title, detail, handler) {
  const element = handler ? button('', handler, 'entry') : document.createElement('div');
  if (!handler) element.className = 'entry';
  const label = document.createElement('strong');
  label.textContent = title;
  const subtitle = document.createElement('small');
  subtitle.textContent = detail;
  element.append(label, subtitle);
  return element;
}

function hostOf(url) {
  try {
    return new URL(url).hostname || url;
  } catch {
    return url ?? '';
  }
}

function when(value) {
  return new Date(value).toLocaleString(chinese ? 'zh-CN' : undefined, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

const commandNames = {
  open: t('打开', 'Open'), read: t('读取', 'Read'), fetch: t('下载', 'Download'), focus: t('切换到', 'Focus'),
  pin: t('固定', 'Pin'), move: t('移动', 'Move'), close: t('关闭', 'Close'), revoke: t('撤销授权', 'Revoke'), restrict: t('关闭全部授权', 'Restrict'),
};

function renderConnection() {
  const connection = byId('connection');
  connection.className = 'connection' + (state?.connected ? ' online' : '');
  connection.textContent = state?.connected ? t('已连接 Happiest', 'Connected to Happiest') : t('未连接 Happiest', 'Not connected');
  const problem = byId('connection-error');
  problem.hidden = !state || state.connected;
  problem.textContent = t('在 Happiest 的「设置 → Dia 浏览器」中安装连接程序。', 'Install the host in Happiest Settings → Dia browser.')
    + (state?.lastError ? ` (${state.lastError})` : '');
}

function renderAccess() {
  byId('allow-all').checked = Boolean(state?.allowAll);
  const sites = byId('sites');
  sites.replaceChildren();
  for (const site of state?.sites ?? []) {
    const row = document.createElement('li');
    row.append(entry(site.host, [site.grantedAt && when(site.grantedAt), site.by].filter(Boolean).join(' · ')),
      button(t('撤销', 'Revoke'), async () => { state = await chrome.runtime.sendMessage({ type: 'revoke', host: site.host }); render(); }));
    sites.append(row);
  }
  if (!state?.sites.length) sites.append(Object.assign(document.createElement('li'), { className: 'empty', textContent: t('还没有始终允许的网站。', 'No sites are always allowed yet.') }));
  const recent = byId('recent');
  recent.replaceChildren();
  for (const item of state?.recent ?? []) {
    const row = document.createElement('li');
    const outcome = item.ok ? '' : item.code === 'denied' ? t(' · 已拒绝', ' · denied') : t(' · 失败', ' · failed');
    row.append(entry(`${commandNames[item.command] ?? item.command} ${item.target}`, `${item.caller} · ${when(item.at)}${outcome}`));
    recent.append(row);
  }
  if (!state?.recent.length) recent.append(Object.assign(document.createElement('li'), { className: 'empty', textContent: t('暂无记录。', 'Nothing yet.') }));
}

function render() {
  renderConnection();
  const access = mode === 'access';
  byId('access').hidden = !access;
  search.hidden = access;
  items.hidden = access;
  status.hidden = access;
  if (access) {
    renderAccess();
    return;
  }
  const query = search.value.trim().toLocaleLowerCase();
  const matches = tabs.filter(tab => `${tab.title} ${tab.url}`.toLocaleLowerCase().includes(query));
  items.replaceChildren();
  for (const tab of matches) {
    const row = document.createElement('li');
    row.append(
      entry(tab.title || tab.url || t('无标题', 'Untitled'), hostOf(tab.url), async () => {
        await chrome.tabs.update(tab.id, { active: true });
        await chrome.windows.update(tab.windowId, { focused: true });
      }),
      button(tab.pinned ? t('取消固定', 'Unpin') : t('固定', 'Pin'), async () => {
        await chrome.tabs.update(tab.id, { pinned: !tab.pinned });
        await refreshTabs();
      }),
      button(t('关闭', 'Close'), async () => {
        await chrome.tabs.remove(tab.id);
        await refreshTabs();
      }),
    );
    items.append(row);
  }
  status.textContent = matches.length ? t(`${matches.length} / ${tabs.length} 个标签页`, `${matches.length} of ${tabs.length} tabs`) : t('没有匹配的标签页。', 'No matching tabs.');
}

async function handle(action) {
  try {
    await action();
  } catch (error) {
    status.hidden = false;
    status.textContent = error.message || t('操作未完成，请重试。', 'That did not work. Try again.');
  }
}

async function refreshTabs() {
  tabs = await chrome.tabs.query({});
  tabs.sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.windowId - b.windowId || a.index - b.index);
  render();
}

async function refreshState() {
  state = await chrome.runtime.sendMessage({ type: 'state' });
  render();
}

for (const control of modes) {
  control.addEventListener('click', () => {
    mode = control.dataset.mode;
    for (const candidate of modes) candidate.setAttribute('aria-pressed', String(candidate === control));
    void handle(mode === 'access' ? refreshState : refreshTabs);
  });
}
const design = byId('design');
design.textContent = t('设计模式：选中网页元素，交给会话（⌥⇧D）', 'Design mode: pick elements for a session (⌥⇧D)');
design.addEventListener('click', () => handle(async () => {
  const reply = await chrome.runtime.sendMessage({ type: 'design-toggle' });
  if (reply?.error === 'allow-file-access') throw new Error(t('请在 Dia 扩展详情中开启「允许访问文件网址」，再打开本地 HTML。', 'Enable “Allow access to file URLs” in Dia extension details, then reopen the local HTML file.'));
  if (reply?.error === 'unsupported-design-page') throw new Error(t('设计模式支持网页和本地 HTML 文件。', 'Design mode supports web pages and local HTML files.'));
  if (!reply?.ok) throw new Error(reply?.error || '');
  window.close();
}));
search.placeholder = t('搜索标签页', 'Search tabs');
search.setAttribute('aria-label', search.placeholder);
search.addEventListener('input', render);
byId('allow-all').addEventListener('change', event => handle(async () => {
  state = await chrome.runtime.sendMessage({ type: 'allow-all', enabled: event.target.checked });
  render();
}));
for (const event of [chrome.tabs.onCreated, chrome.tabs.onUpdated, chrome.tabs.onRemoved, chrome.tabs.onMoved, chrome.tabs.onAttached]) {
  event.addListener(() => { if (mode === 'tabs') void handle(refreshTabs); });
}

void handle(async () => {
  await refreshTabs();
  await refreshState();
});
