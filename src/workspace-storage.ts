import { scopedKey, sharedKey, sharedWorkspaceKeys, type SharedValues } from "./workspace-keys";

/** Window state is isolated from other hosts. Shared data is read from this
 * window's last server snapshot. A second WebView writing its cache can never
 * silently advance our compare-and-set baseline. */
type Patch = (key: string, before: string | null, value: string | null) => Promise<{ value: string | null }>;
export const storageChanged = "happiest-workspace-update";
const changed = (key: string, value: string | null) => {
  window.dispatchEvent(new CustomEvent(storageChanged, { detail: key }));
  window.dispatchEvent(new StorageEvent("storage", { key, newValue: value }));
};

export class WorkspaceStorage implements Storage {
  private prefix = "";
  private values: SharedValues = {};
  private writing = new Map<string, Promise<void>>();
  private dirty = new Set<string>();
  private write?: Patch;
  private writable = () => true;
  constructor(private readonly storage: () => Storage = () => localStorage,
    private readonly notify = changed, private readonly report: (reason: unknown) => void = () => {}) {}
  select(id: string, write?: Patch, writable = () => true) {
    if (this.writing.size) throw Error("正在保存，请稍后切换工作区。");
    this.writable = writable;
    this.prefix = id ? "happiest.remote." + id + "." : "";
    this.write = write;
    this.values = {};
    for (const key of new Set([...sharedWorkspaceKeys, ...this.keys(true).filter(sharedKey)])) {
      const value = this.storage().getItem(this.full(key));
      if (value != null) this.values[key] = value;
    }
  }
  private full(key: string) {
    return this.prefix && scopedKey(key) ? this.prefix + key : key;
  }
  private keys(cacheOnly = false) {
    const source = this.storage(), keys: string[] = [];
    const entries = typeof source.key === "function" ? Array.from({ length: source.length }, (_, i) => source.key(i)) : Object.keys(source);
    for (const key of entries) {
      if (!key) continue;
      if (this.prefix && key.startsWith(this.prefix)) keys.push(key.slice(this.prefix.length));
      else if (!key.startsWith("happiest.remote.") && (!this.prefix || !scopedKey(key))) keys.push(key);
    }
    if (this.prefix && !cacheOnly) return [...new Set([...keys.filter(key => !sharedKey(key)), ...Object.keys(this.values)])];
    return keys;
  }
  keysWithPrefix(prefix: string) { return this.keys().filter(key => key.startsWith(prefix)); }
  get length() { return this.keys().length; }
  key(index: number) { return this.keys()[index] ?? null; }
  getItem(key: string) {
    if (this.prefix && sharedKey(key)) return this.values[key] ?? null;
    return this.storage().getItem(this.full(key));
  }
  clear() { for (const key of this.keys()) this.removeItem(key); }
  removeItem(key: string) { this.put(key, null); }
  setItem(key: string, value: string) { this.put(key, String(value)); }
  private save(key: string, value: string | null) {
    if (value == null) delete this.values[key];
    else this.values[key] = value;
    try { this.cache(key, value); } catch { /* Memory and the host are authoritative even with a full WebView cache. */ }
  }
  private cache(key: string, value: string | null) {
    const storage = this.storage();
    if (value == null) storage.removeItem(this.full(key));
    else storage.setItem(this.full(key), value);
  }
  private put(key: string, value: string | null) {
    if (!this.prefix || !sharedKey(key)) return this.cache(key, value);
    const before = this.getItem(key);
    if (before === value || !this.write || !this.writable()) return;
    this.save(key, value);
    this.dirty.add(key);
    if (this.writing.has(key)) return;
    const task = Promise.resolve().then(() => this.flushKey(key, before));
    this.writing.set(key, task);
  }
  private async flushKey(key: string, before: string | null) {
    try {
      while (this.dirty.delete(key)) {
        const value = this.getItem(key);
        if (value === before) continue;
        try {
          const saved = await this.write!(key, before, value);
          // The next edit was based on what we sent, not on a merged value that
          // the UI hasn't seen. The server can re-merge independent changes.
          before = value;
          if (!this.dirty.has(key) && value !== saved.value) {
            this.save(key, saved.value);
            this.notify(key, saved.value);
          }
        } catch (error) {
          this.dirty.delete(key);
          this.save(key, before);
          this.notify(key, before);
          this.report(error);
        }
      }
    } finally {
      // Finish synchronously with the last dirty check. A promise .finally()
      // would leave a microtask gap where a new keystroke could be orphaned.
      this.writing.delete(key);
    }
  }
  async flush() { while (this.writing.size) await Promise.all(this.writing.values()); }
  apply(values: SharedValues, initial = false) {
    let skipped = false;
    for (const key of new Set([...sharedWorkspaceKeys, ...Object.keys(this.values), ...Object.keys(values).filter(sharedKey)])) {
      if (this.writing.has(key)) { skipped = true; continue; }
      const value = values[key] ?? null;
      if (value === this.getItem(key)) continue;
      this.save(key, value);
      if (!initial) this.notify(key, value);
    }
    return !skipped;
  }
  get pending() { return this.writing.size > 0; }
}

export const workspaceStorage = new WorkspaceStorage(undefined, undefined, reason => {
  window.dispatchEvent(new CustomEvent("happiest-workspace-error", { detail: reason }));
});
