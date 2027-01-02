import { workspaceStorage as localStorage } from "./workspace-storage";
import { useEffect, useRef, useState } from "react";
import { readPreference } from "./preferences";

type Sample = {
  key: string;
  space: string;
  state?: "running" | "background" | "waiting" | "idle" | "exited";
  token?: string;
};

const pendingKey = "happiest.unseenSpaceCompletions";

export function useSpaceActivity(samples: Sample[], active: string, spaceIds: string[]) {
  const [unseen, setUnseen] = useState(() => {
    const saved = readPreference<unknown>(pendingKey, []);
    return new Set(Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string") : []);
  });
  const previous = useRef(new Map<string, Sample>());
  const [visible, setVisible] = useState(document.visibilityState === "visible");
  useEffect(() => {
    const onVisibility = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    const next = new Map<string, Sample>();
    const finished = new Set<string>();
    for (const sample of samples) {
      const before = previous.current.get(sample.key);
      if (!sample.state) {
        if (before) next.set(sample.key, before);
        continue;
      }
      if (before && (sample.state === "idle" || sample.state === "exited") &&
        (before.state === "running" || before.state === "waiting" || before.state === "background" ||
          (sample.state === "idle" && sample.token && sample.token !== before.token))) {
        finished.add(sample.space);
      }
      next.set(sample.key, { ...sample, token: (sample.state === "idle" ? sample.token : undefined) || before?.token });
    }
    previous.current = next;
    if (!finished.size && (!visible || !unseen.has(active)) && [...unseen].every((id) => spaceIds.includes(id))) return;
    setUnseen((current) => {
      const pending = new Set([...current, ...finished].filter((id) => spaceIds.includes(id) && (!visible || id !== active)));
      return pending.size === current.size && [...pending].every((id) => current.has(id)) ? current : pending;
    });
  }, [active, samples, spaceIds, unseen, visible]);

  useEffect(() => { localStorage.setItem(pendingKey, JSON.stringify([...unseen])); }, [unseen]);

  const running = new Set(samples.filter(({ state }) => state === "running").map(({ space }) => space));
  const waiting = new Set(samples.filter(({ state }) => state === "waiting").map(({ space }) => space));
  return { running, waiting, unseen };
}
