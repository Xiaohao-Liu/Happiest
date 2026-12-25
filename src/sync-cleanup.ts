import { sessionKey } from "./machines";
import type { SessionRecord } from "./session-pins";
import type { SessionDetails } from "./preferences";

export type SyncedSessionData = { details?: Record<string,SessionDetails>; sessionCatalog?: Record<string,SessionRecord[]>; pendingLegacyRemovalKeys?: string[] };

export function withoutRemovedKeys<T>(values: Record<string, T>, removed: ReadonlySet<string>) {
  return Object.keys(values).some((key) => removed.has(key))
    ? Object.fromEntries(Object.entries(values).filter(([key]) => !removed.has(key)))
    : values;
}

export function withoutRemovedSessions<T extends { machineId: string; id: string }>(values: T[], removed: ReadonlySet<string>) {
  return values.some((item) => removed.has(sessionKey(item))) ? values.filter((item) => !removed.has(sessionKey(item))) : values;
}

export function cleanSyncedSessions(data: SyncedSessionData, removed: ReadonlySet<string>): SyncedSessionData {
  return {
    pendingLegacyRemovalKeys: data.pendingLegacyRemovalKeys,
    details: data.details && withoutRemovedKeys(data.details, removed),
    sessionCatalog: data.sessionCatalog && Object.fromEntries(Object.entries(data.sessionCatalog)
      .map(([machine, sessions]) => [machine, withoutRemovedSessions(sessions, removed)])),
  };
}
