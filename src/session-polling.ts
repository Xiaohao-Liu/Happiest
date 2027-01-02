import { useEffect, useRef, type MutableRefObject } from "react";
import { pollWhileVisible } from "./activity-state";
import type { SessionListing } from "./machines";
import { isVeryHappyRateLimit } from "./very-happy-client";
import { networkPace } from "./network-pace";

export const agentStatusRefreshInterval = 5_000;
const maxRetryInterval = 60_000;
const veryHappyRefreshInterval = 30_000;

export function shouldMarkMachineUnreachable(machineId: string, error: unknown) {
  return !(machineId.startsWith("vh:") && isVeryHappyRateLimit(error));
}

type Handlers = {
  list: (machineId: string) => Promise<SessionListing>;
  onListing: (machineId: string, listing: SessionListing) => void;
  onUnreachable: (machineId: string) => void;
  /** Polls pause while a connect or attach is in flight, and results from before it are dropped. */
  controlBusy: MutableRefObject<boolean>;
  controlRevision: MutableRefObject<number>;
};

/** Refreshes session listings for connected machines, backing off from unreachable ones. */
export function useSessionPolling(pollingMachines: string, latest: Handlers) {
  const handlers = useRef(latest);
  handlers.current = latest;
  useEffect(() => {
    const ids = JSON.parse(pollingMachines) as string[];
    const machines = ids.map(id => ({ id, interval: id.startsWith("vh:") ? veryHappyRefreshInterval : agentStatusRefreshInterval }));
    if (!machines.length) return;
    let cancelled = false;
    const pending = new Set<string>();
    const retryAt = new Map(machines.map(({ id, interval }) => [id, Date.now() + interval]));
    const failures = new Map<string, number>();
    function pollSessions() {
      if (document.visibilityState !== "visible" || handlers.current.controlBusy.current) return;
      const revision = handlers.current.controlRevision.current;
      const stillCurrent = () => !cancelled && revision === handlers.current.controlRevision.current && !handlers.current.controlBusy.current;
      for (const { id: machineId, interval } of machines) {
        if (pending.has(machineId) || (retryAt.get(machineId) ?? 0) > Date.now()) continue;
        pending.add(machineId);
        void handlers.current.list(machineId).then((listing) => {
          retryAt.set(machineId, Date.now() + interval * networkPace.state().factor);
          failures.delete(machineId);
          if (stillCurrent()) handlers.current.onListing(machineId, listing);
        }).catch((error) => {
          const count = (failures.get(machineId) ?? 0) + 1;
          failures.set(machineId, count);
          const limited = !shouldMarkMachineUnreachable(machineId, error);
          const delay = limited ? maxRetryInterval : Math.min(maxRetryInterval, interval * 2 ** (count - 1));
          retryAt.set(machineId, Date.now() + delay);
          if (stillCurrent() && !limited) handlers.current.onUnreachable(machineId);
        }).finally(() => pending.delete(machineId));
      }
    }
    function reconnect() {
      retryAt.clear();
      failures.clear();
      pollSessions();
    }
    const stop = pollWhileVisible(pollSessions, agentStatusRefreshInterval, false);
    window.addEventListener("online", reconnect);
    return () => {
      cancelled = true;
      stop();
      window.removeEventListener("online", reconnect);
    };
  }, [pollingMachines]);
}
