import { useEffect, useRef, useSyncExternalStore } from "react";
import { hosted, invoke, viewOnlyWorkspace, workspaceState, watchWorkspace } from "./workspace-client";
import { storageChanged } from "./workspace-storage";

export function useWorkspaceAccess() {
  const online = useSyncExternalStore(watchWorkspace, () => workspaceState().online);
  return { offline: !online, writable: online && !viewOnlyWorkspace() };
}

export function useWorkspaceSync(update: (key: string) => void, reconnect: () => Promise<void>) {
  const latest = useRef({ update, reconnect });
  latest.current = { update, reconnect };
  useEffect(() => {
    if (!hosted()) return;
    const receive = (event: Event) => latest.current.update((event as CustomEvent<string>).detail);
    const resume = () => void latest.current.reconnect().catch(() => {});
    window.addEventListener(storageChanged, receive);
    window.addEventListener("workspace-reconnected", resume);
    return () => {
      window.removeEventListener(storageChanged, receive);
      window.removeEventListener("workspace-reconnected", resume);
    };
  }, []);
}

/** A lease expires even if a reviewer sleeps, quits or loses connectivity. */
export function useReviewLease(settings: string | null, messages: Set<string>) {
  useEffect(() => {
    if (!hosted() || viewOnlyWorkspace()) return;
    let previous = "";
    const send = (renew = false) => {
      if (!workspaceState().online) { previous = ""; return; }
      const ids = settings ? ["*"] : Array.from(messages).slice(0, 128);
      const signature = ids.join(",");
      if (signature === previous && (!renew || !signature)) return;
      previous = signature;
      void invoke("workspace_review", { ids }).catch(() => { previous = ""; });
    };
    const changed = () => queueMicrotask(() => send());
    const resume = () => send(true);
    send();
    const timer = window.setInterval(() => send(true), 3200);
    window.addEventListener("happiest-review-change", changed);
    window.addEventListener("workspace-reconnected", resume);
    document.addEventListener("focusin", changed);
    document.addEventListener("click", changed);
    return () => {
      clearInterval(timer);
      window.removeEventListener("happiest-review-change", changed);
      window.removeEventListener("workspace-reconnected", resume);
      document.removeEventListener("focusin", changed);
      document.removeEventListener("click", changed);
      if (previous) void invoke("workspace_review", { ids: [] }).catch(() => {});
    };
  }, [settings, messages]);
}
