localStorage.clear();
window.isTauri = true;
localStorage.setItem('happiest.language', 'en');
localStorage.setItem('happiest.theme', '"dark"');
const ids = [1, 2, 3].map(i => 'codex-10000000-0000-4000-8000-00000000000' + i);
const keys = ids.map(id => JSON.stringify(['local', id]));
const sessions = ids.map((id, i) => ({ id, title: ['Alpha CLI', 'Paper CLI', 'Gamma CLI'][i], agent: 'codex', cwd: '/fixture',
  createdAt: 1, attached: false, exited: false, activity: 'idle', activitySource: 'cli' }));
const spaces = ['default', 'paper', 'last'];
localStorage.setItem('happiest.activeSpace', 'default');
localStorage.setItem('happiest.spaces', JSON.stringify({ items: spaces.map((id, i) => ({id, name: ['Alpha', 'Paper', 'Gamma'][i]})),
  active: 'default', updatedAt: 1, views: {}, ties: [], assignments: Object.fromEntries(keys.map((key, i) => [key, {space: spaces[i], session: {...sessions[i], machineId: 'local'}}])) }));
const listing = {sessions, agents: {codex: true, claude: true, antigravity: true}, tmuxInstall: null};
const source = '\\documentclass{article}\n\\begin{document}\n\\section{Retained workspace}\nA draft stays in its own space.\n\\end{document}\n';
const binding = {account: 'fixture', project: 'paper', name: 'Retained paper', writable: true, live: false};
const version = '1'.repeat(40);
function samplePdf() {
  const stream = 'BT /F1 16 Tf 60 700 Td (Retained workspace preview) Tj ET';
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  let text = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, index) => { offsets.push(text.length); text += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const start = text.length;
  text += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map(n => String(n).padStart(10, '0')+' 00000 n \n').join('')}trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n${start}\n%%EOF\n`;
  return btoa(text);
}
const pdf = samplePdf();
let callback = 0;
const handlers = new Map(), events = new Map();
window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {unregisterListener(event, id) {
  if (events.get(event) === id) events.delete(event);
  handlers.delete(id);
}};
window.spaceFixture = {ids, keys, calls: [], attachments: {}, writes: [], owners: {}, bindings: {[ids[1]]: {binding}},
  emit(event, payload) { const id = events.get(event); if (id) handlers.get(id)?.({event, id, payload}); },
  data(id, text) { this.attachments[id]?.events.onmessage({kind: 'data', data: btoa(text)}); },
};
window.__TAURI_INTERNALS__ = {metadata: {currentWindow: {label: 'main'}, currentWebview: {label: 'main'}},
  transformCallback(fn) { handlers.set(++callback, fn); return callback; }, unregisterCallback(id) { handlers.delete(id); },
  async invoke(cmd, args = {}) {
    const f = window.spaceFixture;
    f.calls.push({cmd, args});
    if (cmd === 'plugin:event|listen') { events.set(args.event, args.handler); return args.handler; }
    if (cmd === 'machine_store_load') return {profiles: [], pinnedHosts: []};
    if (cmd === 'session_removals') return [];
    if (cmd === 'local_machine') return {host: 'Fixture Mac', username: 'fixture', listing};
    if (cmd === 'list_sessions') return listing;
    if (cmd === 'ownership_snapshot') return f.owners;
    if (cmd === 'claim_session') { const owner = f.owners[args.sessionKey]; if (owner && !args.force) return owner; return f.owners[args.sessionKey] = {window: 'main', slot: args.slot}; }
    if (cmd === 'release_session') { const owner = f.owners[args.sessionKey]; if (owner?.window === 'main' && owner.slot === args.slot) delete f.owners[args.sessionKey]; return; }
    if (cmd === 'session_terminal_state') return {attached: false, windowCols: 90};
    if (cmd === 'attach') { f.attachments[args.attachmentId] = args; setTimeout(() => f.data(args.attachmentId, 'Retained pane '+args.slot+'\r\n'), 10); return; }
    if (cmd === 'detach') { delete f.attachments[args.attachmentId]; return; }
    if (cmd === 'terminal_input') { f.writes.push(args); return; }
    if (cmd === 'lan_phone_status') return {paired: false};
    if (cmd === 'lan_host_status') return {active: false, devices: 0, clients: []};
    if (cmd === 'todos_models') return {codex: 'missing', claude: 'missing'};
    if (cmd === 'overleaf_ui') {
      const op = args.operation;
      if (op.kind === 'bindings') return f.bindings;
      if (op.kind === 'tree') return {version, files: [{path: 'main.tex', text: true}], suggestions: []};
      if (op.kind === 'read') return {version, text: source};
      if (op.kind === 'compile') return {version, sourceVersion: version, pdfRevision: 'pdf-1', stale: false, log: '', pdf: op.known === 'pdf-1' ? undefined : pdf};
      return null;
    }
    if (cmd === 'machine_status') return {os: 'Fixture OS', arch: 'arm64', cores: 8, uptime: 60, load: 0, memoryTotal: 17179869184, memoryUsed: 1073741824, gpus: []};
    if (cmd === 'remote_directory') return {path: '/fixture', partial: false, entries: []};
    if (cmd === 'can_remember_credentials') return true;
    return null;
  },
};
