import { useState } from "react";
import { ArrowDown, ArrowUp, FileText, Pencil } from "lucide-react";
import { mobileClient } from "./native";
import { Pick } from "./tied-room-controls";
import type { RoomCall, RoomDelivery, RoomSummary } from "./tied-room";
import { uiText as t } from "./ui-language";

type Delivery = Exclude<RoomDelivery, string>;
const ordered = (items: RoomDelivery[]): Delivery[] => items.map((item, order): Delivery =>
  typeof item === "string" ? { title: item, status: "pending", order } : item).sort((a,b) => a.order - b.order);

export function RoomDeliveries({ group, room, call }: { group: string; room: RoomSummary; call: RoomCall }) {
  const [draft, setDraft] = useState<{ base: RoomDelivery[]; rows: Delivery[] }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const statuses = { pending: t("待办","Pending"), in_progress: t("进行中","In progress"),
    done: t("已完成","Done"), cancelled: t("已取消","Cancelled") };
  const entries = ordered(room.deliverables);
  const edit = t("编辑交付物", "Edit deliverables");
  const change = (index: number, patch: Partial<Delivery>, offset = 0) => {
    if (!draft || busy) return;
    const rows = [...draft.rows];
    const [item] = rows.splice(index, 1);
    rows.splice(index + offset, 0, { ...item, ...patch });
    setDraft({ ...draft, rows });
  };
  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    setError("");
    try {
      await call(group, "room_settings", { roomId: room.id, expectedDeliverables: draft.base,
        deliverables: draft.rows.map((row, order) => ({ ...row, order })) });
      setDraft(undefined);
    } catch (reason) { setError(String(reason)); }
    finally { setBusy(false); }
  }
  return <section className="room-group-box room-deliveries">
    <h4><FileText aria-hidden="true" />{t("交付物","Deliverables")}
      {!mobileClient && room.state !== "closed" && !draft &&
        <button type="button" className="icon-button" aria-label={edit} title={edit} onClick={() => {
          setError(""); setDraft({base:room.deliverables,rows:entries});
        }}><Pencil /></button>}</h4>
    {!draft ? <ul>{entries.map((item,index) => <li key={index}>
      {item.title} <small>{statuses[item.status]}{item.due && " · " + item.due}</small></li>)}</ul> :
      <>
        {draft.rows.map((row, index) => <div className="room-delivery" key={index}>
          <strong>{row.title}</strong>
          {([-1,1] as const).map(offset => {
            const Icon = offset === -1 ? ArrowUp : ArrowDown;
            const label = (offset === -1 ? t("上移","Move up") : t("下移","Move down")) + " · " + row.title;
            return <button type="button" className="icon-button" key={offset} disabled={busy || !draft.rows[index + offset]}
              aria-label={label} title={label} onClick={() => change(index,{},offset)}><Icon /></button>;
          })}
          <div><Pick label={t("状态","Status") + " · " + row.title} value={row.status} disabled={busy}
            options={Object.entries(statuses).map(([value,label]) => ({ value, label }))}
            onChange={status => change(index,{status:status as Delivery["status"]})} />
            <input type="date" disabled={busy} aria-label={t("截止日期","Due date") + " · " + row.title}
              value={row.due ?? ""} onChange={e => change(index,{due:e.target.value || undefined})} /></div>
        </div>)}
        {error && <p role="alert">{error}</p>}
        <div className="settings-actions">
          <button type="button" className="room-secondary" disabled={busy} onClick={() => setDraft(undefined)}>{t("取消","Cancel")}</button>
          <button type="button" className="room-primary" disabled={busy} onClick={() => void save()}>{busy ? t("保存中…","Saving…") : t("保存","Save")}</button>
        </div>
      </>}
  </section>;
}
