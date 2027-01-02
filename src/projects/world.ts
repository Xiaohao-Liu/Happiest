import type { Camera, Frame, Point, Project, Wire } from "./model";
import type { Graph, Item } from "./graph";

export const worldKey = "happiest.projects.world.v1";
export const uid = (project: string, id = "") => JSON.stringify([project, id]);
export const lod = (z: number) => (z < 0.48 ? "far" : z < 0.85 ? "mid" : "near");
export type World = {
  anchors: Record<string, Point & { pinned?: boolean }>;
  nodeOffsets: Record<string, Point>;
  collapsed: string[];
  manual: string[];
  locked: string[];
  links: Wire[];
  camera?: Camera;
  auto: boolean;
  flat: boolean;
  map: boolean;
};
export function readWorld(raw: string | null): World {
  const w: World = raw
    ? JSON.parse(raw)
    : {
        anchors: {},
        nodeOffsets: {},
        collapsed: [],
        manual: [],
        locked: [],
        links: [],
        auto: true,
        flat: false,
        map: true,
      };
  const point = (v: Point) => Number.isFinite(v.x) && Number.isFinite(v.y);
  const key = (value: string) => {
    const pair = JSON.parse(value);
    return Array.isArray(pair) && pair.length === 2 && pair.every((s) => typeof s === "string");
  };
  if (
    ![w.auto, w.flat, w.map].every((flag) => typeof flag === "boolean") ||
    ![w.anchors, w.nodeOffsets].every(
      (d) => d && !Array.isArray(d) && typeof d === "object" && Object.values(d).every(point)
    ) ||
    ![w.collapsed, w.manual, w.locked].every(
      (a) => Array.isArray(a) && a.every((v) => typeof v === "string" && key(v))
    ) ||
    !Object.keys(w.nodeOffsets).every(key) ||
    !Array.isArray(w.links) ||
    !w.links.every((l) => [l.from, l.to, l.label].every((v) => typeof v === "string")) ||
    (w.camera && (!point(w.camera) || !(w.camera.z > 0 && w.camera.z <= 3)))
  )
    throw Error("world.v1");
  return w;
}
export type Tree = { p: Project; graph: Graph; warn: number; live: number };
export function order(trees: Tree[]) {
  const rank = (v: Tree) => (v.p.doc.starred ? 0 : v.warn || v.live ? 1 : 2);
  return trees
    .filter((v) => !v.p.doc.archived)
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        (a.p.doc.primary || a.p.spaces[0] || "").localeCompare(b.p.doc.primary || b.p.spaces[0] || "") ||
        a.p.doc.id.localeCompare(b.p.doc.id)
    );
}
export const idle = (v: Tree) => !v.p.doc.starred && !v.warn && !v.live;
export function migrate(w: World, trees: Tree[]) {
  const added = trees.filter((v) => !Object.hasOwn(w.anchors, v.p.doc.id));
  if (!added.length) return w;
  const anchors = { ...w.anchors },
    collapsed = new Set(w.collapsed);
  for (const v of added) {
    const id = v.p.doc.id;
    anchors[id] = { x: 0, y: 0 };
    if (w.auto && idle(v)) collapsed.add(uid(id));
  }
  return { ...w, anchors, collapsed: [...collapsed] };
}
export function search(trees: Tree[], text: string) {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  const hits: string[] = [];
  for (const { p, graph } of trees) {
    if (p.name.toLowerCase().includes(q)) hits.push(uid(p.doc.id));
    for (const n of graph.nodes)
      if (
        !p.doc.layout.hidden.includes(n.id) &&
        [n.title, n.subtitle, n.detail, n.member?.session.title, n.member?.role].join(" ").toLowerCase().includes(q)
      )
        hits.push(uid(p.doc.id, n.id));
  }
  return hits;
}
export type Box = Frame & {
  key: string;
  tree: Tree;
  parent?: string;
  item?: Item;
  branch?: string;
  count: number;
  folded: boolean;
};
export type Cluster = Frame & { root: Box; boxes: Box[] };
export const touches = (a: Frame, b: Frame, gx = 0, gy = gx) =>
  a.x < b.x + b.w + gx && a.x + a.w + gx > b.x && a.y < b.y + b.h + gy && a.y + a.h + gy > b.y;
export const bounds = (a: Frame[]) => {
  const x = Math.min(...a.map((b) => b.x)),
    y = Math.min(...a.map((b) => b.y));
  return { x, y, w: Math.max(...a.map((b) => b.x + b.w)) - x, h: Math.max(...a.map((b) => b.y + b.h)) - y };
};
const width = (s: string) => Array.from(s.slice(0, 40)).reduce((w, c) => w + (c.charCodeAt(0) > 255 ? 12 : 7), 0);
export function caption(n: Item) {
  return n.note?.text.split("\n", 1)[0] || (n.kind === "jobs" ? n.detail.split("\n")[0] : "") || n.title;
}
export function layout(trees: Tree[], w: World, labels: string[], touch: boolean, hits: string[] = []) {
  const matches = new Set(hits),
    all = new Map<string, Box>(),
    clusters: Cluster[] = [];
  const columns = Math.max(1, Math.ceil(Math.sqrt(trees.length * 0.64)));
  const bottom = Array(columns).fill(0) as number[];
  const folded = new Set(w.collapsed);
  for (const tree of trees) {
    const { p, graph } = tree,
      id = p.doc.id,
      key = uid(id);
    const leaves = graph.nodes.filter((n) => !p.doc.layout.hidden.includes(n.id));
    const forced = leaves.some((n) => matches.has(uid(id, n.id)));
    const root: Box = {
      key,
      tree,
      x: 0,
      y: 0,
      w: Math.min(232, Math.max(152, 132 + width(p.name))),
      h: 36,
      count: leaves.length,
      folded: !forced && (w.manual.includes(key) ? folded.has(key) : idle(tree) && w.auto),
    };
    const boxes = [root];
    let y = 0;
    const h = touch ? 36 : 28;
    const groups =
      w.flat || leaves.length < 8
        ? [leaves]
        : [0, 1, 2].map((k) =>
            leaves.filter(
              (n) =>
                (["machine", "quota"].includes(n.kind) ? 2 : ["file", "note", "brief"].includes(n.kind) ? 1 : 0) === k
            )
          );
    if (!root.folded)
      groups.forEach((group, i) => {
        if (!group.length) return;
        const start = y;
        let parent = root;
        if (groups.length > 1) {
          const bkey = uid(id, "#" + i);
          parent = {
            tree,
            key: bkey,
            branch: labels[i],
            x: root.w + 36,
            y,
            w: width(labels[i]) + 42,
            h: touch ? 36 : 22,
            parent: key,
            count: group.length,
            folded: folded.has(bkey) && !forced,
          };
          boxes.push(parent);
          if (parent.folded) {
            y += parent.h + 18;
            return;
          }
        }
        const x = parent.x + parent.w + 38;
        for (const item of group) {
          const node = uid(id, item.id),
            d = w.nodeOffsets[node];
          boxes.push({
            item,
            tree,
            key: node,
            parent: parent.key,
            x: x + (d?.x || 0),
            y: y + (d?.y || 0),
            h,
            w: Math.min(matches.has(node) ? 304 : 184, Math.max(96, width(caption(item)) + 65)),
            count: 0,
            folded: false,
          });
          y += h + 9;
        }
        if (parent !== root) parent.y = (start + y - 9 - parent.h) / 2;
        y += 10;
      });
    root.y = Math.max(0, (y - 19 - root.h) / 2);
    // Resolve only edited leaves. The generated tree is already disjoint.
    for (const b of boxes)
      if (b.item && w.nodeOffsets[b.key]) {
        for (const obstacle of boxes.filter((o) => o !== b).sort((a, b) => a.y - b.y)) {
          if (touches(b, obstacle, 3)) b.y = obstacle.y + obstacle.h + 5;
        }
      }
    const size = bounds(boxes);
    const col = bottom.indexOf(Math.min(...bottom));
    const a = w.anchors[id];
    const pos = a?.pinned ? a : { x: col * 688, y: bottom[col] - size.y };
    if (!a?.pinned) bottom[col] += size.h + 48;
    clusters.push({ ...size, x: size.x + pos.x, y: size.y + pos.y, root, boxes });
  }
  // Place fixed clusters first. A displaced root keeps its desired position for subsequent reflows.
  const placed: Cluster[] = [];
  const pinned = (c: Cluster) => !!w.anchors[c.root.tree.p.doc.id]?.pinned;
  for (const c of [...clusters].sort((a, b) => +pinned(b) - +pinned(a))) {
    for (const prev of placed) if (touches(c, prev, 64, 48)) c.y = prev.y + prev.h + 48;
    const local = bounds(c.boxes);
    for (const b of c.boxes) {
      b.x += c.x - local.x;
      b.y += c.y - local.y;
      all.set(b.key, b);
    }
    placed.push(c);
    placed.sort((a, b) => a.y - b.y);
  }
  return { clusters, all };
}

// Visual compensation is transient. Never persist it as a user offset.
export function labelScale(z: number) {
  return lod(z) === "far" ? 1 / z : lod(z) === "mid" ? 0.89 / z : 1;
}

export function farRoots(clusters: Cluster[], z: number) {
  if (!clusters.length) return [];
  const scale = labelScale(z);
  const roots = clusters.map(({ root }) => ({
    ...root,
    x: root.x + (root.w * (1 - scale)) / 2,
    y: root.y + (root.h * (1 - scale)) / 2,
    w: root.w * scale,
    h: root.h * scale,
  }));
  const before = bounds(roots);
  // Preserve the order of auto columns and leave manually moved roots in their own lanes.
  const lanes = new Map<number, Box[]>();
  for (const b of roots) {
    const x = Math.round(b.x + b.w / 2 - (b.w * z) / 2);
    if (!lanes.has(x)) lanes.set(x, []);
    lanes.get(x)!.push(b);
  }
  const placed: Box[] = [];
  for (const [, column] of [...lanes].sort(([x], [y]) => x - y)) {
    let bottom = -Infinity;
    for (const b of column.sort((a, b) => a.y - b.y)) {
      b.y = Math.max(b.y, bottom);
      bottom = b.y + b.h + 12 * scale;
    }
    let shift = 0;
    for (const b of column)
      for (const prev of placed)
        if (Math.abs(b.y - prev.y) < 48 * scale) shift = Math.max(shift, prev.x + prev.w + 18 * scale - b.x);
    for (const b of column) b.x += shift;
    placed.push(...column);
  }
  const after = bounds(roots);
  for (const b of roots) {
    b.x += before.x - after.x + (before.w - after.w) / 2;
    b.y += before.y - after.y + (before.h - after.h) / 2;
  }
  return roots;
}
