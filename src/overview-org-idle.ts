import type { OrgModel, RoomRow } from "./rooms-data";
import type { OrgLayout } from "./overview-org-chart";

export const activeOrg = (row: RoomRow) => row.coordinator || row.state === "open" || row.state === "paused" ||
  row.pending > 0 || (row.state !== "closed" && !!row.blocked) || row.activity === "running";

export type IdleSpace = { id:string; name:string; count:number; offline:number; bridges:number; open:boolean; summary:boolean };

export function projectOrg(model: OrgModel, reveal: boolean, opened: string[]) {
  const active = new Set(model.spaces.flatMap(space => space.groups.filter(activeOrg).map(row => row.id)));
  if (model.coordinator) active.add(model.coordinator.id);
  const idle: IdleSpace[] = [];
  const spaces = model.spaces.flatMap(space => {
    const hidden = space.groups.filter(group => !active.has(group.id));
    if (!hidden.length) return [space];
    const ids = new Set(hidden.map(group => group.id));
    const open = reveal || opened.includes(space.id);
    const bridges = model.links.filter(link => link.kind === "bridge" &&
      ((ids.has(link.from) && active.has(link.to)) || (ids.has(link.to) && active.has(link.from)))).length;
    const summary = !open && hidden.length === space.groups.length;
    idle.push({ id:space.id, name:space.name, count:hidden.length, offline:hidden.filter(g=>g.offline).length, bridges, open, summary });
    return summary ? [] : [{ ...space, groups: open ? space.groups : space.groups.filter(group => active.has(group.id)) }];
  });
  const visible = new Set(spaces.flatMap(space => space.groups.map(group=>group.id)));
  if (model.coordinator) visible.add(model.coordinator.id);
  return { idle, model: { ...model, spaces, links:model.links.filter(link=>visible.has(link.from) && visible.has(link.to)) } };
}

// Reserve space outside all card and routing lanes. Never move an endpoint or synthesize a group.
export function withIdleSpace(layout: OrgLayout, idle: IdleSpace[]) {
  const columns = layout.columns.map(column => {
    const item = idle.find(space => space.id === column.id);
    return item ? { ...column, count: column.count + (item.open ? 0 : item.count), height: column.height + 40 } : column;
  });
  const rest = idle.filter(space => space.summary);
  const summary = rest.length ? { x:layout.width+36, y:columns[0]?.y ?? 0, height:44+rest.length*40 } : undefined;
  return { ...layout, columns, summary, width:layout.width+(summary ? 320 : 0),
    height:Math.max(layout.height,...columns.map(c=>c.y+c.height),summary ? summary.y+summary.height : 0) };
}
