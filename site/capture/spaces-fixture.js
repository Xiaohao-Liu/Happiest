// Demo data for the live Happiest workbench on the product site. Loaded before the app bundle.
// The demo shares the site's origin, so only reset the app's own keys.
for (const key of Object.keys(localStorage)) if (key.startsWith('happiest.')) localStorage.removeItem(key);
window.isTauri = true;
const query = new URLSearchParams(location.search);
const zh = query.get('language') === 'zh';
const t = (en, cn) => zh ? cn : en;
localStorage.setItem('happiest.language', zh ? 'zh' : 'en');
localStorage.setItem('happiest.theme', JSON.stringify(query.get('theme') || 'dark'));
// Screenshots use a roomier sidebar than the embedded demo.
if (query.has('sidebar')) localStorage.setItem('happiest.sidebarWidths', JSON.stringify({left: Number(query.get('sidebar'))}));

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
  ['site', 'claude', t('Write release notes', '撰写发布说明'), t('Summarise 0.4.x', '总结 0.4.x'), 'idle', 'Copy', [
    dot(209) + t('Release notes drafted for Rooms & Lead Meetings.', 'Room 与负责人会议的发布说明已起草。')]],
  ['research', 'antigravity', t('Load-test checkout path', '压测结账链路'), t('Load-test checkout retries', '压测结账重试'), 'running', 'Lead', [
    color(177, '✦ ') + t('k6 run retry-storm.js · 2k rps · p99 188 ms', 'k6 run retry-storm.js · 2k rps · p99 188 ms')]],
  ['research', 'codex', t('Profile p99 regression', '分析 p99 回退'), t('Profile the p99 regression', '分析 p99 回退'), 'idle', 'Analyst', [
    color(111, '› ') + t('Profile the p99 regression', '分析 p99 回退'), dim('  └ flamegraph saved to perf/p99.svg')]],
];
// The lead meeting scene adds the coordinator group: its host reads every group and proposes actions.
const meeting = query.has('meeting');
if (meeting) rows.push(
  ['default', 'claude', t('Coordinate Friday release', '统筹周五发布'), t('Coordinate the groups', '统筹各组'), 'running', 'Coordinator', [
    dot(209) + bold('Claude Code') + dim('  ~/coordinator'), '', dot(114) + t('Read 6 groups · 2 decisions drafted', '已读取 6 个组 · 起草 2 张决策卡')]],
  ['default', 'codex', t('Keep meeting notes', '记录会议纪要'), t('Keep the meeting notes', '记录会议纪要'), 'idle', 'Scribe', [
    color(111, '› ') + t('Meeting notes updated', '会议纪要已更新')]]);
const folders = {default: 'checkout-service', research: 'retrieval', paper: 'retrieval-paper', site: 'happiest-site'};
const sessions = rows.map(([space, agent, title, instruction, activity], i) => ({
  id: prefix[agent] + '-' + uuid(i + 1), title, agent, cwd: '/demo/' + folders[space], instruction, createdAt: 1780000000000 + i * 60000,
  attached: false, exited: false, activity, activitySource: 'cli', ...(activity === 'waiting' ? {waitingReason: i === 0 ? 'approval' : 'answer'} : {}),
}));
// A phone has no local sessions: it reaches the same sessions on a saved Mac.
const phone = query.get('layout') === 'phone';
const machineId = phone ? JSON.stringify(['macbook.local', 22, 'demo']) : 'local';
if (phone) localStorage.setItem('happiest.mobileLayout', JSON.stringify('phone'));
const keyOf = (s) => JSON.stringify([machineId, s.id]);
const spaceItems = [
  {id: 'default', name: 'Payments', color: 'blue'},
  {id: 'research', name: t('Research', '研究'), color: 'indigo'},
  {id: 'paper', name: t('Paper', '论文'), color: 'teal'},
  {id: 'site', name: t('Site', '官网'), color: 'cyan'},
];
// Project groups are registered Tied projects; the first member is the lead and the liaison.
const group = (id, name, indexes) => ({id, tags: [name], pinned: false, members: indexes.map((i) => ({key: keyOf(sessions[i]), role: rows[i][5]})),
  external: {name, description: '', liaison: keyOf(sessions[indexes[0]]), targets: []}});
const ties = [group('tie-payments', 'Payments', [2, 1, 0]), group('tie-perf', 'Perf Lab', [11, 12]), group('tie-research', t('Research', '研究'), [3, 4]),
  group('tie-paper', t('Paper', '论文'), [6, 7]), group('tie-site', t('Site', '官网'), [9, 10])];
if (meeting) ties.unshift({...group('tie-coord', t('Coordinator', '协调组'), [13, 14]), council: {scope: {mode: 'all', ids: []}}});
localStorage.setItem('happiest.activeSpace', 'default');
localStorage.setItem('happiest.spaces', JSON.stringify({
  items: spaceItems, active: 'default', updatedAt: 1, views: {},
  ties,
  assignments: Object.fromEntries(sessions.map((s, i) => [keyOf(s), {space: rows[i][0], session: {...s, machineId}}])),
}));
// Rooms and Monitor boards for the Tied inbox. Times are relative to page load.
const now = Math.floor(Date.now() / 1000);
const sid = (i) => sessions[i].id;
const task = (id, title, status, assignee, parent, extra = {}) => ({id, title, accept: '', parent, assignee, createdBy: sid(2), status,
  blockedBy: [], reviewBy: null, checkout: null, artifacts: [], note: '', gate: false, createdAt: now - 3600, updatedAt: now - 120, ...extra});
const ask = (id, taskId, createdBy, title, why, options, recommend, extra = {}) => ({id, task: taskId, kind: options.length ? 'choose' : 'confirm', title, body: '', why,
  recommend, options, questions: [], items: [], file: null, compare: null, then: 'wake', createdBy, source: 'agent', gate: null, pair: null,
  state: 'pending', response: null, createdAt: now - 90, resolvedAt: null, ...extra});
const member = (task, extra = {}) => ({queued: 0, waking: false, staged: false, awaiting: false, flag: null, task, lastWakeAt: now - 300, ...extra});
const rooms = {
  'tie-payments': {version: 1, id: 'room-payments', state: 'open',
    goal: t('Ship retry-safe checkout with p99 under 200 ms', '完成防重复扣款的结账重试改造，p99 压到 200 ms 以内'),
    deliverables: [], charter: [t('Change the goal, scope or deliverables', '改变目标、范围或交付物')],
    budget: {wakes: 60, hours: 4, warn: 0.8, quotaFloor: 10}, lead: sid(2), pingPong: 6, template: null, pauseReason: null,
    openedAt: now - 2160, closedAt: null, usage: {wakes: 14, openSeconds: 2160, ratio: 0.23}, warn: false,
    tasks: [
      task('T-1', t('Ship retry-safe checkout with p99 under 200 ms', '完成防重复扣款的结账重试改造，p99 压到 200 ms 以内'), 'in_progress', sid(2), null),
      task('T-2', t('Reserve a lease before charging', '扣款前先预留租约'), 'done', sid(1), 'T-1', {artifacts: ['src/checkout/idempotency.ts']}),
      task('T-3', t('Review the retry patch', '审查重试补丁'), 'in_review', sid(0), 'T-1'),
      task('T-4', t('Choose the retry key strategy', '确定重试键方案'), 'in_progress', sid(1), 'T-1'),
      task('T-5', t('Load-test retries at 2k rps', '以 2k rps 压测重试'), 'todo', sid(2), 'T-1', {blockedBy: ['T-4']}),
    ],
    asks: [ask('A-1', 'T-4', sid(1), t('Keep the 24h retry lease or switch to per-request idempotency keys?', '沿用 24 小时重试租约，还是改为按请求幂等键？'),
      t('Both pass the tests. Per-request keys survive a cache flush but need a schema change.', '两种方案都通过测试。按请求幂等键在缓存清空后仍有效，但需要改表结构。'),
      [t('Keep the 24h lease', '沿用 24 小时租约'), t('Switch to per-request keys', '改为按请求幂等键')], 1)],
    activity: [{t: now - 400, by: sid(1), kind: 'comment', text: t('Lease reserved before capture; 61 tests pass.', '扣款前预留租约，61 项测试通过。'), task: 'T-2'}],
    notes: [], pairs: [], watchdog: {}, needs: [],
    members: {[sid(2)]: member('T-1'), [sid(1)]: member('T-4', {waking: true}), [sid(0)]: member('T-3')}},
  'tie-perf': {version: 1, id: 'room-perf', state: 'open', goal: t('Hold p99 under 200 ms at 2k rps', '2k rps 下 p99 保持在 200 ms 以内'),
    deliverables: [], charter: [], budget: {wakes: 40, hours: 3, warn: 0.8, quotaFloor: 10}, lead: sid(11), pingPong: 6, template: null,
    pauseReason: null, openedAt: now - 1500, closedAt: null, usage: {wakes: 6, openSeconds: 1500, ratio: 0.15}, warn: false,
    tasks: [task('T-1', t('Hold p99 under 200 ms at 2k rps', '2k rps 下 p99 保持在 200 ms 以内'), 'in_progress', sid(11), null)],
    asks: [], activity: [], notes: [], pairs: [], watchdog: {}, needs: [], members: {[sid(11)]: member('T-1'), [sid(12)]: member(null)}},
};
const boards = {
  'tie-payments': t('Lease reserved before capture; waiting for the key strategy decision.', '扣款前已预留租约，等你决定重试键方案。'),
  'tie-perf': t('Retry storm at 2k rps: p99 188 ms, zero duplicate charges.', '2k rps 重试风暴：p99 188 ms，无重复扣款。'),
  'tie-research': t('exp-24 beats exp-21 on recall@10 by 3.8 points.', 'exp-24 的 recall@10 比 exp-21 高 3.8。'),
  'tie-paper': t('Related work tightened; three edits wait in Overleaf.', '相关工作已精简，3 处修改等待在 Overleaf 中确认。'),
  'tie-site': t('Promo pages rebuilt for Rooms and lead meetings.', '宣传页已按 Room 与负责人会议重建。'),
};
if (meeting) {
  const host = sid(13);
  const goal = t('Align Friday release: checkout load test, ablation figures and idle cleanup', '统筹周五发布：结账压测、论文消融图与闲置组清理');
  const coord = (n, op, group, params) => 'Happiest · coord\n' + JSON.stringify({id: 'act-' + n, op, group, grant: 'grant-' + group, lead: '', roomId: '', params}, null, 2);
  rooms['tie-coord'] = {version: 1, id: 'meeting-1', state: 'open', goal, deliverables: [], charter: [t('Change the goal, scope or deliverables', '改变目标、范围或交付物')],
    budget: {wakes: 80, hours: 4, warn: 0.8, quotaFloor: 10}, lead: host, pingPong: 6, template: null, pauseReason: null,
    openedAt: now - 1500, closedAt: null, usage: {wakes: 9, openSeconds: 1500, ratio: 0.11}, warn: false,
    tasks: [task('T-1', goal, 'in_progress', host, null), task('T-2', t('Assign · Paper', '派任务 · 论文'), 'in_progress', null, 'T-1'),
      task('T-3', t('Open Room · Research', '开启 Room · 研究'), 'in_progress', null, 'T-1')],
    asks: [ask('A-1', 'T-2', host, t('Assign · Paper', '派任务 · 论文'), t('Perf Lab finished the load test; the paper still cites the old p99.', 'Perf Lab 已完成压测，论文里仍是旧的 p99。'), [], null,
        {body: coord(1, 'assign', 'tie-paper', {title: t('Update the latency figure with the 2k rps run', '用 2k rps 压测结果更新延迟图'), accept: t('Figure 4 and its caption cite p99 188 ms', '图 4 与图注引用 p99 188 ms'), body: ''})}),
      ask('A-2', 'T-3', host, t('Open Room · Research', '开启 Room · 研究'), t('Monitor shows three ablations queued since Tuesday.', 'Monitor 显示周二起积压了 3 项消融实验。'), [], null,
        {body: coord(2, 'open-room', 'tie-research', {goal: t('Run the three queued ablations and summarise them for the appendix', '完成积压的 3 项消融实验并整理进附录')})})],
    activity: [], notes: ['tie-payments', 'tie-perf', 'tie-research', 'tie-paper', 'tie-site'].map((g, i) => ({t: now - 400 + i, by: host, text: 'coord show · ' + g, artifact: null})),
    pairs: [], watchdog: {}, needs: [], members: {[host]: member('T-1'), [sid(14)]: member(null)}};
  boards['tie-coord'] = t('Two decisions drafted for Friday’s release.', '为周五发布起草了 2 张决策卡。');
}
const inbox = (id) => {
  const group = ties.find((g) => g.id === id);
  const monitor = {enabled: true, provider: 'codex', goal: group?.tags[0] ?? ''};
  const members = (group?.members ?? []).map(({key, role}) => {
    const s = sessions.find((x) => keyOf(x) === key);
    return {id: s.id, role, state: s.activity, doing: s.instruction, todaySeconds: 2400, turnStartedAt: now - 300};
  });
  return {initialized: true, version: 15, path: '/demo/exchange.py', messages: [], memberRequests: [], spawnPolicy: [], monitor,
    board: boards[id] ? {version: 2, updatedAt: now - 120, mainline: {line: boards[id]}, monitor: {...monitor, lastRunAt: now - 120, calls: 6, errors: 0, lastError: ''},
      members, alerts: [], cards: []} : undefined,
    ...(rooms[id] ? {room: structuredClone(rooms[id])} : {})};
};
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
    if (cmd === 'machine_store_load') return {profiles: phone ? [{host: 'macbook.local', name: 'MacBook', username: 'demo', port: '22', remembered: true}] : [], pinnedHosts: []};
    if (cmd === 'can_remember_credentials') return true;
    if (cmd === 'connect') return {...listing, remembered: true};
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
    if (cmd === 'tied_room_claim') return true;
    if (cmd === 'tied_publish_room_asks' || cmd === 'tied_room_wake') return null;
    if (cmd === 'tied_exchange' && args.operation?.startsWith('room_')) {
      const room = rooms[args.group];
      if (args.operation === 'room_queue') return {room: null, state: room?.state ?? 'none', members: {}};
      if (args.operation === 'room_view') return {thread: []};
      return {room: room && structuredClone(room)};
    }
    if (cmd === 'tied_exchange' && args.operation === 'coordinate') return {revision: 0, marks: {}, proposal: {}, history: [], memory: {}, workflow: {mode: 'free', steps: [], index: 0}};
    if (cmd === 'tied_exchange') return inbox(args.group);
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
