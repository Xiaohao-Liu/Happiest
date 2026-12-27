import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Archive } from "lucide-react";
import { Dialog } from "./dialog";
import { Pick } from "./tied-room-controls";
import { roomStatusName, type RoomStatus, type RoomCall } from "./tied-room";
import { uiText as t } from "./ui-language";
import "./coord-archive.css";

type Item = {
  kind: "task" | "thread" | "card" | "notes" | "activity" | "discussion";
  task?: string;
  data: {
    id?: string;
    title?: string;
    by?: string;
    t?: number;
    text?: string;
    accept?: string;
    body?: string;
    state?: string;
    status?: string;
    why?: string;
    note?: string;
    response?: unknown;
  };
};
type Page = { rounds: string[]; meta?: { goal: string }; members: Record<string, string>; items: Item[]; next?: number };
type Props = { group: string; round: string; task: string; call: RoomCall };

// Read from a Mac snapshot only. Do not render archived cards, HTML, file links or terminal actions as interactive elements.
export function RoomArchive({ note, ...props }: Props & { note?: string }) {
  const [open, setOpen] = useState(false);
  if (!note?.startsWith("已送达 · ")) return null;
  let data;
  try {
    data = JSON.parse(note.slice("已送达 · ".length));
  } catch {
    return null;
  }
  if (typeof data?.archive !== "string" || typeof data.id !== "string") return null;
  return (
    <>
      <button type="button" className="room-secondary coord-archive-open" onClick={() => setOpen(true)}>
        <Archive aria-hidden="true" />
        {t("查看只读归档", "View read-only archive")}
      </button>
      {open &&
        createPortal(
          <ArchiveDialog key={data.archive} {...props} id={data.id} archive={data.archive} close={() => setOpen(false)} />,
          document.body
        )}
    </>
  );
}

function ArchiveDialog({
  group,
  round,
  task,
  call,
  id,
  archive,
  close,
}: Props & { id: string; archive: string; close: () => void }) {
  const [index, select] = useState(0);
  const [offsets, setOffsets] = useState([0]);
  const [page, setPage] = useState<Page>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const read = useRef(call);
  read.current = call;
  const offset = offsets.at(-1)!;
  useEffect(() => {
    let stale = false;
    setPage(undefined);
    setError("");
    read
      .current<Page>(group, "coord_archive_view", { round, task, id, archive, index, offset })
      .then((result) => {
        if (!stale) setPage(result);
      })
      .catch((e) => {
        if (!stale) setError(String(e));
      });
    return () => {
      stale = true;
    };
  }, [group, round, task, id, archive, index, offset, attempt]);
  const statusLabel = (value?: string) => {
    if (!value) return;
    if (Object.hasOwn(roomStatusName,value)) return t(...roomStatusName[value as RoomStatus]);
    const cards:Record<string,string>={pending:t("待决定","Pending"), accepted:t("已接受","Accepted"),
      rejected:t("已拒绝","Rejected"),answered:t("已回答","Answered"),expired:t("已过期","Expired"),withdrawn:t("已撤回","Withdrawn")};
    return Object.hasOwn(cards,value)?cards[value]:value;
  };
  const labels = {
    task: t("任务", "Task"),
    thread: t("留言", "Comment"),
    card: t("决策卡", "Decision"),
    notes: t("白板", "Notes"),
    activity: t("动态", "Activity"),
    discussion: t("讨论", "Discussion"),
  };
  return (
    <Dialog title={t("Room 归档 · 只读", "Room archive · Read only")} busy={false} close={close}>
      <section className="coord-archive">
        {error ? (
          <div role="alert">
            {error}{" "}
            <button type="button" className="compact" onClick={() => retry((n) => n + 1)}>
              {t("重试", "Retry")}
            </button>
          </div>
        ) : !page ? (
          <small role="status">{t("正在读取归档…", "Loading archive…")}</small>
        ) : !page.rounds.length ? (
          <p>{t("该组未开过 Room。", "This group had no Room rounds.")}</p>
        ) : (
          <>
            <Pick
              label={t("选择轮次", "Choose a round")}
              value={String(index)}
              options={page.rounds.map((goal, i) => ({ value: String(i), label: goal }))}
              onChange={(value) => {
                select(Number(value));
                setOffsets([0]);
              }}
            />
            <div className="coord-archive-list" key={index + "-" + offset}>
              {page.meta?.goal !== page.rounds[index] && <strong>{page.meta?.goal}</strong>}
              {page.items.map(({ kind, data, task: parent }, i) => (
                <article key={i}>
                  <small>
                    {[
                      labels[kind],
                      parent,
                      data.id,
                      data.by && (page.members[data.by] || data.by),
                      statusLabel(data.status || data.state),
                      data.t && new Date(data.t * 1000).toLocaleString(),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                  {data.title && <strong>{data.title}</strong>}
                  {[data.text, data.accept, data.body, data.why, data.note].map((text, j) => text && <p key={j}>{text}</p>)}
                  {(kind === "card" || kind === "task") && (
                    <details>
                      <summary>{t("完整记录", "Full record")}</summary>
                      <pre>{JSON.stringify(data, null, 2)}</pre>
                    </details>
                  )}
                </article>
              ))}
            </div>
            {(offset > 0 || page.next !== undefined) && (
              <footer>
                <button
                  type="button"
                  className="compact"
                  disabled={!offset}
                  onClick={() => setOffsets((list) => list.slice(0, -1))}
                >
                  {t("上一页", "Previous")}
                </button>
                <span>{offsets.length}</span>
                <button
                  type="button"
                  className="compact"
                  disabled={page.next === undefined}
                  onClick={() => setOffsets((list) => [...list, page.next!])}
                >
                  {t("下一页", "Next")}
                </button>
              </footer>
            )}
          </>
        )}
      </section>
    </Dialog>
  );
}
