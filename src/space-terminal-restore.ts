import { useEffect, useRef, type RefObject } from "react";
import type { Slot, TerminalPane } from "./terminal-deck";

export function useRestoreSpaceTerminals<S, M>({ space, blocked, panes, visible, saved, fallback, sessions, keyOf, spaceOf,
  available, pending, open, run }: {
  space: string; blocked: boolean; panes: readonly TerminalPane<S, M>[]; visible: readonly Slot[];
  saved: readonly (string | null)[]; fallback?: string; sessions: readonly S[];
  keyOf: (session: S) => string; spaceOf: (session: S) => string; available: (session: S) => boolean;
  pending: RefObject<S | undefined>; open: (session: S, slot: Slot, requested: boolean) => Promise<void>;
  run: (operation: () => Promise<void>) => unknown;
}) {
  const restored = useRef("");
  useEffect(() => {
    if (blocked) return;
    const changed = restored.current !== space;
    const requested = pending.current && spaceOf(pending.current) === space ? pending.current : undefined;
    if (requested) pending.current = undefined;
    const targets = visible.flatMap((slot) => {
      if (requested && slot === visible[visible.length - 1]) return [{ slot, session: requested }];
      const pane = panes[slot];
      if (pane.state.current.space === space && (pane.state.current.link !== "idle" || pane.state.current.selected !== null)) return [];
      const key = saved[slot] ?? (changed && slot === visible[visible.length - 1] ? fallback : undefined);
      const session = sessions.find((item) => keyOf(item) === key && spaceOf(item) === space && available(item));
      return session && (!requested || keyOf(requested) !== keyOf(session)) ? [{ slot, session }] : [];
    });
    restored.current = space;
    if (targets.length) void run(async () => { for (const { slot, session } of targets) await open(session, slot, session === requested); });
  });
}
