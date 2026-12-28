import { useEffect, useLayoutEffect, useState, useRef, type RefObject } from "react";
import { SpaceVisibility } from "./retained-space";
import { RoomPanel } from "./tied-room-panel";
import type { Agent } from "./agents";
import type { TiedInbox } from "./tied-exchange";
import type { TiedGroup } from "./tied-sessions";
import { validRoom, type RoomCall, type RoomSummary } from "./tied-room";
import { Dialog } from "./dialog";
import { mobileClient } from "./native";
import { uiText as t } from "./ui-language";
import { ArtifactSource, type RoomSource } from "./room-artifacts";

type Session = { id: string; agent: Agent; activity?: string; exited?: boolean };

/** Visited groups retain their DOM/drafts; a new Room round remounts only that group's content. */
export function RoomPanels<S extends Session>({ groups, active, rounds = {}, lookup, inboxes, call, current, open, close, panelRef, artifactSource, openRoom }: {
  artifactSource?: (group: TiedGroup) => RoomSource | undefined; openRoom?: (id: string, roomId?: string) => void;
  rounds?: Record<string, string | undefined>; groups: TiedGroup[]; active?: string; lookup: { sessions: S[]; keyOf: (session: S) => string; titleOf: (session: S) => string; place?: (group: TiedGroup) => { machine?: string; spaceName?: string } };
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
  const round = active && rounds[active];
  const archive = active && round && views.current.get(active)?.round !== round ? groups.find(group => group.id === active) : undefined;
  useLayoutEffect(() => { if (!archive) panelRef.current = active ? views.current.get(active)?.ref.current ?? null : null; });
  const panels = [...views.current].flatMap(([id, view]) => {
    const group = groups.find(group => group.id === id);
    return group ? [<SpaceVisibility key={id + ":" + (view.round ?? "unopened")} value={!archive && id === active}>
      <ArtifactSource.Provider value={artifactSource?.(group)}>
        <RoomPanel group={group} groups={groups} openRoom={openRoom} historical={!!rounds[id] && view.inbox?.room?.state === "closed"} lookup={lookup} inbox={view.inbox} call={call} current={current} open={open}
          visible={!archive && id === active} close={() => close(id)} panelRef={view.ref} />
      </ArtifactSource.Provider>
    </SpaceVisibility>] : [];
  });
  return <>{panels}{archive && round &&
    <ArtifactSource.Provider key={archive.id + ":" + round} value={artifactSource?.(archive)}>
      <ArchivedRoom group={archive.id} id={round} call={call} close={() => close(archive.id)}>
        {room => <RoomPanel historical group={archive} lookup={lookup} inbox={{ path: "", messages: [], room }}
          call={call} current={current} open={open} close={() => close(archive.id)} panelRef={panelRef} />}
      </ArchivedRoom>
    </ArtifactSource.Provider>}</>;
}

// The read-only snapshot never enters the live inbox, scheduler or a retained composer.
function ArchivedRoom({ group, id, call, close, children }: {
  group: string; id: string; call: RoomCall; close: () => void; children: (room: RoomSummary) => React.ReactNode;
}) {
  const [room, setRoom] = useState<RoomSummary>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    setFailed(false);
    call<{ archiveRoom?: RoomSummary }>(group, "room_view", { roomId: id, snapshot: true }).then(value => {
      const snapshot = validRoom(value.archiveRoom);
      if (!live) return;
      if (snapshot?.id === id && snapshot.state === "closed") setRoom(snapshot);
      else setFailed(true);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [group, id, call, attempt]);
  if (room) return children(room);
  const body = <div className="room-group-box"><p role="status">{failed
    ? t("无法读取该轮次，请检查连接或确认记录仍在。", "This round is unavailable. Check the connection or the room history.")
    : t("正在读取历史轮次…", "Loading the archived round…")}</p>
    {failed && <button type="button" className="room-secondary" onClick={() => retry(n => n + 1)}>{t("重试", "Retry")}</button>}</div>;
  return mobileClient ? <Dialog title="Room" close={close} busy={false} wide drawer>{body}</Dialog>
    : <aside className="detail-docked room-panel">{body}<button className="room-secondary" type="button" onClick={close}>{t("关闭", "Close")}</button></aside>;
}
