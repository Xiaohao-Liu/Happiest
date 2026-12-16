import { Blocks, Circle, Filter, GitBranch, Link2, Plus, Search, Server, Settings, X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AgentLogo } from "./agent-logo";
import {
  groupPlaces, groupPreview, jumpOrder, newSessionName, normalize, passesFilters, rank, recentSessions,
  type AttentionState, type JumpFilter, type JumpKind, type JumpPlace,
} from "./jump-search";
import type { Session } from "./machines";
import { uiText } from "./ui-language";
import "./session-search.css";

type Row<T> =
  | { type: "header"; key: string; label: string }
  | { type: "session"; key: string; session: T; title: string; summary?: string; context: string }
  | { type: "place"; key: string; place: JumpPlace }
  | { type: "more"; key: string; kind: JumpKind; hidden: number }
  | { type: "create"; key: string; name: string }
  | { type: "filter"; key: string; filter: JumpFilter };

const kindLabel = (kind: JumpKind | "recent") => ({
  recent: uiText("最近", "Recent"), session: uiText("会话", "Sessions"), space: uiText("空间", "Spaces"), tied: uiText("Tied 组", "Tied groups"),
  machine: uiText("机器", "Machines"), worktree: "Worktree", plugin: uiText("插件", "Plugins"), settings: uiText("设置", "Settings"),
})[kind];
const placeIcon: Record<JumpPlace["kind"], ReactNode> = {
  space: <Circle aria-hidden="true" />, tied: <Link2 aria-hidden="true" />, machine: <Server aria-hidden="true" />,
  worktree: <GitBranch aria-hidden="true" />, plugin: <Blocks aria-hidden="true" />, settings: <Settings aria-hidden="true" />,
};

/** ⌘T: one search box to jump to sessions, spaces, Tied groups, machines, worktrees, plugin pages and settings. */
export function SessionSearch<T extends Session>({ sessions, keyOf, titleOf, summaryOf, contextOf, close, select,
  places = [], openPlace, attentionOf, isCurrent, scopeOf, filterOptions = [], create }: {
  sessions: T[]; keyOf: (session: T) => string; titleOf: (session: T) => string;
  summaryOf: (session: T) => (string | undefined)[]; contextOf: (session: T) => string;
  close: () => void; select: (session: T) => void;
  places?: JumpPlace[]; openPlace?: (place: JumpPlace) => void;
  attentionOf?: (session: T) => AttentionState; isCurrent?: (session: T) => boolean;
  scopeOf?: (session: T) => { machineId?: string; spaceId?: string };
  filterOptions?: JumpFilter[]; create?: (name: string) => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [filters, setFilters] = useState<JumpFilter[]>([]);
  const [choosingFilter, setChoosingFilter] = useState(false);
  const [expanded, setExpanded] = useState<Set<JumpKind>>(new Set());
  const search = normalize(query);
  const visible = (session: T) => passesFilters(filters, { kind: "session", ...scopeOf?.(session) });

  const rows: Row<T>[] = [];
  if (choosingFilter) {
    const options = filterOptions.filter((option) => !filters.some((item) => item.kind === option.kind && item.id === option.id)
      && rank(option.label, [option.kind === "machine" ? kindLabel("machine") : kindLabel("space")], query));
    for (const kind of ["machine", "space"] as const) {
      const list = options.filter((option) => option.kind === kind);
      if (list.length) rows.push({ type: "header", key: "filter-" + kind, label: kindLabel(kind) });
      for (const filter of list) rows.push({ type: "filter", key: "filter:" + kind + ":" + filter.id, filter });
    }
  } else if (!search && attentionOf && isCurrent) {
    const recent = recentSessions(sessions.filter(visible), attentionOf, isCurrent);
    if (recent.length) rows.push({ type: "header", key: "recent", label: kindLabel("recent") });
    for (const session of recent) rows.push({ type: "session", key: keyOf(session), session, title: titleOf(session), context: contextOf(session) });
  } else {
    const matches = sessions.flatMap((session) => {
      if (!visible(session)) return [];
      const title = titleOf(session);
      const summaries = summaryOf(session).filter((text): text is string => Boolean(text?.trim()));
      const match = rank(title, summaries, query);
      return match ? [{ session, title, summary: summaries[Math.max(0, match.index)], context: contextOf(session), rank: match.rank }] : [];
    }).sort((a, b) => b.rank - a.rank);
    const grouped = groupPlaces(places, query, filters);
    const multiple = grouped.size > 0;
    for (const kind of jumpOrder) {
      const list = kind === "session" ? matches : grouped.get(kind) ?? [];
      if (!list.length) continue;
      if (multiple || filters.length) rows.push({ type: "header", key: "group-" + kind, label: kindLabel(kind) });
      const limit = search && multiple && !expanded.has(kind) ? groupPreview : list.length;
      for (const entry of list.slice(0, limit)) {
        if (kind === "session") {
          const match = entry as typeof matches[number];
          rows.push({ type: "session", key: keyOf(match.session), ...match });
        } else {
          const place = (entry as { item: JumpPlace }).item;
          rows.push({ type: "place", key: "place:" + place.kind + ":" + place.key, place });
        }
      }
      if (list.length > limit) rows.push({ type: "more", key: "more-" + kind, kind, hidden: list.length - limit });
    }
    if (search && !rows.length && create) rows.push({ type: "create", key: "create", name: newSessionName(query) });
  }
  const selectable = rows.filter((row) => row.type !== "header");
  const active = Math.min(index, selectable.length - 1);
  const activeRow = selectable[active];
  const activeId = activeRow ? id + "-" + rows.indexOf(activeRow) : undefined;
  const label = uiText("全局跳转", "Jump anywhere");

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    input.current?.focus();
    return () => element?.close();
  }, []);
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  function choose(row: Row<T>) {
    if (row.type === "session") { close(); select(row.session); }
    else if (row.type === "place") { close(); openPlace?.(row.place); }
    else if (row.type === "create") { close(); create?.(row.name); }
    else if (row.type === "more") { setExpanded(new Set(expanded).add(row.kind)); }
    else if (row.type === "filter") {
      setFilters([...filters, row.filter]);
      setChoosingFilter(false);
      setQuery("");
      setIndex(0);
    }
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Tab" && filterOptions.length) {
      event.preventDefault();
      setChoosingFilter(!choosingFilter);
      setQuery("");
      setIndex(0);
    } else if (event.key === "Escape" && choosingFilter) {
      event.preventDefault();
      event.stopPropagation();
      setChoosingFilter(false);
      setQuery("");
    } else if (event.key === "Backspace" && !query && filters.length) {
      event.preventDefault();
      setFilters(filters.slice(0, -1));
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && selectable.length) {
      event.preventDefault();
      setIndex((active + (event.key === "ArrowDown" ? 1 : -1) + selectable.length) % selectable.length);
    } else if (event.key === "Enter" && activeRow) {
      event.preventDefault();
      choose(activeRow);
    }
  }

  const placeholder = choosingFilter ? uiText("按机器或空间筛选", "Filter by machine or space")
    : uiText("搜索会话、空间、机器、设置…（Tab 筛选）", "Search sessions, spaces, machines, settings… (Tab to filter)");
  return <dialog ref={dialog} className="dialog session-search" aria-label={label}
    onCancel={(event) => { event.preventDefault(); if (choosingFilter) { setChoosingFilter(false); setQuery(""); } else close(); }}
    onClick={(event) => {
      if (event.target !== event.currentTarget) return;
      const { top, right, bottom, left } = event.currentTarget.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) close();
    }}>
    <div className="session-search-field">
      {choosingFilter ? <Filter aria-hidden="true" /> : <Search aria-hidden="true" />}
      {filters.map((filter) => <span className="session-search-chip" key={filter.kind + filter.id}>
        {filter.kind === "machine" ? <Server aria-hidden="true" /> : <Circle aria-hidden="true" />}{filter.label}
        <button type="button" aria-label={uiText("移除筛选 ", "Remove filter ") + filter.label}
          onClick={() => { setFilters(filters.filter((item) => item !== filter)); input.current?.focus(); }}><X aria-hidden="true" /></button>
      </span>)}
      <input ref={input} role="combobox" aria-label={label} aria-expanded={Boolean(selectable.length)} aria-autocomplete="list"
        aria-controls={id} aria-activedescendant={activeId} placeholder={placeholder}
        spellCheck={false} value={query} onChange={(event) => { setQuery(event.target.value); setIndex(0); }} onKeyDown={navigate} />
      <button className="icon-button" type="button" aria-label={uiText("关闭搜索", "Close search")} title="Esc" onClick={close}><X aria-hidden="true" /></button>
    </div>
    <div className="session-search-results" id={id} role="listbox" aria-label={uiText("搜索结果", "Search results")} hidden={!rows.length}>
      {rows.map((row, position) => {
        if (row.type === "header") return <p key={row.key} className="session-search-group" role="presentation">{row.label}</p>;
        const selected = row === activeRow;
        const common = { id: id + "-" + position, role: "option", "aria-selected": selected, onClick: () => choose(row),
          onMouseMove: () => { const next = selectable.indexOf(row); if (next !== active) setIndex(next); } } as const;
        if (row.type === "session") return <div key={row.key} {...common} className="session-search-result">
          <span className={"session-agent " + row.session.agent}><AgentLogo agent={row.session.agent} tooltip={false} /></span>
          <span className="session-search-match" title={row.summary ? row.title + "\n" + row.summary : row.title}>
            <strong>{row.title}</strong>{row.summary && <span>{row.summary}</span>}
          </span>
          <small title={row.context}>{row.context}</small>
        </div>;
        if (row.type === "place") return <div key={row.key} {...common} className="session-search-result" data-kind={row.place.kind}>
          <span className="session-search-icon">{placeIcon[row.place.kind]}</span>
          <span className="session-search-match" title={row.place.title}><strong>{row.place.title}</strong>{row.place.detail && <span>{row.place.detail}</span>}</span>
          <small>{kindLabel(row.place.kind)}</small>
        </div>;
        if (row.type === "more") return <div key={row.key} {...common} className="session-search-result session-search-more">
          <span className="session-search-icon" />
          <span className="session-search-match"><span>{uiText(`更多（${row.hidden}）`, `More (${row.hidden})`)}</span></span>
        </div>;
        if (row.type === "filter") return <div key={row.key} {...common} className="session-search-result">
          <span className="session-search-icon">{row.filter.kind === "machine" ? <Server aria-hidden="true" /> : <Circle aria-hidden="true" />}</span>
          <span className="session-search-match"><strong>{row.filter.label}</strong></span>
          <small>{uiText("添加筛选", "Add filter")}</small>
        </div>;
        return <div key={row.key} {...common} className="session-search-result session-search-create">
          <span className="session-search-icon"><Plus aria-hidden="true" /></span>
          <span className="session-search-match"><strong>{uiText("新建会话：", "New session: ")}{row.name}</strong></span>
          <small>Enter</small>
        </div>;
      })}
    </div>
    {!rows.length && <p className="session-search-empty" role="status">{choosingFilter ? uiText("没有可添加的筛选。", "No filters to add.")
      : search ? uiText("没有匹配的结果。", "No matches.") : uiText("暂无可搜索的会话。", "No sessions to search.")}</p>}
  </dialog>;
}
