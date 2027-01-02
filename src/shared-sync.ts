import { workspaceStorage as localStorage } from "./workspace-storage";
import { windowStorageKey } from "./multi-window";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const activeSpaceBaseKey = "happiest.activeSpace";

export function activeSpaceStorageKey(label?: string): string {
  if (label !== undefined) return label === "main" ? activeSpaceBaseKey : `${activeSpaceBaseKey}:${label}`;
  return windowStorageKey(activeSpaceBaseKey);
}

export function stripActiveSpace<T extends { active?: string }>(spaces: T): Omit<T, "active"> {
  const { active: _ignored, ...shared } = spaces;
  return shared;
}

export function serializeSharedSpaces<T extends { active?: string }>(spaces: T): string {
  return JSON.stringify(stripActiveSpace(spaces));
}

export function readPerWindowActiveSpace(
  items: readonly { id: string }[],
  legacyActive: string | undefined,
  defaultId = "default",
  storage: StorageLike | undefined = typeof localStorage === "undefined" ? undefined : localStorage,
  key = activeSpaceStorageKey(),
): string {
  const valid = (id: string | null | undefined): id is string => Boolean(id && items.some((item) => item.id === id));
  const saved = storage?.getItem(key) ?? null;
  if (saved !== null) {
    if (valid(saved)) return saved;
    try { storage?.setItem(key, defaultId); } catch {}
    return defaultId;
  }
  const migrated = valid(legacyActive) ? legacyActive : defaultId;
  try { storage?.setItem(key, migrated); } catch {}
  return migrated;
}

export function writePerWindowActiveSpace(
  active: string,
  storage: StorageLike | undefined = typeof localStorage === "undefined" ? undefined : localStorage,
  key = activeSpaceStorageKey(),
): boolean {
  if (!storage || storage.getItem(key) === active) return false;
  try {
    storage.setItem(key, active);
    return true;
  } catch {
    return false;
  }
}

export interface SharedSyncGuard {
  /** Write local user changes to storage and broadcast ONLY if content changed and was not just applied from a remote sync. */
  writeLocal(key: string, serialized: string): boolean;
  /** Apply remote state from storage ONLY if it differs from current local serialized state, without echoing back. */
  receiveRemote(key: string, currentSerialized: string, apply: (raw: string) => void): boolean;
}

export function createSharedSyncGuard(
  storage: StorageLike,
  broadcast: (key: string) => void,
): SharedSyncGuard {
  const applyingRemote = new Map<string, string>();
  const lastSerialized = new Map<string, string>();

  return {
    writeLocal(key: string, serialized: string): boolean {
      const remotePayload = applyingRemote.get(key);
      if (remotePayload !== undefined) {
        applyingRemote.delete(key);
        if (serialized === remotePayload) {
          lastSerialized.set(key, serialized);
          return false;
        }
      }
      if (lastSerialized.get(key) === serialized || storage.getItem(key) === serialized) {
        lastSerialized.set(key, serialized);
        return false;
      }
      storage.setItem(key, serialized);
      lastSerialized.set(key, serialized);
      broadcast(key);
      return true;
    },

    receiveRemote(key: string, currentSerialized: string, apply: (raw: string) => void): boolean {
      const incoming = storage.getItem(key);
      if (incoming === null || incoming === currentSerialized) return false;
      applyingRemote.set(key, incoming);
      lastSerialized.set(key, incoming);
      apply(incoming);
      return true;
    },
  };
}
