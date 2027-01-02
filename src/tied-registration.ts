import type { TiedGroup } from "./tied-sessions";
import type { TiedRegistration } from "./tied-exchange";

export type Assignments = Record<string, { session: { id: string; machineId: string } }>;

export function tiedRegistration(group: TiedGroup, assignments: Assignments): TiedRegistration | undefined {
    const ids = new Map(group.members.map(({ key }) => [key, assignments[key]?.session.id]));
    if ([...ids.values()].some((id) => !id)) return;
    const members = Object.fromEntries(group.members.map(({ key, role }) => [ids.get(key)!, role]));
    const routes = group.routes?.map(({ from, to }) => ({ from: ids.get(from)!, to: ids.get(to)! })) ?? null;
    return { members, routes };
  }
