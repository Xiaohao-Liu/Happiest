// Review-only overrides for scripts/capture-ui-coverage.mjs. Loaded after space-workspaces.js.
// Select with ?cov=a,b. All data is synthetic; no real accounts.
(() => {
  const cov = new Set((new URLSearchParams(location.search).get('cov') || '').split(',').filter(Boolean));
  if (!cov.size) return;
  const inner = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
  const hold = () => new Promise(() => {});
  const studio = { host: 'studio.example.test', name: 'Studio', username: 'demo', port: '22', remembered: true, machineGroup: 'Lab' };
  const studioId = JSON.stringify(['studio.example.test', 22, 'demo']);
  const now = Date.now();
  // Second open Room on tied-0, cloned from the fixture's tied-1 Room (needs ?room&overview).
  const data = window.spaceFixture?.overviewData;
  if (cov.has('two-rooms') && data?.['tied-1']?.room) {
    for (const id of Object.keys(data)) if (!data[id].room) data[id].room = { ...structuredClone(data['tied-1'].room), id: 'room-' + id, goal: 'Room of ' + id + ' (review fixture)', asks: [] };
  }
  window.__TAURI_INTERNALS__.invoke = async (cmd, args = {}) => {
    const op = args.operation || {};
    if (cmd === 'overleaf_ui' && (op.kind === 'accounts' || op.kind === 'projects')) {
      if (cov.has('slow')) return hold();
      if (cov.has('overleaf-fail')) throw Error('Overleaf server unreachable (fixture)');
      if (cov.has('overleaf-none')) return [];
      if (cov.has('overleaf-ok')) return op.kind === 'accounts'
        ? [{ id: 'acct-1', server: 'https://overleaf.example.test', label: 'Lab account' }]
        : [{ id: 'proj-1', name: 'Paper draft' }, { id: 'proj-2', name: 'Thesis' }];
    }
    if (cmd === 'local_session_history') {
      if (cov.has('slow')) return hold();
      if (cov.has('history-fail')) throw Error('Session history is unavailable on this machine (fixture)');
      if (cov.has('history-empty')) return { items: [], nextCursor: null };
      if (cov.has('history-ok')) return { items: [
        { id: 'h-1', title: 'Refactor terminal pool', cwd: '/fixture/app', updatedAt: Math.floor(now / 1000) - 600 },
        { id: 'h-2', title: 'Write release notes', cwd: '/fixture/docs', updatedAt: Math.floor(now / 1000) - 3600 },
        { id: 'h-3', title: 'Investigate flaky test', cwd: '/fixture/app', updatedAt: Math.floor(now / 1000) - 86400 },
      ], nextCursor: null };
    }
    if (cmd === 'tied_exchange' && args.operation === 'room_wake_finish' && cov.has('still-waking')) {
      const result = await inner(cmd, args); window.spaceFixture.roomWaking = true; return result;
    }
    if (cmd === 'tied_room_wake' && cov.has('wake-stall')) { (window.spaceFixture.roomWakes ??= []).push(args); return hold(); }
    if (cmd === 'machine_store_load' && cov.has('group')) return { pinnedHosts: [], profiles: [
      studio,
      { host: 'lab-1.internal', name: 'Lab GPU 1', username: 'demo', port: '22', remembered: true, gatewayId: studioId },
      { host: 'lab-2.internal', name: 'Lab GPU 2', username: 'demo', port: '22', remembered: true, gatewayId: studioId },
    ] };
    return inner(cmd, args);
  };
})();
