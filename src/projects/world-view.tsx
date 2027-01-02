import { useState, useRef, useLayoutEffect, useImperativeHandle, type Ref } from "react";
import {
  Search,
  FolderOpen,
  History,
  StickyNote,
  Settings2,
  Undo2,
  Grid2X2,
  Rows3,
  Network,
  Plus,
  MousePointerSquareDashed,
  Lock,
  X,
  Send,
  Layers,
  ChevronRight,
} from "lucide-react";
import { workspaceStorage } from "../workspace-storage";
import { workspaceState } from "../workspace-client";
import { uiText as t } from "../ui-language";
import { spaceQuota } from "../agent-usage";
import { experimentKey } from "../experiments-controller";
import { ProjectCanvas, type CanvasHandle, type CanvasMemory, type WorldRequest } from "./canvas";
import { buildGraph, isMaterial, type Item } from "./graph";
import { material } from "./delivery";
import { emptyProject, sessionIdentity, type Project, type Wire } from "./model";
import { unique, when, type Context } from "./types";
import { idle, layout, migrate, order, readWorld, search, uid, worldKey, type Box, type World } from "./world";
import { WorldStage, type StageHandle } from "./world-stage";
import "./world.css";

type Props = {
  trees: ReturnType<typeof projectTrees>;
  context: Omit<Context, "project" | "receipt"> & {
    receipt: (row: Parameters<Context["receipt"]>[0], project: Project) => void;
  };
  memory: Map<string, CanvasMemory>;
  ref: Ref<CanvasHandle>;
  covered: boolean;
  library: () => void;
  focusProject?: string;
  outline: Ref<(id: string) => void>;
};
const flip = (a: string[], k: string) => (a.includes(k) ? a.filter((i) => i !== k) : [...a, k]);
function useLayoutStore() {
  const epoch = workspaceState().epoch;
  const invalid = t("无法保存布局，原记录已保留", "Cannot save layout. Original preserved.");
  const [error, report] = useState("");
  const raw = useRef<string | null>(null),
    undo = useRef<World[]>([]);
  function read() {
    try {
      raw.current = workspaceStorage.getItem(worldKey);
      return readWorld(raw.current);
    } catch {
      raw.current = "!invalid";
      return readWorld(null);
    }
  }
  const [world, set] = useState(read),
    last = useRef(world);
  function refresh() {
    if (workspaceState().epoch !== epoch) return;
    last.current = read();
    set(last.current);
    undo.current = [];
  }
  useLayoutEffect(() => {
    const listener = (e: StorageEvent) => {
      if (!e.key || e.key.endsWith(worldKey)) refresh();
    };
    window.addEventListener("storage", listener);
    return () => window.removeEventListener("storage", listener);
  }, [epoch]);
  function save(fn: (w: World) => World, record = true) {
    try {
      if (epoch !== workspaceState().epoch || raw.current === "!invalid") throw Error();
      if (workspaceStorage.getItem(worldKey) !== raw.current) {
        refresh();
        report(t("布局已在其他窗口更新，请重试", "Layout updated elsewhere. Retry."));
        return;
      }
      const next = fn(last.current),
        value = JSON.stringify(next);
      if (value === raw.current) return;
      workspaceStorage.setItem(worldKey, value);
      if (record) undo.current = [...undo.current.slice(-23), last.current];
      raw.current = value;
      last.current = next;
      set(next);
      report("");
    } catch {
      report(invalid);
    }
  }
  function revert() {
    const prev = undo.current.pop();
    if (prev) save((w) => ({ ...prev, camera: w.camera }), false);
  }
  return { world, save, revert, canUndo: !!undo.current.length, error: raw.current === "!invalid" ? invalid : error };
}

export function projectTrees(projects: Project[], source: Context["source"]) {
  return order(
    projects
      .filter((p) => !p.doc.archived)
      .map((p) => {
        const graph = buildGraph(p, source);
        const quota = graph.nodes.find((n) => n.kind === "quota");
        if (quota) {
          const used = p.members.flatMap(({ session: s }) => {
            if (!s.machineId || s.offline || (s.paired && !source.resources.pairedReady)) return [];
            const q = spaceQuota(s.machineId, !!s.paired, s.agent);
            return [q.fiveHour?.usedPercent, q.weekly?.usedPercent].filter((v): v is number => v != null);
          });
          if (used.length) {
            const left = Math.max(0, 100 - Math.round(Math.max(...used)));
            quota.status = left + "%";
            if (left < 20) quota.tone = "warn";
          }
        }
        return {
          p,
          graph,
          warn: graph.nodes.filter((n) => n.tone === "warn" && n.kind !== "quota").length,
          live: graph.nodes.filter((n) => n.tone === "live" && n.kind !== "machine").length,
        };
      })
  );
}

export function ProjectWorld({ trees, context, memory, ref, covered, library, focusProject, outline }: Props) {
  const { source, actions } = context;
  const { world, save, revert, canUndo, error } = useLayoutStore();
  const [query, find] = useState(""),
    [index, step] = useState(0);
  const [narrow, measure] = useState(false),
    [mode, switchMode] = useState<boolean>();
  const [selected, highlight] = useState(""),
    [picked, choose] = useState<string[]>([]);
  const [box, boxing] = useState(false),
    [wire, link] = useState<Wire>();
  const [drawer, inspect] = useState<{ pid: string; request: WorldRequest }>();
  const [global, history] = useState(false);
  const field = useRef<HTMLInputElement>(null),
    surface = useRef<HTMLDivElement>(null);
  const stage = useRef<StageHandle>(null),
    panel = useRef<CanvasHandle>(null);
  const list = mode ?? narrow;
  const state = migrate(world, trees);
  const hits = search(trees, query);
  const [reveal, force] = useState("");
  const { clusters, all } = layout(
    trees,
    state,
    [t("成员与协作", "Team"), t("文件与便签", "Files & notes"), t("机器与余量", "Resources")],
    matchMedia("(pointer:coarse)").matches || !context.desktop,
    reveal ? [...hits, reveal] : hits
  );
  const active = all.get(selected)?.tree || trees.find((v) => uid(v.p.doc.id) === selected) || trees[0];
  const current = trees.find((v) => v.p.doc.id === drawer?.pid);
  const nodes = trees.flatMap((v) => v.graph.nodes.map((item) => ({ item, key: uid(v.p.doc.id, item.id), tree: v })));
  const refs = nodes.filter((n) => picked.includes(n.key) && isMaterial(n.item));
  const allGraph = () => {
    const items = nodes
      .filter((n) => isMaterial(n.item))
      .map((n) => ({
        ...n.item,
        id: n.key,
        originProject: n.tree.p.doc.id,
        title: n.tree.p.name + " · " + n.item.title,
      }));
    return { nodes: items, byId: new Map(items.map((i) => [i.id, i])), wires: [], timeline: [] };
  };
  const treeIds = JSON.stringify(clusters.map((c) => c.root.key));
  useLayoutEffect(() => {
    if (state !== world)
      save(
        () => ({
          ...state,
          anchors: {
            ...state.anchors,
            ...Object.fromEntries(
              clusters.map((c) => {
                const id = c.root.tree.p.doc.id;
                return [id, world.anchors[id] ?? { x: c.x, y: c.y }];
              })
            ),
          },
        }),
        false
      );
  }, [treeIds]);
  useLayoutEffect(() => {
    const el = surface.current!;
    const resize = () => {
      if (el.clientWidth) measure(el.clientWidth < 660);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  function locate(key: string, center = true) {
    highlight(key);
    force(key);
    requestAnimationFrame(() => stage.current?.focus(key, center));
  }
  function root(pid: string) {
    highlight(uid(pid));
    force("");
    close();
    stage.current?.fit(uid(pid));
  }
  useImperativeHandle(outline, () => root);
  useLayoutEffect(() => {
    if (focusProject) locate(uid(focusProject));
  }, [focusProject]);
  const match = hits[index % hits.length];
  useLayoutEffect(() => {
    if (match) locate(match);
    else force("");
  }, [match, query]);
  function close() {
    inspect(undefined);
    history(false);
  }
  function back() {
    const menu = surface.current?.querySelector<HTMLDetailsElement>(".mm-more[open]");
    if (menu) {
      menu.open = false;
      return true;
    }
    if (wire) {
      link(undefined);
      return true;
    }
    if (drawer) {
      if (!panel.current?.back()) close();
      return true;
    }
    if (picked.length) {
      choose([]);
      return true;
    }
    if (query) {
      find("");
      return true;
    }
    if (box) {
      boxing(false);
      return true;
    }
    if (selected) {
      highlight("");
      force("");
      return true;
    }
    return false;
  }
  useImperativeHandle(ref, () => ({ back, show: () => {} }));
  function open(pid: string, request: WorldRequest) {
    if (!request.id) highlight(uid(pid));
    history(false);
    inspect({ pid, request });
    if (request.id) {
      const key = uid(pid, request.id);
      highlight(key);
      if (!all.has(key)) force(key);
      requestAnimationFrame(() => stage.current?.focus(key));
    }
  }
  function draft(b?: Box, extra?: string) {
    const v = b?.tree || active;
    if (!v) return;
    const recipient = b?.item?.kind === "agent" ? b.item.member : v.p.lead;
    const items = allGraph().nodes.filter((n) => picked.includes(n.id) || n.id === b?.key || n.id === extra);
    const ids = new Set([v.p.doc.id, ...items.map((n) => n.originProject)]);
    for (const tree of trees)
      if (
        ids.has(tree.p.doc.id) &&
        !tree.p.doc.visited &&
        !context.save(tree.p.doc, (d) => ({ ...d, visited: Date.now() }))
      )
        return;
    open(v.p.doc.id, {
      pane: "draft",
      id: b?.item?.id,
      selection: { items: items.map(material), recipient: recipient && sessionIdentity(recipient.session) },
    });
  }
  function toggle(b: Box) {
    if (b.item) return;
    force("");
    find("");
    save((w) => ({
      ...w,
      manual: [...new Set([...w.manual, b.key])],
      collapsed: b.folded ? w.collapsed.filter((k) => k !== b.key) : [...w.collapsed, b.key],
    }));
  }
  function pick(b: Box, action: "focus" | "open" | "toggle" | "add" | "send" | "select" | "fit") {
    const {
        tree: { p },
        item: n,
        key,
      } = b,
      pid = p.doc.id;
    if (action === "add") {
      if (!n || isMaterial(n)) choose(flip(picked, key));
      return;
    }
    if (action === "toggle") return toggle(b);
    if (action === "fit") {
      close();
      return requestAnimationFrame(() => stage.current?.fit(key));
    }
    if (action === "send") return draft(b);
    if (action === "open") {
      if (!n) {
        close();
        return toggle(b);
      }
      if (n.kind === "agent") return actions.open(n.member!.session.key);
      if (n.run) return source.experiments.show(experimentKey(n.run));
      if (n.kind === "room") return actions.room(n.group!.id);
    }
    highlight(key);
    open(pid, { pane: n ? (n.file && action === "open" ? "preview" : "detail") : "nodes", id: n?.id });
  }
  function locked(b: Box) {
    return state.locked.includes(b.key) || (!!b.item && b.tree.p.doc.layout.locked.includes(b.item.id));
  }
  function move(b: Box, d: { x: number; y: number }, other?: Box, port?: boolean) {
    const {
      item: n,
      tree: { p },
      key,
    } = b;
    if (port) {
      if (n && other?.item) link({ from: key, to: other.key, label: "" });
      return;
    }
    if (n && isMaterial(n) && other?.item?.kind === "agent") {
      return draft(other, key);
    }
    if (locked(b)) return;
    if (n?.note && other?.item && other.tree === b.tree) {
      context.save(p.doc, (doc) => ({
        ...doc,
        notes: doc.notes.map((row) =>
          row.id === n.note!.id ? { ...row, anchor: other.item!.id, version: other.item!.version } : row
        ),
      }));
      return;
    }
    if (!b.parent) {
      const c = clusters.find((v) => v.root === b)!;
      save((w) => ({ ...w, anchors: { ...w.anchors, [p.doc.id]: { x: b.x + d.x, y: c.y + d.y, pinned: true } } }));
    } else if (n)
      save((w) => {
        const old = w.nodeOffsets[key] || { x: 0, y: 0 };
        return { ...w, nodeOffsets: { ...w.nodeOffsets, [key]: { x: old.x + d.x, y: old.y + d.y } } };
      });
  }
  function arrange(scope: "all" | "current" | "picked") {
    const chosen = (k: string) => {
      const [id] = JSON.parse(k);
      return (
        scope === "all" ||
        (scope === "current" ? id === active?.p.doc.id : picked.includes(k) || picked.includes(uid(id)))
      );
    };
    save((w) => ({
      ...w,
      nodeOffsets: Object.fromEntries(
        Object.entries(w.nodeOffsets).filter(
          ([k]) => !chosen(k) || w.locked.includes(k) || (!!all.get(k) && locked(all.get(k)!))
        )
      ),
      anchors: Object.fromEntries(
        Object.entries(w.anchors).map(([id, a]) => [
          id,
          chosen(uid(id)) && !w.locked.includes(uid(id)) ? { ...a, pinned: false } : a,
        ])
      ),
    }));
    requestAnimationFrame(() => stage.current?.fit(scope === "current" ? uid(active.p.doc.id) : undefined));
  }
  useLayoutEffect(() => {
    if (!source.active || covered) return;
    function keys(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || document.querySelector("dialog[open]")) return;
      const el = e.target as HTMLElement,
        key = e.key,
        cmd = e.metaKey || e.ctrlKey;
      const stop = () => {
        e.preventDefault();
        e.stopPropagation();
      };
      if (el === field.current) {
        if (key === "Escape") {
          stop();
          find("");
          field.current?.blur();
        }
        if (key === "Enter" && hits.length) {
          stop();
          step((index + (e.shiftKey ? -1 : 1) + hits.length) % hits.length);
        }
        return;
      }
      if (el.closest?.("button,summary") && ["Enter", " "].includes(key)) return;
      if (el.closest?.("textarea,input,select,[contenteditable=true],.pc-inspector,.pc-drawer,.mm-wire")) return;
      if (cmd && key.toLowerCase() === "f") {
        stop();
        field.current?.focus();
        field.current?.select();
        return;
      }
      if (cmd && key === "z") {
        stop();
        revert();
        return;
      }
      if ((cmd && key !== "Enter") || e.altKey) return;
      const b = all.get(selected || el.closest?.("[data-key]")?.getAttribute("data-key") || "") || clusters[0]?.root;
      if (!b) return;
      const siblings = clusters.flatMap((c) => c.boxes.filter((v) => v.parent === b.parent));
      const pos = siblings.indexOf(b);
      if (key === "Enter") pick(b, cmd ? "open" : "select");
      else if (key === " ") pick(b, e.shiftKey ? "add" : "toggle");
      else if (key === "0") stage.current?.fit();
      else if (key === "1") stage.current?.fit(uid(b.tree.p.doc.id));
      else if (key.toLowerCase() === "m") save((w) => ({ ...w, map: !w.map }));
      else if (key === "ArrowRight" && b.folded) toggle(b);
      else if (key === "Tab" && el.closest?.(".mm-host"))
        locate(
          clusters[
            (clusters.findIndex((c) => c.root.tree === b.tree) + (e.shiftKey ? -1 : 1) + clusters.length) %
              clusters.length
          ].root.key
        );
      else if (key.startsWith("Arrow")) {
        const next =
          key === "ArrowLeft"
            ? b.parent
            : key === "ArrowRight"
            ? clusters.find((c) => c.root.tree === b.tree)?.boxes.find((v) => v.parent === b.key)?.key
            : siblings[pos + (key === "ArrowUp" ? -1 : 1)]?.key;
        if (next) locate(next, false);
      } else return;
      stop();
    }
    window.addEventListener("keydown", keys, true);
    return () => window.removeEventListener("keydown", keys, true);
  });
  const pid = active?.p.doc.id;
  function lockPicked(unlock: boolean) {
    save((w) => {
      const anchors = { ...w.anchors };
      for (const c of clusters)
        if (picked.includes(c.root.key)) {
          anchors[c.root.tree.p.doc.id] = { x: c.root.x, y: c.y, pinned: !unlock };
        }
      return {
        ...w,
        anchors,
        locked: unlock ? w.locked.filter((k) => !picked.includes(k)) : [...new Set([...w.locked, ...picked])],
      };
    });
  }
  const button = (title: string, icon: React.ReactNode, fn: () => void, disabled = false) => (
    <button type="button" title={title} aria-label={title} onClick={fn} disabled={disabled}>
      {icon}
    </button>
  );
  const switchTarget = (items: import("./delivery").Material[], id: string) => {
    const candidate = trees.find((v) => v.p.doc.id === id);
    if (!candidate) return;
    const { doc } = candidate.p;
    if (!doc.visited && !context.save(doc, (d) => ({ ...d, visited: Date.now() }))) return;
    open(id, { pane: "draft", selection: { items } });
  };
  const lockedSelection = picked.every((k) => world.locked.includes(k));
  return (
    <div
      className="pc-canvas mm-world"
      ref={surface}
      data-list={list}
      onPointerDown={(e) => {
        if (!(e.target as Element).closest(".mm-more"))
          surface.current?.querySelector(".mm-more")?.removeAttribute("open");
      }}
    >
      <div className="pc-toolbar mm-toolbar">
        <label className="pc-search">
          <Search />
          <input
            type="search"
            value={query}
            ref={field}
            placeholder={t("搜索项目、节点…  ⌘F", "Find nodes…  ⌘F")}
            onChange={(e) => {
              find(e.target.value);
              step(0);
            }}
          />
          {query && (
            <small>
              {hits.length ? (index % hits.length) + 1 : 0}/{hits.length}
            </small>
          )}
        </label>
        {button(
          t("项目列表与统计", "Library & metrics"),
          <>
            <Rows3 />
            <span>{t("项目列表", "Library")}</span>
          </>,
          library
        )}
        {button(t("新建项目", "New project"), <Plus />, () => context.edit(emptyProject("project:" + unique(), [])))}
        {active && (
          <>
            {button(t("项目设置", "Project settings"), <Settings2 />, () => context.edit(active.p.doc))}
            {button(t("全部文件", "All files"), <FolderOpen />, () => open(pid, { pane: "files" }))}
            {button(t("写便签", "Write note"), <StickyNote />, () => open(pid, { pane: "note" }))}
            {button(t("项目记录", "Activity"), <History />, () => open(pid, { pane: "timeline" }))}
            {!list && (
              <>
                <button title={t("框选", "Marquee")} aria-pressed={box} onClick={() => boxing(!box)}>
                  <MousePointerSquareDashed />
                </button>
                {button(t("撤销", "Undo"), <Undo2 />, revert, !canUndo)}
              </>
            )}
            <details
              className="mm-more"
              onClick={(e) => {
                if ((e.target as Element).closest("button")) e.currentTarget.open = false;
              }}
            >
              <summary title={t("布局", "Layout")}>
                <Grid2X2 />
              </summary>
              <div>
                {button(t("整理当前项目", "Arrange project"), t("整理当前项目", "Arrange project"), () =>
                  arrange("current")
                )}
                {button(t("整理全部", "Arrange all"), t("整理全部", "Arrange all"), () => arrange("all"))}
                <label>
                  <input
                    type="checkbox"
                    checked={state.auto}
                    onChange={() =>
                      save((w) => ({
                        ...w,
                        auto: !w.auto,
                        collapsed: w.collapsed.filter(
                          (k) => !trees.some((v) => idle(v) && !w.manual.includes(k) && uid(v.p.doc.id) === k)
                        ),
                      }))
                    }
                  />
                  {t("折叠空闲项目", "Fold idle projects")}
                </label>
                <label>
                  <input type="checkbox" checked={state.flat} onChange={() => save((w) => ({ ...w, flat: !w.flat }))} />
                  {t("扁平直连", "Flat branches")}
                </label>
                {state.links.map((l, i) => (
                  <button key={i} onClick={() => link(l)}>
                    <ChevronRight />
                    {l.label}
                  </button>
                ))}
              </div>
            </details>
            {button(list ? t("画布", "Map") : t("大纲", "Outline"), list ? <Network /> : <Layers />, () =>
              switchMode(!list)
            )}
          </>
        )}
      </div>
      {error && <small role="alert">{error}</small>}
      <div className="pc-desk">
        <div className="pc-field" inert={narrow && !!current}>
          <WorldStage
            ref={stage}
            {...{ clusters, all, selected, picked, hits, list, pick, box }}
            world={state}
            drop={move}
            select={choose}
            toggleMap={() => save((w) => ({ ...w, map: !w.map }))}
            persist={(camera) => save((w) => ({ ...w, camera }), false)}
          />
          {!active && (
            <div className="pc-blank">
              {button(
                t("新建项目", "New project"),
                <>
                  <Plus />
                  {t("新建项目", "New project")}
                </>,
                () => context.edit(emptyProject("project:" + unique(), []))
              )}
            </div>
          )}
          {!!picked.length && (
            <div className="pc-selection">
              {button(
                t("清空", "Clear"),
                <>
                  <X />
                  {picked.length}
                </>,
                () => choose([])
              )}
              {button(
                t("交给 Agent", "Hand off"),
                <>
                  <Send />
                  {t("交给 Agent", "Hand off")}
                </>,
                () => draft(),
                !refs.length
              )}
              {button(t("整理所选", "Arrange selection"), <Grid2X2 />, () => arrange("picked"))}
              {button(lockedSelection ? t("解锁", "Unlock") : t("锁定", "Lock"), <Lock />, () =>
                lockPicked(lockedSelection)
              )}
            </div>
          )}
          {wire && (
            <form
              className="mm-wire"
              onSubmit={(e) => {
                e.preventDefault();
                if (wire.label.trim()) {
                  save((w) => ({
                    ...w,
                    links: [...w.links.filter((l) => l.from !== wire.from || l.to !== wire.to), wire],
                  }));
                  link(undefined);
                }
              }}
            >
              <input
                autoFocus
                value={wire.label}
                maxLength={48}
                placeholder={t("关系名称", "Relationship")}
                onChange={(e) => link({ ...wire, label: e.target.value })}
              />
              <button disabled={!wire.label.trim()}>{t("保存", "Save")}</button>
              {state.links.some((l) => l.from === wire.from && l.to === wire.to) &&
                button(t("移除", "Remove"), t("移除", "Remove"), () => {
                  save((w) => ({ ...w, links: w.links.filter((l) => l.from !== wire.from || l.to !== wire.to) }));
                  link(undefined);
                })}
              {button(t("取消", "Cancel"), <X />, () => link(undefined))}
            </form>
          )}
        </div>
        {current && drawer && (
          <ProjectCanvas
            key={drawer.pid}
            ref={panel}
            covered={covered}
            memory={memory}
            context={{ ...context, project: current.p, receipt: (r) => context.receipt(r, current.p) }}
            world={{
              request: drawer.request,
              close,
              targets: (items) => (
                <label>
                  {t("接收项目", "Recipient project")}
                  <select value={drawer.pid} onChange={(e) => switchTarget(items, e.target.value)}>
                    {trees
                      .filter((v) => v.p.members.length || v === current)
                      .map((v) => (
                        <option key={v.p.doc.id} value={v.p.doc.id}>
                          {v.p.name}
                        </option>
                      ))}
                  </select>
                </label>
              ),
              reveal: (id) => locate(uid(drawer.pid, id)),
              clear: () => choose([]),
              graph: allGraph,
              picked: refs.filter((x) => x.tree === current).map((x) => x.item.id),
              toggle: (id) => choose(flip(picked, uid(drawer.pid, id))),
              send: (id) => draft(all.get(uid(drawer.pid, id))),
              locked: (id) => state.locked.includes(uid(drawer.pid, id)),
              lock: (id) => save((w) => ({ ...w, locked: flip(w.locked, uid(drawer.pid, id)) })),
              global,
              timeline: (
                <>
                  <button className="text-button" onClick={() => history(!global)}>
                    {global ? t("当前项目", "Current project") : t("全部项目", "All projects")}
                  </button>
                  {global &&
                    trees
                      .flatMap((v) => v.graph.timeline.map((e) => ({ ...e, v })))
                      .sort((a, b) => b.at - a.at)
                      .map((e, i) => (
                        <button
                          className="pc-event"
                          key={i}
                          disabled={!e.id}
                          onClick={() => {
                            locate(uid(e.v.p.doc.id, e.id));
                            open(e.v.p.doc.id, { pane: "detail", id: e.id });
                          }}
                        >
                          <small>
                            {e.v.p.name} · {when(e.at)}
                          </small>
                          {e.text}
                        </button>
                      ))}
                </>
              ),
            }}
          />
        )}
      </div>
    </div>
  );
}
