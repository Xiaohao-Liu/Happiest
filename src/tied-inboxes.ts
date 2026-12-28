import { useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from "react";
import { pollWhileVisible } from "./activity-state";
import { endpointId, type Profile, type SessionListing } from "./machines";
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
  const request = useRef<() => Promise<number>>(async () => 0);
  // The open settings refresh every two seconds while duties or Monitor's route draft are being written.
  const edited = tiedSettingsId ? tiedInboxes[tiedSettingsId] : undefined;
  const routesDraft = edited?.coordination?.routesProposal;
  const dutiesUpdating = Boolean(edited?.projectMemory?.pending || (routesDraft?.pending && Date.now() / 1000 - (routesDraft.at ?? 0) < 420));
  useEffect(() => {
    let mounted = true;
    let inFlight: Promise<number> | undefined;
    const targets = JSON.parse(exchangeTargets) as { machine?: Profile; machineId: string; id: string; registration: TiedRegistration; throughMac: boolean }[];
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
        return [id, await readTiedInbox(machine, machineId, id, registration, id === tiedSettingsId, observed, throughMac)] as const;
      }));
      if (mounted && revision === tiedInboxRevision.current) setTiedInboxes((current) => keepUnchanged(current, {
        ...current, ...Object.fromEntries(inboxes.flatMap((result) => result.status === "fulfilled" ? [result.value] : [])),
      }));
      if (!mounted || revision !== tiedInboxRevision.current) return ties.length;
      return ties.length - inboxes.filter(result => result.status === "fulfilled").length;
    }
    request.current = async () => {
      if (inFlight) await inFlight;
      return refresh() ?? inFlight ?? ties.length;
    };
    const stop = pollWhileVisible(() => refresh(), 8_000);
    const stopProgress = dutiesUpdating ? pollWhileVisible(() => refresh(true), 2_000) : undefined;
    return () => { mounted = false; stop(); stopProgress?.(); };
  }, [exchangeTargets, tiedSettingsId, dutiesUpdating, ties.length]);
  return () => request.current();
}
