import { useCallback, useEffect, useRef, useState } from "react";
import { workspaceStorage } from "../workspace-storage";
import { workspaceState } from "../workspace-client";
import { uiText as t } from "../ui-language";
import { parseProject, projectPrefix, type ProjectDoc } from "./model";

export type SaveProject = (doc: ProjectDoc, change: (current: ProjectDoc) => ProjectDoc | undefined) => boolean;
function load() {
  const rows = new Map<string, ProjectDoc>();
  const raw = new Map<string, string>();
  let failed = false;
  try {
    for (const key of workspaceStorage.keysWithPrefix(projectPrefix)) {
      const id = key.slice(projectPrefix.length), data = workspaceStorage.getItem(key);
      const doc = data && parseProject(data, id);
      if (doc) { rows.set(id, doc); raw.set(id, data!); } else failed = true;
    }
  } catch { failed = true; }
  return { rows, raw, failed };
}

/** Layout and private annotations are device-local. WorkspaceStorage namespaces
 * them by host. They are intentionally outside shared snapshots and migrations. */
export function useLibrary(visible: boolean) {
  const [snapshot, update] = useState(() => visible ? load() : { rows: new Map<string, ProjectDoc>(), raw: new Map<string,string>(), failed: false });
  const current = useRef(snapshot);
  const [error, report] = useState("");
  const epoch = workspaceState().epoch;
  const reload = useCallback(() => { current.current = load(); update(current.current); }, []);
  useEffect(() => {
    if (!visible) return;
    reload();
    const sync = (e: StorageEvent) => { if (!e.key || e.key.includes(projectPrefix)) reload(); };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [visible, epoch, reload]);

  const save: SaveProject = useCallback((doc, change) => {
    const key = projectPrefix + doc.id;
    try {
      if (epoch !== workspaceState().epoch) throw Error("workspace");
      const { rows, raw } = current.current;
      if (workspaceStorage.getItem(key) !== (raw.get(doc.id) ?? null)) {
        reload();
        report(t("另一个窗口已修改此项目。已载入最新版本，请核对后重试。", "Another window changed this project. Check the new version before retrying."));
        return false;
      }
      const next = change(rows.get(doc.id) ?? doc);
      if (!next) {
        report(t("另一窗口已修改这部分内容。已保留当前输入，请核对最新版本。", "Another window changed this content. Your input was kept. Check the latest version."));
        return false;
      }
      const text = JSON.stringify(next);
      if (!parseProject(text, doc.id)) throw Error("limits");
      workspaceStorage.setItem(key, text);
      const state = { ...current.current, rows: new Map(rows).set(doc.id, next), raw: new Map(raw).set(doc.id, text) };
      current.current = state; update(state); report("");
      return true;
    } catch {
      report(t("未保存。请检查本机存储空间、工作区和项目大小。", "Not saved. Check device storage, workspace and project size."));
      return false;
    }
  }, [epoch, reload]);
  return { documents: [...snapshot.rows.values()], save, error: error || (snapshot.failed
    ? t("部分本机画布无法读取，已保留原始记录。", "Some local canvases could not be loaded. Their original data was preserved.") : ""), clear: () => report("") };
}
