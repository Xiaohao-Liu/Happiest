import { workspaceStorage as localStorage } from "./workspace-storage";
import { Check, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Download, File, FileImage, FileText, Undo2, Folder, FolderOpen, Leaf, LoaderCircle, Maximize2, Play, RefreshCw, X } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { overleaf, projectKey, type OverleafController, type OverleafBuild, type OverleafDocument, type OverleafTree, type ReviewDecision, type Suggestion } from "./overleaf-controller";
import { invoke } from "./native";
import { readPreference } from "./preferences";
import { windowStorageKey } from "./multi-window";
import type { TexDraft } from "./overleaf-tex";
import { mergeDisjoint, type OverleafCursor } from "./overleaf-live-text";
import { texIndex } from "./overleaf-tex-index";
import { uiText as t } from "./ui-language";
import { displayStatus, OverleafReview } from "./overleaf-review";
import { sessionKey } from "./machines";
import type { NoteBook } from "./overleaf-pdf-notes";
import { deliverNotes, type CurrentTerminal, type NoteDelivery, type StageNotes } from "./overleaf-pdf-delivery";
import type { PdfPoint, PdfPosition } from "./overleaf-pdf-reader";
import { OverleafAgentBriefButton } from "./overleaf-agent-brief";
import { OverleafFilePreview, previewFormat } from "./overleaf-file-preview";
import { OverleafFileManager, type FileAction } from "./overleaf-file-manager";
import "./overleaf.css";
import { useSpaceState } from "./retained-space";

const TexEditor = lazy(() => import("./overleaf-tex").then(({ TexEditor }) => ({ default: TexEditor })));
const PdfReader = lazy(() => import("./overleaf-pdf-reader"));
const sizeKey = windowStorageKey("happiest.overleaf.size");
const pdfKey = windowStorageKey("happiest.overleaf.pdf");
const editorKey = windowStorageKey("happiest.overleaf.editorPosition");
type EditorPosition = Pick<TexDraft, "anchor" | "head" | "scroll">;
type PaneSize = { editor: number; tree: number; pdf: number };
const pdfShare = (percent: number) => Math.max(100 / 3, Math.min(200 / 3, percent));
const autoKey = windowStorageKey("happiest.overleaf.auto");

type LiveDocument = { version: string; text: string | null; writable: boolean; cursors: OverleafCursor[] };
type LiveFile = { cursors: OverleafCursor[]; writable: boolean; online?: LiveDocument; fault?: string; paused?: boolean; sending?: Promise<boolean>; cursor?: string };
type ProjectView = {
  book: NoteBook;
  tree?: OverleafTree; active?: string; openedFile?: boolean; tabs: string[]; folders: Set<string>; drafts: Map<string, TexDraft>;
  indexes: Map<string, ReturnType<typeof texIndex>>; inProgress: Set<string>;
  live: Map<string, LiveFile>;
  loaded: Map<string, string>; location?: number; pdf?: Uint8Array; build?: OverleafBuild; error?: string;
  sourceEpoch: number; compiledEpoch: number; compiling?: boolean; pdfError?: string; syncError?: string;
  pdfExport?: { error?: string };
  pendingLocation?: { path: string; line: number; column: number };
};

function createView(): ProjectView {
  return { book: { notes: [] }, tabs: [], folders: new Set(), drafts: new Map(), indexes: new Map(), inProgress: new Set(), loaded: new Map(), live: new Map(), sourceEpoch: 0, compiledEpoch: 0 };
}

function stalePdf(view: ProjectView) {
  return Boolean(view.build?.stale || view.sourceEpoch > view.compiledEpoch ||
    [...view.drafts.values()].some(item => item.text !== item.clean));
}

export function useOverleafWorkspace(controller: OverleafController, workspace: string, stage: StageNotes, terminal: CurrentTerminal) {
  const { active: binding, session } = controller;
  const projects = useRef(new Map<string, ProjectView>());
  const editorPositions = useRef(readPreference<Record<string, EditorPosition>>(editorKey, {}));
  const positionTimer = useRef<number | undefined>(undefined);
  const [initialSize] = useState(() => readPreference<PaneSize>(sizeKey, { editor: 42, tree: 25, pdf: 36 }));
  const [savedSize, setSize] = useSpaceState(workspace, initialSize, sizeKey + ".spaces");
  const [autos, setAutos] = useState(() => readPreference<Record<string, boolean>>(autoKey, {}));
  const [, setRevision] = useState(0);
  const update = () => setRevision((value) => value + 1);
  const key = binding ? projectKey(binding) : "";
  // Keep document drafts with the session when it is moved to another space.
  const viewKey = key ? JSON.stringify([session, key]) : "";
  if (viewKey && !projects.current.has(viewKey)) projects.current.set(viewKey, createView());
  const project = projects.current.get(viewKey);
  // Reading at the larger size is temporary. Only dragging or keyboard resizing
  // the real divider should change the author's saved split.
  const size = { ...savedSize, pdf: project?.book.expanded ? 200 / 3 : pdfShare(savedSize.pdf) };
  const automatic = useRef(new Map<string, string>());
  const viewRef = useRef({ project, session, binding });
  viewRef.current = { project, session, binding };
  const [review, setReview] = useSpaceState<{ key: string; session: string; suggestion: Suggestion } | undefined>(JSON.stringify([session, key]), undefined);
  const seenReviews = useRef(new Set<string>());
  const [reviewError, setReviewError] = useSpaceState(JSON.stringify([session, key]), "");
  const selectedReview = review?.key === key && review.session === session ? review.suggestion : undefined;
  const auto = autos[key] ?? false;
  const activePath = project?.active;
  const draft = activePath ? project?.drafts.get(activePath) : undefined;
  const liveFile = activePath ? project?.live.get(activePath) : undefined;

  function reconcile(view: ProjectView, path: string, result: LiveDocument) {
    const previous = view.drafts.get(path);
    const file = view.live.get(path) ?? { writable: result.writable, cursors: [] };
    view.live.set(path, file);
    const metadata = file.writable !== result.writable || JSON.stringify(file.cursors) !== JSON.stringify(result.cursors);
    file.cursors = result.cursors;
    file.writable = result.writable;
    if (result.text === null || previous?.version === result.version) {
      const recovered = Boolean(file.fault && !file.paused && !file.online);
      if (recovered) file.fault = undefined;
      if (metadata || recovered) update();
      return;
    }
    if (previous && previous.clean !== result.text && file.online?.version !== result.version) view.sourceEpoch++;
    const text = previous ? mergeDisjoint(previous.clean, previous.text, result.text) : result.text;
    if (text === undefined) {
      if (file.online?.version !== result.version) {
        file.online = result;
        file.fault = t("协作者修改了同一处，本地草稿已保留。", "A collaborator changed the same text. Your draft was kept.");
        update();
      }
      return;
    }
    file.online = undefined;
    if (text === result.text || !file.paused) {
      file.fault = undefined;
      file.paused = false;
    }
    view.drafts.set(path, { ...(previous ?? editorPositions.current[JSON.stringify([session, key, path])] ?? editorPositions.current[JSON.stringify([key, path])]),
      text, version: result.version, clean: result.text });
    view.indexes.set(path, texIndex(text));
    update();
  }

  async function flush(view: ProjectView, path: string, id: string, explicit = false): Promise<boolean> {
    const file = view.live.get(path);
    if (!file?.writable || file.online) return false;
    if (file.sending) {
      const previous = await file.sending;
      return explicit && previous ? flush(view, path, id, true) : previous;
    }
    const current = view.drafts.get(path);
    if (!current || current.text === current.clean) return true;
    if (file.fault && !explicit) return false;
    file.fault = undefined;
    file.paused = false;
    const content = current.text;
    const attempt = async () => {
      try {
        const saved = await overleaf<LiveDocument>({ kind: "liveEdit", session: id, path, base: current.version, text: content });
        const latest = view.drafts.get(path);
        if (!latest || saved.text !== content) throw Error(t("线上尚未确认此编辑。", "The edit has not been confirmed online."));
        view.drafts.set(path, { ...latest, clean: content, version: saved.version });
        view.sourceEpoch++;
        file.cursors = saved.cursors;
        return true;
      } catch (error) {
        file.fault = String(error);
        file.paused = true;
        return false;
      }
    };
    file.sending = attempt().finally(() => { file.sending = undefined; update(); });
    update();
    return file.sending;
  }

  async function perform(name: string, work: (project: ProjectView, session: string) => Promise<void>) {
    if (!project || !session || project.inProgress.has(name)) return;
    project.inProgress.add(name);
    project.error = "";
    update();
    try { await work(project, session); }
    catch (error) { project.error = String(error); }
    finally { project.inProgress.delete(name); update(); }
  }

  async function openFile(path: string, line?: number, column = 0) {
    if (!project || !session) return;
    if (line !== undefined) project.pendingLocation = { path, line, column };
    else if (project.pendingLocation?.path !== path) project.pendingLocation = undefined;
    project.active = path;
    project.openedFile = true;
    if (!project.tabs.includes(path)) project.tabs.push(path);
    for (let folder = path.lastIndexOf("/"); folder > 0; folder = path.lastIndexOf("/", folder - 1)) {
      project.folders.add(path.slice(0, folder));
    }
    setReview(undefined);
    if (project.inProgress.has("read:" + path)) { update(); return; }
    await perform("read:" + path, async (view, id) => {
      if (!view.tree?.files.find((entry) => entry.path === path)?.text) return;
      const previous = view.drafts.get(path);
      if (binding?.live) {
        const result = await overleaf<LiveDocument>({ kind: "liveRead", session: id, path, known: previous?.version });
        if (!view.live.get(path)?.sending) reconcile(view, path, result);
      } else if (!previous || previous.clean === previous.text && previous.version !== view.tree?.version) {
        const result = await overleaf<OverleafDocument>({ kind: "read", session: id, path });
        if (view.drafts.get(path)?.text !== previous?.text) return;
        view.drafts.set(path, { ...(previous ?? editorPositions.current[JSON.stringify([session, key, path])] ?? editorPositions.current[JSON.stringify([key, path])]), ...result, clean: result.text });
        view.indexes.set(path, texIndex(result.text));
        view.loaded.set(path, view.tree?.files.find((entry) => entry.path === path)?.blob ?? result.version);
      }
      const document = view.drafts.get(path);
      const location = view.pendingLocation;
      if (document && location?.path === path && view.active === path && viewRef.current.session === id) {
        view.pendingLocation = undefined;
        const lines = document.text.split("\n");
        const index = Math.max(0, Math.min(lines.length - 1, location.line - 1));
        document.anchor = lines.slice(0, index).reduce((sum, row) => sum + row.length + 1, 0)
          + Math.min(lines[index]?.length ?? 0, Math.max(0, location.column - 1));
        document.head = document.anchor;
        view.location = (view.location ?? 0) + 1;
      }
    });
  }

  async function loadTree(view: ProjectView, id: string) {
    const tree = await overleaf<OverleafTree>({ kind: "tree", session: id });
    if (viewRef.current.project !== view || viewRef.current.session !== id) return;
    view.tree = tree;
    const path = view.active ?? view.tree.files.find((item) => item.path === "main.tex")?.path
      ?? view.tree.files.find((item) => item.text)?.path;
    if (!path) return;
    if (!view.openedFile) {
      await openFile(path);
    } else if (!binding?.live && view.active && view.drafts.has(path)) {
      const previous = view.drafts.get(path)!;
      if (!view.inProgress.has("save") && previous.text === previous.clean && previous.version !== view.tree.version) {
        const result = await overleaf<OverleafDocument>({ kind: "read", session: id, path });
        if (view.drafts.get(path)?.text === previous.text) {
          view.drafts.set(path, { ...view.drafts.get(path), ...result, clean: result.text });
          view.indexes.set(path, texIndex(result.text));
          view.loaded.set(path, view.tree?.files.find((entry) => entry.path === path)?.blob ?? result.version);
        }
      }
    }
  }

  useEffect(() => {
    if (!key || !session || !project) return;
    let active = true;
    let timer: number;
    async function tick() {
      await perform("tree", loadTree);
      if (active) { void compile(false); timer = window.setTimeout(tick, 8000); }
    }
    void tick();
    return () => { active = false; window.clearTimeout(timer); };
  }, [key, session]);

  useEffect(() => {
    if (!binding?.live || !project || !session || !activePath || !draft) return;
    let alive = true;
    let timer: number;
    async function readLive(view: ProjectView, path: string, target: string) {
      try {
        const current = view.drafts.get(path);
        if (!view.live.get(path)?.sending) {
          const result = await overleaf<LiveDocument>({ kind: "liveRead", session: target, path, known: current?.version });
          if (alive && !view.live.get(path)?.sending && current?.version === view.drafts.get(path)?.version) reconcile(view, path, result);
        }
      } catch (error) {
        if (alive) {
          const file = view.live.get(path);
          if (file && !file.fault) { file.fault = String(error); update(); }
        }
      }
      if (alive) timer = window.setTimeout(() => void readLive(view, path, target), view.live.get(path)?.fault ? 900 : 280);
    }
    void readLive(project, activePath, session);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [key, session, activePath, Boolean(draft), binding?.live]);

  useEffect(() => {
    if (!binding?.live || !project || !session || !activePath || !draft || draft.text === draft.clean ||
        !liveFile?.writable || liveFile.sending || liveFile.fault) return;
    const timer = window.setTimeout(() => void flush(project, activePath, session), 180);
    return () => window.clearTimeout(timer);
  }, [key, session, activePath, draft?.text, draft?.clean, liveFile?.sending, liveFile?.fault]);

  const files = project?.tree?.files;
  useEffect(() => {
    if (!project || !session || !files || !project.tree) return;
    const version = project.tree.version;
    const paths = new Set(files.map((item) => item.path));
    for (const path of project.indexes.keys()) if (!paths.has(path) && !project.drafts.has(path)) { project.indexes.delete(path); project.loaded.delete(path); }
    const candidates = files.filter((item) => item.text && /\.(tex|bib|sty|cls)$/i.test(item.path)).slice(0, 80);
    let active = true;
    const timer = window.setTimeout(async () => {
      for (const item of candidates) {
        if (!active || project.tree?.version !== version) break;
        if (project.loaded.get(item.path) === (item.blob ?? version) || project.drafts.has(item.path)) continue;
        try {
          const document = await overleaf<OverleafDocument>({ kind: "read", session, path: item.path });
          if (!active || project.tree?.version !== version || project.drafts.has(item.path)) continue;
          project.indexes.set(item.path, texIndex(document.text));
          project.loaded.set(item.path, item.blob ?? document.version);
        } catch { break; }
      }
      if (active) update();
    }, 350);
    return () => { active = false; window.clearTimeout(timer); };
  }, [key, session, project?.tree?.version]);

  async function jumpToPdfSource(point: PdfPoint) {
    await perform("syncPdf", async (view, id) => {
      view.syncError = undefined;
      update();
      function canLocate() {
        return view.build?.pdfRevision === point.revision &&
          view.sourceEpoch <= view.compiledEpoch &&
          (!view.build.sourceVersion || view.build.version === view.build.sourceVersion);
      }
      const stale = t("源码或 PDF 已更新，请重新编译后定位。", "The source or PDF changed. Recompile before jumping to source.");
      try {
        if (!canLocate()) throw Error(stale);
        const targets = await overleaf<{ path: string; line: number; column: number }[]>({ kind: "syncPdf", session: id, ...point });
        if (viewRef.current.project !== view || viewRef.current.session !== id) return;
        if (!canLocate()) throw Error(stale);
        const target = targets.find((target) => view.tree?.files.some((file) => file.path === target.path && file.text));
        if (!target) throw Error(t("这里没有可定位的项目源码。", "No project source was found at this point."));
        const draft = view.drafts.get(target.path);
        if (draft && draft.text !== draft.clean) throw Error(stale);
        await openFile(target.path, target.line, target.column);
      } catch (error) {
        view.syncError = error instanceof Error ? error.message : String(error);
      }
    });
  }

  async function compile(run: boolean) {
    await perform("compile", async (view, id) => {
      const epoch = view.sourceEpoch;
      view.compiling = run;
      if (run) { view.pdfError = undefined; view.syncError = undefined; view.pdfExport = undefined; update(); }
      try {
        const known = view.pdf ? view.build?.pdfRevision : undefined;
        const { pdf, ...build } = await overleaf<OverleafBuild>({ kind: "compile", session: id, run, known });
        if (pdf) view.pdf = Uint8Array.from(atob(pdf), (character) => character.charCodeAt(0));
        view.build = build;
        if ((run || pdf) && !build.stale && !build.error) view.compiledEpoch = epoch;
        if (run) {
          automatic.current.set(key, JSON.stringify([build.sourceVersion, epoch]));
        }
      } catch (error) {
        if (run) view.pdfError = String(error);
      } finally {
        view.compiling = false;
      }
    });
  }

  async function exportPdf() {
    await perform("exportPdf", async (view, id) => {
      const revision = view.build?.pdfRevision;
      if (!view.pdf || !revision) return;
      view.pdfExport = undefined;
      try {
        if (await overleaf<boolean>({ kind: "exportPdf", session: id, revision })) view.pdfExport = {};
      } catch (error) {
        view.pdfExport = { error: String(error) };
      }
    });
  }

  const sourceVersion = project?.build?.sourceVersion;
  const sourceEpoch = project?.sourceEpoch;
  const needsCompile = Boolean(project && (project.build?.stale || project.sourceEpoch > project.compiledEpoch));
  const compiling = project?.inProgress.has("compile");
  useEffect(() => {
    const signature = JSON.stringify([sourceVersion, sourceEpoch]);
    if (!session || !auto || !needsCompile || compiling || automatic.current.get(key) === signature) return;
    const timer = window.setTimeout(() => {
      automatic.current.set(key, signature);
      void compile(true);
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [key, session, sourceVersion, sourceEpoch, needsCompile, compiling, auto]);

  function onDraft(path: string, changed: TexDraft) {
    if (!project) return;
    const previous = project.drafts.get(path);
    project.drafts.set(path, changed);
    editorPositions.current[JSON.stringify([session, key, path])] = { anchor: changed.anchor, head: changed.head, scroll: changed.scroll };
    window.clearTimeout(positionTimer.current);
    positionTimer.current = window.setTimeout(() => localStorage.setItem(editorKey, JSON.stringify(editorPositions.current)), 250);
    if (previous?.text !== changed.text) {
      project.indexes.set(path, texIndex(changed.text));
      if (binding?.live || previous?.text === previous?.clean || changed.clean === changed.text) update();
    }
  }

  async function save() {
    if (!project?.active || !binding?.live || binding.writable === false || !session) return;
    const path = project.active;
    if (!project.drafts.has(path)) return;
    await perform("save", async () => {
      for (let tries = 0; project.drafts.get(path)?.text !== project.drafts.get(path)?.clean; tries++) {
        if (tries >= 4 || !await flush(project, path, session, true)) return;
      }
      await compileConfirmed(project, session);
    });
  }

  async function compileConfirmed(view: ProjectView, target: string) {
    while (view.inProgress.has("compile")) await new Promise<void>((resolve) => window.setTimeout(resolve, 100));
    if (viewRef.current.project === view && viewRef.current.session === target) await compile(true);
  }

  async function decide(decision: ReviewDecision) {
    if (!selectedReview) return false;
    const { id, revision, path } = selectedReview;
    let accepted = false;
    await perform("decide", async (view, target) => {
      setReviewError("");
      try {
        const includes = (files: { path: string; directory?: boolean }[], file: string) =>
          files.some((item) => file === item.path || Boolean(item.directory && file.startsWith(item.path + "/")));
        const deletionTargets = selectedReview.deletions ?? [selectedReview];
        if (decision.kind === "approve" && selectedReview.kind === "delete" &&
            [...view.drafts].some(([file, draft]) => includes(deletionTargets, file) && draft.text !== draft.clean)) {
          throw Error(t("请先保存或保留将被删除文件中的草稿。", "Save or keep a copy of any draft in the deletion target before approving."));
        }
        if (decision.kind === "undo" && (view.live.get(path)?.sending ||
            view.drafts.has(path) && view.drafts.get(path)!.text !== view.drafts.get(path)!.clean)) {
          throw Error(t("请先保存或复制当前草稿，再撤销审批修改。", "Save or copy your current draft before undoing the approved edit."));
        }
        const next = await overleaf<Suggestion>({ kind: "decide", session: target, id, revision, decision });
        if (viewRef.current.project !== view || viewRef.current.session !== target) return;
        setReview({ key, session: target, suggestion: next });
        controller.updateSuggestion(next);
        if (view.tree && (next.canUndo || view.tree.lastApproval?.id === id)) {
          view.tree.lastApproval = next.canUndo ? next : null;
        }
        accepted = true;
        if (next.kind === "delete") {
          const deleted = (next.deletions ?? [next]).filter((item) => item.status === "applied");
          const removed = (file: string) => includes(deleted, file);
          if (deleted.length) {
            view.sourceEpoch++;
            view.tabs = view.tabs.filter((file) => !removed(file));
            for (const file of view.drafts.keys()) if (removed(file)) {
              view.drafts.delete(file);
              view.live.delete(file);
              view.indexes.delete(file);
              view.loaded.delete(file);
            }
            if (view.active && removed(view.active)) view.active = view.tabs.at(-1);
          }
          if (deleted.length || next.status === "unconfirmed") await loadTree(view, target);
          if (next.status === "applied") setReview(undefined);
          return;
        }
        if (next.kind === "upload") {
          const uploaded = next.files?.some((file) => file.status === "applied");
          const hadUploads = selectedReview.files?.some((file) => file.status === "applied");
          if (uploaded && !hadUploads) {
            view.sourceEpoch++;
            await loadTree(view, target);
          }
          return;
        }
        const before = selectedReview.blocks?.filter((block) => block.status === "applied").length;
        const after = next.blocks?.filter((block) => block.status === "applied").length;
        if (before !== after) {
          const result = await overleaf<LiveDocument>({ kind: "liveRead", session: target, path });
          if (view.drafts.has(path) && !view.live.get(path)?.sending) reconcile(view, path, result);
          view.sourceEpoch++;
        }
      } catch (error) {
        setReviewError(String(error));
      }
    });
    return accepted;
  }

  const waiting = controller.waiting ?? [];

  const stageNotes: NoteDelivery = async (notes, revision, copy) => {
    if (!session || !project || !binding) throw Error(t("请重新打开项目。", "Reopen the project."));
    const current = () => {
      const view = viewRef.current;
      return view.session === session && view.project === project && view.binding?.grantId === binding.grantId &&
        (copy || Boolean(view.binding?.live && view.binding.writable)) &&
        (!revision || (project.build?.pdfRevision === revision && !stalePdf(project)));
    };
    await deliverNotes(notes, revision, copy, {
      session, key: sessionKey({ machineId: "local", id: session }), binding, terminal, current, stage,
    });
  };

  const reviewBlocked = () => !document.hasFocus() ||
    document.querySelector("dialog:modal, [data-retained-space]:not([hidden]) :is(.pdf-design-editor,.pdf-design-picking,.paper-search:focus-within)");

  async function openSuggestion(item: Suggestion, cancelled?: () => boolean) {
    setReviewError("");
    await perform("inspect", async (view, id) => {
      const suggestion = await overleaf<Suggestion>({ kind: "inspect", session: id, id: item.id });
      if (viewRef.current.project !== view || viewRef.current.session !== id || cancelled?.()) return;
      seenReviews.current.add(JSON.stringify([key, id, item.id]));
      setReview({ key, session: id, suggestion });
    });
  }

  async function queueFileAction(action: FileAction) {
    if (!session || !project) return;
    const id = crypto.randomUUID();
    const suggestion = await overleaf<Suggestion>({ ...action, session, id });
    if (viewRef.current.project !== project || viewRef.current.session !== session) return;
    seenReviews.current.add(JSON.stringify([key, session, id]));
    setReviewError("");
    setReview({ key, session, suggestion });
    controller.updateSuggestion(suggestion);
  }

  useEffect(() => {
    if (selectedReview || !session) return;
    const unseen = waiting.find(item => item.status === "pending" &&
      !seenReviews.current.has(JSON.stringify([key, session, item.id])));
    if (!unseen) return;
    let disposed = false;
    let timer: number;
    const attempt = async () => {
      window.clearTimeout(timer);
      if (disposed || seenReviews.current.has(JSON.stringify([key, session, unseen.id]))) return;
      if (reviewBlocked()) {
        timer = window.setTimeout(attempt, 900);
        return;
      }
      await openSuggestion(unseen, () => disposed || Boolean(reviewBlocked()));
      if (!disposed && !seenReviews.current.has(JSON.stringify([key, session, unseen.id]))) timer = window.setTimeout(attempt, 2500);
    };
    void attempt();
    window.addEventListener("focus", attempt);
    document.addEventListener("close", attempt, true);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      window.removeEventListener("focus", attempt);
      document.removeEventListener("close", attempt, true);
    };
  }, [key, session, waiting, selectedReview]);
  const dimensions = { "--overleaf-editor-size": size.editor + "%", "--overleaf-tree-size": size.tree + "%",
    "--overleaf-pdf-size": size.pdf } as CSSProperties;
  return { project, key, workspace, session, stageNotes, binding, draft, size, dimensions, writable: binding?.writable !== false, waiting, selectedReview, reviewError, auto,
    replies: session ? controller.bindings[session]?.pdfReplies : undefined,
    expandReview(expanded: boolean) {
      if (project) { project.book.expanded = expanded; update(); }
    },
    resize(axis: keyof PaneSize, value: number) {
      if (axis === "pdf" && project) project.book.expanded = false;
      setSize((current) => {
        const next = { ...current, [axis]: axis === "pdf" ? pdfShare(value) : Math.round(Math.max(20, Math.min(axis === "editor" ? 65 : 52, value))) };
        localStorage.setItem(sizeKey, JSON.stringify(next));
        return next;
      });
    },
    toggleAuto() {
      const next = { ...autos, [key]: !auto };
      setAutos(next); localStorage.setItem(autoKey, JSON.stringify(next));
    },
    openFile, jumpToPdfSource, onDraft, save, compile, exportPdf, decide, live: Boolean(binding?.live), liveFile,
    cursor(path: string, row: number, column: number) {
      const file = project?.live.get(path);
      const position = row + ":" + column;
      if (!binding?.live || !session || !file || !document.hasFocus() || file.cursor === position) return;
      file.cursor = position;
      void overleaf({ kind: "liveCursor", path, session, row, column }).catch(() => {});
    },
    recover() {
      if (!project || !activePath || !liveFile?.online) return;
      const current = project.drafts.get(activePath);
      if (!current || !window.confirm(t("用线上版本替换当前草稿？", "Replace this draft with the online version?"))) return;
      const online = liveFile.online;
      project.drafts.set(activePath, { ...current, clean: current.text });
      reconcile(project, activePath, online);
    },
    browser: binding?.url ? () => { void perform("browser", async () => { await invoke("open_web_link", { url: binding.url }); }); } : undefined,
    closeReview() { setReview(undefined); setReviewError(""); },
    openSuggestion, queueFileAction,
    closeFile(path: string) {
      const index = project?.tabs.indexOf(path) ?? -1;
      if (!project || index < 0) return;
      project.tabs = project.tabs.filter((file) => file !== path);
      if (project.active === path) project.active = project.tabs[index] ?? project.tabs[index - 1];
      // Keep the draft, including conflicts. A document that can sync still
      // gets its final autosave even after the editor tab has unmounted.
      if (binding?.live && session) {
        const sending = project.live.get(path)?.sending;
        if (sending) void sending.then((saved) => { if (saved) void flush(project, path, session); });
        else void flush(project, path, session);
      }
      update();
    },
    allFolders(expanded: boolean) {
      if (!project) return;
      project.folders.clear();
      if (expanded) for (const item of project.tree?.files ?? []) {
        if (item.directory) project.folders.add(item.path);
        for (let folder = item.path.lastIndexOf("/"); folder > 0; folder = item.path.lastIndexOf("/", folder - 1)) {
          project.folders.add(item.path.slice(0, folder));
        }
      }
      update();
    },
    toggleFolder(path: string) {
      if (!project) return;
      if (project.folders.has(path)) project.folders.delete(path); else project.folders.add(path);
      update();
    },
  };
}
type Workspace = ReturnType<typeof useOverleafWorkspace>;

export function OverleafDivider({ model, axis }: { model: Workspace; axis: keyof PaneSize }) {
  const drag = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => drag.current?.abort(), []);
  const horizontal = axis === "editor";
  const direction = axis === "tree" ? 1 : -1;
  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const reference = axis === "pdf" ? handle.closest(".app") : handle.parentElement;
    if (!reference) return;
    const size = reference.getBoundingClientRect();
    const span = axis === "pdf" && !reference.classList.contains("sidebar-hidden")
      ? size.right - handle.parentElement!.getBoundingClientRect().left
      : horizontal ? size.height : size.width;
    const initial = horizontal ? event.clientY : event.clientX;
    const current = model.size[axis];
    drag.current?.abort();
    const controller = new AbortController();
    drag.current = controller;
    const pointer = event.pointerId;
    handle.setPointerCapture(event.pointerId);
    handle.dataset.resizing = "";
    const options = { capture: true, signal: controller.signal };
    const end = (next: globalThis.PointerEvent) => {
      if (next.pointerId === pointer) controller.abort();
    };
    window.addEventListener("pointermove", (next) => {
      if (next.pointerId !== pointer) return;
      model.resize(axis, current + direction * 100 *
        ((horizontal ? next.clientY : next.clientX) - initial) / span);
    }, options);
    window.addEventListener("pointerup", end, options);
    window.addEventListener("pointercancel", end, options);
    window.addEventListener("blur", () => controller.abort(), { signal: controller.signal });
    controller.signal.addEventListener("abort", () => { delete handle.dataset.resizing; }, { once: true });
  }
  return <div tabIndex={0} role="separator" aria-label={axis === "editor" ? t("调整编辑区高度", "Resize editor height")
    : axis === "tree" ? t("调整文件树宽度", "Resize file tree") : t("调整 PDF 宽度", "Resize PDF panel")}
    aria-orientation={horizontal ? "horizontal" : "vertical"} aria-valuenow={model.size[axis]}
    aria-valuemin={axis === "pdf" ? 100 / 3 : 20} aria-valuemax={axis === "pdf" ? 200 / 3 : axis === "editor" ? 65 : 52}
    className={"overleaf-divider " + axis} onPointerDown={start} onKeyDown={(event) => {
      const delta = event.key === (horizontal ? "ArrowDown" : "ArrowRight") ? 1
        : event.key === (horizontal ? "ArrowUp" : "ArrowLeft") ? -1 : 0;
      if (!delta) return;
      event.preventDefault();
      model.resize(axis, model.size[axis] + delta * direction * 2);
    }} />;
}

type TreeNode = { label: string; path: string; text?: boolean; directory?: boolean; nodes: Map<string, TreeNode> };
function fileTree(files: OverleafTree["files"]): TreeNode[] {
  const root = new Map<string, TreeNode>();
  for (const file of files) {
    let nodes = root;
    const parts = file.path.split("/");
    for (const [index, label] of parts.entries()) {
      const path = parts.slice(0, index + 1).join("/");
      const node = nodes.get(label) ?? { label, path, nodes: new Map<string, TreeNode>() };
      nodes.set(label, node);
      if (index === parts.length - 1) { node.text = file.text; node.directory = file.directory; }
      nodes = node.nodes;
    }
  }
  return [...root.values()];
}

function isFolder(node: TreeNode) { return Boolean(node.directory || node.nodes.size); }

function FileTree({ model, nodes }: { model: Workspace; nodes: TreeNode[] }) {
  const ordered = [...nodes].sort((left, right) => Number(isFolder(right)) - Number(isFolder(left))
    || left.label.localeCompare(right.label, undefined, { numeric: true }));
  return <ul>{ordered.map((node) => {
    const directory = isFolder(node);
    const expanded = model.project?.folders.has(node.path) ?? false;
    const pending = model.waiting.some((item) => item.path === node.path);
    const format = previewFormat(node.path);
    const Icon = directory ? expanded ? FolderOpen : Folder : format === "png" ? FileImage : node.text || format === "pdf" ? FileText : File;
    const Chevron = expanded ? ChevronDown : ChevronRight;
    return <li key={node.path}>
      <button type="button" title={node.path}
        aria-expanded={directory ? expanded : undefined} aria-current={!directory && model.project?.active === node.path || undefined}
        onClick={() => directory ? model.toggleFolder(node.path) : void model.openFile(node.path)}>
        {directory && <Chevron aria-hidden="true" />}<Icon aria-hidden="true" /><span>{node.label}</span>{pending && <i className="completion-dot" aria-label={t("待批准", "Pending approval")} />}
      </button>
      {expanded && directory && (node.nodes.size ? <FileTree model={model} nodes={[...node.nodes.values()]} />
        : <p className="overleaf-empty-folder">{t("空文件夹", "Empty folder")}</p>)}
    </li>;
  })}</ul>;
}

export function OverleafEditor({ model, dark, name }: { model: Workspace; dark: boolean; name: string }) {
  const { project, draft, selectedReview } = model;
  const [manager, setManager] = useState<{ key: string; session?: string }>();
  if (!project) return null;
  const path = project.active;
  const binary = path && project.tree?.files.find((entry) => entry.path === path)?.text === false;
  const format = binary && path ? previewFormat(path) : undefined;
  const folders = project.tree?.files.some((item) => item.directory || item.path.includes("/"));
  return <>
    <OverleafDivider model={model} axis="editor" />
    <section className="overleaf-editor" aria-label={t("Overleaf 编辑器", "Overleaf editor")}>
      <div className="overleaf-files">
        <div className="overleaf-toolbar">
          <strong title={name}>{name}</strong>
          {folders && <button type="button" className="icon-button" onClick={() => model.allFolders(project.folders.size === 0)}
            title={project.folders.size ? t("折叠所有文件夹", "Collapse all folders") : t("展开所有文件夹", "Expand all folders")}
            aria-label={project.folders.size ? t("折叠所有文件夹", "Collapse all folders") : t("展开所有文件夹", "Expand all folders")}>
            {project.folders.size ? <ChevronsDownUp aria-hidden="true" /> : <ChevronsUpDown aria-hidden="true" />}
          </button>}
          <button type="button" className="icon-button" title={t("放大文件管理", "Expand file manager")}
            aria-label={t("放大文件管理", "Expand file manager")}
            onClick={() => setManager({ key: model.key, session: model.session })}><Maximize2 aria-hidden="true" /></button>
          {project.tree?.lastApproval && <button type="button" className="icon-button"
            aria-label={t("撤销上次审批修改", "Undo last approved edit")}
            title={t("撤销上次审批修改", "Undo last approved edit") + " · " + project.tree.lastApproval.path}
            disabled={project.inProgress.has("inspect") || project.inProgress.has("decide")}
            onClick={() => void model.openSuggestion(project.tree!.lastApproval!)}><Undo2 aria-hidden="true" /></button>}
          <OverleafAgentBriefButton />
        </div>
        {!project.tree && !project.error && <p className="settings-note"><LoaderCircle className="spinner" /> {t("正在读取文件…", "Loading files…")}</p>}
        {model.waiting.map((item) => <button key={item.id} type="button" className="overleaf-suggestion" title={item.description}
          onClick={() => model.openSuggestion(item)}>{displayStatus(item.status)} · {(item.deletions?.length ?? 0) > 1
            ? t(`删除 ${item.deletions!.length} 个文件`, `Delete ${item.deletions!.length} files`) : item.path}</button>)}
        <FileTree model={model} nodes={fileTree(project.tree?.files ?? [])} />
      </div>
      <OverleafDivider model={model} axis="tree" />
      <div className="overleaf-source">
        {project.error && <p className="detail-inline-error" role="alert">{project.error}</p>}
        {model.liveFile?.fault && <p className="detail-inline-error" role="status">
          {model.liveFile.fault}{model.liveFile.online && <button type="button" className="text-button" onClick={model.recover}>{t("加载线上版本", "Load online version")}</button>}
        </p>}
          <div className="overleaf-toolbar">
            <div className="overleaf-tabs" aria-label={t("打开的文件", "Open files")}>
              {project.tabs.map((file) => {
                const title = file.split("/").at(-1);
                const draft = project.drafts.get(file);
                const dirty = draft && draft.text !== draft.clean;
                return <div key={file} className="overleaf-tab" data-active={path === file} onAuxClick={(event) => {
                  if (event.button === 1) { event.preventDefault(); model.closeFile(file); }
                }}>
                  <button type="button" className="overleaf-tab-name" title={file} aria-pressed={path === file}
                    onClick={() => void model.openFile(file)}>{title}{dirty ? " •" : ""}</button>
                  <button type="button" className="icon-button overleaf-tab-close"
                    aria-label={t(`关闭 ${title}`, `Close ${title}`)}
                    title={dirty ? t("关闭标签页并保留草稿", "Close tab and keep draft") : t("关闭标签页", "Close tab")}
                    onClick={() => model.closeFile(file)}><X aria-hidden="true" /></button>
                </div>;
              })}
            </div>
            {model.live && model.liveFile?.writable && !model.liveFile.fault && <span className="settings-note">
              {model.liveFile.sending || draft?.text !== draft?.clean ? t("正在同步…", "Syncing…") : t("已同步", "Synced")}
            </span>}
            {path && !binary && (model.writable && model.liveFile?.writable !== false ? <button type="button" className="compact" disabled={!draft || project.inProgress.has("save")}
              onClick={() => void model.save()}>{project.inProgress.has("save") ? t("正在保存…", "Saving…") : t("保存并编译", "Save and compile")}</button> : <>
              <span className="settings-note" title={t("可在 Overleaf 网页上检查访问权限或跟踪更改设置。", "Check access or tracked-changes settings on Overleaf.")}>{t("只读", "Read only")}</span>
              {model.browser && <button type="button" className="compact" onClick={model.browser}>{t("在 Overleaf 编辑", "Edit in Overleaf")}</button>}
            </>)}
          </div>
          {!path && <div className="overleaf-no-file" role="img" aria-label="Happiest × Overleaf">
            <img src="/happiest.svg" alt="" /><X aria-hidden="true" /><Leaf aria-hidden="true" className="overleaf-empty-logo" />
          </div>}
          {path && format && model.session && <OverleafFilePreview key={JSON.stringify([model.key, model.session, path])}
            session={model.session} path={path} format={format} />}
          {binary && !format && <div className="overleaf-binary">
            <strong>{path}</strong>
            <p className="settings-note">{t("此文件无法在 TeX 编辑器中预览。", "This file cannot be previewed in the TeX editor.")}</p>
            {model.browser && <button type="button" className="compact" onClick={model.browser}>{t("在 Overleaf 打开项目", "Open project in Overleaf")}</button>}
          </div>}
          {!binary && path && draft && <Suspense fallback={null}><TexEditor key={model.session + model.key + path + model.writable + model.liveFile?.writable} draft={draft} revision={project.location} readOnly={!model.writable || model.liveFile?.writable === false} cursors={model.liveFile?.cursors} onCursor={(row, column) => model.cursor(path, row, column)} paths={project.tree?.files.map((item) => item.path) ?? []}
            indexes={project.indexes} dark={dark} onDraft={(value) => model.onDraft(path, value)} onSave={() => void model.save()} /></Suspense>}
      </div>
    </section>
    {manager?.key === model.key && manager.session === model.session && <OverleafFileManager
      key={model.key} name={name} tree={project.tree} initialFolder={path?.slice(0, Math.max(0, path.lastIndexOf("/"))) ?? ""}
      writable={model.live && model.writable} close={() => setManager(undefined)} queue={model.queueFileAction}
      openFile={(file) => { setManager(undefined); void model.openFile(file); }} />}
    {selectedReview && <OverleafReview key={selectedReview.id} suggestion={selectedReview}
      notes={selectedReview.author === model.session ? project.book.notes : undefined}
      busy={project.inProgress.has("decide")} error={model.reviewError} close={model.closeReview} decide={model.decide}
      dark={dark} paths={project.tree?.files.map((item) => item.path) ?? []} indexes={project.indexes} />}
  </>;
}

export function OverleafPdf({ model }: { model: Workspace }) {
  const project = model.project;
  const [logKey, setLogKey] = useState<string>();
  const position = useRef(readPreference<Record<string, PdfPosition>>(pdfKey, {}));
  const timer = useRef<number | undefined>(undefined);
  const ownedPositions = useRef<Record<string, true>>({});
  const savePosition = () => {
    const updates = Object.fromEntries(Object.entries(position.current).filter(([key]) => ownedPositions.current[key]));
    localStorage.setItem(pdfKey, JSON.stringify({ ...readPreference<Record<string, PdfPosition>>(pdfKey, {}), ...updates }));
  };
  useEffect(() => () => {
    if (timer.current === undefined) return;
    window.clearTimeout(timer.current);
    savePosition();
  }, []);
  if (!project) return null;

  const running = Boolean(project.compiling);
  const log = project.build?.log;
  const showLog = Boolean(log) && logKey === model.key;
  const error = project.pdfError || project.build?.error;
  const stale = project.pdf && (project.build?.stale || project.sourceEpoch > project.compiledEpoch);
  const diagnostics = showLog ? Array.from(log!.matchAll(/^\s*(?:\.\/)?([^\r\n]+\.(?:tex|bib|sty|cls)):(\d+):\s*(.*)$/gm))
    .filter((match) => project.tree?.files.some(({ path, text }) => path === match[1] && text)).slice(0, 6) : [];
  const auto = t("自动编译", "Auto compile");
  const compile = t("编译 PDF", "Compile PDF");
  const toggleLog = t("编译日志", "Compile log");
  const download = t("下载 PDF", "Download PDF");
  const exporting = project.inProgress.has("exportPdf");
  const saved = project.pdfExport && !project.pdfExport.error;

  return <aside className="detail-docked overleaf-pdf" aria-label={t("Overleaf PDF 预览", "Overleaf PDF preview")}>
    {project.pdf ? <Suspense fallback={<p className="overleaf-pdf-empty" role="status">{t("正在加载 PDF…", "Loading PDF…")}</p>}>
      <PdfReader key={JSON.stringify([model.session, model.key])} bytes={project.pdf}
        design={model.binding && model.session ? { book: project.book, binding: model.binding, session: model.session,
          stage: model.stageNotes, expand: model.expandReview, replies: model.replies, stale: stalePdf(project) } : undefined}
        revision={project.build?.pdfRevision} onSource={model.jumpToPdfSource} initialPosition={position.current[JSON.stringify([model.session, model.key])] ?? position.current[model.key]} onPosition={(value) => {
        ownedPositions.current[JSON.stringify([model.session, model.key])] = true;
        position.current[JSON.stringify([model.session, model.key])] = value;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => {
          timer.current = undefined;
          savePosition();
        }, 300);
      }} />
    </Suspense> : !running && <p className="overleaf-pdf-empty">{t("编译后在这里预览 PDF", "Compile to preview the PDF")}</p>}

    <div className="overleaf-pdf-build-controls overleaf-pdf-float">
      {project.pdf && project.build?.pdfRevision && <button type="button" className="icon-button" title={download} aria-label={download}
        disabled={exporting || running} onClick={() => void model.exportPdf()}>
        {exporting ? <LoaderCircle className="spinner" aria-hidden="true" /> : saved ? <Check aria-hidden="true" /> : <Download aria-hidden="true" />}
      </button>}
      <button type="button" className="icon-button" title={auto} aria-label={auto} aria-pressed={model.auto}
        onClick={model.toggleAuto}><RefreshCw /></button>
      {log && <button type="button" className="icon-button" title={toggleLog} aria-label={toggleLog}
        aria-expanded={showLog} onClick={() => setLogKey(showLog ? undefined : model.key)}><FileText /></button>}
      {running ? <button type="button" className="icon-button" disabled aria-label={t("正在编译", "Compiling")}>
        <LoaderCircle className="spinner" aria-hidden="true" /></button>
        : <button type="button" className="icon-button" title={compile} aria-label={compile} disabled={project.inProgress.has("compile")}
          onClick={() => void model.compile(true)}><Play /></button>}
    </div>
    {!running && (error || stale) && <p className="overleaf-pdf-status overleaf-pdf-float" role={error ? "alert" : "status"}
      title={error || t("源码已更新，当前显示上一次的编译结果。", "The source changed. Showing the previous build.")}>
      {error ? <span>{error}</span> : t("旧版 PDF", "Previous PDF")}
    </p>}
    {(project.syncError || project.inProgress.has("syncPdf")) && <p className="overleaf-pdf-error overleaf-pdf-float" role={project.syncError ? "alert" : "status"}>
      {project.syncError || t("正在定位源码…", "Finding the source…")}
    </p>}
    {project.pdfExport?.error && !project.syncError && !project.inProgress.has("syncPdf") &&
      <p className="overleaf-pdf-error overleaf-pdf-float" role="alert">{project.pdfExport.error}</p>}
    <p className="overleaf-pdf-export-status" role="status">{saved ? t("PDF 已保存", "PDF saved") : ""}</p>
    {showLog && <div className="overleaf-pdf-log overleaf-pdf-float" aria-label={toggleLog}>
      <div className="overleaf-pdf-log-heading"><strong>{toggleLog}</strong>
        <button type="button" className="icon-button" aria-label={t("关闭日志", "Close log")} onClick={() => setLogKey(undefined)}><X /></button>
      </div>
      {diagnostics.map((match, index) => <button type="button" className="text-button" key={index}
        onClick={() => void model.openFile(match[1]!, Number(match[2]))}>{match[1]}:{match[2]}</button>)}
      <pre>{log}</pre>
    </div>}
  </aside>;
}
