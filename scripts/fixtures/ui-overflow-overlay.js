// Overrides for scripts/audit-ui-overflow.mjs, loaded after space-workspaces.js. Made-up data only.
// ?machines=N saves N remote machines (Settings → Machines); ?files=N lists N entries in file details.
(() => {
  const query = new URLSearchParams(location.search);
  const machines = Number(query.get('machines') || 0), files = Number(query.get('files') || 0);
  if (!machines && !files) return;
  const inner = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
  window.__TAURI_INTERNALS__.invoke = async (cmd, args = {}) => {
    if (cmd === 'machine_store_load' && machines) {
      const loaded = await inner(cmd, args) || { profiles: [], pinnedHosts: [] };
      const extra = Array.from({ length: machines }, (_, i) => ({ host: `box-${i + 1}.example.test`, name: `Box ${i + 1}`, username: 'demo', port: '22', remembered: true }));
      return { ...loaded, profiles: [...(loaded.profiles || []), ...extra] };
    }
    if (cmd === 'remote_directory' && files) return { path: '/fixture', partial: false, entries: Array.from({ length: files }, (_, i) =>
      ({ name: i < 3 ? `folder-${i + 1}` : `notes-${i + 1}.md`, path: `/fixture/${i < 3 ? 'folder-' : 'notes-'}${i + 1}${i < 3 ? '' : '.md'}`, kind: i < 3 ? 'directory' : 'file', size: 64 * i, modifiedAt: null })) };
    return inner(cmd, args);
  };
})();
