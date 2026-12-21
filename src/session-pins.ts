import { endpointId, readProfiles, sessionKey, type Session } from "./machines";
import { readPreference } from "./preferences";

type PinnedSession = Session & { machineId: string };
export type SessionRecord = Pick<PinnedSession, "machineId" | "id" | "agentSessionId" | "title" | "cwd" | "agent" | "createdAt">;
export type PinRecord = SessionRecord & { pinned: boolean; updatedAt: number };
export type RecentSession = SessionRecord & { lastOpenedAt: number };
const pinnedSessionsKey = "happiest.pinnedSessions";
export const pinRecordsKey = "happiest.pinRecords";

export function newerPin(next: PinRecord, current: PinRecord | undefined) {
  return !current || next.updatedAt > current.updatedAt ||
    (next.updatedAt === current.updatedAt && !next.pinned && current.pinned);
}

export function readPinRecords(): Record<string, PinRecord> {
  const records = readPreference<Record<string, PinRecord> | null>(pinRecordsKey, null);
  if (records) return records;
  const aliases = new Set(readProfiles().filter((profile) => profile.syncMac).map(endpointId));
  const legacy = readPreference<PinnedSession[]>(pinnedSessionsKey, []);
  if (!Array.isArray(legacy)) return {};
  return Object.fromEntries(legacy.flatMap((entry) => {
    if (!entry || typeof entry.id !== "string" || typeof entry.machineId !== "string") return [];
    const { machineId, id, title, cwd, agent, createdAt } = entry;
    const pin = { machineId: aliases.has(machineId) ? "local" : machineId, id, title, cwd, agent, createdAt, pinned: true, updatedAt: 1 };
    return [[sessionKey(pin), pin]];
  }));
}
