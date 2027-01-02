import { workspaceStorage as localStorage } from "./workspace-storage";
import { ArrowUpRight, CalendarPlus, ChevronDown, ChevronRight, Layers } from "lucide-react";
import { useState, type ReactNode } from "react";
import { AgentLogo } from "./agent-logo";
import { readPreference } from "./preferences";
import type { Controls } from "./coordination";
import { DecisionActions, type Decision } from "./decisions";
import type { OverviewGroup, OverviewMember } from "./overview-data";
import { groupActivity, latest, type ActiveItem } from "./overview-split";
import { relative, StateLabel } from "./tied-board";
import { uiText as t } from "./ui-language";

/** The overview's O1 layout (Room T-5): small "Needs me" cards, one "Active now" grid of busy Tied groups and single
 * sessions ordered by their latest activity, and everything idle folded into one shelf at the bottom. */

export function SessionCard({ member: m, now, open }: { member: OverviewMember; now: number; open: (key: string) => void }) {
  const at = latest(m);
  return <button type="button" className="ov-session-card" onClick={() => open(m.session.key)}
    title={[m.session.title, m.detail].filter(Boolean).join(" · ")}>
    <span className="ov-card-head"><span className="ov-chip" data-kind="session">{t("单会话", "Session")}</span>
      <strong>{m.role || m.session.title}</strong>{at > 0 && <time>{relative(now, at)}</time>}</span>
    <span className="ov-card-line">{m.detail || m.session.machine}</span>
    <span className="ov-card-meta"><AgentLogo agent={m.session.agent} tooltip={false} />
      <StateLabel state={m.state} since={m.since} now={now} />{m.spaceName && <small>{m.spaceName}</small>}</span>
  </button>;
}

/** "2 Tied groups · 1 session": the counts of a list of groups and sessions, leaving out an empty kind. */
export function countSummary(groups: number, sessions: number) {
  return [groups && t(`${groups} 个 Tied 组`, `${groups} Tied group${groups === 1 ? "" : "s"}`),
    sessions && t(`${sessions} 个单会话`, `${sessions} session${sessions === 1 ? "" : "s"}`)].filter(Boolean).join(" · ");
}
export const activeSummary = (items: ActiveItem[]) =>
  countSummary(items.filter(i => i.kind === "group").length, items.filter(i => i.kind === "session").length);

const idleKey = "happiest.overview.idle.open";

/** Idle groups and sessions, folded by default and remembered on this device. With nothing active the first four
 * show without opening it, so the page is never empty; an expanded group shows its full card in place. */
export function IdleShelf({ groups, sessions, now, preview, expanded, open, toggleGroup, renderGroup }: {
  groups: OverviewGroup[]; sessions: OverviewMember[]; now: number; preview: boolean; expanded?: string;
  open: (key: string) => void; toggleGroup: (id: string) => void; renderGroup: (g: OverviewGroup) => ReactNode;
}) {
  const [stored, store] = useState(() => readPreference<boolean>(idleKey, false) === true);
  const [all, showAll] = useState(false);
  if (!groups.length && !sessions.length) return null;
  // A group revealed from the index opens the shelf without changing the remembered choice.
  const shown = stored || groups.some(g => g.id === expanded);
  const rows: ({ kind: "group"; g: OverviewGroup } | { kind: "session"; m: OverviewMember })[] =
    [...groups.map(g => ({ kind: "group" as const, g })), ...sessions.map(m => ({ kind: "session" as const, m }))];
  const listed = shown || all ? rows : preview ? rows.slice(0, 4) : [];
  const summary = countSummary(groups.length, sessions.length);
  const toggle = () => { const next = !shown; store(next); localStorage.setItem(idleKey, JSON.stringify(next)); if (!next) showAll(false); };
  return <section className="ov-idle" data-open={shown || undefined}>
    <button type="button" className="ov-idle-toggle" aria-expanded={shown} onClick={toggle}>
      {shown ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
      <strong>{t("空闲项目与会话", "Idle projects and sessions")}</strong><small>{summary}</small>
    </button>
    {!!listed.length && <div className="ov-idle-list">
      {listed.map(row => row.kind === "group"
        ? row.g.id === expanded ? <div key={row.g.id} className="ov-idle-expanded ov-projects">{renderGroup(row.g)}</div>
          : <button type="button" key={row.g.id} className="ov-idle-row" onClick={() => toggleGroup(row.g.id)}>
            <Layers aria-hidden="true" /><strong>{row.g.name}</strong><span>{row.g.line || t("全部成员空闲", "All members idle")}</span>
            <small>{row.g.spaceName}</small>{groupActivity(row.g) > 0 && <time>{relative(now, groupActivity(row.g))}</time>}</button>
        : <button type="button" key={row.m.session.key} className="ov-idle-row" onClick={() => open(row.m.session.key)}>
          <AgentLogo agent={row.m.session.agent} tooltip={false} /><strong>{row.m.role || row.m.session.title}</strong>
          <span>{row.m.detail || row.m.session.machine}</span><small>{row.m.spaceName}</small>
          {latest(row.m) > 0 && <time>{relative(now, latest(row.m))}</time>}</button>)}
      {!shown && !all && preview && rows.length > 4 && <button type="button" className="text-button" onClick={() => showAll(true)}>
        {t("显示全部", "Show all")} {rows.length}</button>}
    </div>}
  </section>;
}

/** What a "Needs me" card is about, for its tone: a member waiting, a room decision or the group inbox. */
const needTone = (item: Decision) => item.inline || item.label === "Room" ? "room" : item.project ? "inbox" : "wait";

/** One item that waits for the user as a small card: its kind and source, the question in at most two lines, and the
 * actions it had as a row (reply or review with snooze and archive, or the room card answered in place). Opening a
 * reply, an approval or a room card widens the card to the full row. */
export function NeedCard({ item, until, controls, now, plan }: {
  item: Decision; until: number; controls: Controls; now: number; plan?: (title: string, text: string) => void;
}) {
  const [deciding, decide] = useState(false);
  const label = t("带入 Todos 草稿", "Add to Todos draft");
  return <article className="ov-need" data-tone={needTone(item)} data-open={deciding || undefined}>
    <header className="ov-need-head"><span className="ov-chip" data-kind={needTone(item)}>{item.label}</span><small>{item.name}</small>
      {plan && <button type="button" className="ov-plan icon-button" title={label} aria-label={label} onClick={() => plan(item.name, item.text)}><CalendarPlus /></button>}
    </header>
    <button type="button" className="ov-need-title" onClick={item.click} title={item.text}><strong>{item.text}</strong><ArrowUpRight aria-hidden="true" /></button>
    {item.inline ? <div className="co"><div className="co-row">
      <button type="button" aria-expanded={deciding} onClick={() => decide(!deciding)}>{deciding ? t("收起", "Close") : t("去决定", "Decide")}</button>
    </div>{deciding && item.inline}</div>
      : <DecisionActions item={item} until={until} controls={controls} now={now} />}
  </article>;
}
