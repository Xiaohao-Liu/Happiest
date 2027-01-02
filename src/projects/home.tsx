import { Archive, ArchiveRestore, ArrowUpRight, ChevronRight, DoorOpen, FileText, FolderGit2, Layers, Plus, Search, Settings2, Star, StickyNote, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { AgentLogo } from "../agent-logo";
import { experimentSession, type Experiment } from "../experiments-controller";
import { completionHours, type OverviewMember } from "../overview-data";
import { groupActive, sessionActive } from "../overview-split";
import { archiveSpace } from "../spaces";
import { relative } from "../tied-board";
import { uiText as t } from "../ui-language";
import { emptyProject, fileName, matchesProject, projectSettings, sessionIdentity, type Project, type ProjectDoc } from "./model";
import type { SaveProject } from "./library";
import { unique, when, type Catalog, type ProjectSource } from "./types";

export function Sparkline({ values }: { values: number[] }) {
  const data = values.filter(Number.isFinite).slice(-100);
  if (data.length < 2) return null;
  const min = Math.min(...data), max = Math.max(...data);
  const path = data.map((n, i) => [i * 150 / (data.length - 1), max === min ? 20 : 37 - 34 * (n - min) / (max - min)].join(",")).join(" ");
  return <svg className="pc-spark" viewBox="0 0 150 40" preserveAspectRatio="none" aria-hidden="true">
    <path d="M0 10 H150 M0 20 H150 M0 30 H150" fill="none" stroke="currentColor" strokeDasharray="2 4" opacity=".22" />
    <polygon points={"0,40 " + path + " 150,40"} fill="currentColor" opacity=".09" />
    <polyline points={path} stroke="currentColor" fill="none" strokeWidth="1.7" vectorEffect="non-scaling-stroke" />
  </svg>;
}

function Cover({ project: p, experiment, now }: { project: Project; experiment?: Experiment; now: number }) {
  const file = p.doc.files.at(-1);
  if (experiment) return <span className="pc-cover pc-run"><small>{experiment.meta.name}</small><Sparkline values={experiment.history} /></span>;
  const note = p.doc.notes.at(-1);
  if (file || note) return <span className="pc-cover pc-paper">
    {file ? <FileText /> : <StickyNote />}<small>{file ? fileName(file.path) : note?.text}</small>
  </span>;
  const counts = completionHours(now, p.groups.flatMap(g => g.done.map(c => c.last)));
  const peak = Math.max(...counts);
  if (peak) return <span className="pc-cover pc-completions">
    <small>{t("24 小时完成", "Done · 24h")} <strong>{counts.reduce((sum, n) => sum + n, 0)}</strong></small>
    <span aria-hidden="true">{counts.map((n,i) => <i key={i} data-empty={!n} style={{ height: Math.max(5, n * 100 / peak) + "%" }} />)}</span>
  </span>;
  // A tiny topology of actual participants. Does not attach terminals or read files.
  return <span className="pc-cover pc-team" aria-hidden="true">
    {p.members.length ? p.members.slice(0, 4).map(m => <span key={m.session.key} data-active={m.running}>
      <AgentLogo agent={m.session.agent} tooltip={false} /><i /></span>) : <FolderGit2 />}
  </span>;
}

export type Filter = "all" | "active" | "idle" | "archived" | "waiting";
function needsMe(p: Project, source: ProjectSource) {
  return p.members.some(m => m.issue) || p.groups.some(g => {
    const inbox = source.inboxes[g.id], flow = inbox?.coordination?.workflow;
    return g.pending || inbox?.room?.needs?.length || inbox?.room?.asks.some(a => a.state === "pending") || flow?.steps[flow.index]?.gate;
  });
}
type Props = {
  projects: Project[]; scope: string; query: string; filter: Filter;
  setQuery: (q: string) => void; setFilter: (filter: Filter) => void; clear: () => void;
  source: ProjectSource; members: OverviewMember[]; save: SaveProject; now: number;
  edit: (doc: ProjectDoc) => void; enter: (p: Project) => void; room: (p: Project) => void;
  open: (key: string) => void; brief: ReactNode;
};

export function ProjectHome({ projects, scope, query, setQuery, filter, setFilter, clear, members, source, now, save, edit, enter, open, room, brief }: Props) {
  const shown = projects.filter(p => {
    if (p.doc.archived !== (filter === "archived") || !matchesProject(p, scope, query)) return false;
    if (filter === "waiting") return needsMe(p, source);
    const active = p.groups.some(g => groupActive(g, source.inboxes)) || p.members.some(sessionActive);
    return filter === "active" ? active : filter === "idle" ? !active : true;
  });
  const solos = members.filter(m => !m.group && (!scope || m.session.space === scope) &&
    !projects.some(p => !p.doc.archived && p.members.some(member => member.session.key === m.session.key)) && filter !== "archived" &&
    (filter === "all" || (filter === "waiting" ? !!m.issue : sessionActive(m) === (filter === "active"))) &&
    query.trim().toLowerCase().split(/\s+/).every(term => [m.session.title, m.detail, m.spaceName, m.session.machine, m.session.agent].join(" ").toLowerCase().includes(term)));
  const runs = new Map<string, Experiment>();
  if (source.experiments.enabled) for (const run of source.experiments.entries) {
    const key = experimentSession(run, source.experiments.macId);
    if (!run.mark && run.history.length > 1 && (runs.get(key)?.updated ?? -1) < run.updated) runs.set(key, run);
  }
  const filters = { all: t("全部项目", "All projects"), active: t("活跃", "Active"), idle: t("空闲", "Idle"), archived: t("已归档", "Archived"), waiting: t("等我处理", "Needs me") };
  const search = t("搜索项目、成员和进展", "Search projects, people and updates");
  return <div className="pc-home">
    <div className="pc-list-head">
      <h3>{t("我的项目", "My projects")}<small>{shown.length}</small></h3>
      {brief}
      <label className="pc-search"><Search /><input type="search" aria-label={search} placeholder={search}
        value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === "Escape") setQuery(""); }} /></label>
      <select value={filter} aria-label={t("项目状态", "Project state")} onChange={e => setFilter(e.target.value as Filter)}>
        {Object.entries(filters).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
      <button className="compact pc-add" onClick={() => edit(emptyProject("project:" + unique(), []))}><Plus />{t("新建", "New")}</button>
    </div>
    <div className="pc-projects">{shown.map(p => {
      const running = p.members.filter(m => m.running).length;
      const waiting = needsMe(p, source);
      const names = p.spaces.map(id => source.spaces.find(s => s.id === id)?.name).filter(Boolean);
      const recent = p.members.flatMap(m => runs.get(m.session.key) ?? []).sort((a, b) => b.updated - a.updated)[0];
      const star = p.doc.starred ? t("取消置顶", "Unpin project") : t("置顶项目", "Pin project");
      const updated = Math.max(p.updated, ...p.groups.map(g => source.inboxes[g.id]?.room?.activity.at(-1)?.t || 0),
        recent ? Math.floor(recent.updated / 1000) : 0);
      return <article key={p.doc.id} className="pc-project" data-project={p.doc.id}>
        <button className="pc-open" onClick={() => enter(p)} title={p.name}>
          <Cover project={p} experiment={recent} now={now} />
          <span className="pc-project-copy">
            <span><strong>{p.name}</strong>{(waiting || running > 0) && <small data-waiting={waiting}>{waiting ? t("等我处理", "Needs me") : t(running + " 运行中", running + " running")}</small>}</span>
            <span title={p.summary}>{p.summary || t("还没有项目进展", "No updates yet")}</span>
            <span className="pc-people">
              {p.members.slice(0, 5).map(m => <AgentLogo key={m.session.key} agent={m.session.agent} tooltip={false} />)}
              {p.members.length > 5 && <small>+{p.members.length - 5}</small>}
              <small>{[p.doc.stage, p.lead?.session.title, ...names].filter(Boolean).join(" · ")}</small>
            </span>
          </span>
        </button>
        <div className="pc-row-tools">
          {!!p.groups.length && <button className="pc-room" onClick={() => room(p)} title={t("打开房间", "Open room")}>
            <DoorOpen /><span>{p.groups.length === 1 ? p.groups[0].name : p.groups.length + " Rooms"}</span></button>}
          <time title={updated ? when(updated) : undefined}>{updated ? relative(now, updated) : "—"}</time>
          <button className="icon-button pc-star" aria-pressed={p.doc.starred} aria-label={star} title={star}
            onClick={() => save(p.doc, d => ({ ...d, starred: !d.starred }))}><Star /></button>
          <button className="icon-button" aria-label={t("项目设置", "Project settings")} title={t("项目设置", "Project settings")} onClick={() => edit(p.doc)}><Settings2 /></button>
          <button className="icon-button" aria-label={t("进入画布", "Open canvas")} onClick={() => enter(p)}><ChevronRight /></button>
        </div>
      </article>;
    })}</div>
    {!shown.length && <div className="pc-blank"><Layers /><p>{query || scope || filter !== "all"
      ? t("没有匹配的项目", "No matching projects") : t("从一个会话新建项目，或直接在空白画布写下想法。", "Create a project from a session or start with a blank canvas.")}</p>
      {(query || scope || filter !== "all") && <button className="text-button" onClick={clear}>{t("清除筛选", "Clear filters")}</button>}
    </div>}
    {!!solos.length && <details className="pc-solos" open={!!query || !!scope || filter !== "all" || !shown.length || undefined}>
      <summary>{t("独立会话", "Independent sessions")} · {solos.length}</summary>
      {solos.map(({ session: s, detail, spaceName }) => <div key={s.key}>
        <button onClick={() => open(s.key)} title={detail}><AgentLogo agent={s.agent} />{s.title}<small>{spaceName} · {s.machine}</small><ArrowUpRight /></button>
        <button onClick={() => edit({ ...emptyProject("project:" + unique(), [], [s.key]), instances: { [s.key]: sessionIdentity(s) }, title: s.title.slice(0, 96), primary: s.space, lead: s.key })}>
          <Plus />{t("新建项目", "New project")}</button>
      </div>)}
    </details>}
  </div>;
}

export function ProjectEditor({ doc, current, groups, members, source, submit, close }: Catalog & {
  doc: ProjectDoc; current?: Project; source: ProjectSource; submit: (doc: ProjectDoc) => void; close: () => void;
}) {
  const [draft, set] = useState(() => ({ ...doc, title: doc.title || current?.name.slice(0, 96) || "" }));
  const conflict = current && projectSettings(current.doc) !== projectSettings(doc);
  const [search, find] = useState("");
  const [confirm, setConfirm] = useState(false);
  const included = new Set(groups.filter(g => draft.groups.includes(g.id)).flatMap(g => g.members.map(m => m.session.key)));
  const selected = members.filter(({ session: s }) => included.has(s.key) ||
    (draft.sessions.includes(s.key) && draft.instances?.[s.key] === sessionIdentity(s)));
  const spaces = source.spaces.filter(s => s.id !== archiveSpace);
  const primary = spaces.find(s => s.id === draft.primary)?.id || selected[0]?.session.space || "";
  const match = (text: string) => text.toLowerCase().includes(search.trim().toLowerCase());
  const toggle = (kind: "groups" | "sessions", id: string) => {
    setConfirm(false);
    const removing = draft[kind].includes(id);
    const instances = { ...draft.instances };
    if (kind === "sessions") {
      if (removing) delete instances[id];
      else {
        const m = members.find(m => m.session.key === id);
        if (!m) return;
        instances[id] = sessionIdentity(m.session);
      }
    }
    set({ ...draft, instances, [kind]: removing ? draft[kind].filter(v => v !== id) : [...draft[kind], id] });
  };
  const removed = doc.groups.some(id => !draft.groups.includes(id)) || doc.sessions.some(id => !draft.sessions.includes(id));
  const label = t("仅此设备", "This device only");
  const missing = draft.sessions.filter(key => !members.some(m =>
    m.session.key === key && sessionIdentity(m.session) === draft.instances?.[key]));
  return <form className="pc-form" onSubmit={e => {
    e.preventDefault();
    if (removed && !confirm) { setConfirm(true); return; }
    if (conflict) return;
    submit({ ...draft, title: draft.title.trim(), goal: draft.goal.trim(), stage: draft.stage?.trim(), acceptance: draft.acceptance?.trim(),
      lead: selected.some(m => m.session.key === draft.lead) ? draft.lead : "",
      primary });
  }}>
    {conflict && <p role="alert">{t("另一窗口已更新项目设置。请保留本次输入并重新打开设置核对。", "Project settings changed in another window. Keep your edits and reopen to review.")}</p>}
    <label>{t("项目名称", "Project name")}<input maxLength={96} autoFocus required value={draft.title}
      onChange={e => set({ ...draft, title: e.target.value })} /></label>
    <label>{t("目标", "Goal")}<textarea maxLength={1200} rows={3} value={draft.goal} onChange={e => set({ ...draft, goal: e.target.value })} /></label>
    <label>{t("主 Space", "Primary space")}<select value={primary} onChange={e => set({ ...draft, primary: e.target.value })}>
      {!selected.length && <option value="">—</option>}{spaces.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
    <label>{t("负责人", "Project lead")}<select value={draft.lead} onChange={e => set({ ...draft, lead: e.target.value })}>
      <option value="">{t("暂不指定", "Unassigned")}</option>{selected.map(m => <option key={m.session.key} value={m.session.key}>{m.session.title} · {m.session.machine}</option>)}</select></label>
    <details className="pc-milestone" open={!!doc.stage || !!doc.acceptance || undefined}><summary>{t("当前阶段与验收条件", "Stage and acceptance criteria")}</summary>
      <label>{t("当前阶段", "Current stage")}<input value={draft.stage || ""} maxLength={120} onChange={e => set({ ...draft, stage: e.target.value })} /></label>
      <label>{t("验收条件", "Acceptance criteria")}<textarea rows={2} value={draft.acceptance || ""} maxLength={600} onChange={e => set({ ...draft, acceptance: e.target.value })} /></label>
    </details>
    <label>{t("关联组和会话", "Linked groups and sessions")}<input type="search" value={search} onChange={e => find(e.target.value)}
      placeholder={t("按组、成员、机器查找", "Search groups, members, machines")} /></label>
    <div className="pc-checks">
      {groups.filter(g => match([g.name, g.spaceName, ...g.members.map(m => m.session.title)].join(" "))).map(g =>
        <label key={g.id}><input type="checkbox" checked={draft.groups.includes(g.id)} disabled={draft.id === "group:" + g.id}
          onChange={() => toggle("groups", g.id)} /><DoorOpen />{g.name}<small>{g.spaceName} · {g.members.length}</small></label>)}
      {members.filter(m => match([m.session.title, m.session.machine, m.spaceName, m.role].join(" "))).map(({ session: s, spaceName }) =>
        <label key={s.key}><input type="checkbox" disabled={missing.includes(s.key) || included.has(s.key) && !draft.sessions.includes(s.key)}
          checked={included.has(s.key) || draft.sessions.includes(s.key) && !missing.includes(s.key)} onChange={() => toggle("sessions", s.key)} />
          <AgentLogo agent={s.agent} />{s.title}<small>{spaceName} · {s.machine}</small></label>)}
      {missing.map(id => <button key={id} type="button" onClick={() => toggle("sessions", id)}><X />{t("已失联", "Unavailable")} · {id}</button>)}
      {draft.groups.filter(id => !groups.some(g => g.id === id)).map(id =>
        <button key={id} type="button" onClick={() => toggle("groups", id)}><X />{t("已失联", "Unavailable")} · {id}</button>)}
    </div>
    <label className="pc-pin-project"><input type="checkbox" checked={draft.starred} onChange={e => set({ ...draft, starred: e.target.checked })} />{t("置顶项目", "Pin project")}</label>
    <p>{label} · {t("关联只影响画布。原会话、组权限与自动化保持不变。", "Links only affect this canvas. Sessions, group permissions and automation stay unchanged.")}</p>
    {confirm && <p role="alert">{t("解除关联后，相关文件可能失联。源文件和便签会保留。", "Unlinking may disconnect pinned files. Original files and notes are preserved.")}</p>}
    <footer>
      {(doc.visited > 0 || doc.id.startsWith("group:")) && <button type="button" className="text-button" disabled={conflict} onClick={() => submit({ ...doc, archived: !doc.archived })}>
        {doc.archived ? <ArchiveRestore /> : <Archive />}{doc.archived ? t("恢复项目", "Restore") : t("归档项目", "Archive project")}</button>}
      <button className="compact" type="button" onClick={close}>{t("取消", "Cancel")}</button>
      <button className="primary compact" disabled={conflict || !draft.title.trim()}>{confirm ? t("确认解除并保存", "Unlink and save") : t("保存", "Save")}</button>
    </footer>
  </form>;
}
