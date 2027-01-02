/** How the network feels to the workbench (T-10). Remote calls report how long they took; while they are slow or
 * failing, background polling stretches out, and while the user waits on a listing or a preview, polls step aside. */

export type PaceState = { slow: boolean; factor: number; waiting: number };

/** Commands that cross the network to an SSH machine or the paired Mac. */
export const remoteCommand = (name: string) =>
  /^(list_sessions|remote_|lan_phone_call|lan_mac_|session_|tied_exchange|agent_usage|machine_resources)/.test(name);

const slowAverage = 1_500;
const fastAverage = 700;
const slowFactor = 3;
/** A poll waits at most this long for foreground requests before it runs anyway. */
export const maxDeferral = 10_000;

export class NetworkPace {
  private average = 0;
  private failures = 0;
  private waiting = 0;
  private slow = false;
  private listeners = new Set<() => void>();

  /** One finished remote call. A timeout or a dropped link counts as a slow sample as well as a failure. */
  record(ms: number, outcome: "ok" | "error" | "network") {
    const sample = outcome === "network" ? Math.max(ms, slowAverage * 2) : ms;
    if (outcome !== "error") this.average = this.average ? this.average * 0.7 + sample * 0.3 : sample;
    this.failures = outcome === "network" ? Math.min(this.failures + 1, 5) : outcome === "ok" ? 0 : this.failures;
    // Hysteresis: become slow above 1.5 s or after two dropped calls, recover below 0.7 s.
    const slow = this.slow ? this.average > fastAverage || this.failures >= 2 : this.average > slowAverage || this.failures >= 2;
    if (slow !== this.slow) { this.slow = slow; this.emit(); }
  }

  /** Marks a request the user is looking at; background polls defer while any is open. */
  begin() {
    this.waiting++;
    this.emit();
    let ended = false;
    return () => { if (ended) return; ended = true; this.waiting--; this.emit(); };
  }

  state(): PaceState {
    return { slow: this.slow, factor: this.slow ? slowFactor : 1, waiting: this.waiting };
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private emit() { for (const listener of this.listeners) listener(); }
}

export const networkPace = new NetworkPace();

/** Errors that mean the link, not the request, failed: worth a retry and a slower pace. */
export function networkFailure(error: unknown) {
  const text = typeof error === "string" ? error : error && typeof error === "object" && "message" in error ? String(error.message) : "";
  return /超时|断开|中断|无法连接|timed? ?out|timeout|disconnect|unreachable|reset|closed|SyncUnavailable/i.test(text)
    || !!(error && typeof error === "object" && "kind" in error && /unavailable|network/i.test(String(error.kind)));
}

/** Times a remote call and reports it. */
export async function paced<T>(name: string, call: () => Promise<T>, pace = networkPace): Promise<T> {
  if (!remoteCommand(name)) return call();
  const start = performance.now();
  try {
    const value = await call();
    pace.record(performance.now() - start, "ok");
    return value;
  } catch (error) {
    pace.record(performance.now() - start, networkFailure(error) ? "network" : "error");
    throw error;
  }
}
