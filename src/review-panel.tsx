import { workspaceStorage as localStorage } from "./workspace-storage";
import { ChevronsUpDown, FileDiff, GitCompareArrows, Maximize2, Minimize2, RefreshCw, Send, WrapText, X } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { readPreference } from "./preferences";
import {
  anchorFor, byteLength, changeTotals, composeReview, foldRows, parseUnifiedDiff, relocate, reviewInlineLimit, reviewPointer,
  type Annotation, type DiffLine, type ParsedDiff, type ReviewChange, type Side,
} from "./review-diff";
import { SelectField } from "./select-field";
import { getUiLanguage, uiText } from "./ui-language";
import { gitTools, useSessionGit, type SessionGit } from "./worktrees";
import "./review.css";

type Summary = { repo: false } | { repo: true; root: string; base: string; head: string | null; branch: string | null; files: ReviewChange[]; truncated: boolean; branches: string[]; remotes: string[] };
type FileDiff = { path: string; diff: string; truncated: boolean; image?: { type: string; before: string | null; after: string | null } };
export type ReviewTarget = { key: string; label: string };

const describe = (error: unknown) => error instanceof Error ? error.message : String(error);

// Review state shared by the toolbar button and the panel: which sessions show the panel, base overrides and annotations.
const annotationsKey = "happiest.reviewAnnotations";
let annotations: Record<string, Annotation[]> = readPreference(annotationsKey, {});
let openPanels = new Set<string>();
let maximized = false;
const bases = new Map<string, string>();
const listeners = new Set<() => void>();
let version = 0;
const notify = () => { version++; for (const listener of listeners) listener(); };
const useReviewVersion = () => useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => version);

function saveAnnotations(key: string, update: (items: Annotation[]) => Annotation[]) {
  const next = update(annotations[key] ?? []);
  annotations = { ...annotations, [key]: next };
  if (!next.length) delete annotations[key];
  try { localStorage.setItem(annotationsKey, JSON.stringify(annotations)); } catch { /* Kept in memory for this run. */ }
  notify();
}

export function openReview(key: string) { openPanels = new Set(openPanels).add(key); notify(); }
export function closeReview(key: string) { openPanels = new Set([...openPanels].filter((item) => item !== key)); maximized = false; notify(); }
export function forgetReviews(keys: string[]) {
  for (const key of keys) { delete annotations[key]; bases.delete(key); }
  try { localStorage.setItem(annotationsKey, JSON.stringify(annotations)); } catch { /* Ignored. */ }
  closeReviewKeys(keys);
}
function closeReviewKeys(keys: string[]) { openPanels = new Set([...openPanels].filter((item) => !keys.includes(item))); notify(); }

/** The comparison base: an explicit choice, else the worktree start, else HEAD when the session started, else HEAD. */
export function reviewBase(key: string, git: SessionGit | undefined) {
  return bases.get(key) ?? git?.worktree?.startCommit ?? git?.startHead ?? "";
}

const summaries = new Map<string, { at: number; value?: Summary; pending?: Promise<Summary> }>();
function loadSummary(machineId: string, cwd: string, base: string, force = false) {
  const id = JSON.stringify([machineId, cwd, base]);
  const cached = summaries.get(id);
  if (cached?.pending) return cached.pending;
  if (!force && cached?.value && performance.now() - cached.at < 5000) return Promise.resolve(cached.value);
  const pending = gitTools<Summary>(machineId, "review_summary", { cwd: cwd || "~", ...(base ? { base } : {}) })
    .then((value) => { summaries.set(id, { at: performance.now(), value }); return value; })
    .catch((error) => { summaries.delete(id); throw error; });
  summaries.set(id, { ...cached, at: cached?.at ?? 0, pending });
  return pending;
}

/** Terminal toolbar button with the number of changed files and lines; hidden outside git repositories. */
export function ReviewButton({ machineId, sessionKey, cwd, onOpen }: { machineId: string; sessionKey: string; cwd: string; onOpen: () => void }) {
  useReviewVersion();
  const git = useSessionGit(sessionKey);
  const base = reviewBase(sessionKey, git);
  const [summary, setSummary] = useState<Summary | null>(null);
  useEffect(() => {
    let current = true;
    setSummary(null);
    const poll = () => { if (document.visibilityState === "visible") void loadSummary(machineId, cwd, base).then((value) => { if (current) setSummary(value); }, () => {}); };
    poll();
    const timer = window.setInterval(poll, 20_000);
    window.addEventListener("focus", poll);
    return () => { current = false; window.clearInterval(timer); window.removeEventListener("focus", poll); };
  }, [machineId, cwd, base]);
  if (!summary?.repo) return null;
  const totals = changeTotals(summary.files);
  const pressed = openPanels.has(sessionKey);
  return <button type="button" className="review-toolbar-button" aria-pressed={pressed}
    aria-label={uiText(`改动：${totals.files} 个文件，+${totals.added} −${totals.removed}`, `Changes: ${totals.files} files, +${totals.added} −${totals.removed}`)}
    title={uiText("审阅改动", "Review changes")} onClick={() => pressed ? closeReview(sessionKey) : (openReview(sessionKey), onOpen())}>
    <FileDiff aria-hidden="true" /><span>{totals.files}</span>
    {totals.files > 0 && <><small className="review-added">+{totals.added}</small><small className="review-removed">−{totals.removed}</small></>}
  </button>;
}

/** Renders the panel in the session details area while it is open for this session. */
export function InspectorTabs({ owner, web, files, browse, git }: {
  owner: string; web: boolean; files: () => void; browse?: () => void; git: () => void;
}) {
  useReviewVersion();
  const review = !web && openPanels.has(owner);
  return <nav className="inspector-tabs" aria-label={uiText("会话工具", "Session tools")}>
    <button aria-pressed={!web && !review} onClick={() => { closeReview(owner); files(); }}>{uiText("详情", "Details")}</button>
    {browse && <button aria-pressed={web} onClick={browse}>{uiText("网页", "Web")}</button>}
    <button aria-pressed={review} onClick={() => { openReview(owner); git(); }}>Git</button>
  </nav>;
}

export function ReviewHost(props: ReviewPanelProps) {
  useReviewVersion();
  return openPanels.has(props.sessionKey) ? <ReviewPanel {...props} /> : null;
}

type ReviewPanelProps = {
  machineId: string; sessionKey: string; cwd: string; targets: ReviewTarget[];
  stage: (key: string, text: string) => Promise<void>;
};

function fileTree(files: ReviewChange[]) {
  const groups = new Map<string, ReviewChange[]>();
  for (const file of files) {
    const folder = file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : "";
    groups.set(folder, [...groups.get(folder) ?? [], file]);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
}

function ReviewPanel({ machineId, sessionKey, cwd, targets, stage }: ReviewPanelProps) {
  useReviewVersion();
  const git = useSessionGit(sessionKey);
  const base = reviewBase(sessionKey, git);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [diffs, setDiffs] = useState<Record<string, FileDiff | { error: string }>>({});
  const [wrap, setWrap] = useState(false);
  const [fileLimit, setFileLimit] = useState(300);
  const [target, setTarget] = useState(sessionKey);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [commit, setCommit] = useState("");
  const host = useRef<HTMLDivElement>(null);
  const [frame, setFrame] = useState<DOMRect | null>(null);

  const refresh = (force = true) => {
    setLoading(true);
    setError("");
    void loadSummary(machineId, cwd, base, force).then((value) => {
      setSummary(value);
      setDiffs({});
      if (value.repo) setSelected((current) => value.files.some((file) => file.path === current) ? current : value.files[0]?.path);
    }, (reason) => setError(describe(reason))).finally(() => setLoading(false));
  };
  useEffect(() => refresh(false), [machineId, cwd, base]);

  const files = summary?.repo ? summary.files : [];
  const current = files.find((file) => file.path === selected);
  useEffect(() => {
    if (!current || !summary?.repo || diffs[current.path]) return;
    let live = true;
    void gitTools<FileDiff>(machineId, "review_file", { cwd: cwd || "~", base: summary.base, path: current.path, oldPath: current.oldPath ?? undefined,
      untracked: current.untracked, context: 100000 })
      .then((value) => { if (live) setDiffs((previous) => ({ ...previous, [current.path]: value })); },
        (reason) => { if (live) setDiffs((previous) => ({ ...previous, [current.path]: { error: describe(reason) } })); });
    return () => { live = false; };
  }, [current?.path, summary]);

  // Re-anchor annotations of a file whenever its diff loads.
  const items = annotations[sessionKey] ?? [];
  useEffect(() => {
    if (!current) return;
    const loaded = diffs[current.path];
    if (!loaded || "error" in loaded) return;
    const parsed = parseUnifiedDiff(loaded.diff);
    const updated = items.map((item) => item.file === current.path ? relocate(item, parsed) : item);
    if (JSON.stringify(updated) !== JSON.stringify(items)) saveAnnotations(sessionKey, () => updated);
  }, [diffs, current?.path]);
  useEffect(() => {
    // Files absent from the diff keep their annotations, marked stale.
    if (!summary?.repo) return;
    const present = new Set(summary.files.map((file) => file.path));
    if (items.some((item) => !present.has(item.file) && !item.stale)) {
      saveAnnotations(sessionKey, (list) => list.map((item) => present.has(item.file) ? item : { ...item, stale: true }));
    }
  }, [summary]);

  useEffect(() => {
    if (!maximized) return;
    const measure = () => setFrame(document.querySelector(".workspace")?.getBoundingClientRect() ?? null);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [maximized]);

  const open = items.filter((item) => item.state === "open");
  const totals = changeTotals(files);
  const baseLabel = git?.worktree ? uiText("worktree 起点", "Worktree start") : git?.startHead ? uiText("会话开始时", "Session start") : uiText("HEAD（未提交改动）", "HEAD (uncommitted)");
  const branchOptions = summary?.repo ? [...summary.branches.map((name) => ({ value: name, label: name, description: uiText("本地分支", "Local branch") })),
    ...summary.remotes.map((name) => ({ value: name, label: name, description: uiText("远程分支", "Remote branch") }))] : [];
  const explicit = bases.get(sessionKey);

  async function send() {
    if (!open.length || !summary?.repo) return;
    setSending(true);
    setNotice("");
    try {
      const language = getUiLanguage() === "zh" ? "zh" : "en";
      let text = composeReview(open, summary.base, language);
      if (byteLength(text) > reviewInlineLimit) {
        const id = crypto.randomUUID();
        const staged = await gitTools<{ files: Record<string, string> }>(machineId, "stage", { kind: "review", id, files: { [id + ".md"]: { text } } });
        text = reviewPointer(staged.files[id + ".md"], open.length, language);
      }
      await stage(target, text);
      const ids = new Set(open.map((item) => item.id));
      saveAnnotations(sessionKey, (list) => list.map((item) => ids.has(item.id) ? { ...item, state: "sent" } : item));
      setNotice(uiText("批注已填入终端，确认后按回车提交。", "Comments entered in the terminal. Press Enter to submit."));
      if (maximized) { maximized = false; notify(); }
    } catch (reason) { setError(describe(reason)); } finally { setSending(false); }
  }

  const panel = <div ref={host} className="review-panel" data-maximized={maximized || undefined}
    style={maximized && frame ? { top: frame.top, left: frame.left, width: frame.width, height: frame.height } : undefined}
    onKeyDown={(event) => { if (event.key === "Escape" && maximized) { event.preventDefault(); event.stopPropagation(); maximized = false; notify(); } }}>
    <header className="review-toolbar">
      <GitCompareArrows aria-hidden="true" />
      <strong>{uiText("改动", "Changes")}</strong>
      {summary?.repo && <small className="review-totals">{uiText(`${totals.files} 个文件`, `${totals.files} files`)}
        <span className="review-added">+{totals.added}</span><span className="review-removed">−{totals.removed}</span></small>}
      <span className="review-toolbar-spacer" />
      <button type="button" className="icon-button" aria-pressed={wrap} aria-label={uiText("自动换行", "Wrap lines")} title={uiText("自动换行", "Wrap lines")}
        onClick={() => setWrap(!wrap)}><WrapText aria-hidden="true" /></button>
      <button type="button" className="icon-button" aria-label={uiText("刷新改动", "Refresh changes")} title={uiText("刷新", "Refresh")} disabled={loading}
        onClick={() => refresh()}><RefreshCw aria-hidden="true" className={loading ? "spinner" : undefined} /></button>
      <button type="button" className="icon-button" aria-label={maximized ? uiText("还原", "Restore") : uiText("最大化", "Maximize")}
        title={maximized ? uiText("还原（Esc）", "Restore (Esc)") : uiText("最大化", "Maximize")}
        onClick={() => { maximized = !maximized; notify(); }}>{maximized ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}</button>
      <button type="button" className="icon-button" aria-label={uiText("关闭改动", "Close changes")} title={uiText("关闭", "Close")}
        onClick={() => closeReview(sessionKey)}><X aria-hidden="true" /></button>
    </header>
    <div className="review-base">
      <SelectField icon={ChevronsUpDown} label={uiText("比较基准", "Compare with")} value={explicit ?? ""}
        search={branchOptions.length > 6 ? uiText("搜索分支", "Search branches") : undefined}
        onChange={(value) => { if (value) bases.set(sessionKey, String(value)); else bases.delete(sessionKey); notify(); }}
        options={[{ value: "", label: baseLabel, description: (git?.worktree?.startCommit ?? git?.startHead ?? "HEAD").slice(0, 12) }, ...branchOptions,
          ...(explicit && !branchOptions.some((option) => option.value === explicit) ? [{ value: explicit, label: explicit, description: "commit" }] : [])]} />
      <input className="review-commit" value={commit} spellCheck={false} autoCapitalize="none" placeholder={uiText("提交号 ↵", "Commit ↵")} title={uiText("输入提交号，回车应用", "Enter a commit and press Return")}
        aria-label={uiText("按 commit 比较", "Compare with a commit")} maxLength={80}
        onChange={(event) => setCommit(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter" && commit.trim()) { event.preventDefault(); bases.set(sessionKey, commit.trim()); setCommit(""); notify(); } }} />
    </div>
    {error && <p className="form-error review-error" role="alert">{error}</p>}
    {summary && !summary.repo ? <p className="detail-empty">{uiText("会话目录不是 git 仓库。", "The session directory is not a git repository.")}</p>
      : summary?.repo && !files.length ? <p className="detail-empty">{uiText("相对比较基准没有改动。", "No changes against the comparison base.")}</p>
        : <div className="review-body">
          <nav className="review-files" aria-label={uiText("改动文件", "Changed files")}>
            {fileTree(files.slice(0, fileLimit)).map(([folder, entries]) => <Fragment key={folder}>
              {folder && <p className="review-folder" title={folder}>{folder}/</p>}
              {entries.map((file) => {
                const count = items.filter((item) => item.file === file.path && item.state !== "resolved").length;
                return <button key={file.path} type="button" className="review-file" aria-current={file.path === selected || undefined}
                  title={file.oldPath ? file.oldPath + " → " + file.path : file.path} onClick={() => setSelected(file.path)}>
                  <span className="review-status" data-status={file.untracked ? "U" : file.status}>{file.untracked ? "U" : file.status}</span>
                  <span className="review-file-name">{file.path.split("/").at(-1)}</span>
                  {count > 0 && <span className="review-count">{count}</span>}
                  <small>{file.binary ? "bin" : <><span className="review-added">+{file.added}</span> <span className="review-removed">−{file.removed}</span></>}</small>
                </button>;
              })}
            </Fragment>)}
            {files.length > fileLimit && <button type="button" className="review-more" onClick={() => setFileLimit(fileLimit + 300)}>
              {uiText(`再显示 ${Math.min(300, files.length - fileLimit)} 个文件`, `Show ${Math.min(300, files.length - fileLimit)} more files`)}</button>}
            {summary?.repo && summary.truncated && <p className="form-hint">{uiText("文件过多，只列出前 3000 个。", "Only the first 3000 files are listed.")}</p>}
          </nav>
          {current ? <FileView key={current.path} file={current} diff={diffs[current.path]} wrap={wrap} sessionKey={sessionKey}
            annotations={items.filter((item) => item.file === current.path)} /> : <div className="review-diff" />}
        </div>}
    <footer className="review-send">
      {notice ? <p className="form-hint" role="status">{notice}</p> : <p className="form-hint">{open.length
        ? uiText(`${open.length} 条未发送的批注`, `${open.length} unsent comments`) : uiText("点击行号或按 c 添加批注", "Click a line number or press c to comment")}</p>}
      {targets.length > 0 && <SelectField icon={Send} label={uiText("发送给", "Send to")} value={target} onChange={(value) => setTarget(String(value))}
        options={[{ value: sessionKey, label: uiText("本会话", "This session") }, ...targets.map((item) => ({ value: item.key, label: item.label }))]} />}
      <button type="button" className="primary compact" disabled={!open.length || sending} onClick={() => void send()}>
        <Send aria-hidden="true" />{sending ? uiText("正在发送", "Sending") : uiText("发送批注", "Send comments")}</button>
    </footer>
  </div>;
  return maximized && frame ? createPortal(panel, document.body) : panel;
}

type Selection = { side: Side; start: number; end: number };

function FileView({ file, diff, wrap, sessionKey, annotations: fileAnnotations }: {
  file: ReviewChange; diff?: FileDiff | { error: string }; wrap: boolean; sessionKey: string; annotations: Annotation[];
}) {
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [limit, setLimit] = useState(4000);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [drag, setDrag] = useState<Selection | null>(null);
  const [editing, setEditing] = useState<{ id?: string; selection: Selection; text: string } | null>(null);
  const [cursor, setCursor] = useState(-1);
  const parsed: ParsedDiff | null = useMemo(() => diff && !("error" in diff) ? parseUnifiedDiff(diff.diff) : null, [diff]);
  const rows = useMemo(() => parsed ? foldRows(parsed, expanded) : [], [parsed, expanded]);
  const lineRows = useMemo(() => rows.flatMap((row) => row.type === "line" ? [row] : []), [rows]);
  const positions = useMemo(() => new Map(lineRows.map((row, index) => [row.index, index])), [lineRows]);
  if (!diff) return <div className="review-diff"><p className="detail-empty" role="status">{uiText("正在读取改动…", "Loading changes…")}</p></div>;
  if ("error" in diff) return <div className="review-diff"><p className="form-error" role="alert">{diff.error}</p></div>;
  const pointOf = (line: DiffLine): { side: Side; number: number } => line.new !== undefined ? { side: "new", number: line.new } : { side: "old", number: line.old! };
  const within = (line: DiffLine, range: Selection | null) => {
    if (!range) return false;
    const number = range.side === "new" ? line.new : line.old;
    return number !== undefined && number >= range.start && number <= range.end;
  };
  const begin = (line: DiffLine) => { const point = pointOf(line); setDrag({ side: point.side, start: point.number, end: point.number }); };
  const extend = (line: DiffLine) => {
    if (!drag) return;
    const number = drag.side === "new" ? line.new : line.old;
    if (number === undefined) return;
    setDrag({ ...drag, end: number });
  };
  const finish = () => {
    if (!drag) return;
    const range = { side: drag.side, start: Math.min(drag.start, drag.end), end: Math.max(drag.start, drag.end) };
    setDrag(null);
    setSelection(range);
    setEditing({ selection: range, text: "" });
  };
  const save = () => {
    if (!editing || !parsed) return;
    const comment = editing.text.trim();
    if (!comment) { setEditing(null); setSelection(null); return; }
    const { side, start, end } = editing.selection;
    saveAnnotations(sessionKey, (list) => editing.id
      ? list.map((item) => item.id === editing.id ? { ...item, comment, state: "open" } : item)
      : [...list, { id: crypto.randomUUID(), file: file.path, side, start, end, anchor: anchorFor(parsed, side, start, end), comment, state: "open", createdAt: Date.now() }]);
    setEditing(null);
    setSelection(null);
  };
  const keyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("textarea")) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setCursor((value) => Math.max(0, Math.min(lineRows.length - 1, value + (event.key === "ArrowDown" ? 1 : -1))));
    } else if (event.key === "c" && !event.metaKey && !event.ctrlKey && cursor >= 0 && lineRows[cursor]) {
      event.preventDefault();
      const point = pointOf(lineRows[cursor].line);
      const range = { side: point.side, start: point.number, end: point.number };
      setSelection(range);
      setEditing({ selection: range, text: "" });
    }
  };
  const endOf = (item: Annotation) => item.end;
  const stale = fileAnnotations.filter((item) => item.stale && item.state !== "resolved");
  const shown = fileAnnotations.filter((item) => !item.stale);
  const editorFor = (line: DiffLine) => editing && !editing.id && (editing.selection.side === "new" ? line.new : line.old) === editing.selection.end;
  const notesAt = (line: DiffLine) => shown.filter((item) => (item.side === "new" ? line.new : line.old) === endOf(item));
  let printed = 0;
  return <div className="review-diff" data-wrap={wrap || undefined} tabIndex={0} onKeyDown={keyboard} onMouseUp={finish} onMouseLeave={() => drag && finish()}
    aria-label={uiText("差异，方向键选择行，按 c 添加批注", "Diff. Use arrow keys to pick a line and c to comment")}>
    <p className="review-file-title" title={file.path}>{file.oldPath && <><code>{file.oldPath}</code> → </>}<code>{file.path}</code></p>
    {stale.map((item) => <AnnotationCard key={item.id} item={item} sessionKey={sessionKey} edit={() => undefined} />)}
    {diff.image ? <div className="review-images">
      <figure><figcaption>{uiText("改动前", "Before")}</figcaption>{diff.image.before ? <img alt="" src={`data:${diff.image.type};base64,${diff.image.before}`} /> : <p className="form-hint">—</p>}</figure>
      <figure><figcaption>{uiText("改动后", "After")}</figcaption>{diff.image.after ? <img alt="" src={`data:${diff.image.type};base64,${diff.image.after}`} /> : <p className="form-hint">—</p>}</figure>
    </div> : file.binary || parsed?.binary ? <p className="detail-empty">{uiText("已修改（二进制文件）", "Modified (binary file)")}</p> : <div className="review-lines" role="table">
      {rows.map((row, rowIndex) => {
        if (row.type === "hunk") return <div key={"h" + rowIndex} className="review-hunk">{row.header}</div>;
        if (row.type === "fold") return <button key={"f" + row.from} type="button" className="review-fold"
          onClick={() => setExpanded(new Set(expanded).add(row.from))}>{uiText(`展开 ${row.count} 行未改动`, `Show ${row.count} unchanged lines`)}</button>;
        if (printed++ >= limit) return null;
        const { line } = row;
        const position = positions.get(row.index) ?? -1;
        const notes = notesAt(line);
        return <Fragment key={"l" + row.index}>
          <div className="review-line" role="row" data-kind={line.kind} data-selected={within(line, drag ?? selection) || undefined}
            data-cursor={position === cursor || undefined} data-noted={shown.some((item) => within(line, item)) || undefined}>
            <button type="button" className="review-gutter" tabIndex={-1} aria-label={uiText("添加批注", "Add comment") + " " + (line.new ?? line.old)}
              onMouseDown={(event) => { event.preventDefault(); setCursor(position); begin(line); }} onMouseEnter={() => extend(line)}>
              <span>{line.old ?? ""}</span><span>{line.new ?? ""}</span><i aria-hidden="true">+</i>
            </button>
            <code><span className="review-mark">{line.kind === "add" ? "+" : line.kind === "del" ? "−" : " "}</span>{line.text || " "}</code>
          </div>
          {notes.map((item) => editing?.id === item.id
            ? <CommentEditor key={item.id} value={editing.text} change={(text) => setEditing({ ...editing, text })} save={save} cancel={() => { setEditing(null); setSelection(null); }} />
            : <AnnotationCard key={item.id} item={item} sessionKey={sessionKey} edit={() => setEditing({ id: item.id, selection: item, text: item.comment })} />)}
          {editorFor(line) && <CommentEditor value={editing!.text} change={(text) => setEditing({ ...editing!, text })} save={save}
            cancel={() => { setEditing(null); setSelection(null); }} />}
        </Fragment>;
      })}
      {printed > limit && <button type="button" className="review-more" onClick={() => setLimit(limit + 4000)}>
        {uiText("显示更多行", "Show more lines")}</button>}
      {diff.truncated && <p className="form-hint">{uiText("改动过大，只显示前 1 MB。", "The diff is large; only the first 1 MB is shown.")}</p>}
    </div>}
  </div>;
}

function CommentEditor({ value, change, save, cancel }: { value: string; change: (text: string) => void; save: () => void; cancel: () => void }) {
  return <div className="review-editor">
    <textarea autoFocus rows={3} value={value} maxLength={4000} placeholder={uiText("写下要 Agent 修改的地方（Enter 保存，Shift+Enter 换行，Esc 取消）",
      "What should the agent change? (Enter to save, Shift+Enter for a new line, Esc to cancel)")}
      onChange={(event) => change(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); save(); }
        else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancel(); }
      }} />
    <div className="review-editor-actions">
      <button type="button" className="compact" onClick={cancel}>{uiText("取消", "Cancel")}</button>
      <button type="button" className="primary compact" onClick={save}>{uiText("保存", "Save")}</button>
    </div>
  </div>;
}

function AnnotationCard({ item, sessionKey, edit }: { item: Annotation; sessionKey: string; edit: () => void }) {
  const state: Record<Annotation["state"], string> = { open: uiText("未发送", "Unsent"), sent: uiText("已发送", "Sent"), resolved: uiText("已解决", "Resolved") };
  const update = (change: Partial<Annotation>) => saveAnnotations(sessionKey, (list) => list.map((entry) => entry.id === item.id ? { ...entry, ...change } : entry));
  const actions: ReactNode = <>
    {item.state !== "resolved" && <button type="button" className="compact" onClick={() => update({ state: "resolved" })}>{uiText("已解决", "Resolve")}</button>}
    {item.state === "resolved" && <button type="button" className="compact" onClick={() => update({ state: "open" })}>{uiText("重新打开", "Reopen")}</button>}
    {!item.stale && <button type="button" className="compact" onClick={edit}>{uiText("编辑", "Edit")}</button>}
    <button type="button" className="compact" onClick={() => saveAnnotations(sessionKey, (list) => list.filter((entry) => entry.id !== item.id))}>{uiText("删除", "Delete")}</button>
  </>;
  return <div className="review-note" data-state={item.state} data-stale={item.stale || undefined}>
    <p><b>{item.side === "old" ? uiText("旧 ", "old ") : ""}{item.start === item.end ? item.start : item.start + "–" + item.end}</b>
      <span className="review-note-state">{item.stale ? uiText("已过期", "Outdated") : state[item.state]}</span></p>
    {item.stale && <pre>{item.anchor.join("\n")}</pre>}
    <p className="review-note-text">{item.comment}</p>
    <div className="review-editor-actions">{actions}</div>
  </div>;
}
