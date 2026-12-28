import { useEffect, useRef, useState } from "react";
import type { TiedInbox } from "./tied-exchange";
import type { TiedGroup } from "./tied-sessions";

type Lookup<S> = { sessions: S[]; keyOf: (session: S) => string };

/** Window-local opening intent, separate from whether the current session can show the panel. */
export function useRoomPanel<S extends { id: string }>(ties: TiedGroup[], inboxes: Record<string, TiedInbox>, lookup: Lookup<S>, open: (key: string) => void, scope?: string) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const [rounds, setRounds] = useState<Record<string, string | undefined>>({});
  const [groupId, setGroupId] = useState<string | null>(null);
  const [detached, setDetached] = useState<{ id: string; scope?: string }>();
  useEffect(() => { setDetached(undefined); }, [scope]);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const ref = useRef<HTMLElement>(null);
  const signature = JSON.stringify(ties.map(({ id }) => id));
  useEffect(() => {
    const ids = new Set(ties.map(({ id }) => id));
    setOpened(previous => [...previous].some(id => !ids.has(id)) ? new Set([...previous].filter(id => ids.has(id))) : previous);
    setWidths(previous => Object.keys(previous).some(id => !ids.has(id)) ? Object.fromEntries(Object.entries(previous).filter(([id]) => ids.has(id))) : previous);
    if (groupId && !ids.has(groupId)) setGroupId(null);
  }, [signature]);
  const close = (id: string | null = detached?.id ?? groupId) => {
    if (id === detached?.id) { setDetached(undefined); return; }
    if (id) setOpened(previous => new Set([...previous].filter(key => key !== id)));
  };
  const show = (id: string, current?: string | null, readOnlyVisit = false, roomId?: string) => {
    const group = ties.find(item => item.id === id);
    if (!group) return;
    setRounds(current => ({ ...current, [id]: roomId }));
    // A visit without a terminal does not change which panels are pinned to sessions.
    if (readOnlyVisit) { setDetached({ id, scope }); return; }
    setDetached(undefined);
    setOpened(previous => previous.has(id) ? previous : new Set([...previous, id]));
    setGroupId(id);
    if (current && group.members.some(({ key }) => key === current)) return;
    const lead = inboxes[id]?.room?.lead;
    const leadSession = lead && lookup.sessions.find(session => session.id === lead && group.members.some(({ key }) => key === lookup.keyOf(session)));
    const target = leadSession ? lookup.keyOf(leadSession) : group.members.find(({ key }) => lookup.sessions.some(session => lookup.keyOf(session) === key))?.key;
    if (target) open(target);
  };
  return { ref, groupId, show, close, rounds, width: (id: string) => widths[id],
    resize: (id: string, width: number | undefined) => setWidths(previous => { const next = { ...previous }; if (width === undefined) delete next[id]; else next[id] = width; return next; }),
    toggle: (id: string, current?: string | null) => opened.has(id) && ties.find(group => group.id === id)?.members.some(({ key }) => key === current) ? close(id) : show(id, current),
    visible: (current: string | null | undefined, allowed: boolean) => {
      if (!allowed) return;
      if (detached && detached.scope === scope) return ties.find(group => group.id === detached.id);
      if (current) return ties.find(group => group.id === groupId && opened.has(group.id) && group.members.some(({ key }) => key === current))
        ?? ties.find(group => opened.has(group.id) && group.members.some(({ key }) => key === current));
    },
  };
}
