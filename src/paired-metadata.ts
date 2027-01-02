import type { Dispatch, RefObject, SetStateAction } from "react";
import { endpointId, sessionKey, type Profile } from "./machines";
import { newerPin, type SessionRecord, type RecentSession, type PinRecord } from "./session-pins";
import type { SessionDetails } from "./preferences";
import { remapSessionKey, sharedSpacesEqual } from "./space-mapping";
import { mergeWorkspaceTies, pruneRemovedSessions, type Spaces } from "./spaces";
import { keepUnchanged } from "./polling-value";
import { workspaceStorage as localStorage } from "./workspace-storage";

export const collapsedGroupsKey = "happiest.collapsedGroups";
export const pinnedGroupsKey = "happiest.pinnedGroups";
export type SharedSpaces = Spaces<SessionRecord> & { collapsedGroups: string[]; pinnedGroups: string[] };
export type WorkspaceMetadata = { profiles: Omit<Profile, "remembered">[]; recent: RecentSession[]; pins?: PinRecord[]; spaces?: SharedSpaces; sessionRemovals?: string[];
  machineRemovals?: Record<string, number> };
/** Machine id -> removal time. A profile stays only if it was saved after its removal. */
export type MachineRemovals = Record<string, number>;
export const machineRemovalsKey = "happiest.machineRemovals";
export const removedMachine = (removals: MachineRemovals, profile: Pick<Profile, "updatedAt">, id: string) =>
  removals[id] !== undefined && (profile.updatedAt ?? 0) <= removals[id]!;
export type PhonePair = { paired: boolean; address?: string; displayName?: string; sameMac?: boolean };
export type WorkspaceSync = WorkspaceMetadata & {
  details: Record<string, SessionDetails>;
  sessionCatalog?: Record<string, SessionRecord[]>;
  mac?: { name: string; username: string; address?: string; terminalAccess?: boolean; sessions: RecentSession[] };
};

type SetState<T> = Dispatch<SetStateAction<T>>;
type WorkspaceStore = {
  sharedSpacesRef: RefObject<SharedSpaces>; currentMacProfile: RefObject<string>;
  setSpaces: SetState<Spaces<SessionRecord>>; setCollapsedGroups: SetState<string[]>; setPinnedGroups: SetState<string[]>;
  acknowledgedPins: RefObject<Map<string, PinRecord>>; setPinRecords: SetState<Record<string, PinRecord>>;
  currentMachineRemovals: RefObject<MachineRemovals>; setMachineRemovals: SetState<MachineRemovals>;
  setProfiles: SetState<Profile[]>; setRecent: SetState<RecentSession[]>;
};

export function mergePairedMetadata(incoming: WorkspaceMetadata, {
  sharedSpacesRef, currentMacProfile, setSpaces, setCollapsedGroups, setPinnedGroups, acknowledgedPins,
  setPinRecords, currentMachineRemovals, setMachineRemovals, setProfiles, setRecent,
}: WorkspaceStore) {
  const previous = sharedSpacesRef.current;
  const removed = new Set([...(previous.sessionRemovals ?? []), ...(incoming.sessionRemovals ?? [])]);
  const latestSpaces = incoming.spaces
    ? mergeWorkspaceTies(pruneRemovedSessions(previous, removed), incoming.spaces)
    : incoming.sessionRemovals?.length ? pruneRemovedSessions(previous, removed) : undefined;
  const removedPins = new Set((latestSpaces?.sessionRemovals ?? [...removed])
    .map((key) => remapSessionKey(key, currentMacProfile.current, "local")));
  if (latestSpaces && !sharedSpacesEqual(latestSpaces, sharedSpacesRef.current)) {
    latestSpaces.sessionRemovals = keepUnchanged(previous.sessionRemovals, latestSpaces.sessionRemovals);
    const { collapsedGroups, pinnedGroups, ...localSpaces } = latestSpaces;
    sharedSpacesRef.current = latestSpaces;
    setSpaces((current) => {
      const withRemovals = pruneRemovedSessions(localSpaces, current.sessionRemovals ?? []);
      withRemovals.sessionRemovals = keepUnchanged(current.sessionRemovals, withRemovals.sessionRemovals);
      return withRemovals;
    });
    setCollapsedGroups(collapsedGroups);
    setPinnedGroups(pinnedGroups);
    localStorage.setItem(collapsedGroupsKey, JSON.stringify(collapsedGroups));
    localStorage.setItem(pinnedGroupsKey, JSON.stringify(pinnedGroups));
  }
  if (Array.isArray(incoming.pins)) {
    for (const pin of incoming.pins) {
      const key = sessionKey(pin);
      if (!removedPins.has(key) && newerPin(pin, acknowledgedPins.current.get(key))) acknowledgedPins.current.set(key, pin);
    }
    setPinRecords((current) => {
      let next = current;
      for (const pin of incoming.pins ?? []) {
        const key = sessionKey(pin);
        if (!removedPins.has(key) && newerPin(pin, next[key])) {
          if (next === current) next = { ...current };
          next[key] = pin;
        }
      }
      return next;
    });
  }
  const removals = { ...currentMachineRemovals.current };
  let removalsChanged = false;
  for (const [id, removedAt] of Object.entries(incoming.machineRemovals ?? {})) {
    if (typeof removedAt === "number" && removedAt > (removals[id] ?? 0)) {
      removals[id] = removedAt;
      removalsChanged = true;
    }
  }
  if (removalsChanged) {
    currentMachineRemovals.current = removals;
    setMachineRemovals(removals);
  }
  setProfiles((current) => {
    const next = new Map(current.map((item) => [endpointId(item), item]));
    let changed = false;
    for (const [key, profile] of next) {
      if (!profile.local && !profile.syncMac && removedMachine(removals, profile, key)) {
        next.delete(key);
        changed = true;
      }
    }
    for (const profile of incoming.profiles) {
      if (profile.local) continue;
      const key = endpointId(profile);
      if (removedMachine(removals, profile, key)) continue;
      const existing = next.get(key);
      if (!existing || (profile.updatedAt ?? 0) > (existing.updatedAt ?? 0)) {
        next.set(key, { ...profile, remembered: Boolean(existing?.remembered) });
        changed = true;
      } else if (profile.syncMac && !existing.syncMac) {
        next.set(key, { ...existing, syncMac: true });
        changed = true;
      }
    }
    return changed ? Array.from(next.values()) : current;
  });
  setRecent((current) => {
    const next = new Map(current.map((item) => [sessionKey(item), item]));
    let changed = false;
    for (const item of incoming.recent) {
      if (removed.has(sessionKey(item)) || (next.get(sessionKey(item))?.lastOpenedAt ?? 0) >= item.lastOpenedAt) continue;
      next.set(sessionKey(item), item);
      changed = true;
    }
    return changed ? Array.from(next.values()).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt).slice(0, 64) : current;
  });
}
