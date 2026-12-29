import { card, chartLayout, elbow, userNode } from "./tied-room-chart";
import type { OrgLink, RoomRow } from "./rooms-data";

/** Global org chart for the Rooms view. You sit on top; the optional coordinator group sits on the next level; project groups follow in one framed column per space, and an expanded group shows its members
 * with the Room chart's own layout (chartLayout). Pure and positional: it runs only when the groups, their routes or
 * the expanded set change, so panning, zooming and hovering never lay the chart out again. Collapsed groups get no
 * member nodes at all. */

export const orgSize = {
  user: { width: 232, height: 44 }, coordinator: { width: 300, height: 124 },
  group: { width: 260, height: 124 }, level: 56, header: 34, gap: 16, column: 36, pad: 30, sub: 52,
  /** Spacing of parallel vertical lanes beside a sub-column, and of the horizontal rails under the tree bus. */
  lane: 7, rail: 5,
};

type Box = { x: number; y: number; width: number; height: number };
export type OrgNodeKind = "user" | "coordinator" | "group" | "member";
/** `key` is the row key (machine, group, round); `member` the session id of a member node. */
export type OrgNode = Box & { id: string; kind: OrgNodeKind; key?: string; member?: string; lead?: boolean; expanded?: boolean };
export type OrgEdgeKind = "space" | "tree" | "cross" | "bridge" | "coordination";
export type OrgEdge = { id: string; kind: OrgEdgeKind; from: string; to: string; path: string; state?: string };
export type OrgColumn = Box & { id: string; name: string; count: number };
export type OrgLayout = { nodes: OrgNode[]; edges: OrgEdge[]; columns: OrgColumn[]; width: number; height: number };

type Group = Pick<RoomRow, "id" | "key" | "lead" | "routes"> & { members: { id: string }[] };
export type OrgInput<G extends Group = Group> = { spaces: { id: string; name: string; groups: G[] }[]; coordinator?: Pick<RoomRow, "id" | "key">; links: OrgLink[] };

export const orgUser = "you";
export const memberNode = (key: string, member: string) => key + "\n" + member;
const round = (value: number) => Math.round(value * 10) / 10;

/** Moves an absolute path made of M, V, H, Q and C commands, the only ones chartLayout and this module write. */
export function shiftPath(path: string, dx: number, dy: number) {
  return path.replace(/([MVHQC])([^MVHQC]*)/g, (_, command: string, args: string) => {
    const values = args.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    const moved = values.map((value, index) => round(command === "V" ? value + dy : command === "H" ? value + dx : value + (index % 2 ? dy : dx)));
    if (command === "V" || command === "H") return command + moved.join(" ");
    const pairs = [];
    for (let index = 0; index < moved.length; index += 2) pairs.push(moved[index] + "," + moved[index + 1]);
    return command + pairs.join(" ");
  });
}

/** `expanded` decides per group; a group without members never expands.
 * Each space column wraps its groups into sub-columns of at most `rows` groups, filled top to bottom. The wrap that
 * brings the whole chart closest to `aspect` (width / height) wins, so a few large groups sit side by side and many
 * small ones stack. */
export function orgLayout<G extends Group>(model: OrgInput<G>, expanded: (group: G) => boolean, aspect = 1.6): OrgLayout {
  const S = orgSize;
  const nodes: OrgNode[] = [], edges: OrgEdge[] = [], columns: OrgColumn[] = [];
  const second = !!model.coordinator;
  const levelY = S.user.height + S.level;
  const bus = (second ? levelY + S.coordinator.height : S.user.height) + S.level / 2;
  // Rails under the tree bus, S.rail apart: coordination (0) and bridges (1 to `rails`), then the columns. There is a rail
  // per bridge, at least 4 and at most 12, so bridges over the top need not share one.
  const rail = (n: number) => bus + 8 + n * S.rail;
  const rails = Math.min(12, Math.max(4, model.links.filter(link => link.kind !== "coordination").length));
  const headerY = rail(rails) + 13;
  // The coordinator sits left of centre, under the tree's elbow.
  const half = S.level / 2 + (model.coordinator ? S.coordinator.width : 0);
  const top = Math.max(second ? half * 2 : 0, S.user.width);
  type Block = { group: G; sub?: ReturnType<typeof chartLayout>; width: number; height: number };
  const spaces = model.spaces.filter(space => space.groups.length).map(space => ({ space, blocks: space.groups.map((group): Block => {
    const sub = expanded(group) && group.members.length > 0 ? chartLayout(group.members.map(member => member.id), group.routes, group.lead) : undefined;
    return { group, sub, width: Math.max(S.group.width, sub?.width ?? 0), height: S.group.height + (sub ? sub.height - card.user.height : 0) };
  }) }));
  const arrange = (rows: number) => spaces.map(({ space, blocks }) => {
    const subs: { blocks: Block[]; width: number; height: number }[] = [];
    blocks.forEach((block, index) => {
      if (index % rows === 0) subs.push({ blocks: [], width: 0, height: -S.gap });
      const sub = subs[subs.length - 1];
      sub.blocks.push(block);
      sub.width = Math.max(sub.width, block.width);
      sub.height += block.height + S.gap;
    });
    return { space, subs, width: subs.reduce((sum, sub) => sum + sub.width, 0) + S.sub * (subs.length - 1) + S.pad * 2,
      height: S.header + Math.max(...subs.map(sub => sub.height)) + S.pad };
  });
  let chosen = arrange(1), score = Infinity;
  for (let rows = 1; rows <= Math.max(1, ...spaces.map(space => space.blocks.length)); rows++) {
    const option = arrange(rows);
    const width = Math.max(top, option.reduce((sum, column) => sum + column.width, 0) + S.column * Math.max(0, option.length - 1));
    const fit = Math.abs(Math.log(width / (headerY + Math.max(0, ...option.map(column => column.height))) / aspect));
    if (fit < score - 1e-9) { chosen = option; score = fit; }
  }
  let x = 0;
  const placed = chosen.map(({ space, subs, width, height }) => {
    const column = { id: space.id, name: space.name, count: space.groups.length, x, y: headerY, width, height };
    columns.push(column);
    x += width + S.column;
    return { column, subs };
  });
  const columnsWidth = Math.max(0, x - S.column);
  const width = Math.max(columnsWidth, top);
  const offset = (width - columnsWidth) / 2;
  const cx = width / 2;
  nodes.push({ id: orgUser, kind: "user", x: cx - S.user.width / 2, y: 0, ...S.user });
  const at = new Map<string, OrgNode>();
  const add = (node: OrgNode) => { nodes.push(node); at.set(node.id, node); return node; };
  if (model.coordinator) {
    const node = add({ id: model.coordinator.key, kind: "coordinator", key: model.coordinator.key,
      x: cx - S.level / 2 - S.coordinator.width, y: levelY, ...S.coordinator });
    edges.push({ id: "tree:" + node.id, kind: "tree", from: orgUser, to: node.id,
      path: elbow(cx, S.user.height, node.x + node.width / 2, node.y, S.user.height + S.level / 2) });
  }
  // Lanes run in the gaps beside each sub-column, S.lane apart. Right: coordination, bridges out, bridges in. Left: bridges
  // in, bridges out. S.sub and S.pad keep both sides apart and inside the space's frame.
  // Orthogonal routes never cut through another group's card.
  // `space` and `index` place the group's sub-column; `left` and `right` are that sub-column's edges.
  type Entry = { group: G; sub?: Block["sub"]; node: OrgNode; members: OrgNode[]; coordinate: number; space: number; index: number; left: number; right: number };
  const byGroup = new Map<string, Entry>();
  for (const [space, { column, subs }] of placed.entries()) {
    column.x += offset;
    edges.push({ id: "space:" + column.id, kind: "space", from: orgUser, to: "space:" + column.id,
      path: elbow(cx, S.user.height, column.x + column.width / 2, column.y, bus) });
    let left = column.x + S.pad;
    for (const [index, { blocks, width: subWidth }] of subs.entries()) {
      let y = headerY + S.header;
      for (const { group, sub, height } of blocks) {
        const node = add({ id: group.key, kind: "group", key: group.key, expanded: !!sub, x: left + (subWidth - S.group.width) / 2, y, ...S.group });
        const right = left + subWidth;
        const entry: Entry = { group, sub, node, members: [], coordinate: right + S.lane, space, index, left, right };
        byGroup.set(group.id, entry);
        if (sub) {
          // The chart's user node becomes this group's card: same centre, its bottom on the card's bottom.
          const dx = left + (subWidth - sub.width) / 2, dy = y + S.group.height - card.user.height;
          for (const item of sub.nodes) {
            if (item.id === userNode) continue;
            entry.members.push(add({ id: memberNode(group.key, item.id), kind: "member", key: group.key, member: item.id, lead: item.lead,
              x: round(item.x + dx), y: round(item.y + dy), width: item.width, height: item.height }));
          }
          for (const edge of sub.edges) {
            const from = edge.from === userNode ? group.key : memberNode(group.key, edge.from);
            edges.push({ id: "member:" + from + ">" + edge.to, kind: edge.tree ? "tree" : "cross", from, to: memberNode(group.key, edge.to),
              path: shiftPath(edge.path, dx, dy) });
          }
        }
        y += height + S.gap;
      }
      left += subWidth + S.sub;
    }
  }
  const coordination = model.coordinator && at.get(model.coordinator.key);
  // Bridge routing. Every vertical run takes a lane that no other bridge uses over the same span, every rail an x-range no
  // other bridge uses, and each card side hands out its own port height, so no two lines share a straight piece.
  // Lanes beside a sub-column: right of it after the coordination lane, left of it inside the gap or the frame's padding.
  const L = S.lane;
  // The last lanes of each side are spares, taken only when a crowded sub-column has used up the others.
  const sides = { right: (entry: Entry) => [2, 3, 4, 5, 6].map(k => entry.right + k * L), left: (entry: Entry) => [1, 2, 3, 4].map(k => entry.left - k * L) };
  type Side = keyof typeof sides;
  const runs = new Map<string, { lo: number; hi: number }[]>();
  // `strict` returns undefined instead of sharing a lane when every candidate is taken over this span.
  const take = (key: string, candidates: number[], a: number, b: number, strict = false) => {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    // Runs on one lane keep 12 px apart where possible, so two lines meeting at a card do not read as one line passing it;
    // when every candidate is that close, they may still touch but never overlap.
    const open = (gap: number) => (value: number) => !(runs.get(key + round(value)) ?? []).some(run => lo < run.hi + gap && run.lo < hi + gap);
    const found = candidates.find(open(12)) ?? candidates.find(open(-1));
    if (found === undefined && strict) return undefined;
    const value = round(found ?? candidates[0]);
    runs.set(key + value, [...runs.get(key + value) ?? [], { lo, hi }]);
    return value;
  };
  // Non-strict takes always return a value.
  const lane = (candidates: number[], y1: number, y2: number) => take("x", candidates, y1, y2)!;
  const railFor = (x1: number, x2: number) => take("y", Array.from({ length: rails }, (_, n) => rail(n + 1)), x1, x2)!;
  const ports = new Map<string, number>();
  // `peek` is the height the next line on this side of the card will use; `port` hands it out.
  const peek = (node: OrgNode, side: Side) => round(node.y + node.height / 2 + [0, 8, -8, 16, -16][(ports.get(node.id + side) ?? 0) % 5]);
  const port = (node: OrgNode, side: Side) => { const y = peek(node, side); ports.set(node.id + side, (ports.get(node.id + side) ?? 0) + 1); return y; };
  const edgeX = (node: OrgNode, side: Side) => round(side === "right" ? node.x + node.width : node.x);
  // A liaison is reached from a side where no other member stands between it and the farthest lane of that side;
  // undefined means that side is blocked, and the card stands in when no member is wanted.
  const reach = (entry: Entry, id: string | undefined, side: Side, far: number) => {
    const node = entry.sub && id ? at.get(memberNode(entry.group.key, id)) : undefined;
    if (!node) return entry.node;
    const mid = node.y + node.height / 2, low = Math.min(far, edgeX(node, side)), high = Math.max(far, edgeX(node, side));
    return entry.members.every(other => other === node || mid < other.y || mid > other.y + other.height || other.x + other.width <= low || other.x >= high)
      ? node : undefined;
  };
  // One end of a rail route: the first side in `order` with a reachable node and a lane free from the card up to the rails;
  // failing that, the first reachable side (or the card) sharing its nearest lane.
  const railEnd = (entry: Entry, member: string | undefined, order: Side[]) => {
    for (const side of order) {
      const node = reach(entry, member, side, farthest(entry, side));
      const x = node && take("x", sides[side](entry), peek(node, side), rail(1), true);
      if (node && x !== undefined) return { node, side, x, y: port(node, side) };
    }
    const side = order.find(item => reach(entry, member, item, farthest(entry, item))) ?? order[0];
    const node = reach(entry, member, side, farthest(entry, side)) ?? entry.node;
    return { node, side, x: lane(sides[side](entry), peek(node, side), rail(1)), y: port(node, side) };
  };
  // The coordinator's own ends step along its bottom edge, one per bridge.
  let sent = 0, received = 0;
  const farthest = (entry: Entry, side: Side) => side === "right" ? entry.right + 4 * L : entry.left - 3 * L;
  for (const link of model.links) {
    const target = byGroup.get(link.to);
    if (link.kind === "coordination") {
      if (!coordination || !target) continue;
      // Dotted lane down the gap right of the target's sub-column, into the card's right side.
      const midY = target.node.y + S.group.height / 2;
      const x1 = coordination.x + coordination.width / 2, y1 = coordination.y + coordination.height;
      edges.push({ id: "coordination:" + link.from + ">" + link.to, kind: "coordination", from: coordination.id, to: target.node.id,
        path: `M${round(x1)},${round(y1)}V${round(rail(0))}H${round(target.coordinate)}V${round(midY)}H${round(target.node.x + target.node.width)}` });
      continue;
    }
    // Between liaisons when their group is expanded, otherwise between the group cards. Groups in one sub-column, or in
    // neighbouring sub-columns of one space, are joined along a lane beside or between them: out of a side, one vertical run,
    // into a side. Anything farther away, and the coordinator (which sends and receives at its bottom edge), goes over a
    // rail under the tree bus.
    const source = byGroup.get(link.from);
    if (!target && link.to !== model.coordinator?.id || !source && link.from !== model.coordinator?.id || !coordination && !(source && target)) continue;
    const id = "bridge:" + link.from + ">" + link.to;
    const step = source && target && source.space === target.space ? target.index - source.index : undefined;
    if (source && target && step === 0) {
      // One sub-column: both ends on the same side, the right one unless a liaison can only be reached from the left or the
      // right lanes are all taken over this span.
      const pick = (side: Side) => [reach(source, link.fromMember, side, farthest(source, side)), reach(target, link.toMember, side, farthest(target, side))];
      const route = (side: Side, a: OrgNode, b: OrgNode, strict: boolean) => {
        const x = take("x", sides[side](source), peek(a, side), peek(b, side), strict);
        if (x === undefined) return false;
        const y1 = port(a, side), y2 = port(b, side);
        edges.push({ id, kind: "bridge", from: a.id, to: b.id, path: `M${edgeX(a, side)},${y1}H${x}V${y2}H${edgeX(b, side)}` });
        return true;
      };
      const [right1, right2] = pick("right"), [left1, left2] = pick("left");
      if (right1 && right2 && route("right", right1, right2, true)) continue;
      if (left1 && left2 && route("left", left1, left2, true)) continue;
      route(right1 && right2 ? "right" : left1 && left2 ? "left" : "right", (right1 && right2 ? right1 : left1 && left2 ? left1 : source.node)!,
        (right1 && right2 ? right2 : left1 && left2 ? left2 : target.node)!, false);
      continue;
    }
    if (source && target && Math.abs(step ?? 2) === 1) {
      // Neighbouring sub-columns: out of the facing side, down or up the gap between them, into the target's facing side.
      const out: Side = step === 1 ? "right" : "left", into: Side = step === 1 ? "left" : "right";
      const a = reach(source, link.fromMember, out, farthest(source, out)) ?? source.node;
      const b = reach(target, link.toMember, into, farthest(target, into)) ?? target.node;
      const x = lane([...sides[out](source), ...sides[into](target)], peek(a, out), peek(b, into)), y1 = port(a, out), y2 = port(b, into);
      edges.push({ id, kind: "bridge", from: a.id, to: b.id, path: `M${edgeX(a, out)},${y1}H${x}V${y2}H${edgeX(b, into)}` });
      continue;
    }
    // Over a rail: out of the source's right side, into the target's left side; the other side when the liaison is only
    // reachable from there or every lane of the preferred side is taken.
    let a: OrgNode, b: OrgNode, startX: number, startY: number, headX: number, tailX: number, endY: number, finish: string;
    if (!source) {
      a = coordination!;
      startX = headX = round(a.x + a.width - 36 - (sent++ % 4) * S.rail * 2); startY = round(a.y + a.height);
    } else {
      const end = railEnd(source, link.fromMember, ["right", "left"]);
      a = end.node; startX = edgeX(a, end.side); startY = end.y; headX = end.x;
    }
    if (!target) {
      b = coordination!;
      tailX = round(b.x + 36 + (received++ % 4) * S.rail * 2); endY = round(b.y + b.height); finish = "";
    } else {
      const end = railEnd(target, link.toMember, ["left", "right"]);
      b = end.node; endY = end.y; tailX = end.x; finish = `H${edgeX(b, end.side)}`;
    }
    const y = railFor(headX, tailX);
    edges.push({ id, kind: "bridge", from: a.id, to: b.id,
      path: `M${startX},${startY}${headX === startX ? "" : `H${headX}`}V${y}H${tailX}V${endY}${finish}` });
  }
  const height = Math.max(...nodes.map(node => node.y + node.height), ...columns.map(column => column.y + column.height));
  return { nodes, edges, columns, width, height };
}
