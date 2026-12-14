import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef } from "react";
import { pollWhileVisible } from "./activity-state";
import { invoke } from "./native";
import { keepUnchanged } from "./polling-value";
import { stripActiveSpace } from "./shared-sync";

export function usePublishPairedSpaces<T extends { active?: string }>(enabled: boolean, spaces: T) {
  const payload = enabled ? JSON.stringify(stripActiveSpace(spaces)) : "";
  useEffect(() => {
    if (!payload) return;
    void invoke("lan_host_publish_spaces", { spaces: JSON.parse(payload) }).catch((error) => {
      console.warn("Could not publish the paired workspace", error);
    });
  }, [payload]);
}

export function useHostWorkspace<T>(enabled: boolean, primary: boolean, apply: (metadata: T) => void) {
  const latest = useRef(apply);
  latest.current = apply;
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let pending = false;
    let queued = false;
    let previous: T | undefined;
    async function refresh() {
      if (!active) return;
      if (pending) { queued = true; return; }
      pending = true;
      try {
        const metadata = await invoke<T>("lan_host_workspace").catch(() => undefined);
        if (active && metadata && keepUnchanged(previous, metadata) !== previous) {
          previous = metadata;
          latest.current(metadata);
        }
      } finally {
        pending = false;
        if (queued) { queued = false; void refresh(); }
      }
    }
    const listener = listen("lan-workspace-updated", () => void refresh());
    void listener.then(refresh, refresh);
    const stop = primary ? pollWhileVisible(refresh, 8000, false) : undefined;
    return () => { active = false; stop?.(); void listener.then((unlisten) => unlisten()).catch(() => {}); };
  }, [enabled, primary]);
}
