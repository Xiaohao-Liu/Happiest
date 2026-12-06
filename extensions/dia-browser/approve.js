import { t } from './i18n.js';

const id = new URLSearchParams(location.search).get('id');
const byId = name => document.getElementById(name);
const request = await chrome.runtime.sendMessage({ type: 'approval', id });

function choice(label, decision, primary = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  if (primary) button.className = 'primary';
  button.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'decide', id, decision });
    window.close();
  });
  return button;
}

if (!request) {
  byId('question').textContent = t('这个请求已经结束。', 'This request has ended.');
  byId('actions').append(choice(t('关闭', 'Close'), 'deny'));
} else {
  document.title = t('Dia Browser 授权', 'Dia Browser approval');
  byId('caller').textContent = request.caller.label;
  if (request.kind === 'close') {
    byId('question').textContent = t('请求关闭你的标签页', 'wants to close your tab');
    byId('target').textContent = request.tab.title || request.tab.url;
    byId('note').textContent = request.tab.url;
    byId('actions').append(choice(t('保留', 'Keep'), 'deny'), choice(t('关闭标签页', 'Close tab'), 'allow', true));
  } else {
    const action = { open: t('打开', 'open'), read: t('读取', 'read'), fetch: t('下载', 'download from') }[request.action] ?? t('访问', 'access');
    byId('question').textContent = t(`请求${action} ${request.host}`, `wants to ${action} ${request.host}`);
    byId('target').textContent = request.url;
    byId('note').textContent = t('允许后，这个 Agent 能看到你在 Dia 中登录此网站后可见的内容。网页内容会交给 Agent，但不会包含 Cookie 或密码。',
      'If you allow it, this agent can see what you see on this site while signed in to Dia. Page content goes to the agent; cookies and passwords do not.');
    byId('actions').append(
      choice(t('拒绝', 'Deny'), 'deny'),
      choice(t(`允许 ${request.minutes} 分钟`, `Allow for ${request.minutes} min`), 'temporary'),
      choice(t(`始终允许 ${request.host}`, `Always allow ${request.host}`), 'always', true),
    );
  }
}
