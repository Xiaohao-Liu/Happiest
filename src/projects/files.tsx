import { ArrowLeft, ArrowUp, Eye, File, FileWarning, Folder, Pin, RefreshCw, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { RemoteEntry } from "../file-preview-panel";
import { fileFormat, PreviewContent } from "../preview-content";
import { uiText as t } from "../ui-language";
import { checkAccess, readInspected, directoryPage, fileChanged, inspect, limit, reference, sizeLabel } from "./file-source";
import { fileKey, fileName, fileVersion, parentPath, sessionIdentity, validPath, within, type ProjectFile } from "./model";
import { RelatedFiles, type Location } from "./related-files";
import { errorMessage, when, type Context } from "./types";

type Props = { ctx: Context; pin: (f: ProjectFile) => void };
type Listing = Awaited<ReturnType<typeof directoryPage>>;
type BrowserState = { root?: Location; hidden?: boolean; query?: string };
export type FileMemory = { current: BrowserState; back?: () => void };
const ignored = new Set([".git", "node_modules", ".venv", "venv", "target", "__pycache__"]);

export function Files({ ctx, pin, memory, pinned }: Props & { memory: FileMemory; pinned: (id: string) => void }) {
  const [state, update] = useState(memory.current);
  const { root, hidden = false, query = "" } = state;
  const change = (next: BrowserState) => { memory.current = next; update(next); };
  const [page, setPage] = useState<Listing>();
  const [found, results] = useState<RemoteEntry[]>();
  const [note, info] = useState("");
  const [preview, show] = useState<ProjectFile>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [refresh, reload] = useState(0);
  const generation = useRef(0);
  const { project, current, source } = ctx;
  const roots = project.members.filter(m => m.session.cwd && validPath(m.session.cwd));
  const s = roots.find(m => m.session.key === root?.key && sessionIdentity(m.session) === root.instance)?.session;
  const enabled = !!(s && !s.offline && !s.exited && source.writable && source.active && (!s.paired || source.resources.pairedReady));
  function cancel() { generation.current++; wait(false); }
  useEffect(() => {
    if (preview) memory.back = () => show(undefined);
    return () => { memory.back = undefined; };
  }, [memory, preview]);
  const openRelated = async (file: ProjectFile) => {
    cancel();
    const member = project.members.find(m => sessionIdentity(m.session) === file.instance);
    if (!member) return;
    const id = generation.current;
    wait(true); fail("");
    try {
      checkAccess(current.current, member.session, file.path);
      const f = await inspect(member.session, file);
      if (id !== generation.current) return;
      checkAccess(current.current, member.session, file.path);
      show(f);
    } catch (e) { if (generation.current === id) fail(errorMessage(e)); }
    finally { if (generation.current === id) wait(false); }
  };
  async function request(next?: Listing) {
    if (!s || !root || !enabled) return;
    const id = ++generation.current;
    wait(true); fail(""); info(""); results(undefined);
    if (!next) setPage(undefined);
    try {
      checkAccess(current.current, s, root.path);
      const page = await directoryPage(s, root.path, next?.next);
      if (generation.current !== id) return;
      checkAccess(current.current, s, root.path);
      if (next) {
        const loaded = new Set(next.entries.map(e => e.path));
        if (!next.next || page.next === next.next || page.entries.some(e => loaded.has(e.path))) throw fileChanged();
      }
      setPage(next ? { ...page, entries: [...next.entries, ...page.entries] } : page);
    } catch (e) { if (generation.current === id) fail(errorMessage(e)); }
    finally { if (generation.current === id) wait(false); }
  }
  useEffect(() => {
    setPage(undefined); results(undefined); show(undefined); fail(""); wait(false); info("");
    if (enabled) void request();
    return () => { generation.current++; };
  }, [root?.key, root?.path, root?.instance, refresh, enabled, s?.cwd]);
  const match = (e: RemoteEntry) => (hidden || !e.name.startsWith(".")) && e.name.toLowerCase().includes(query.trim().toLowerCase());
  async function search() {
    if (!s || !root || !query.trim()) return;
    const id = ++generation.current;
    const todo: { path: string; cursor?: string }[] = [{ path: root.path }];
    const hits: RemoteEntry[] = [];
    let reads = 0, count = 0, truncated = false;
    wait(true); fail(""); info("");
    try {
      // Explicit, bounded traversal. Never follow symlinks or search file contents.
      while (todo.length && reads < 60 && count < 8000 && hits.length < 300) {
        const next = todo.shift()!;
        checkAccess(current.current, s, next.path);
        const result = await directoryPage(s, next.path, next.cursor);
        if (generation.current !== id) return;
        checkAccess(current.current, s, next.path);
        reads++;
        for (const e of result.entries) {
          if (count >= 8000 || hits.length >= 300) { truncated = true; break; }
          if (match(e)) hits.push(e);
          if (e.kind === "directory" && !ignored.has(e.name) && (hidden || !e.name.startsWith("."))) todo.push({ path: e.path });
          count++;
        }
        if (result.next && result.next !== next.cursor) todo.unshift({ path: next.path, cursor: result.next });
        else if (result.partial) throw Error(t("远端只返回部分目录，请更新主机。", "Partial results. Update the host for pagination."));
        results([...hits]); info(t("已检索 " + count + " 项", count + " entries checked"));
      }
      if (truncated || todo.length) info(t("已达到本次查找上限，请缩小范围。", "Search limit reached. Narrow the scope."));
    } catch (e) { if (generation.current === id) fail(errorMessage(e)); }
    finally { if (generation.current === id) wait(false); }
  }
  const go = (path: string) => {
    if (root && s?.cwd && within(path, s.cwd)) change({ hidden, root: { ...root, path } });
  };
  if (preview) return <>
    <button className="text-button" onClick={() => show(undefined)}><ArrowLeft />{t("返回目录", "Back to folder")}</button>
    <FilePreview ctx={ctx} file={preview} pin={pin} />
  </>;
  const entries = enabled ? found || page?.entries.filter(match) : undefined;
  return <div className="pc-files">
    {source.writable && <RelatedFiles ctx={ctx} pinned={pinned} inspect={f => void openRelated(f)} locate={root => change({ hidden, root })} />}
    {error && <p role="alert">{error}</p>}
    <div className="pc-roots">
      {!roots.length && <p>{t("在项目设置关联一个带工作目录的会话。", "Link a session with a working directory in project settings.")}</p>}
      {roots.map(({ session: row, role }) => <button key={row.key} aria-pressed={row.key === s?.key} title={source.writable ? row.cwd : undefined}
        disabled={row.offline || row.exited || !source.writable || (row.paired && !source.resources.pairedReady)}
        onClick={() => change({ hidden, root: { key: row.key, path: row.cwd!, instance: sessionIdentity(row) } })}>
        <Folder /><span>{role || row.title} · {row.machine}{source.writable && <small>{row.cwd}</small>}</span></button>)}
      {!source.writable && <p>{t("工作区只读或离线，文件访问已暂停。", "File access is paused in a read-only or offline workspace.")}</p>}
    </div>
    {root && !enabled && <p role="alert">{t("来源已失联或无权限，请重新选择目录。", "Source unavailable or restricted. Select a folder again.")}</p>}
    {s && root && enabled && <>
      <div className="pc-file-head">
        <button className="icon-button" disabled={root.path === s.cwd} aria-label={t("上一级", "Parent folder")} onClick={() => go(parentPath(root.path))}><ArrowUp /></button>
        <code title={root.path}>{root.path}</code>
        <button className="icon-button" aria-label={t("刷新目录", "Refresh directory")} onClick={() => reload(n => n + 1)}><RefreshCw /></button>
      </div>
      <label className="pc-search"><Search /><input type="search" value={query} placeholder={t("筛选已载入的文件", "Filter loaded files")}
        onChange={e => { cancel(); results(undefined); info(""); change({ ...state, query: e.target.value }); }} /></label>
      <div className="pc-file-options">
        <label><input type="checkbox" checked={hidden} onChange={e => { cancel(); results(undefined); info(""); change({ ...state, hidden: e.target.checked }); }} />{t("隐藏项", "Hidden")}</label>
        {busy ? <button onClick={() => { cancel(); info(t("已取消", "Cancelled")); }}><X />{t("取消", "Cancel")}</button> :
          <button disabled={!query.trim()} onClick={() => void search()}>{t("在此目录递归查找", "Search this folder recursively")}</button>}
      </div>
      {found && <small>{t("按名称搜索，跳过链接、依赖和构建目录", "Names only. Skips links, dependencies and build folders.")}</small>}
      <p role="status">{note || (page ? t("已载入 " + page.entries.length + " 项", page.entries.length + " entries loaded") : "")}
        {page?.partial && !found && t(" · 还有更多", " · More available")}{busy && t(" · 加载中…", " · Loading…")}</p>
      {entries?.map(e => <div className="pc-file" key={e.path}>
        <button disabled={e.kind !== "directory" && e.kind !== "file"} title={e.path}
          onClick={() => e.kind === "directory" ? go(e.path) : show(reference(s, e))}>
          {e.kind === "directory" ? <Folder /> : e.kind === "file" ? <File /> : <FileWarning />}
          <span>{found ? e.path.slice(root.path.length).replace(/^\//, "") : e.name}</span>
          {e.kind === "file" && <small>{sizeLabel(e.size)}</small>}</button>
        {e.kind === "file" && <button className="icon-button" title={t("固定到画布", "Pin to canvas")}
          aria-label={t("固定到画布", "Pin to canvas") + " " + e.name} onClick={() => pin(reference(s, e))}><Pin /></button>}
      </div>)}
      {entries?.length === 0 && !busy && <p>{t("没有匹配的文件", "No matching files")}</p>}
      {page?.partial && !found && (page.next ? <button className="compact" disabled={busy} onClick={() => void request(page)}>{t("载入下一页", "Load next page")}</button>
        : <p>{t("当前主机只返回部分目录，请升级主机后继续。", "This host returned a partial listing. Update it to continue.")}</p>)}
    </>}
  </div>;
}

export function FilePreview({ ctx, file, pin, expanded = false }: Props & { file: ProjectFile; expanded?: boolean }) {
  const { current, source, project } = ctx;
  const s = project.members.find(m => m.session.key === file.owner && sessionIdentity(m.session) === file.instance && m.session.cwd === file.root)?.session;
  const [bytes, set] = useState<Uint8Array<ArrayBuffer>>();
  const [failure, fail] = useState("");
  const [live, found] = useState<ProjectFile>();
  const [refresh, reload] = useState(0);
  const name = fileName(file.path);
  const format = fileFormat(name);
  const enabled = !!(source.writable && source.active && s && !s.offline && !s.exited && (!s.paired || source.resources.pairedReady));
  const key = fileKey(file), version = fileVersion(file);
  const pinned = project.doc.files.some(item => fileKey(item) === key && fileVersion(item) === version);
  const render = format.kind !== "unsupported" && file.size != null && file.size <= limit;
  useEffect(() => {
    let active = true;
    set(undefined); fail(""); found(undefined);
    if (!s || !enabled) return;
    const check = () => { if (!active) throw fileChanged(); checkAccess(current.current, s, file.path); };
    async function read() {
      check();
      const meta = await inspect(s!, file);
      check();
      if (fileVersion(meta) !== version) { ctx.sample?.(key, version); found(meta); return; }
      if (!render) return;
      const data = await readInspected(s!, file, check);
      if (!active) return;
      set(data);
      // A card can reuse the first lines of a preview the user already opened.
      // No prefetch, durable file text or implicit prompt attachment.
      if (format.kind === "markdown" || format.kind === "text") {
        const lines = new TextDecoder().decode(data.subarray(0, 1536)).trim();
        const snippet = format.kind === "markdown" ? lines.replace(/^#{1,6} +/gm, "").replace(/\n\s*\n/g, "\n") : lines;
        if (!snippet.includes("\0")) ctx.sample?.(key, version, snippet.slice(0, 320));
      }
    }
    void read().catch(e => { if (active) { ctx.sample?.(key, version); fail(errorMessage(e)); } });
    return () => { active = false; };
  }, [key, version, enabled, refresh]);
  return <div className="pc-preview" data-wide={expanded}>
    <strong>{name}</strong><small>{[s?.machine, sizeLabel(file.size), file.modifiedAt && when(file.modifiedAt)].filter(Boolean).join(" · ")}</small>
    {source.writable && <code>{file.path}</code>}
    <div className="pc-file-options">
      {(!pinned || live) && <button className="compact" disabled={!enabled} onClick={() => pin(live || file)}><Pin />
        {live ? t("固定最新修订", "Pin latest revision") : t("固定到画布", "Pin to canvas")}</button>}
      <button className="text-button" disabled={!enabled} onClick={() => reload(n => n + 1)}><RefreshCw />{t("刷新文件", "Refresh file")}</button>
    </div>
    {!enabled ? <p role="alert">{t("原会话失联、只读或目录已变化。请从文件列表重新定位。", "Source unavailable, read-only or moved. Relocate it from Files.")}</p> :
      failure ? <p role="alert">{failure}</p> :
      live ? <p role="alert">{t("文件已更新，旧内容未缓存。请核对后固定最新修订。", "The file changed. The old revision was not cached. Check before updating.")} {sizeLabel(live.size)} · {live.modifiedAt && when(live.modifiedAt)}</p> :
      !render ? <p>{t("此类型或大小不支持预览，仍可保留文件引用。", "Type or size unavailable for preview. You can keep the reference.")}</p> :
      !bytes ? <p role="status"><Eye /> {t("正在载入预览…", "Loading preview…")}</p> :
      <div className="pc-preview-content" data-format={format.kind}><PreviewContent {...{ bytes, format, name, path: file.path }} onError={() => fail(t("预览失败", "Preview failed"))} /></div>}
  </div>;
}
