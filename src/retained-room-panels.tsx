import { useLayoutEffect, useRef, type RefObject } from "react";
import { SpaceVisibility } from "./retained-space";
import { RoomPanel } from "./tied-room-panel";
import type { Agent } from "./agents";
import type { TiedInbox } from "./tied-exchange";
import type { TiedGroup } from "./tied-sessions";
import type { RoomCall } from "./tied-room";
import { ArtifactSource, type RoomSource } from "./room-artifacts";

type Session = { id: string; agent: Agent; activity?: string; exited?: boolean };

/** Visited groups retain their DOM/drafts; a new Room round remounts only that group's content. */
export function RoomPanels<S extends Session>({ groups, active, lookup, inboxes, call, current, open, close, panelRef, artifactSource }: {
  artifactSource?: (group: TiedGroup) => RoomSource | undefined;
  groups: TiedGroup[]; active?: string; lookup: { sessions: S[]; keyOf: (session: S) => string; titleOf: (session: S) => string };
  inboxes: Record<string, TiedInbox>; call: RoomCall; current?: string | null; open: (key: string) => void;
  close: (id?: string) => void; panelRef: RefObject<HTMLElement | null>;
}) {
  const views = useRef(new Map<string, { ref: RefObject<HTMLElement | null>; inbox?: TiedInbox; round?: string }>());
  for (const id of views.current.keys()) if (!groups.some(group => group.id === id)) views.current.delete(id);
  if (active && !views.current.has(active)) views.current.set(active, { ref: { current: null } });
  for (const [id, view] of views.current) {
    if (inboxes[id]) view.inbox = inboxes[id];
    if (inboxes[id]?.room?.id) view.round = inboxes[id].room!.id;
  }
  useLayoutEffect(() => { panelRef.current = active ? views.current.get(active)?.ref.current ?? null : null; });
  return [...views.current].flatMap(([id, view]) => {
    const group = groups.find(group => group.id === id);
    return group ? [<SpaceVisibility key={id + ":" + (view.round ?? "unopened")} value={id === active}>
      <ArtifactSource.Provider value={artifactSource?.(group)}>
        <RoomPanel group={group} lookup={lookup} inbox={view.inbox} call={call} current={current} open={open}
          visible={id === active} close={() => close(id)} panelRef={view.ref} />
      </ArtifactSource.Provider>
    </SpaceVisibility>] : [];
  });
}
