import { workspaceStorage as localStorage } from "./workspace-storage";
import { fingerprint, type Controls } from "./coordination";
import type { OverviewSource } from "./overview-data";
import { EyeOff, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { taskKey, type OverviewGroup } from "./overview-data";
import { readPreference } from "./preferences";
import { uiText as t } from "./ui-language";

const storageKey = "happiest.overview.ignored.v1";
function readIgnored() {
  const saved = readPreference<unknown>(storageKey, []);
  return new Set<string>(Array.isArray(saved) ? saved.filter(key => typeof key === "string") : []);
}

export function useIgnoredTasks(source: OverviewSource & { controls: Controls; visible: boolean }) {
  const [ignored, setIgnored] = useState(readIgnored);
  const [last, setLast] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    function changed(event: StorageEvent) {
      if (!event.key || event.key === storageKey) setIgnored(readIgnored());
    }
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, []);
  useEffect(() => {
    if (!last && !failed) return;
    const timer = setTimeout(() => { setLast(""); setFailed(false); }, 5000);
    return () => clearTimeout(timer);
  }, [last, failed]);
  function update(key: string, hide: boolean) {
    const group = source.ties.find(g => g.id === JSON.parse(key)[0]);
    if (group && source.inboxes[group.id]?.coordination) {
      void source.controls.save(group, { kind: "mark", key: "todo-" + fingerprint(key), until: hide ? -2 : 0 })
        .then(() => { setLast(hide ? key : ""); setFailed(false); })
        .catch(() => setFailed(true));
      if (!ignored.has(key)) return;
    }
    const next = readIgnored();
    if (hide) next.add(key);
    else next.delete(key);
    const keys = [...next].slice(-5000);
    try { localStorage.setItem(storageKey, JSON.stringify(keys)); }
    catch { setFailed(true); return; }
    setFailed(false);
    setIgnored(new Set(keys));
    setLast(hide ? key : "");
  }
  const restore = (key: string) => update(key, false);
  const notice = failed ? <div className="ov-undo" role="alert">{t("无法保存忽略设置", "Could not save ignored tasks")}</div> :
    last ? <div className="ov-undo" role="status"><EyeOff />{t("已忽略这条待做", "Task ignored")}
      <button onClick={() => restore(last)}><Undo2 />{t("撤销", "Undo")}</button></div> : null;
  const effective = new Set(ignored);
  if (source.visible) for (const [id, inbox] of Object.entries(source.inboxes)) {
    if (!inbox.coordination) continue;
    for (const card of inbox.board?.cards ?? []) {
      const key = taskKey(id, card);
      if (inbox.coordination.marks["todo-" + fingerprint(key)] === -2) effective.add(key);
    }
  }
  return { ignored: effective, ignore: (key: string) => update(key, true), restore, notice };
}

export function IgnoreButton({ id, ignore }: { id: string; ignore: (key: string) => void }) {
  const label = t("忽略这条待做", "Ignore this task");
  return <button className="ov-ignore icon-button" title={label} aria-label={label} onClick={() => ignore(id)}><EyeOff /></button>;
}

export function IgnoredList({ projects, restore }: { projects: OverviewGroup[]; restore: (id: string) => void }) {
  const hidden = projects.flatMap(g => g.hidden.map(card => ({ g, card })));
  if (!hidden.length) return null;
  return <details className="ov-ignored">
    <summary>{t("已忽略", "Ignored")} · {hidden.length}</summary>
    {hidden.map(({ g, card }) => {
      const id = taskKey(g.id, card);
      return <div key={id}><span>{card.title || card.text}<small>{g.name}</small></span>
        <button onClick={() => restore(id)}><Undo2 />{t("恢复", "Restore")}</button></div>;
    })}
  </details>;
}
