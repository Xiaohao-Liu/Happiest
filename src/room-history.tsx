import { useEffect, useState, type ReactNode } from "react";
import { StickyNote } from "lucide-react";
import { relative } from "./tied-board";
import { RoomArtifacts } from "./room-artifacts";
import type { RoomCall, RoomSummary, RoomTask } from "./tied-room";
import { uiText as t } from "./ui-language";

export type TaskHeader = Pick<RoomTask, "id" | "parent" | "title" | "status" | "assignee" | "updatedAt"> & Partial<RoomTask>;

/** Most polls are already complete. Fetch headers only when the byte budget omitted whole tasks. */
export function useRoomIndex(group: string, room: RoomSummary | undefined, call: RoomCall, visible: boolean) {
  const [index, setIndex] = useState<TaskHeader[]>([]);
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const round = room?.id;
  const count = room?.taskCount ?? 0;
  const partial = !!room && count > room.tasks.length;
  const change = room?.activity.at(-1)?.t;
  useEffect(() => {
    if (!visible || !partial || !round) return;
    let live = true;
    setError("");
    call<{ tasks: TaskHeader[] }>(group, "room_view", { roomId: round, taskIndex: true }).then(result => {
      if (!live) return;
      if (!Array.isArray(result.tasks) || result.tasks.length < count) throw Error(t("任务列表不完整。", "Incomplete task list."));
      setIndex(result.tasks);
    }).catch(reason => { if (live) setError(String(reason)); });
    return () => { live = false; };
  }, [call, group, round, partial, count, change, visible, attempt]);
  const summary = room?.tasks ?? [];
  const current = new Map(summary.map(task => [task.id, task]));
  const tasks = partial && index.length ? index.map(item => current.get(item.id) ?? item)
    .concat(summary.filter(task => !index.some(item => item.id === task.id))) : summary;
  const notice = partial && (error ? <div className="room-read-error" role="alert">{error}
    <button type="button" className="room-secondary" onClick={() => retry(attempt + 1)}>{t("重试", "Retry")}</button></div>
    : !index.length && <small className="room-quiet" role="status">{t("正在读取完整任务列表…", "Loading all tasks…")}</small>);
  return { tasks, notice };
}

export function RoomNotes({ group, room, call, name, who, now }: {
  group: string; room: RoomSummary; call: RoomCall; now: number; name: (id: string) => string; who: (id: string) => ReactNode;
}) {
  const [extra, setExtra] = useState<RoomSummary["notes"]>([]);
  const [before, setBefore] = useState(room.notesBefore);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const older = async () => {
    if (!before || loading) return;
    setLoading(true);
    setError("");
    try {
      const page = await call<{ notes: RoomSummary["notes"]; before: number }>(group, "room_view", { roomId: room.id, notes: true, before });
      if (!Array.isArray(page.notes) || !(page.before >= 0 && page.before < before)) throw Error(t("无法读取白板。", "Could not read whiteboard."));
      setExtra(extra.concat(page.notes));
      setBefore(page.before);
    } catch (reason) { setError(String(reason)); }
    finally { setLoading(false); }
  };
  const notes = [...room.notes].reverse().concat(extra);
  return <div className="room-notes">
    {notes.map((note, index) => <article key={index} className="room-note"><p>{note.text}</p>
      {!!note.attachments?.length && <RoomArtifacts attached group={group} roomId={room.id} paths={note.attachments} />}
      {note.artifact && <RoomArtifacts group={group} roomId={room.id} paths={[note.artifact]} />}
      <footer>{who(note.by)}<small>{name(note.by)} · {relative(now, note.t)}</small></footer></article>)}
    {!notes.length && !before && <p className="room-calm"><StickyNote aria-hidden="true" />{t("白板还是空的。笔记不会唤醒任何人。", "The whiteboard is empty. Notes wake nobody.")}</p>}
    {error && <p className="room-read-error" role="alert">{error}</p>}
    {!!before && <button type="button" className="room-secondary room-older" disabled={loading} onClick={older}>
      {loading ? t("正在读取…", "Loading…") : error ? t("重试", "Retry") : t("查看更早的记录", "Show earlier notes")}</button>}
  </div>;
}
