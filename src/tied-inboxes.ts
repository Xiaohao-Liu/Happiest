import { useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from "react";
import { pollWhileVisible } from "./activity-state";
import { endpointId, type Profile, type SessionListing } from "./machines";
import { inboxReadState, type ReadState } from "./rooms-data";
import { keepUnchanged } from "./polling-value";
import { readTiedInbox, type TiedInbox, type TiedObservation, type TiedRegistration } from "./tied-exchange";
import type { TiedGroup } from "./tied-sessions";

type Assignments = Record<string, { session: { id: string; machineId: string } }>;

export function tiedRegistration(group: TiedGroup, assignments: Assignments): TiedRegistration | undefined {
    const ids = new Map(group.members.map(({ key }) => [key, assignments[key]?.session.id]));
    if ([...ids.values()].some((id) => !id)) return;
    const members = Object.fromEntries(group.members.map(({ key, role }) => [ids.get(key)!, role]));
    const routes = group.routes?.map(({ from, to }) => ({ from: ids.get(from)!, to: ids.get(to)! })) ?? null;
    return { members, routes };
  }
export function useTiedInboxes({ ties, assignments, connectedProfiles, tiedSettingsId, tiedInboxes, tiedInboxRevision, currentListings, setTiedInboxes, useMacRelay }: {
  ties: TiedGroup[]; assignments: Assignments; connectedProfiles: Profile[]; tiedSettingsId: string | null;
  tiedInboxes: Record<string, TiedInbox>; tiedInboxRevision: RefObject<number>;
  useMacRelay: boolean; currentListings: RefObject<Record<string, SessionListing>>; setTiedInboxes: Dispatch<SetStateAction<Record<string, TiedInbox>>>;
}) {
  const exchangeTargets = JSON.stringify(ties.flatMap((group) => {
    const first = group.members[0];
    const machineId = first && assignments[first.key]?.session.machineId;
    const machine = connectedProfiles.find((profile) => endpointId(profile) === machineId);
    const registration = tiedRegistration(group, assignments);
    const throughMac = !machine && useMacRelay;
    return machineId && registration && (machine || throughMac) ? [{ machine, machineId, id: group.id, registration, throughMac }] : [];
  }));
  // Keep timestamps out of inbox equality: a successful unchanged poll must not repaint the workbench.
  const roomReads = useRef(new Map<string, ReadState>());
  const request = useRef<() => Promise<number>>(async () => 0);
  // The open settings refresh every two seconds while duties or Monitor's route draft are being written.
  const edited = tiedSettingsId ? tiedInboxes[tiedSettingsId] : undefined;
  const routesDraft = edited?.coordination?.routesProposal;
  const dutiesUpdating = Boolean(edited?.projectMemory?.pending || (routesDraft?.pending && Date.now() / 1000 - (routesDraft.at ?? 0) < 420));
  useEffect(() => {
    let mounted = true;
    let inFlight: Promise<number> | undefined;
    const targets = JSON.parse(exchangeTargets) as { machine?: Profile; machineId: string; id: string; registration: TiedRegistration; throughMac: boolean }[];
    const currentIds = new Set(ties.map(group => group.id));
    for (const id of roomReads.current.keys()) if (!currentIds.has(id)) roomReads.current.delete(id);
    if (targets.length === 0) { request.current = async () => ties.length; return; }
    function refresh(editedOnly = false) {
      if (!mounted || inFlight || document.visibilityState !== "visible") return;
      inFlight = read(editedOnly).finally(() => { inFlight = undefined; });
      return inFlight;
    }
    async function read(editedOnly: boolean) {
      const revision = tiedInboxRevision.current;
      const requested = editedOnly ? targets.filter(({ id }) => id === tiedSettingsId) : targets;
      const inboxes = await Promise.allSettled(requested.map(async ({ machine, machineId, id, registration, throughMac }) => {
        const observed: Record<string, TiedObservation> = {};
        const listing = currentListings.current[machineId];
        if (listing) {
          const sessions = new Map(listing.sessions.map((session) => [session.id, session]));
          for (const member of Object.keys(registration.members)) {
            const session = sessions.get(member);
            if (!session || session.exited) observed[member] = ["offline"];
            else if (session.activitySource === "cli" && session.activity && session.activity !== "unknown") {
              observed[member] = [session.activity, session.completionToken];
            }
          }
        }
        const page = await readTiedInbox(machine, machineId, id, registration, id === tiedSettingsId, observed, throughMac);
        return [id, page, Math.floor(Date.now() / 1000)] as const;
      }));
      if (!mounted || revision !== tiedInboxRevision.current) return ties.length;
      inboxes.forEach((result, index) => {
        const id = requested[index].id;
        const success = result.status === "fulfilled" && !result.value[1].readFailed ? result.value : undefined;
        roomReads.current.set(id, inboxReadState(roomReads.current.get(id), success?.[1], success?.[2] ?? 0));
      });
      setTiedInboxes(current => {
        const next = { ...current };
        for (const [index, result] of inboxes.entries()) {
          if (result.status !== "fulfilled") {
            const id = requested[index].id;
            if (current[id]) next[id] = { ...current[id], readFailed: true };
            continue;
          }
          const [id, page] = result.value;
          next[id] = page.readFailed ? { ...page, room: current[id]?.room } : page;
        }
        return keepUnchanged(current, next);
      });
      return ties.length - inboxes.filter(result => result.status === "fulfilled" && !result.value[1].readFailed).length;
    }
    request.current = async () => {
      if (inFlight) await inFlight;
      return refresh() ?? inFlight ?? ties.length;
    };
    const stop = pollWhileVisible(() => refresh(), 8_000);
    const stopProgress = dutiesUpdating ? pollWhileVisible(() => refresh(true), 2_000) : undefined;
    return () => { mounted = false; stop(); stopProgress?.(); };
  }, [exchangeTargets, tiedSettingsId, dutiesUpdating, ties.length]);
  return { refreshInboxes: () => request.current(), roomReads: roomReads.current };
}
