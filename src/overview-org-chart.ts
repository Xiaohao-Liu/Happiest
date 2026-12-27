import { card, chartLayout, elbow, userNode } from "./tied-room-chart";
import type { OrgLink, RoomRow } from "./rooms-data";

/** Global org chart for the Rooms view. You sit on top; the optional coordinator group and a meeting in progress sit
 * on the next level; project groups follow in one framed column per space, and an expanded group shows its members
 * with the Room chart's own layout (chartLayout). Pure and positional: it runs only when the groups, their routes or
 * the expanded set change, so panning, zooming and hovering never lay the chart out again. Collapsed groups get no
 * member nodes at all. */

export const orgSize = {
  user: { width: 184, height: 44 }, coordinator: { width: 300, height: 124 }, meeting: { width: 264, height: 124 },
  group: { width: 260, height: 124 }, level: 56, header: 34, gap: 16, column: 36, pad: 30, sub: 52,
  /** Spacing of parallel vertical lanes beside a sub-column, and of the horizontal rails under the tree bus. */
  lane: 7, rail: 5,
};

/** How an invited group stands in a lead meeting (from the council's participation status). */
export type OrgReply = "preview" | "invited" | "joined" | "submitted" | "absent" | "declined" | "offline" | "revoked";
/** A live lead meeting: its id and the invited groups that have a card on this chart (by group id). */
export type OrgMeeting = { id: string; groups: { id: string; state: OrgReply }[] };
type Box = { x: number; y: number; width: number; height: number };
export type OrgNodeKind = "user" | "coordinator" | "meeting" | "group" | "member";
/** `key` is the row key (machine, group, round); `member` the session id of a member node. */
export type OrgNode = Box & { id: string; kind: OrgNodeKind; key?: string; member?: string; lead?: boolean; expanded?: boolean };
export type OrgEdgeKind = "space" | "tree" | "cross" | "bridge" | "coordination" | "meeting";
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

/** `expanded` decides per group; a group without members never expands. `meetings` are the live lead meetings.
 * Each space column wraps its groups into sub-columns of at most `rows` groups, filled top to bottom. The wrap that
 * brings the whole chart closest to `aspect` (width / height) wins, so a few large groups sit side by side and many
 * small ones stack. */
export function orgLayout<G extends Group>(model: OrgInput<G>, expanded: (group: G) => boolean, meetings: readonly OrgMeeting[] = [], aspect = 1.6): OrgLayout {
  const S = orgSize;
  const nodes: OrgNode[] = [], edges: OrgEdge[] = [], columns: OrgColumn[] = [];
  const second = !!(model.coordinator || meetings.length);
  const levelY = S.user.height + S.level;
  const bus = (second ? levelY + S.coordinator.height : S.user.height) + S.level / 2;
  // Rails under the tree bus, S.rail apart: coordination (0), bridges (1–4) and meetings (5–7), then the columns.
  const rail = (n: number) => bus + 8 + n * S.rail;
  const headerY = rail(7) + 13;
  // Meetings sit side by side right of centre, the coordinator left of it.
  const venues = meetings.length * S.meeting.width + Math.max(0, meetings.length - 1) * S.gap;
  const half = S.level / 2 + Math.max(model.coordinator ? S.coordinator.width : 0, venues);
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
  meetings.forEach((meeting, index) => {
    const node = add({ id: "meeting:" + meeting.id, kind: "meeting", x: cx + S.level / 2 + index * (S.meeting.width + S.gap), y: levelY, ...S.meeting });
    edges.push({ id: "tree:" + node.id, kind: "meeting", from: orgUser, to: node.id,
      path: elbow(cx, S.user.height, node.x + node.width / 2, node.y, S.user.height + S.level / 2) });
  });
  // Lanes run in the gaps beside each sub-column, S.lane apart. Right: coordination, bridges out, bridges in. Left: bridges
  // in, bridges out, meetings (three, 2 px apart). S.sub and S.pad keep both sides apart and inside the space's frame.
  // Orthogonal routes never cut through another group's card.
  type Lanes = { coordinate: number; out: number; inRight: number; in: number; outLeft: number; meet: number };
  type Entry = Lanes & { group: G; sub?: Block["sub"]; node: OrgNode; members: OrgNode[] };
  const byGroup = new Map<string, Entry>();
  for (const { column, subs } of placed) {
    column.x += offset;
    edges.push({ id: "space:" + column.id, kind: "space", from: orgUser, to: "space:" + column.id,
      path: elbow(cx, S.user.height, column.x + column.width / 2, column.y, bus) });
    let left = column.x + S.pad;
    for (const { blocks, width: subWidth } of subs) {
      let y = headerY + S.header;
      for (const { group, sub, height } of blocks) {
        const node = add({ id: group.key, kind: "group", key: group.key, expanded: !!sub, x: left + (subWidth - S.group.width) / 2, y, ...S.group });
        const right = left + subWidth, L = S.lane;
        const entry: Entry = { group, sub, node, members: [], coordinate: right + L, out: right + 2 * L, inRight: right + 3 * L,
          in: left - L, outLeft: left - 2 * L, meet: left - 3 * L };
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
  let bridges = 0;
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
    // Between liaisons when their group is expanded, otherwise between the group cards. A liaison is reached from the side
    // where no other member stands in the way; when both sides are blocked the line uses the group card. The coordinator
    // sends from and receives at its bottom edge.
    const source = byGroup.get(link.from), shift = (bridges % 4) * S.rail, y = round(rail(1 + bridges % 4));
    if (!target && link.to !== model.coordinator?.id || !source && link.from !== model.coordinator?.id || !coordination && !(source && target)) continue;
    bridges++;
    const clear = (entry: Entry, node: OrgNode, x1: number, x2: number) => {
      const mid = node.y + node.height / 2, low = Math.min(x1, x2), high = Math.max(x1, x2);
      return entry.members.every(other => other === node || mid < other.y || mid > other.y + other.height || other.x + other.width <= low || other.x >= high);
    };
    const member = (entry: Entry | undefined, id?: string) => entry && id && entry.sub ? at.get(memberNode(entry.group.key, id)) : undefined;
    let a: OrgNode, b: OrgNode, head: string, tail: string;
    const out = member(source, link.fromMember);
    if (!source) {
      a = coordination!;
      head = `M${round(a.x + a.width - 36 - shift * 2)},${round(a.y + a.height)}V${y}`;
    } else if (out && !clear(source, out, out.x + out.width, source.out) && clear(source, out, out.x, source.outLeft)) {
      a = out;
      head = `M${round(a.x)},${round(a.y + a.height / 2)}H${round(source.outLeft)}V${y}`;
    } else {
      a = out && clear(source, out, out.x + out.width, source.out) ? out : source.node;
      head = `M${round(a.x + a.width)},${round(a.y + a.height / 2)}H${round(source.out)}V${y}`;
    }
    const into = member(target, link.toMember);
    if (!target) {
      b = coordination!;
      tail = `H${round(b.x + 36 + shift * 2)}V${round(b.y + b.height)}`;
    } else if (into && !clear(target, into, target.in, into.x) && clear(target, into, into.x + into.width, target.inRight)) {
      b = into;
      tail = `H${round(target.inRight)}V${round(b.y + b.height / 2)}H${round(b.x + b.width)}`;
    } else {
      b = into && clear(target, into, target.in, into.x) ? into : target.node;
      tail = `H${round(target.in)}V${round(b.y + b.height / 2)}H${round(b.x)}`;
    }
    edges.push({ id: "bridge:" + link.from + ">" + link.to, kind: "bridge", from: a.id, to: b.id, path: head + tail });
  }
  meetings.forEach((meeting, index) => {
    const venue = at.get("meeting:" + meeting.id)!;
    // Each meeting has its own bus and lane, three apart before they repeat. Groups join along the gap left of their sub-column.
    const lane = (index % 3) * 2, level = rail(5 + index % 3);
    for (const invited of meeting.groups) {
      const target = byGroup.get(invited.id);
      if (!target) continue;
      const midY = target.node.y + S.group.height / 2;
      edges.push({ id: "meeting:" + venue.id + ">" + invited.id, kind: "meeting", from: venue.id, to: target.node.id, state: invited.state,
        path: `M${round(venue.x + venue.width / 2)},${round(venue.y + venue.height)}V${round(level)}H${round(target.meet - lane)}V${round(midY)}H${round(target.node.x)}` });
    }
  });
  const height = Math.max(...nodes.map(node => node.y + node.height), ...columns.map(column => column.y + column.height));
  return { nodes, edges, columns, width, height };
}
