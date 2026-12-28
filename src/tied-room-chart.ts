import type { RoomSummary } from "./tied-room";

/** Room org chart, after Paperclip's org chart (github.com/paperclipai/paperclip, MIT): a top-down tidy tree of
 * avatar cards joined by elbow connectors, with large flat teams packed around a spine. Only the mechanism is
 * borrowed. The user sits on top as the board; directed routes pick each member's place, and routes that do not
 * fit the tree are drawn as light curves. */

export const card = { width: 168, height: 64, gap: 20, level: 52, row: 14, user: { width: 120, height: 36 } };

export type ChartNode = { id: string; x: number; y: number; width: number; height: number; depth: number; lead: boolean };
export type ChartEdge = { from: string; to: string; path: string; tree: boolean };
export type ChartLayout = { nodes: ChartNode[]; edges: ChartEdge[]; width: number; height: number; free: boolean };
export const userNode = "user";

/** Orthogonal connector with rounded corners: down from (x1, y1) to the bus at `bus`, across, and down to (x2, y2). */
export function elbow(x1: number, y1: number, x2: number, y2: number, bus: number) {
  if (Math.abs(x1 - x2) < 0.5) return `M${x1},${y1}V${y2}`;
  const r = Math.min(8, Math.abs(x2 - x1) / 2, bus - y1, y2 - bus);
  const sign = x2 > x1 ? 1 : -1;
  return `M${x1},${y1}V${bus - r}Q${x1},${bus} ${x1 + sign * r},${bus}H${x2 - sign * r}Q${x2},${bus} ${x2},${bus + r}V${y2}`;
}

/** Places members under the user. `routes` are sender→receiver pairs of session ids; undefined means a free group
 * where everyone may reach everyone, drawn as the lead's team. */
export function chartLayout(ids: string[], routes: (readonly [string, string])[] | undefined, lead: string | null): ChartLayout {
  const known = new Set(ids);
  const free = routes === undefined;
  const edges = (routes ?? []).filter(([from, to]) => from !== to && known.has(from) && known.has(to));
  const order = new Map(ids.map((id, index) => [id, index]));
  const rank = (id: string) => id === lead ? -1 : order.get(id)!;
  const level = new Map(ids.map((id) => [id, 0]));
  for (let step = 0; step < ids.length; step++) {
    let changed = false;
    for (const [from, to] of edges) {
      if (level.get(from)! + 1 <= level.get(to)!) continue;
      level.set(to, level.get(from)! + 1);
      changed = true;
    }
    if (!changed) break;
  }
  // Each member hangs under one sender: the deepest one, the lead first among equals.
  const parent = new Map<string, string>();
  const root = lead && known.has(lead) ? lead : null;
  for (const id of ids) {
    if (free) {
      if (root && id !== root) parent.set(id, root);
      continue;
    }
    const senders = edges.filter(([, to]) => to === id).map(([from]) => from)
      .sort((a, b) => level.get(b)! - level.get(a)! || rank(a) - rank(b));
    if (senders[0]) parent.set(id, senders[0]);
  }
  // Routes form a DAG, but never trust that for layout: a member whose chain loops goes back under the user.
  for (const id of ids) {
    const seen = new Set([id]);
    for (let above = parent.get(id); above; above = parent.get(above)) {
      if (seen.has(above)) { parent.delete(id); break; }
      seen.add(above);
    }
  }
  const children = new Map<string, string[]>([[userNode, []]]);
  for (const id of [...ids].sort((a, b) => rank(a) - rank(b))) {
    const above = parent.get(id) ?? userNode;
    children.set(above, [...(children.get(above) ?? []), id]);
  }
  const size = (id: string) => id === userNode ? card.user : card;
  // Four or more leaf members under one parent fold into two columns around a vertical spine.
  const spine = (id: string) => {
    const kids = children.get(id) ?? [];
    return kids.length >= 4 && kids.every((kid) => !children.get(kid)?.length);
  };
  const widths = new Map<string, number>();
  const measure = (id: string): number => {
    const kids = children.get(id) ?? [];
    const own = size(id).width;
    const width = !kids.length ? own : spine(id) ? Math.max(own, card.width * 2 + card.gap * 2)
      : Math.max(own, kids.reduce((sum, kid) => sum + measure(kid), 0) + card.gap * (kids.length - 1));
    widths.set(id, width);
    return width;
  };
  measure(userNode);
  const top = (depth: number) => depth === 0 ? 0 : card.user.height + card.level + (depth - 1) * (card.height + card.level);
  const nodes: ChartNode[] = [];
  const lines: ChartEdge[] = [];
  const place = (id: string, left: number, depth: number) => {
    const { width, height } = size(id);
    const x = left + (widths.get(id)! - width) / 2;
    const y = top(depth);
    nodes.push({ id, x, y, width, height, depth, lead: id === lead });
    const kids = children.get(id) ?? [];
    const cx = x + width / 2;
    const bottom = y + height;
    if (spine(id)) {
      kids.forEach((kid, index) => {
        const row = Math.floor(index / 2);
        const alone = index === kids.length - 1 && index % 2 === 0;
        const ky = top(depth + 1) + row * (card.height + card.row);
        const kx = alone ? cx - card.width / 2 : index % 2 ? cx + card.gap : cx - card.gap - card.width;
        nodes.push({ id: kid, x: kx, y: ky, width: card.width, height: card.height, depth: depth + 1, lead: kid === lead });
        const middle = ky + card.height / 2;
        lines.push({ from: id, to: kid, tree: true,
          path: alone ? `M${cx},${bottom}V${ky}` : `M${cx},${bottom}V${middle}H${index % 2 ? kx : kx + card.width}` });
      });
      return;
    }
    let cursor = left + (widths.get(id)! - (kids.reduce((sum, kid) => sum + widths.get(kid)!, 0) + card.gap * Math.max(0, kids.length - 1))) / 2;
    for (const kid of kids) {
      place(kid, cursor, depth + 1);
      const child = nodes.find((node) => node.id === kid)!;
      lines.push({ from: id, to: kid, tree: true, path: elbow(cx, bottom, child.x + child.width / 2, child.y, bottom + card.level / 2) });
      cursor += widths.get(kid)! + card.gap;
    }
  };
  place(userNode, 0, 0);
  const at = new Map(nodes.map((node) => [node.id, node]));
  // Routes outside the tree: a light curve from the sender's lower right to the receiver's upper right.
  for (const [from, to] of edges) {
    if (parent.get(to) === from) continue;
    const a = at.get(from)!, b = at.get(to)!;
    const x1 = a.x + a.width * 0.78, y1 = a.y + a.height, x2 = b.x + b.width * 0.78, y2 = b.y;
    const bend = Math.max(28, Math.abs(y2 - y1) / 2);
    lines.push({ from, to, tree: false, path: `M${x1},${y1}C${x1},${y1 + bend} ${x2},${y2 - bend} ${x2},${y2}` });
  }
  return { nodes, edges: lines, free, width: widths.get(userNode)!, height: Math.max(...nodes.map((node) => node.y + node.height)) };
}

/** Scale and offset that fit the chart in a viewport with a margin, never enlarging past 1. */
export function fitChart(layout: { width: number; height: number }, viewport: { width: number; height: number }, margin = 20) {
  const scale = Math.max(0.2, Math.min(1, (viewport.width - margin * 2) / layout.width, (viewport.height - margin * 2) / layout.height));
  return { scale, x: (viewport.width - layout.width * scale) / 2, y: Math.max(margin, (viewport.height - layout.height * scale) / 2) };
}

export type NodeStatus = "running" | "input" | "decision" | "queued" | "waking" | "attention" | "blocked" | "idle" | "offline";

/** What a member's card shows, most urgent first. `activity` is the session's CLI state. */
export function nodeStatus(room: RoomSummary | undefined, id: string, session?: { activity?: string; exited?: boolean }): NodeStatus {
  if (!session || session.exited) return "offline";
  const member = room?.members[id];
  if (member?.flag && member.flag !== "attached" && member.flag !== "busy") return "attention";
  if (session.activity === "waiting") return "input";
  if (session.activity === "running" || session.activity === "background") return "running";
  // Only a member's own card means it waits on the user; Monitor's guesses from its replies do not.
  if (room?.asks.some((item) => item.state === "pending" && item.createdBy === id && item.source !== "monitor")) return "decision";
  if (member?.staged) return "waking";
  if (member?.waking) return "queued";
  if (room?.tasks.find((task) => task.id === member?.task)?.status === "blocked") return "blocked";
  return "idle";
}
