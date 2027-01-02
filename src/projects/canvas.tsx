import { ArrowLeft, ArrowUpRight, Check, Clock3, Eye, EyeOff, FileSearch, PinOff, FolderOpen, Grid2X2, History, LayoutDashboard, Link2, Lock, Maximize2, PanelRight, Pencil, Plus, Rows3, Search, Send, SquareTerminal, StickyNote, Undo2, Unlock, X } from "lucide-react";
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { experimentKey } from "../experiments-controller";
import { MarkdownPreview } from "../markdown-preview";
import { uiText as t } from "../ui-language";
import { material } from "./delivery";
import { Files, FilePreview, type FileMemory } from "./files";
import { agentId, buildGraph, isMaterial, noteId, type Item } from "./graph";
import { Handoff, type Selection } from "./handoff";
import { fileKey, parentPath, place, sessionIdentity, type Frame, type Layout, type ProjectFile, type ProjectNote, type Wire } from "./model";
import { seconds, unique, when, type Context, type FileSample } from "./types";
import { Card, Viewport, type PickNode, type ViewportHandle } from "./viewport";
import { Contents, GroupLinks, Icon, OpenSource, Status, TerminalMirror } from "./widgets";

type Pane = "nodes" | "files" | "timeline" | "note" | "detail" | "preview" | "link" | "draft";
type NoteDraft = { text: string; anchor?: string; existing?: ProjectNote };
type State = { pane?: Pane; selected?: string; picked: string[]; scope: string; handoff?: Selection; list?: boolean; note?: NoteDraft };
export type CanvasMemory = { state: State; files: FileMemory; scroll?: number };
export type CanvasHandle = { back: () => boolean; show: (kind: "nodes" | "files" | "timeline" | "agent", id?: string) => void };
export type WorldRequest = { pane: Pane; id?:string; selection?:Selection };
export type Inspector = {
  targets:(items:Selection["items"])=>React.ReactNode; request:WorldRequest; reveal:(id:string)=>void; close:()=>void; picked:string[];
  toggle:(id:string)=>void; send:(id:string)=>void; clear:()=>void;
  graph:()=>ReturnType<typeof buildGraph>; global:boolean; timeline:React.ReactNode;
  locked:(id:string)=>boolean; lock:(id:string)=>void;
};
type Props = { world?:Inspector; context: Context; ref: Ref<CanvasHandle>; memory: Map<string, CanvasMemory>; covered: boolean };
const toggled = (ids: string[], id: string) => ids.includes(id) ? ids.filter(k => k !== id) : [...ids, id];
const empty: State = { picked: [], scope: "" };

export function ProjectCanvas({ context, ref, memory, covered, world }: Props) {
  const { project: p, save, source, actions } = context;
  const { doc } = p, { layout } = doc;
  const store = useMemo<CanvasMemory>(() => memory.get(doc.id) || { state: empty, files: { current: {} } }, [memory, doc.id]);
  const [ui, update] = useState(store.state);
  const [narrow, setNarrow] = useState(false);
  const [query, find] = useState("");
  const [region, rename] = useState("");
  const [mirror, setMirror] = useState("");
  const [since, changedOnly] = useState(false);
  const [linkTo, link] = useState("");
  const [label, describe] = useState("");
  const [previewText, renderText] = useState(false);
  const stream = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null), viewport = useRef<ViewportHandle>(null);
  const history = useRef<Layout[]>([]);
  const undo = history.current;
  const [pageSize, more] = useState(80);
  const [samples, remember] = useState(new Map<string, FileSample>());
  const graph = useMemo(() => buildGraph(p, source), [p, source]);
  const { nodes, byId, wires, timeline } = graph;
  const selected = ui.selected && byId.get(ui.selected) || undefined;
  const ctx: Context = { ...context, inspectingQuota: ui.pane === "detail" && selected?.kind === "quota" || covered,
    samples: source.writable && source.active ? samples : undefined,
    sample(key, revision, text) {
      remember(previous => {
        if (!previous.has(key) && !text) return previous;
        const next = new Map(previous);
        next.delete(key);
        if (text) next.set(key, { revision, text });
        return new Map([...next].slice(-12));
      });
    } };
  useEffect(() => { if (!source.writable || !source.active) remember(new Map()); }, [source.writable, source.active]);
  const picked = ui.picked.flatMap(id => byId.get(id) ?? []);
  const materials = picked.filter(isMaterial);
  const shown = nodes.filter(n => !layout.hidden.includes(n.id));
  const signature = JSON.stringify(shown.map(n => [n.id, n.w, n.h]));
  const frames = useMemo(() => world ? new Map<string, Frame>() : place(shown, layout.frames), [layout.frames, signature]);
  const list = ui.list ?? narrow;
  const { pane } = ui;
  const exposed = !!source.active && !covered;
  const latest = useRef(ui);
  const change = (next: Partial<State>) => {
    store.state = { ...latest.current, ...next }; latest.current = store.state;
    memory.set(doc.id, store); update(store.state);
  };
  const saveLayout = (apply: (l: Layout) => Layout, remember = true) => {
    if (!save(doc, d => ({ ...d, layout: apply(d.layout) }))) return false;
    if (remember) { undo.push(layout); if (undo.length > 24) undo.shift(); }
    return true;
  };
  useLayoutEffect(() => {
    const el = surface.current!;
    const measure = () => { if (el.clientWidth) setNarrow(el.clientWidth < 660); };
    const observer = new ResizeObserver(measure);
    measure(); observer.observe(el); return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (list && stream.current && store.scroll) stream.current.scrollTop = store.scroll;
  }, [list, store]);
  // Store real boxes once. A newly observed job cannot reshuffle previous nodes.
  useEffect(() => {
    if (!world && source.active && shown.some(n => !layout.frames[n.id])) saveLayout(l => ({
      ...l, frames: { ...Object.fromEntries(frames), ...l.frames },
    }), false);
  }, [signature, source.active]);
  function back() {
    if (mirror) { setMirror(""); return true; }
    if (pane === "files" && store.files.back) { store.files.back(); return true; }
    if (pane) {
      if (pane === "preview" || pane === "link" || pane === "note" && selected || pane === "draft" && selected) change({ pane: selected ? "detail" : undefined });
      else { change({ pane: undefined, selected: undefined, scope: "" }); world?.close(); }
      return true;
    }
    if (ui.picked.length || ui.scope || selected) { change({ picked: [], scope: "", selected: undefined }); return true; }
    return false;
  }
  const reveal = (id: string) => {
    if (world) return world.reveal(id);
    requestAnimationFrame(() => {
      if (viewport.current) viewport.current.reveal(id);
      else if (surface.current) {
        const target = Array.from(surface.current.querySelectorAll<HTMLElement>(".pc-stream .pc-node")).find(e => e.dataset.id === id);
        target?.scrollIntoView({ block: "nearest" });
      }
    });
  };
  const go = (id: string, as: Pane = "detail", center = true) => {
    if (layout.hidden.includes(id)) saveLayout(l => ({ ...l, hidden: l.hidden.filter(x => x !== id) }));
    setMirror(""); change({ selected: id, pane: as, scope: "" });
    if (center) reveal(id);
  };
  const show: CanvasHandle["show"] = (kind, id) => {
    if (kind === "agent" && id) return go(agentId(id));
    if (kind === "agent") return;
    setMirror(""); changedOnly(false); more(80); find(""); change({ pane: kind, scope: id ?? "", selected: undefined });
  };
  useImperativeHandle(ref, () => ({ back, show }));
  useLayoutEffect(() => {
    if (!world) return;
    const {pane,id,selection} = world.request;
    setMirror("");
    if (pane === "note") { change({selected:undefined}); note(); }
    else if (pane === "draft") change({pane,selected:id,handoff:selection});
    else if (id) go(id,pane,false);
    else show(pane as "files"|"timeline"|"nodes");
  }, [world?.request]);
  function move(id: string, frame: Frame) {
    if (!layout.locked.includes(id)) saveLayout(l => ({ ...l, frames: { ...l.frames, [id]: frame } }));
  }
  function arrange() {
    const keep = Object.fromEntries([...frames].filter(([k]) => layout.locked.includes(k) || picked.length && !ui.picked.includes(k)));
    const next = Object.fromEntries(place(shown, keep));
    if (saveLayout(l => ({ ...l, frames: { ...l.frames, ...next } }))) requestAnimationFrame(() => viewport.current?.fit(ui.picked));
  }
  function draft(items: Item[], recipient?: Item) {
    const target = recipient?.member || p.lead;
    const refs = [...new Map(items.filter(isMaterial).map(n => [n.id, material(n)])).values()];
    change({ pane: "draft", handoff: { items: refs, recipient: target && sessionIdentity(target.session) } });
    setMirror("");
  }
  function note(anchor?: string, existing?: ProjectNote) {
    setMirror(""); renderText(false);
    const previous = ui.note;
    const resume = previous?.existing?.id === existing?.id && previous?.anchor === anchor && previous;
    change({ pane: "note", note: resume || { text: existing?.text ?? "", anchor, existing } });
  }
  const noteConflict = ui.note?.existing && JSON.stringify(ui.note.existing) !==
    JSON.stringify(doc.notes.find(n => n.id === ui.note?.existing?.id));
  function saveNote() {
    if (!ui.note?.text.trim()) return;
    const { text, anchor } = ui.note;
    const existing = noteConflict ? undefined : ui.note.existing;
    const n = { id: existing?.id || unique(), text: text.trim(), done: existing?.done ?? false, at: seconds(), anchor,
      version: existing?.version ?? (anchor && byId.get(anchor)?.version) };
    if (save(doc, d => {
      if (existing && !d.notes.some(prev => JSON.stringify(prev) === JSON.stringify(existing))) return;
      return { ...d, notes: existing ? d.notes.map(prev => prev.id === n.id ? n : prev) : [...d.notes, n] };
    })) {
      change({ note: undefined }); go(noteId(n.id));
    }
  }
  function pin(file: ProjectFile) {
    const id = fileKey(file);
    if (save(doc, d => ({ ...d, files: [...d.files.filter(f => fileKey(f) !== id), file] }))) go(id);
  }
  function locate(f: ProjectFile) {
    store.files.current = { root: { key: f.owner, instance: f.instance, path: parentPath(f.path) },
      hidden: f.path.split("/").some(s => s.startsWith(".")) };
    show("files");
  }
  function unpin(id: string) {
    if (!save(doc, d => ({ ...d, files: d.files.filter(f => fileKey(f) !== id) }))) return;
    world?.close(); change({ pane: undefined, selected: undefined, picked: ui.picked.filter(k => k !== id) });
  }
  function toggle(id: string) { if(world)return world.toggle(id); change({ picked: toggled(ui.picked, id) }); }
  function hide(id: string) {
    if (saveLayout(l => ({ ...l, hidden: toggled(l.hidden, id) }))) {
      if(selected?.id===id) world?.close();
      change({ ...(selected?.id === id && { selected: undefined, pane: undefined }), picked: ui.picked.filter(k => k !== id) });
  }
  }
  const pick: PickNode = (n, action) => {
    if (action === "add") return toggle(n.id);
    if (action === "draft") return draft(materials, n);
    if (action === "open" && n.kind === "agent") return actions.open(n.member!.session.key);
    if (action === "open" && n.run) return source.experiments.show(experimentKey(n.run));
    if (action === "inspect" && n.note) { change({ selected: n.id }); note(n.note.anchor, n.note); return; }
    go(n.id, action === "inspect" && n.file ? "preview" : "detail", false);
  };
  const addWire = (from: string) => {
    if (!byId.has(linkTo) || linkTo === from) return;
    const wire = { from, to: linkTo, label: label.trim() || t("关联", "Related") };
    if (saveLayout(l => ({ ...l, links: [...l.links.filter(w => w.from !== from || w.to !== linkTo), wire] }))) change({ pane: "detail" });
  };
  const linkRow = (w: Wire, i: number) => {
    const other = byId.get(w.from === selected?.id ? w.to : w.from);
    if (!other) return null;
    return <div key={i} className="pc-relation">
      <button className="pc-choice" onClick={() => go(other.id)}><Icon node={other} />
        <span>{other.note?.text.slice(0, 48) || other.title}</span><small>{w.from === selected?.id ? "→ " : "← "}{w.label}</small></button>
      {layout.links.includes(w) && <button className="icon-button" aria-label={t("删除关联", "Remove link")} onClick={() =>
        saveLayout(l => ({ ...l, links: l.links.filter(row => row !== w) }))}><X /></button>}</div>;
  };
  const labels: Record<Pane, string> = {
    nodes: t("画布节点", "Canvas nodes"), files: t("全部文件", "All files"), timeline: t("项目记录", "Activity"),
    detail: t("详情", "Details"), preview: t("文件预览", "File preview"), note: t("项目便签", "Project note"),
    link: t("添加关联", "Add link"), draft: t("交给 Agent", "Hand off to agent"),
  };
  const pending = timeline.filter(e => e.at > doc.lastSeen);
  const entries = since ? pending : timeline;
  const matches = nodes.filter(n => (!ui.scope || n.member?.session.space === ui.scope || n.group?.members.some(m => m.session.space === ui.scope)) &&
    [n.title, n.subtitle, n.detail, n.member?.session.title, n.member?.spaceName, n.run?.meta.id].join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  const locked = selected && (world ? world.locked(selected.id) : layout.locked.includes(selected.id));
  const related = selected && wires.filter(w => w.from === selected.id || w.to === selected.id);
  const inspector = <>
      {pane && <aside className="pc-inspector" data-pane={pane} aria-label={labels[pane]}>
        <header><strong>{labels[pane]}</strong>
          {pane === "detail" && selected?.file && <button className="icon-button" title={labels.preview} onClick={() => change({ pane: "preview" })}><Maximize2 /></button>}
          <button className="icon-button pc-close" aria-label={t("返回", "Back")} onClick={back}>{pane === "preview" || mirror ? <ArrowLeft /> : <X />}</button>
        </header>
        <div className="pc-info" key={pane + (selected?.id ?? "")}>
          {pane === "files" && <Files ctx={ctx} pin={pin} memory={store.files} pinned={id => go(id)} />}
          {pane === "nodes" && <>
            <label className="pc-search"><Search /><input type="search" value={query} placeholder={t("文件、成员、实验、便签…", "Files, members, runs, notes…")}
              aria-label={labels.nodes} onChange={e => find(e.target.value)} /></label>
            {!!p.spaces.length && <div className="pc-actions pc-space-focus">
              <select aria-label={t("按空间定位", "Locate by space")} value={ui.scope} onChange={e => change({ scope: e.target.value })}>
                <option value="">{t("所有关联空间", "All linked spaces")}</option>
                {source.spaces.filter(s => p.spaces.includes(s.id)).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              {ui.scope && source.spaces.some(s => s.id === ui.scope) &&
                <button onClick={() => actions.openSpace(ui.scope)}>{t("进入 Space", "Open space")}<ArrowUpRight /></button>}
            </div>}
            {matches.map(n => <div key={n.id} className="pc-relation">
              <button className="pc-choice" onClick={() => go(n.id)}><Icon node={n} /><span>{n.note?.text || n.title}</span><small>{n.subtitle}</small></button>
              <button className="icon-button" title={layout.hidden.includes(n.id) ? t("显示节点", "Show node") : t("隐藏节点", "Hide node")} onClick={() => hide(n.id)}>
                {layout.hidden.includes(n.id) ? <EyeOff /> : <Eye />}</button>
            </div>)}
            {!matches.length && <p>{t("未找到匹配节点。", "No matching nodes.")}</p>}
            {!world && !list && <details className="pc-views"><summary>{t("保存的视图", "Saved views")}</summary>
              {layout.views?.map((v, i) => <div key={i} className="pc-relation">
                <button className="pc-choice" onClick={() => { change({ pane: undefined }); viewport.current?.restore(v.camera); }}>{v.name}</button>
                <button className="icon-button" onClick={() => saveLayout(l => ({ ...l, views: l.views?.filter(x => x !== v) }))}><X /></button></div>)}
              <form onSubmit={e => {
                e.preventDefault();
                const camera = viewport.current?.current();
                if (!camera || !region.trim()) return;
                if (saveLayout(l => ({ ...l, views: [...l.views || [], { name: region.trim(), camera }] }))) rename("");
              }}><input maxLength={64} placeholder={t("命名当前视图", "Name this view")} value={region} onChange={e => rename(e.target.value)} />
                <button className="compact" disabled={!region.trim()}><Plus /></button></form>
            </details>}
          </>}
          {pane === "timeline" && <>
            {world?.timeline}{!world?.global&&<>
            <div className="pc-actions"><button aria-pressed={!since} onClick={() => changedOnly(false)}>{t("全部", "All")}</button>
              <button aria-pressed={since} onClick={() => changedOnly(true)}><Clock3 />{t("未读", "Unread")} · {pending.length}</button>
              <button onClick={() => save(doc, d => ({ ...d, lastSeen: seconds() }))}><Check />{t("全部已读", "Mark read")}</button></div>
            {!entries.length && <p>{t("暂无新记录", "No new activity")}</p>}
            {entries.slice(0, pageSize).map((e, i) => <button key={i} className="pc-event" disabled={!e.id} data-fresh={e.at > doc.lastSeen} onClick={() => go(e.id)}>
              <small>{when(e.at)} · {e.title}</small><span>{e.text}</span></button>)}
            {entries.length > pageSize && <button className="compact" onClick={() => more(pageSize + 80)}>{t("载入更多记录", "Load more events")}</button>}
          </>}</>}

          {pane === "draft" && ui.handoff && <Handoff projectPicker={world?.targets} ctx={ctx} graph={world?.graph() ?? graph} selection={ui.handoff}
            change={handoff => change({ handoff })} done={() => { change({ handoff: undefined, picked: [], pane: undefined });world?.clear();world?.close(); }} />}
          {pane === "note" && ui.note && <form className="pc-form" onSubmit={e => { e.preventDefault(); saveNote(); }}>
            {ui.note.anchor && <small><Link2 /> {byId.get(ui.note.anchor)?.title || t("来源失联", "Disconnected")}</small>}
            <small>{t("私人便签 · 仅此设备", "Private note · this device only")}</small>
            {noteConflict && <p role="alert">{t("另一窗口更新了这条便签。可以保留两份。", "Another window edited the note. Save a separate copy to keep both.")}</p>}
            {previewText ? <div className="pc-markdown"><MarkdownPreview text={ui.note.text} path="" /></div> :
              <textarea autoFocus rows={9} maxLength={8000} value={ui.note.text} aria-label={labels.note}
                placeholder={t("记录想法、依据和下一步…", "Ideas, evidence and next steps…")}
                onChange={e => change({ note: { ...ui.note!, text: e.target.value } })}
                onKeyDown={e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) { e.preventDefault(); saveNote(); } }} />}
            <footer><button type="button" className="compact" onClick={() => renderText(!previewText)}>{previewText ? t("编辑", "Edit") : t("预览", "Preview")}</button>
              <button className="primary compact" disabled={!ui.note.text.trim()}>{noteConflict ? t("另存为新便签", "Save as new note") : t("保存便签", "Save note")}</button></footer>
          </form>}
          {pane === "link" && selected && <form className="pc-form" onSubmit={e => { e.preventDefault(); addWire(selected.id); }}>
            <strong>{selected.title}</strong>
            <label>{t("连接到", "Connect to")}<select value={linkTo} onChange={e => link(e.target.value)}>
              <option value="">{t("选择节点", "Choose node")}</option>
              {nodes.filter(n => n.id !== selected.id).map(n => <option key={n.id} value={n.id}>{n.note?.text.slice(0, 40) || n.title} · {n.subtitle}</option>)}
            </select></label>
            <label>{t("关系名称", "Relationship")}<input value={label} maxLength={48} onChange={e => describe(e.target.value)} placeholder={t("引用、产出、负责…", "Uses, produces, owns…")} /></label>
            <p>{t("只标记画布关系，不改变组权限。", "This label does not change group permissions.")}</p>
            <button className="primary compact" disabled={!linkTo}>{labels.link}</button>
          </form>}
          {pane === "preview" && selected?.file && <FilePreview ctx={ctx} pin={pin} file={selected.file} expanded />}
          {pane === "detail" && selected && <>
            <div className="pc-info-title"><Icon node={selected} /><h3>{selected.title}</h3><Status node={selected} now={actions.now} /></div>
            <small>{selected.subtitle}{selected.at ? " · " + when(selected.at) : ""}</small>
            {selected.file ? <FilePreview ctx={ctx} pin={pin} file={selected.file} /> :
              selected.note ? <>
                <div className="pc-markdown"><MarkdownPreview text={selected.note.text} path="" /></div>
                {selected.note.anchor && selected.note.version && byId.get(selected.note.anchor)?.version !== selected.note.version &&
                  <p>{t("原批注的来源已变化或失联。", "The original reference changed or disconnected.")}</p>}
                <div className="pc-actions">
                  <button onClick={() => pick(selected, "inspect")}><Pencil />{t("编辑", "Edit")}</button>
                  <button onClick={() => save(doc, d => ({ ...d, notes: d.notes.map(n => n.id === selected.note!.id ? { ...n, done: !n.done, at: seconds() } : n) }))}>
                    <Check />{selected.note.done ? t("重新打开", "Reopen") : t("标为已处理", "Resolve")}</button>
                </div>
              </> : <Contents ctx={ctx} node={selected} full />}
            {source.writable && selected.kind === "agent" && <>
              <code>{selected.member!.session.cwd}</code>
              {mirror === selected.id && exposed ? <TerminalMirror ctx={ctx} sessionKey={selected.member!.session.key} /> :
                <button className="text-button" onClick={() => setMirror(selected.id)}><SquareTerminal />{t("查看终端画面", "Preview terminal")}</button>}
            </>}
            <div className="pc-actions">
              {selected.kind !== "brief" && selected.kind !== "todo" && !selected.note && <OpenSource node={selected} ctx={ctx} inspect={() => pick(selected, "inspect")} />}
              {selected.file && <>
                <button onClick={() => locate(selected.file!)}><FileSearch />{t("定位文件", "Locate file")}</button>
                <button title={t("保留源文件和批注", "Keep the source and annotations")} onClick={() => unpin(selected.id)}><PinOff />{t("取消固定", "Unpin")}</button>
              </>}
              <GroupLinks node={selected} ctx={ctx} />
            </div>
            {!!related?.length && <div className="pc-links"><h4>{t("关联来源", "Connections")}</h4>{related.map(linkRow)}</div>}
            <div className="pc-actions">
              <button onClick={() => note(selected.id)}><StickyNote />{t("添加批注", "Annotate")}</button>
              <button onClick={() => { link(""); describe(""); change({ pane: "link" }); }}><Link2 />{labels.link}</button>
              <button onClick={() => world ? world.lock(selected.id) : saveLayout(l => ({ ...l, locked: toggled(l.locked, selected.id) }))}>
                {locked ? <Unlock /> : <Lock />}{locked ? t("解锁", "Unlock") : t("锁定位置", "Lock position")}</button>
              <button onClick={() => hide(selected.id)}><EyeOff />{t("移出画布", "Hide node")}</button>
            </div>
          </>}
          {!selected && ["link", "detail", "preview"].includes(pane) && <p>{t("来源已变化。请重新选择。", "Source changed. Select again.")}</p>}
        </div>
        {pane === "detail" && selected && (isMaterial(selected) || selected.kind === "agent") &&
          <footer>
            {isMaterial(selected) && <button aria-pressed={(world?.picked ?? ui.picked).includes(selected.id)} onClick={() => toggle(selected.id)}>
              {(world?.picked ?? ui.picked).includes(selected.id) ? <Check /> : <Plus />}{t("选材", "Select")}</button>}
            <button className="primary compact" onClick={() => world ? world.send(selected.id) : draft([...materials, selected], selected.kind === "agent" ? selected : undefined)}>
              <Send />{labels.draft}</button>
          </footer>}
      </aside>}
  </>;
  if (world) return <div ref={surface} className="mm-inspection" data-pane={pane} inert={covered}>{inspector}</div>;
  return <div className="pc-canvas" ref={surface} inert={covered} data-list={list} data-overlay={pane === "preview"}>
    <div className="pc-toolbar">
      <button className="pc-change" aria-label={labels.timeline} onClick={() => { show("timeline"); changedOnly(!!doc.lastSeen); }}>
        <History /><span>{doc.lastSeen ? t("未读记录", "Unread activity") : labels.timeline}</span>{pending.length > 0 && <b>{pending.length}</b>}
      </button>
      <button title={labels.files} aria-label={labels.files} onClick={() => show("files")}><FolderOpen /><span>{labels.files}</span></button>
      <button title={labels.nodes} aria-label={labels.nodes} onClick={() => show("nodes")}><Search /><span>{t("查找", "Find")}</span></button>
      <button className="pc-write" title={t("写便签", "Write note")} aria-label={t("写便签", "Write note")} onClick={() => note()}><StickyNote /><span>{t("写便签", "Write note")}</span></button>
      {!list && <button title={t("整理位置", "Arrange nodes")} aria-label={t("整理位置", "Arrange nodes")} onClick={arrange}><Grid2X2 /><span>{t("整理", "Arrange")}</span></button>}
      <button disabled={!undo.length} title={t("撤销布局更改", "Undo layout change")} aria-label={t("撤销布局更改", "Undo layout change")}
        onClick={() => { const previous = undo.at(-1); if (previous && saveLayout(l => ({ ...previous, camera: l.camera }), false)) undo.pop(); }}><Undo2 /></button>
      <button aria-label={list ? t("切换到画布", "Canvas view") : t("顺序阅读", "List view")} title={list ? t("切换到画布", "Canvas view") : t("顺序阅读", "List view")}
        onClick={() => change({ list: !list })}>{list ? <LayoutDashboard /> : <Rows3 />}</button>
      <button aria-pressed={!!pane} title={t("切换详情", "Toggle inspector")} aria-label={t("切换详情", "Toggle inspector")} onClick={() =>
        change({ pane: pane ? undefined : selected ? "detail" : "nodes" })}><PanelRight /></button>
    </div>
    <div className="pc-desk">
      <div className="pc-field" inert={!!pane && (narrow || pane === "preview")}>
        {list ? <div className="pc-stream" ref={stream} onScroll={e => {
          store.scroll = e.currentTarget.scrollTop; memory.set(doc.id, store);
        }}>{shown.map(node => <Card key={node.id} {...{ ctx, node, pick }}
          selected={selected?.id === node.id} added={ui.picked.includes(node.id)} locked={false} simple={false} detail={false} list muted={false} />)}</div> :
          <Viewport ref={viewport} {...{ ctx, graph, pick, frames, move }} nodes={shown} selected={selected?.id} scope={ui.scope} added={ui.picked}
            hand={(item, agent) => draft([...materials, item], agent)} blank={() => change({ selected: undefined, pane: undefined, scope: "" })}
            saveCamera={camera => saveLayout(l => ({ ...l, camera }), false)} />}
        {!shown.length && <div className="pc-blank">
          <LayoutDashboard /><p>{t("写下第一条便签，或添加会话和文件。", "Write a note, or add sessions and files.")}</p>
          <button className="compact" onClick={() => ctx.edit(doc)}>{t("项目设置", "Project settings")}</button>
          {!!nodes.length && <button className="compact" onClick={() => show("nodes")}>{labels.nodes}</button>}
        </div>}
        {!!picked.length && <div className="pc-selection">
          <button onClick={() => change({ picked: [] })}><X />{picked.length}</button>
          {!list && <button aria-label={t("聚焦所选", "Fit selection")} onClick={() => viewport.current?.fit(ui.picked)}><Maximize2 /></button>}
          {!!materials.length && <button onClick={() => draft(materials)}><Send />{labels.draft} · {materials.length}</button>}
        </div>}
      </div>
      {inspector}
    </div>
  </div>;
}
