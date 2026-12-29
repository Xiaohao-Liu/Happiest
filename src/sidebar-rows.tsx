import { Component, createRef, type ReactNode } from "react";
import { sessionKey, type Session } from "./machines";

export function visibleMemberStrips(
  sessions: (Session & { machineId: string; needsConnection?: boolean })[],
  members: readonly { key: string }[] | undefined,
  selected: string | undefined,
  unreachable: ReadonlySet<string>,
) {
  const visible = new Set<string>();
  if (!members || !selected) return visible;
  visible.add(selected);
  for (const session of sessions) {
    if (session.activitySource !== "cli" || (session.activity !== "running" && session.activity !== "waiting")) continue;
    if (session.exited || session.needsConnection || unreachable.has(session.machineId)) continue;
    const id = sessionKey(session);
    if (members.some(member => member.key === id)) visible.add(id);
  }
  return visible;
}

type Props = { space: string; rail: boolean; strips: ReadonlySet<string>; children: ReactNode };
type Anchor = { key: string; offset: number };
const rows = "button[data-session-key],button[data-sidebar-anchor]";

function key(row: HTMLElement) {
  const group = row.closest(".rail-group-rows,.session-group-rows")?.id;
  return JSON.stringify([group, row.dataset.sessionKey, row.dataset.sidebarAnchor]);
}

// Snapshot visible rows before changes in layout or member activity move them.
// Neither a post-commit effect nor a scroll listener can recover a clamped offset.
export class SidebarRows extends Component<Props, {}, Anchor[] | null> {
  private content = createRef<HTMLDivElement>();

  getSnapshotBeforeUpdate(prev: Props) {
    if (prev.space !== this.props.space) return null;
    if (prev.rail === this.props.rail && (prev.rail || (prev.strips.size === this.props.strips.size &&
      [...prev.strips].every(id => this.props.strips.has(id))))) return null;
    const list = this.content.current?.parentElement;
    if (!list || list.scrollTop <= 0) return null;
    const bounds = list.getBoundingClientRect();
    const anchors: Anchor[] = [];
    for (const row of list.querySelectorAll<HTMLElement>(rows)) {
      const rect = row.getBoundingClientRect();
      if (!rect.height || rect.bottom <= bounds.top) continue;
      if (rect.top >= bounds.bottom) break;
      anchors.push({key:key(row), offset:rect.top - bounds.top});
    }
    return anchors;
  }

  componentDidUpdate(_prev: Props, _state: {}, anchors?: Anchor[] | null) {
    const list = this.content.current?.parentElement;
    if (!list || !anchors?.length) return;
    const next = new Map(Array.from(list.querySelectorAll<HTMLElement>(rows), row => [key(row), row]));
    for (const anchor of anchors) {
      const rect = next.get(anchor.key)?.getBoundingClientRect();
      if (!rect?.height) continue;
      const offset = Math.max(1 - rect.height, anchor.offset);
      list.scrollTop += rect.top - list.getBoundingClientRect().top - offset;
      break;
    }
  }

  render() {
    return <div ref={this.content} className={"space-session-list" + (this.props.rail ? " rail-session-list" : "")}>{this.props.children}</div>;
  }
}
