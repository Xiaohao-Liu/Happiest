import { hosted, canScheduleLocally } from "./workspace-client";
import { useEffect, useRef, useState } from "react";
import { pollWhileVisible } from "./activity-state";
import { androidClient, invoke } from "./native";

export function usePhoneWorkspace<T>(paired: boolean, ready: boolean, revision: number, interval: number,
  outgoing: () => unknown, restore: (snapshot: T) => void, sync: () => Promise<void>) {
  const [enabled, setEnabled] = useState<boolean>();
  const actions = useRef({ outgoing, restore, sync, enabled });
  actions.current = { outgoing, restore, sync, enabled };
  async function configure(value: boolean) {
    setEnabled(await invoke<boolean>("android_background_sync", { enabled: value }));
  }
  useEffect(() => {
    if (!androidClient || hosted()) return;
    let active = true;
    void invoke<boolean>("android_background_sync", { enabled: null }).then(value => {
      if (active) setEnabled(value);
    }).catch(() => { if (active) setEnabled(undefined); });
    return () => { active = false; };
  }, [paired]);

  useEffect(() => {
    if (!paired || !ready) return;
    let active = true;
    let resume = androidClient;
    let loading = false;
    async function poll() {
      if (document.hidden || loading) return;
      if (resume) {
        resume = false;
        loading = true;
        const snapshot = await invoke<T | null>("lan_background_cache", { workspace: null }).catch(() => null);
        loading = false;
        if (!active || document.hidden) return;
        if (snapshot) actions.current.restore(snapshot);
      }
      await actions.current.sync().catch(() => {});
    }
    function hidden() {
      if (!androidClient || !document.hidden) return;
      resume = true;
      if (actions.current.enabled) {
        void invoke("lan_background_cache", { workspace: actions.current.outgoing() }).catch(() => {});
      }
    }
    const stop = pollWhileVisible(() => void poll(), interval);
    window.addEventListener("online", poll);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      active = false;
      stop();
      window.removeEventListener("online", poll);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [paired, ready, revision, interval]);

  return androidClient ? { enabled, configure } : undefined;
}
