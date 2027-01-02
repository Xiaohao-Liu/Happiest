import { uiText } from "./ui-language";
import { mobileClient } from "./native";
import { GripVertical, Pencil, Plus, Trash2 } from "lucide-react";
import { useRef, useState, type PointerEvent, type ReactNode } from "react";
import { SelectField } from "./select-field";
import { defaultSpace, type Space } from "./spaces";

export type ManagedSession = {
  key: string;
  space: string;
  searchable: string;
  content: ReactNode;
};

export function SessionManagement({ spaces, rows, error, saveSpace, removeSpace, reorderSpace }: {
  spaces: Space[]; rows: ManagedSession[]; error?: string;
  saveSpace: (name: string, id?: string) => boolean;
  removeSpace: (id: string) => void;
  reorderSpace: (id: string, destination: string) => void;
}) {
  const [editor, setEditor] = useState<{ id?: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<string>();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState("all");
  const orderList = useRef<HTMLUListElement>(null);
  const pointer = useRef<{ id: number; source: string; startY: number } | null>(null);
  const [drag, setDrag] = useState<{ from: string; to: string | null } | null>(null);
  const search = query.trim().toLocaleLowerCase();
  const matches = rows.filter((row) =>
    (scope === "all" || row.space === scope) &&
    (!search || row.searchable.toLocaleLowerCase().includes(search)));
  const counts = new Map<string, number>();
  for (const row of rows) {
    counts.set(row.space, (counts.get(row.space) ?? 0) + 1);
  }

  function destinationAt(event: PointerEvent) {
    const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-space-order-id]");
    return row && orderList.current?.contains(row) ? row.dataset.spaceOrderId ?? null : null;
  }

  function finishDrag(event: PointerEvent, commit: boolean) {
    const started = pointer.current;
    if (started?.id !== event.pointerId) return;
    pointer.current = null;
    setDrag(null);
    if (commit && Math.abs(event.clientY - started.startY) >= 5) {
      const destination = destinationAt(event);
      if (destination && destination !== started.source) reorderSpace(started.source, destination);
    }
  }

  return <div className="session-management">
    <section aria-labelledby="manage-spaces-title">
      <div className="management-heading">
        <h3 id="manage-spaces-title">{uiText("空间", "Spaces")}</h3>
        <button type="button" className="compact" onClick={() => { setEditor({ name: "" }); setRemoving(undefined); }}>
          <Plus aria-hidden="true" />{uiText("新建空间", "New space")}
        </button>
      </div>
      {spaces.length > 1 && <p className="space-management-hint" id="space-order-hint">
        {uiText("拖动把手调整顺序，也可用 ↑ / ↓。", "Drag a handle to reorder, or use ↑ / ↓.")}
      </p>}
      <ul ref={orderList} className="management-list">
        {spaces.map((space, index) => (
          <li key={space.id} className="management-row" data-space-order-id={space.id}
            data-dragging={drag?.from === space.id || undefined}
            data-drop={drag?.to === space.id && drag.from !== space.id
              ? index < spaces.findIndex((entry) => entry.id === drag.from) ? "before" : "after" : undefined}>
            {spaces.length > 1 && <button type="button" className="icon-button space-order-handle"
              aria-label={uiText("调整位置 · ", "Reorder · ") + space.name} aria-describedby="space-order-hint"
              onPointerDown={(event) => {
                if (event.button !== 0 || !event.isPrimary) return;
                pointer.current = { id: event.pointerId, source: space.id, startY: event.clientY };
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) => {
                const started = pointer.current;
                if (started?.id !== event.pointerId || Math.abs(event.clientY - started.startY) < 5) return;
                const to = destinationAt(event);
                setDrag((previous) => previous?.from === started.source && previous.to === to ? previous : { from: started.source, to });
              }}
              onPointerUp={(event) => finishDrag(event, true)}
              onPointerCancel={(event) => finishDrag(event, false)}
              onLostPointerCapture={(event) => finishDrag(event, false)}
              onKeyDown={(event) => {
                if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                event.preventDefault();
                const destination = spaces[index + (event.key === "ArrowUp" ? -1 : 1)];
                if (destination) reorderSpace(space.id, destination.id);
              }}><GripVertical aria-hidden="true" /></button>}
            <i className="space-order-color" data-space-color={space.color ?? "default"} aria-hidden="true" />
            <span><strong>{space.name}</strong><small>{counts.get(space.id) ?? 0}{uiText(" 个会话", counts.get(space.id) === 1 ? " session" : " sessions")}</small></span>
            <button type="button" className="icon-button" aria-label={uiText("重命名 ", "Rename ") + space.name}
              onClick={() => { setEditor(space); setRemoving(undefined); }}><Pencil /></button>
            {space.id !== defaultSpace && <button type="button" className="icon-button" aria-label={uiText("删除空间 ", "Delete space ") + space.name}
              onClick={() => { setRemoving(space.id); setEditor(null); }}><Trash2 /></button>}
          </li>
        ))}
      </ul>
      {editor && <form className="management-inline" onSubmit={(event) => {
        event.preventDefault();
        if (saveSpace(editor.name, editor.id)) setEditor(null);
      }}>
        <label>{uiText("空间名称", "Space name")}<input autoFocus maxLength={40} value={editor.name}
          onChange={(event) => setEditor({ ...editor, name: event.target.value })} /></label>
        <div className="dialog-actions">
          <button type="button" onClick={() => setEditor(null)}>{uiText("取消", "Cancel")}</button>
          <button className="primary" disabled={!editor.name.trim()}>{editor.id ? uiText("保存名称", "Save name") : uiText("创建空间", "Create space")}</button>
        </div>
      </form>}
      {removing && <div className="management-inline">
        <p>{uiText(
          `删除「${spaces.find(space => space.id === removing)?.name}」后，会话将移到「${spaces.find(space => space.id === defaultSpace)?.name}」。`,
          `Deleting “${spaces.find(space => space.id === removing)?.name}” moves its sessions to “${spaces.find(space => space.id === defaultSpace)?.name}”.`)}</p>
        <div className="dialog-actions">
          <button type="button" onClick={() => setRemoving(undefined)}>{uiText("取消", "Cancel")}</button>
          <button type="button" className="danger-button" onClick={() => {
            removeSpace(removing);
            if (scope === removing) setScope("all");
            setRemoving(undefined);
          }}>{uiText("删除空间", "Delete space")}</button>
        </div>
      </div>}
    </section>
    <section aria-labelledby="manage-sessions-title">
      <div className="management-heading">
        <h3 id="manage-sessions-title">{uiText("会话管理", "Manage sessions")}</h3>
      </div>
      <div className="management-filters">
        <input type="search" aria-label={uiText("搜索会话", "Search sessions")} placeholder={mobileClient ? uiText("搜索会话或目录", "Session or folder") : uiText("搜索会话或目录", "Search sessions or directories")} value={query} onChange={(event) => setQuery(event.target.value)} />
        <SelectField label={uiText("筛选空间", "Filter by space")} value={scope} onChange={setScope}
          options={[{ value: "all", label: uiText("全部空间", "All spaces") }, ...spaces.map((space) => ({ value: space.id, label: space.name }))]} />
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {matches.length ? <ul className="management-list managed-sessions">
        {matches.map((row) => <li className="management-row" key={row.key}>{row.content}</li>)}
      </ul> : <p className="nav-empty">{uiText("没有匹配的会话", "No matching sessions")}</p>}
    </section>
  </div>;
}
