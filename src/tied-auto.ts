import { useEffect, useRef } from "react";
import type { TiedInbox, TiedMessage } from "./tied-exchange";
import type { TiedGroup } from "./tied-sessions";
import { bridgeRiskParts, relayPaths } from "./tied-bridge-risk";

type Candidate = { group: TiedGroup; message: TiedMessage };

export function autoCandidates(groups: TiedGroup[], requests: (group: TiedGroup) => TiedMessage[], inboxes?: Record<string, TiedInbox>) {
  const enabled = groups.filter((group) => group.autoMode !== false);
  const candidates: Candidate[] = [];
  for (const group of enabled) {
    for (const message of requests(group)) {
      const bridge = message.bridge;
      if (message.receipt || bridge?.blocked) continue;
      const destination = bridge?.targetGroup ?? group.id;
      const flow = inboxes?.[destination]?.coordination?.workflow;
      // Only the current assignee may receive automatic fills in a guided group.
      // A gate pauses automatic delivery. Explicit approvals keep their normal checks.
      if (flow && flow.mode !== "free") {
        const step = flow.steps[flow.index];
        if (!step || step.gate || message.target !== step.member) continue;
      }
      if (bridge && (!enabled.some(({ id }) => id === bridge.targetGroup)
        || bridgeRiskParts(message.text).length || (bridge.relayKey && relayPaths(message.text).length))) continue;
      candidates.push({ group, message });
    }
  }
  return candidates.sort((a, b) => a.message.createdAt - b.message.createdAt || a.message.id.localeCompare(b.message.id));
}

// Rotate past unavailable targets. Only one delivery may be in flight per window.
export function useTiedAuto(enabled: boolean, candidates: () => Candidate[], deliver: (item: Candidate) => Promise<void>) {
  const current = useRef({ enabled, candidates, deliver });
  current.current = { enabled, candidates, deliver };
  const messages = useRef(new Set<string>()).current;
  const running = useRef(false);
  const tried = useRef(new Map<string, number>());
  useEffect(() => {
    if (!enabled) return;
    async function tick() {
      if (running.current || !current.current.enabled || document.visibilityState !== "visible") return;
      const queue = current.current.candidates();
      const now = Date.now();
      for (const [id, timestamp] of tried.current) {
        if (now - timestamp >= 8000) tried.current.delete(id);
      }
      const next = queue.find(({ message }) => !messages.has(message.id) && !tried.current.has(message.id));
      if (!next) return;
      tried.current.set(next.message.id, now);
      running.current = true;
      try { await current.current.deliver(next); }
      finally { running.current = false; }
    }
    const timer = window.setInterval(() => void tick(), 1500);
    return () => window.clearInterval(timer);
  }, [enabled, messages]);
  return { messages, allowed: (id: string) => current.current.enabled && !messages.has(id) };
}
