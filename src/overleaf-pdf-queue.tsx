import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { noteState, type PdfNote } from "./overleaf-pdf-notes";
import { taskName } from "./overleaf-pdf-writing";
import { uiText as t } from "./ui-language";

const filters = ["all", "pending", "answered", "staged", "held", "resolved"] as const;
export type NoteFilter = typeof filters[number];
export function stateLabel(state: NoteFilter | "uncertain", plural = false) {
  return {
    all: t("全部", "All"), pending: t("待发", "Unsent"), answered: t("已回复", plural ? "Replies" : "Replied"),
    staged: t("已填入", "Filled"), held: t("暂缓", "Held"), resolved: t("已核对", "Checked"),
    uncertain: t("请检查终端", "Check CLI"),
  }[state];
}

export function pageLabel(item: PdfNote) {
  return t("第 " + item.page + " 页", "Page " + item.page);
}

// Search the local notes only. Opening the list must not fetch the whole inbox.
export function noteResults(notes: PdfNote[], replies: string[] | undefined, filter: NoteFilter, query: string) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const counts = { all: notes.length, pending: 0, answered: 0, staged: 0, held: 0, resolved: 0, uncertain: 0 };
  const visible = notes.filter(item => {
    const state = noteState(item, replies);
    counts[state]++;
    if (filter !== "all" && state !== filter) return false;
    if (!terms.length) return true;
    const text = ["#" + item.serial, item.message, item.quote, item.source, taskName(item), stateLabel(state),
      pageLabel(item), ...(item.evidence ?? []).map(part => part.quote)].join(" ").toLowerCase();
    return terms.every(term => text.includes(term));
  });
  return { visible, counts };
}

export function NoteNavigation({ prev, next, move }: {
  prev?: PdfNote; next?: PdfNote; move: (note: PdfNote) => void;
}) {
  const previous = t("上一条", "Previous note");
  const following = t("下一条", "Next note");
  return <div className="paper-navigation">
    <button className="paper-prev" type="button" title={previous + " (K)"} aria-keyshortcuts="K"
      aria-label={previous} disabled={!prev} onClick={() => prev && move(prev)}><ChevronUp /></button>
    <button className="paper-next" type="button" title={following + " (J)"} aria-keyshortcuts="J"
      aria-label={following} disabled={!next} onClick={() => next && move(next)}><ChevronDown /></button>
  </div>;
}

export function PaperQueue({ results, filter, setFilter, query, search, busy, current, replies, error, guide,
  highlight, hover, open, close, scroll }: {
  results: ReturnType<typeof noteResults>; filter: NoteFilter; setFilter: (value: NoteFilter) => void;
  query: string; search: (text: string) => void; busy?: boolean; current?: string; replies?: string[];
  error: string; guide: string; highlight?: string; hover: (id?: string) => void;
  open: (item: PdfNote) => void; close: () => void; scroll: RefObject<number>;
}) {
  const { visible, counts } = results;
  const rows = useRef<HTMLDivElement>(null);
  const title = t("批注总览", "All notes");
  const dismiss = t("关闭", "Close");
  useLayoutEffect(() => {
    if (rows.current) rows.current.scrollTop = scroll.current;
  }, [scroll, filter, query]);
  return <section className="pdf-design-list" aria-label={title} tabIndex={-1}>
    <header>
      <strong>{title}</strong>
      <label className="paper-search"><Search />
        <input type="search" value={query} aria-label={t("查找批注", "Find notes")} placeholder={t("批注、引文、页码", "Notes, text, page")}
          onChange={event => { scroll.current = 0; search(event.target.value); }} />
      </label>
      <button type="button" className="icon-button" aria-label={dismiss} title={dismiss} onClick={close}><X /></button>
    </header>
    {counts.all > 0 && <div className="paper-filters" role="group" aria-label={t("筛选批注", "Filter notes")}>
      {filters.map(key => <button type="button" key={key} data-filter={key} aria-pressed={key === filter}
        onClick={() => { scroll.current = 0; setFilter(key); }}>
        <strong>{counts[key]}</strong><span>{stateLabel(key, true)}</span>
      </button>)}
    </div>}
    {error && <div role="alert">{error}</div>}
    <div className="paper-rows" ref={rows} onScroll={event => { scroll.current = event.currentTarget.scrollTop; }}>
      {!visible.length && <p>{counts.all ? t("没有匹配的批注", "No matching notes") : guide}</p>}
      {visible.map(item => {
        const state = noteState(item, replies);
        return <button key={item.id} type="button" className="paper-row" data-state={state}
          data-highlighted={highlight === item.id} disabled={busy} onClick={() => open(item)}
          onMouseEnter={() => hover(item.id)} onMouseLeave={() => hover()} onFocus={() => hover(item.id)} onBlur={() => hover()}>
          <span className="paper-number">{item.serial}</span>
          <span className="paper-title">{item.message || item.quote || taskName(item)}</span>
          <small>{pageLabel(item)} · {taskName(item)}{item.revision !== current && t(" · 旧版 PDF", " · Previous PDF")}</small>
          <span className="paper-state">{stateLabel(state)}</span>
        </button>;
      })}
    </div>
  </section>;
}
