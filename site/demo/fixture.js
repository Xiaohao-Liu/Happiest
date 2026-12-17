// Demo data for the live Happiest workbench on the product site. Loaded before the app bundle.
// The demo shares the site's origin, so only reset the app's own keys.
for (const key of Object.keys(localStorage)) if (key.startsWith('happiest.')) localStorage.removeItem(key);
window.isTauri = true;
const query = new URLSearchParams(location.search);
const zh = query.get('language') === 'zh';
const t = (en, cn) => zh ? cn : en;
localStorage.setItem('happiest.language', zh ? 'zh' : 'en');
localStorage.setItem('happiest.theme', JSON.stringify(query.get('theme') || 'dark'));

const uuid = (n) => '5ea7c0de-0000-4000-8000-' + String(n).padStart(12, '0');
const prefix = {claude: 'claude', codex: 'codex', antigravity: 'agy'};
const E = '\x1b[', reset = E + '0m', dim = (s) => E + '2m' + s + reset, bold = (s) => E + '1m' + s + reset;
const color = (n, s) => E + '38;5;' + n + 'm' + s + reset;
const dot = (n) => color(n, '●') + ' ';

// [space, agent, title, instruction, activity, role, transcript]
const rows = [
  ['default', 'claude', t('Review idempotency keys', '审查幂等键'), t('Review the checkout retry patch', '审查结账重试补丁'), 'waiting', 'Reviewer', [
    dot(209) + bold('Claude Code') + dim('  ~/src/checkout-service'), '',
    color(245, '> ') + t('Review the retry patch before Perf Lab load-tests it.', '在 Perf Lab 压测之前审查重试补丁。'), '',
    dot(114) + bold('Read') + '(src/checkout/idempotency.ts)', dim('  ⎿  Read 186 lines'),
    dot(114) + bold('Bash') + '(pnpm vitest run checkout)', dim('  ⎿  61 passed · 0 failed · 4.2s'),
    dot(114) + bold('Update') + '(src/checkout/idempotency.ts)',
    color(203, '   91 -    const charge = await gateway.capture(intent);'),
    color(114, '   91 +    const lease = await keys.reserve(req.key, { ttl: "24h" });'),
    color(114, '   92 +    if (lease.existing) return lease.existing.response;'), '',
    dot(221) + bold('Tied') + t(' proposed a task → Perf Lab · Liaison', ' 提议任务 → Perf Lab · 对接人'),
    dim(t('  Waiting for approval in the Tied inbox.', '  等待在 Tied 收件箱中批准。'))]],
  ['default', 'codex', t('Implement retry lease', '实现重试租约'), t('Implement the reservation lease', '实现预留租约'), 'running', 'Builder', [
    color(111, '› ') + t('Implement the reservation lease and keep tests green', '实现预留租约，保持测试通过'), '',
    dim('• Explored'), dim('  └ Read idempotency.ts, gateway.ts'), '',
    '• ' + t('Edited', '已编辑') + ' src/checkout/idempotency.ts ' + color(114, '(+18') + ' ' + color(203, '-4)'),
    '• ' + t('Ran', '已运行') + ' pnpm vitest run checkout', dim('  └ 61 passed'), '',
    color(111, '◦ ') + t('Working (12s · esc to interrupt)', '工作中（12s · esc 中断）')]],
  ['default', 'antigravity', t('Plan checkout rollout', '规划结账上线'), t('Plan the rollout', '规划上线'), 'idle', 'Lead', [
    color(177, '✦ ') + t('Rollout plan ready: canary 5% → 25% → 100%.', '上线计划：灰度 5% → 25% → 100%。')]],
  ['research', 'codex', t('Train retrieval model', '训练检索模型'), 'python train.py --lr 3e-4', 'running', 'Runner', [
    color(111, '› ') + 'python train.py --config cfg/retrieval.yaml --lr 3e-4', '',
    dim('epoch 10 · step 4000/6000 · loss 0.462'), dim('epoch 11 · step 4400/6000 · loss 0.437'),
    'epoch 12 · step 4800/6000 · loss ' + color(114, '0.418 ↓'), '',
    '• ' + t('Registered experiment', '已登记实验') + ' ' + bold('exp-24') + t(' · recall@10 tracked', ' · 追踪 recall@10'),
    color(111, '◦ ') + t('Watching training log', '正在跟踪训练日志')]],
  ['research', 'claude', t('Analyse ablations', '分析消融实验'), t('Compare the ablation runs', '比较消融实验'), 'idle', 'Analyst', [
    dot(209) + bold('Claude Code') + dim('  ~/research/retrieval'), '',
    dot(114) + t('exp-21 vs exp-24: recall@10 ', 'exp-21 对比 exp-24：recall@10 ') + color(114, '+3.8'), '',
    '  │ run    │ recall@10 │ latency │', '  │ exp-21 │ 0.712     │ 41 ms   │', '  │ exp-24 │ ' + color(114, '0.750') + '     │ 39 ms   │']],
  ['research', 'antigravity', t('Survey related work', '调研相关工作'), t('Survey retrieval papers', '调研检索论文'), 'idle', '', [
    color(177, '✦ ') + t('12 papers summarised into notes/related.md', '12 篇论文已整理到 notes/related.md')]],
  ['paper', 'claude', t('Tighten related work', '精简相关工作'), t('Tighten the related-work section', '精简相关工作一节'), 'running', 'Writer', [
    dot(209) + bold('Claude Code') + dim('  Overleaf · retrieval-paper'), '',
    dot(114) + bold('Edit') + '(sections/related.tex)',
    color(203, '  - Prior work has explored many approaches to dense retrieval.'),
    color(114, '  + Dense retrievers trade recall for latency [3, 7].'), '',
    dot(221) + t('3 changes proposed · accept or reject in the editor', '提出 3 处修改 · 在编辑器中逐块接受或拒绝')]],
  ['paper', 'antigravity', t('Copy-edit abstract', '润色摘要'), t('Copy-edit the abstract', '润色摘要'), 'waiting', 'Editor', [
    color(177, '✦ ') + t('Abstract shortened to 148 words. Waiting for your answer.', '摘要缩短到 148 词，等你回复。')]],
  ['paper', 'codex', t('Regenerate figures', '重新生成图表'), 'python plots/latency.py', 'idle', '', [
    color(111, '› ') + 'python plots/latency.py', dim('  └ wrote figures/latency.pdf')]],
  ['site', 'codex', t('Build product site', '构建产品官网'), 'node site/build.mjs', 'running', 'Designer', [
    color(111, '› ') + 'node site/build.mjs', dim('  └ wrote index.html, zh.html'), '',
    '• ' + t('Ran', '已运行') + ' node --test site/build.test.mjs', dim('  └ 1 passed'), '',
    color(111, '◦ ') + t('Checking layouts at 390 and 1440 px', '检查 390 和 1440 像素布局')]],
  ['site', 'claude', t('Write release notes', '撰写发布说明'), t('Summarise 0.2.121', '总结 0.2.121'), 'idle', 'Copy', [
    dot(209) + t('Release notes drafted for v0.2.121.', 'v0.2.121 发布说明已起草。')]],
];
const sessions = rows.map(([space, agent, title, instruction, activity], i) => ({
  id: prefix[agent] + '-' + uuid(i + 1), title, agent, cwd: '/demo/' + space, instruction, createdAt: 1780000000000 + i * 60000,
  attached: false, exited: false, activity, activitySource: 'cli', ...(activity === 'waiting' ? {waitingReason: i === 0 ? 'approval' : 'answer'} : {}),
}));
const keyOf = (s) => JSON.stringify(['local', s.id]);
const spaceItems = [
  {id: 'default', name: 'Payments', color: 'blue'},
  {id: 'research', name: t('Research', '研究'), color: 'indigo'},
  {id: 'paper', name: t('Paper', '论文'), color: 'teal'},
  {id: 'site', name: t('Site', '官网'), color: 'cyan'},
];
const group = (id, indexes) => ({id, tags: [], pinned: false, members: indexes.map((i) => ({key: keyOf(sessions[i]), role: rows[i][5]}))});
localStorage.setItem('happiest.activeSpace', 'default');
localStorage.setItem('happiest.spaces', JSON.stringify({
  items: spaceItems, active: 'default', updatedAt: 1, views: {},
  ties: [group('tie-payments', [0, 1, 2]), group('tie-research', [3, 4]), group('tie-paper', [6, 7]), group('tie-site', [9, 10])],
  assignments: Object.fromEntries(sessions.map((s, i) => [keyOf(s), {space: rows[i][0], session: {...s, machineId: 'local'}}])),
}));
const transcripts = Object.fromEntries(sessions.map((s, i) => [s.id, rows[i][6].join('\r\n') + '\r\n']));
const listing = {sessions, agents: {codex: true, claude: true, antigravity: true}, tmuxInstall: null};

let callback = 0;
const handlers = new Map(), events = new Map(), attachments = {}, owners = {};
window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {unregisterListener(event, id) { if (events.get(event) === id) events.delete(event); handlers.delete(id); }};
window.__TAURI_INTERNALS__ = {metadata: {currentWindow: {label: 'main'}, currentWebview: {label: 'main'}},
  transformCallback(fn) { handlers.set(++callback, fn); return callback; }, unregisterCallback(id) { handlers.delete(id); },
  async invoke(cmd, args = {}) {
    if (cmd === 'plugin:event|listen') { events.set(args.event, args.handler); return args.handler; }
    if (cmd === 'local_machine') return {host: 'MacBook', username: 'demo', listing};
    if (cmd === 'list_sessions') return listing;
    if (cmd === 'machine_store_load') return {profiles: [], pinnedHosts: []};
    if (cmd === 'session_removals') return [];
    if (cmd === 'ownership_snapshot') return owners;
    if (cmd === 'claim_session') return owners[args.sessionKey] = {window: 'main', slot: args.slot};
    if (cmd === 'release_session') { delete owners[args.sessionKey]; return; }
    if (cmd === 'session_terminal_state') return {attached: false, windowCols: 90};
    if (cmd === 'attach') {
      attachments[args.attachmentId] = args;
      const id = JSON.parse(args.sessionKey ?? 'null')?.[1] ?? args.sessionId ?? args.id;
      const text = transcripts[id] ?? Object.values(transcripts)[0];
      setTimeout(() => args.events?.onmessage?.({kind: 'data', data: btoa(unescape(encodeURIComponent(text)))}), 20);
      return;
    }
    if (cmd === 'detach') { delete attachments[args.attachmentId]; return; }
    if (cmd === 'lan_phone_status') return {paired: false};
    if (cmd === 'lan_host_status') return {active: false, devices: 0, clients: []};
    if (cmd === 'todos_models') return {codex: 'missing', claude: 'missing'};
    if (cmd === 'tailscale_status') return {state: 'missing', peers: []};
    if (cmd === 'tied_exchange') return {initialized: true, version: 15, path: '/demo/exchange.py', messages: [], memberRequests: [], spawnPolicy: []};
    if (cmd === 'git_tools') {
      const head = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678', op = args.operation;
      if (op === 'inspect') return {repo: true, root: '/demo', mainRoot: '/demo', linked: false, head, branch: 'main', branches: ['main'], remotes: ['origin/main']};
      if (op === 'status') return {repo: true, branch: 'main', dirty: 2, ahead: 1, behind: 0, base: 'origin/main'};
      if (op === 'review_summary') return {repo: true, root: '/demo', base: head, head, branch: 'main', truncated: false, branches: ['main'], remotes: [],
        files: [{path: 'src/checkout/idempotency.ts', oldPath: null, added: 18, removed: 4, binary: false, status: 'M', untracked: false, image: false}]};
      return null;
    }
    if (cmd === 'overleaf_ui') return args.operation?.kind === 'bindings' ? {} : null;
    if (cmd === 'machine_status') return {os: 'macOS', arch: 'arm64', cores: 12, uptime: 60, load: 0, memoryTotal: 34359738368, memoryUsed: 8589934592, gpus: []};
    return null;
  },
};
window.demoAttachments = attachments;
// The session each Space opens on load, in Space order.
window.demoOpen = [0, 3, 6, 9].map((i) => keyOf(sessions[i]));
