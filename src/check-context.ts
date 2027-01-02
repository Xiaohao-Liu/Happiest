import type { OverviewGroup } from "./overview-data";

export function checkContext(g: OverviewGroup) {
  return { version: 1, group: g.name, pending: g.pending, open: g.todo.length, running: g.running.length,
    members: g.members.slice(0, 60).map(m => ({ id: m.session.id, name: (m.role || m.session.title).slice(0, 100),
      state: m.state, issue: m.issue, agent: m.session.agent, machine: m.session.machine.slice(0, 100) })) };
}
