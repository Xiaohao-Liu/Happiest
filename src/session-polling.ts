import { useEffect, useRef, type MutableRefObject } from "react";
import { pollWhileVisible } from "./activity-state";
import type { SessionListing } from "./machines";

export const agentStatusRefreshInterval = 5_000;
const maxRetryInterval = 60_000;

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
    const machineIds = JSON.parse(pollingMachines) as string[];
    if (!machineIds.length) return;
    let cancelled = false;
    const pending = new Set<string>();
    const retryAt = new Map<string, number>();
    const failures = new Map<string, number>();
    function pollSessions() {
      if (document.visibilityState !== "visible" || handlers.current.controlBusy.current) return;
      const revision = handlers.current.controlRevision.current;
      const stillCurrent = () => !cancelled && revision === handlers.current.controlRevision.current && !handlers.current.controlBusy.current;
      for (const machineId of machineIds) {
        if (pending.has(machineId) || (retryAt.get(machineId) ?? 0) > Date.now()) continue;
        pending.add(machineId);
        void handlers.current.list(machineId).then((listing) => {
          retryAt.delete(machineId);
          failures.delete(machineId);
          if (stillCurrent()) handlers.current.onListing(machineId, listing);
        }).catch(() => {
          const count = (failures.get(machineId) ?? 0) + 1;
          failures.set(machineId, count);
          retryAt.set(machineId, Date.now() + Math.min(maxRetryInterval, agentStatusRefreshInterval * 2 ** (count - 1)));
          if (stillCurrent()) handlers.current.onUnreachable(machineId);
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
