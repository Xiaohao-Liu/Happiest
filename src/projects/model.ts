import type { OverviewGroup, OverviewMember, OverviewSession } from "../overview-data";

/** Only references and user-authored information live in this document. Do not
 * persist monitor output, terminal buffers, file bodies or a live capability. */
export type Point = { x: number; y: number };
export type Frame = Point & { w: number; h: number };
export type Camera = Point & { z: number };
export type ProjectFile = {
  owner: string; instance: string; path: string; root: string;
  size: number | null; modifiedAt: number | null;
};
export type ProjectNote = {
  id: string; text: string; at: number; done: boolean; anchor?: string; version?: string;
};
export type HandoffRecord = {
  key: string; instance: string; at: number; count: number; result: "filled" | "uncertain" | "blocked";
};
export type Wire = { from: string; to: string; label: string };
export type Layout = {
  frames: Record<string, Frame>; hidden: string[]; links: Wire[];
  camera?: Camera; locked: string[]; views?: { name: string; camera: Camera }[];
};
export type ProjectDoc = {
  v: 1; id: string; title: string; goal: string; stage?: string; acceptance?: string; primary: string; lead: string;
  groups: string[]; sessions: string[]; instances?: Record<string, string>; files: ProjectFile[]; notes: ProjectNote[];
  history?: HandoffRecord[];
  layout: Layout; starred: boolean; archived: boolean; visited: number; lastSeen: number;
};
export type Project = {
  doc: ProjectDoc; name: string; summary: string; groups: OverviewGroup[];
  members: OverviewMember[]; spaces: string[]; lead?: OverviewMember; updated: number;
};
export const boardId = (group: string) => "group:" + group;
export const nodeKey = (kind: string, ref = "") => kind + ":" + ref;
export const sessionIdentity = (s: OverviewSession) =>
  JSON.stringify([s.key, s.machineId, s.id, s.createdAt, s.agent, s.agentSessionId, !!s.paired]);
export const fileKey = (f: ProjectFile) => nodeKey("file", JSON.stringify([f.owner, f.instance, f.path]));
export const fileVersion = (f: ProjectFile) => JSON.stringify([f.modifiedAt, f.size]);
export const fileName = (path: string) => path.split("/").filter(Boolean).at(-1) || "/";
export const parentPath = (path: string) => path.slice(0, path.lastIndexOf("/")) || "/";
export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
export const validPath = (path: string) => typeof path === "string" && path.length <= 4096 &&
  path.startsWith("/") && !/[\x00-\x1f\x7f]/.test(path) && !path.split("/").some(part => part === ".." || part === ".");
export const within = (path: string, root: string) => validPath(path) && validPath(root)
  && (root === "/" || path === root || path.startsWith(root.replace(/\/+$/, "") + "/"));

export function emptyProject(id: string, groups: string[], sessions: string[] = []): ProjectDoc {
  return { v: 1, id, title: "", goal: "", primary: "", lead: "", groups, sessions, files: [], notes: [],
    layout: { frames: {}, hidden: [], links: [], locked: [] }, starred: false, archived: false, visited: 0, lastSeen: 0 };
}

export const projectPrefix = "happiest.projects.v1.";
const string = (v: unknown, n = 10000): v is string => typeof v === "string" && v.length <= n;
const list = (v: unknown, n = 1500) => Array.isArray(v) && v.length <= n && v.every(k => string(k) && k.length > 0);
function validInstance(instance: unknown, owner: string) {
  if (!string(instance, 4096)) return false;
  const data = JSON.parse(instance);
  return Array.isArray(data) && data.length === 7 && data[0] === owner && string(data[1], 1024) && !!data[1] &&
    string(data[2], 1024) && !!data[2] && (data[3] == null || Number.isFinite(data[3])) &&
    string(data[4], 100) && (data[5] == null || string(data[5], 2048)) && typeof data[6] === "boolean";
}
export function projectSettings(doc: ProjectDoc) {
  return JSON.stringify([doc.title, doc.goal, doc.stage, doc.acceptance, doc.groups, doc.sessions, doc.instances, doc.primary, doc.lead, doc.starred, doc.archived]);
}
const stamp = (n: number) => Number.isSafeInteger(n) && n >= 0;
const point = (p: Point) => !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && Math.abs(p.x) <= 1e6 && Math.abs(p.y) <= 1e6;
const validCamera = (v: Camera) => point(v) && Number.isFinite(v.z) && v.z >= .12 && v.z <= 2.4;
const validBox = (p: Frame) => point(p) && Number.isFinite(p.w) && p.w >= 200 && p.w <= 2000 &&
  Number.isFinite(p.h) && p.h >= 108 && p.h <= 1600;

export function parseProject(raw: string, id: string): ProjectDoc | undefined {
  try {
    if (raw.length > 2_000_000) return;
    const doc: ProjectDoc = JSON.parse(raw);
    if (doc.v !== 1 || doc.id !== id || !string(id, 2048) || !/^(group|session|project):.+/.test(id) ||
        !string(doc.title, 96) || !string(doc.goal, 1200) || !string(doc.stage ?? "", 120) || !string(doc.acceptance ?? "", 600) ||
        !string(doc.primary, 512) || !string(doc.lead, 2048) ||
        !list(doc.groups, 256) || !list(doc.sessions, 1024) || !stamp(doc.visited) || !stamp(doc.lastSeen) ||
        typeof doc.archived !== "boolean" || typeof doc.starred !== "boolean") return;
    if (doc.instances && (typeof doc.instances !== "object" || Array.isArray(doc.instances) ||
        Object.entries(doc.instances).some(([key, value]) => !doc.sessions.includes(key) || !validInstance(value, key)))) return;
    if (doc.sessions.some(key => !validInstance(doc.instances?.[key], key))) return;
    if (new Set(doc.groups).size !== doc.groups.length || new Set(doc.sessions).size !== doc.sessions.length) return;
    if (!Array.isArray(doc.files) || doc.files.length > 300 || doc.files.some(f =>
      !string(f.owner, 2048) || !validInstance(f.instance, f.owner) || !within(f.path, f.root) ||
      !(f.size === null || stamp(f.size)) || !(f.modifiedAt === null || stamp(f.modifiedAt)))) return;
    if (!Array.isArray(doc.notes) || doc.notes.length > 500 || doc.notes.some(n =>
      !string(n.id, 128) || !n.id || !string(n.text, 8000) || !n.text.trim() || !stamp(n.at) || typeof n.done !== "boolean" ||
      (n.anchor !== undefined && !string(n.anchor)) || (n.version !== undefined && !string(n.version, 1024)))) return;
    if (new Set(doc.files.map(fileKey)).size !== doc.files.length || new Set(doc.notes.map(n => n.id)).size !== doc.notes.length) return;
    if (doc.history !== undefined && (!Array.isArray(doc.history) || doc.history.length > 120 || doc.history.some(row =>
      !string(row.key, 2048) || !validInstance(row.instance, row.key) || !stamp(row.at) || !stamp(row.count) ||
      !["filled", "uncertain", "blocked"].includes(row.result)))) return;
    const l = doc.layout;
    if (!l || !list(l.hidden) || !list(l.locked) || !l.frames || typeof l.frames !== "object" ||
        Array.isArray(l.frames) || Object.keys(l.frames).length > 1500 ||
        Object.entries(l.frames).some(([k, box]) => !string(k) || !k.includes(":") || !validBox(box)) ||
        !Array.isArray(l.links) || l.links.length > 1500 || l.links.some(link =>
          !string(link.from) || !string(link.to) || link.from === link.to || !string(link.label, 48)) ||
        (l.camera !== undefined && !validCamera(l.camera)) ||
        (l.views !== undefined && (!Array.isArray(l.views) || l.views.length > 40 || l.views.some(v => !string(v.name, 64) || !validCamera(v.camera))))) return;
    return doc;
  } catch { return; }
}

/** Auto-projects follow their Tied group. Explicit links never mutate a group
 * or grant a session access to any other group's inbox. */
export function projectList(saved: ProjectDoc[], groups: OverviewGroup[], members: OverviewMember[]) {
  const linked = new Set(saved.filter(d => !d.archived).flatMap(d => d.groups.filter(g => boardId(g) !== d.id)));
  // Visiting an auto-project only records a camera and generated frames. If the
  // group later joins a project, keep these preferences without a duplicate row.
  const indexed = new Map(saved.filter(d => {
    const g = d.groups[0];
    if (!g || boardId(g) !== d.id || !linked.has(g)) return true;
    return d.archived || d.starred || d.title || d.groups.length > 1 || d.sessions.length || d.files.length ||
      d.notes.length || d.history?.length || d.layout.links.length || d.layout.views?.length || d.layout.locked.length || d.layout.hidden.length;
  }).map(d => [d.id, d]));
  const byGroup = new Map(groups.map(g => [g.id, g]));
  const bySession = new Map(members.map(m => [m.session.key, m]));
  for (const g of groups) {
    const id = boardId(g.id);
    if (!indexed.has(id) && !linked.has(g.id)) indexed.set(id, { ...emptyProject(id, [g.id]), starred: g.group.pinned });
  }
  return [...indexed.values()].map(doc => {
    const sources = doc.groups.flatMap(id => byGroup.get(id) ?? []);
    const scoped = new Map(sources.flatMap(g => g.members.map(m => [m.session.key, m] as const)));
    for (const key of doc.sessions) {
      const member = bySession.get(key);
      if (member && doc.instances?.[key] === sessionIdentity(member.session)) scoped.set(key, member);
    }
    const people = [...scoped.values()];
    const spaces = [...new Set([doc.primary, ...people.map(m => m.session.space)].filter(Boolean))];
    const lead = doc.lead ? scoped.get(doc.lead) : undefined;
    const name = doc.title || sources[0]?.name || people[0]?.session.title || doc.id.slice(0, 32);
    const summary = doc.goal || sources.find(g => g.line)?.line || people.find(m => m.issue || m.running)?.detail ||
      doc.notes.find(n => !n.done)?.text || people[0]?.detail || "";
    const updated = Math.max(0, ...sources.map(g => g.board?.updatedAt || 0), ...doc.notes.map(n => n.at), doc.history?.at(-1)?.at ?? 0);
    return { doc, groups: sources, members: people, name, summary, lead, spaces, updated };
  }).sort((a,b) => Number(b.doc.starred) - Number(a.doc.starred) || b.doc.visited - a.doc.visited ||
    a.name.localeCompare(b.name) || a.doc.id.localeCompare(b.doc.id));
}

export function matchesProject(p: Project, scope: string, query: string) {
  if (scope && !p.spaces.includes(scope)) return false;
  if (!query.trim()) return true;
  const text = [p.name, p.summary, p.doc.stage, p.doc.acceptance, ...p.groups.flatMap(g => [g.name, g.line, ...g.group.tags, ...g.todo.map(t => t.text), ...g.done.map(c => c.title || c.text)]),
    ...p.members.flatMap(m => [m.session.title, m.role, m.detail, m.spaceName, m.session.machine, m.session.agent]),
    ...p.doc.files.map(f => f.path), ...p.doc.notes.map(n => n.text)].join(" ").toLocaleLowerCase();
  return query.toLocaleLowerCase().trim().split(/\s+/).every(term => text.includes(term));
}

export type Tile = { id: string; w: number; h: number };
export function place(nodes: Tile[], saved: Record<string, Frame>, columns = 3) {
  const boxes = new Map<string, Frame>();
  for (const node of nodes) if (Object.hasOwn(saved, node.id)) boxes.set(node.id, saved[node.id]);
  const tops = Array<number>(columns).fill(0);
  for (const node of nodes) {
    if (boxes.has(node.id)) continue;
    const { w, h } = node;
    const choices = tops.map((top, column) => {
      const x = column * 342;
      let y = top;
      // Saved positions aren't sorted. Recheck skipped obstacles after advancing.
      while (true) {
        let next = y;
        for (const b of boxes.values())
          if (x < b.x + b.w + 24 && b.x < x + w + 24 && y < b.y + b.h + 24 && b.y < y + h + 24)
            next = Math.max(next, b.y + b.h + 30);
        if (next === y) break;
        y = next;
      }
      return { x, y, w, h, column };
    });
    const best = choices.sort((a,b) => a.y - b.y)[0];
    tops[best.column] = best.y + h + 30;
    boxes.set(node.id, { x: best.x, y: best.y, w, h });
  }
  return boxes;
}
export const zoomAt = (v: Camera, factor: number, at: Point) => {
  const z = clamp(v.z * factor, .12, 2.4);
  return { x: at.x - (at.x - v.x) * z / v.z, y: at.y - (at.y - v.y) * z / v.z, z };
};
export const visibleIn = (b: Frame, v: Camera, width: number, height: number, pad = 48) =>
  v.x + (b.x + b.w) * v.z > -pad && v.x + b.x * v.z < width + pad &&
  v.y + (b.y + b.h) * v.z > -pad && v.y + b.y * v.z < height + pad;

export function fit(nodes: Frame[], width: number, height: number): Camera {
  if (!nodes.length || width < 1 || height < 1) return { x: 20, y: 20, z: 1 };
  const x = Math.min(...nodes.map(b => b.x)), y = Math.min(...nodes.map(b => b.y));
  const w = Math.max(...nodes.map(b => b.x + b.w)) - x, h = Math.max(...nodes.map(b => b.y + b.h)) - y;
  const z = clamp(Math.min((width - 44)/w, (height - 92)/h), .12, 1.14);
  return { x: (width - w * z)/2 - x * z, y: (height - h * z)/2 - y * z - 22, z };
}

export function highlight(id: string, links: Wire[]) {
  const result = new Set([id]);
  // Follow provenance upstream. A visited set also permits user-created cycles.
  const queue = [id];
  for (const key of queue) for (const edge of links) if (edge.to === key && !result.has(edge.from)) {
    result.add(edge.from); queue.push(edge.from);
  }
  for (const edge of links) if (edge.from === id) result.add(edge.to);
  return result;
}


/** A pinch can start over a large empty margin on narrow screens. Preserve
 * its anchor while a card is in reach, otherwise bring back the nearest card. */
export function keepContent(v: Camera, boxes: Iterable<Frame>, width: number, height: number) {
  let closest: Frame | undefined;
  let distance = Infinity;
  for (const b of boxes) {
    if (visibleIn(b, v, width, height, -Math.min(32, Math.min(b.w, b.h) * v.z / 3))) return v;
    const d = Math.hypot((b.x + b.w / 2) * v.z + v.x - width / 2, (b.y + b.h / 2) * v.z + v.y - height / 2);
    if (d < distance) { distance = d; closest = b; }
  }
  if (!closest) return v;
  const anchor = (n: number, start: number, length: number, range: number) => {
    const middle = (start + length/2) * v.z;
    const margin = Math.min(range / 2, length * v.z / 2 + 18);
    return clamp(n + middle, margin, range - margin) - middle;
  };
  return { x: anchor(v.x, closest.x, closest.w, width), y: anchor(v.y, closest.y, closest.h, height - 48), z: v.z };
}
