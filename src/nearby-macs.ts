import { useEffect, useState } from "react";
import { pollWhileVisible } from "./activity-state";
import { keepUnchanged } from "./polling-value";
import { invoke } from "./native";

export type NearbyMac = { host: string; name: string };

/** Lists Happiest Macs advertising on the local subnet, for Android's machine list. */
export function useNearbyMacs(enabled: boolean) {
  const [nearby, setNearby] = useState<NearbyMac[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let pending = false;
    async function discover() {
      if (!alive || pending || document.visibilityState !== "visible") return;
      pending = true;
      try {
        const machines = await invoke<NearbyMac[]>("discover_macs");
        if (alive && Array.isArray(machines)) setNearby((previous) => keepUnchanged(previous, machines));
      } catch {
        // Manual SSH entry is available on networks that block UDP discovery.
      } finally {
        pending = false;
      }
    }
    const stop = pollWhileVisible(discover, 12_000);
    window.addEventListener("online", discover);
    return () => {
      alive = false;
      stop();
      window.removeEventListener("online", discover);
    };
  }, [enabled]);
  return nearby;
}
