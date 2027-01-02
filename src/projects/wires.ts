import type { Frame, Point } from "./model";

// Short elbows first, then the channels around each card. Ports point outwards
// even when a manual layout has placed the destination behind the source.
const gap = 15;
const span = (a: Point, b: Point) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
function ports(box: Frame) {
  const { x, y, w, h } = box;
  return [[x + w, y + h / 2, 1, 0], [x, y + h / 2, -1, 0],
    [x + w / 2, y + h, 0, 1], [x + w / 2, y, 0, -1]].map(([x, y, dx, dy]) =>
    ({ p: { x, y }, out: { x: x + dx * gap, y: y + dy * gap } }));
}
function crosses(a: Point, b: Point, box: Frame) {
  return Math.max(a.x, b.x) > box.x - 6 && Math.min(a.x, b.x) < box.x + box.w + 6 &&
    Math.max(a.y, b.y) > box.y - 6 && Math.min(a.y, b.y) < box.y + box.h + 6;
}
const direct = (a: Point, b: Point, c: Point) =>
  a.x === b.x && b.x === c.x && (b.y - a.y) * (c.y - b.y) >= 0 ||
  a.y === b.y && b.y === c.y && (b.x - a.x) * (c.x - b.x) >= 0;

export function route(from: Frame, to: Frame, frames: Frame[]) {
  let cost = Infinity, best: Point[] = [];
  // Ignore distant obstacles. During a drag only the endpoints are considered.
  const boxes = frames.filter(b => b !== from && b !== to &&
    b.x + b.w >= Math.min(from.x, to.x) - gap * 2 && b.x <= Math.max(from.x + from.w, to.x + to.w) + gap * 2 &&
    b.y + b.h >= Math.min(from.y, to.y) - gap * 2 && b.y <= Math.max(from.y + from.h, to.y + to.h) + gap * 2);
  function offer(points: Point[]) {
    const path: Point[] = [];
    let distance = 0;
    for (const p of points) {
      const prev = path.at(-1);
      if (prev) {
        const d = span(p, prev);
        if (!d) continue;
        distance += d;
        if (distance >= cost) return;
        if (path.length >= 2 && direct(path[path.length - 2], prev, p)) path.pop();
      }
      path.push(p);
    }
    let score = distance + 23 * (path.length - 2);
    for (let i = 1; i < path.length && score < cost; i++) {
      const a = path[i - 1], b = path[i];
      if (i > 1 && crosses(a, b, from) || i < path.length - 1 && crosses(a, b, to)) score += 5000;
      for (const box of boxes) if (crosses(a, b, box)) score += 2000;
    }
    if (score < cost) { best = path; cost = score; }
  }
  const end = ports(to);
  for (const { p, out: a } of ports(from)) for (const { p: q, out: b } of end) {
    if (span(a,b) + 2 * gap >= cost) continue;
    offer([p, a, { x: a.x, y: b.y }, b, q]);
    offer([p, a, { x: b.x, y: a.y }, b, q]);
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
    offer([p, a, { x, y: a.y }, { x, y: b.y }, b, q]);
    offer([p, a, { x: a.x, y }, { x: b.x, y }, b, q]);
  }
  return best;
}
export function rounded(points: Point[]) {
  const start = points[0];
  if (!start) return { d: "" };
  let d = "M" + start.x + " " + start.y;
  let width = 0, label: Point | undefined;
  for (let i = 1; i < points.length; i++) {
    const p = points[i], before = points[i - 1], next = points[i + 1];
    if (before.y === p.y && span(before, p) > width) {
      width = span(before, p); label = { x: (before.x + p.x)/2, y: p.y + 3.5 };
    }
    const r = next ? Math.min(9, span(before, p)/2, span(p, next)/2) : 0;
    const approach = (q: Point) => [p.x + Math.sign(q.x - p.x)*r, p.y + Math.sign(q.y - p.y)*r].join(" ");
    d += "L" + approach(before);
    if (r) d += "Q" + p.x + " " + p.y + " " + approach(next);
  }
  return { d, width, label };
}
