import { ChevronDown, Search } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { AgentLogo } from "./agent-logo";
import type { TodosWriter } from "./todos-data";
import { uiText } from "./ui-language";

function status(writer: TodosWriter) {
  return writer.exited ? uiText("已退出", "Exited") : writer.online ? uiText("在线", "Online") : uiText("离线", "Offline");
}

export function TodosWriterPicker({ sessions, writer, stale, change }: {
  sessions: TodosWriter[]; writer?: TodosWriter; stale: boolean; change: (key: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("personal");
  const toggle = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { if (open) { input.current?.focus(); input.current?.select(); } }, [open]);
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = sessions.filter((session) => {
    const searchable = [session.title, session.machineLabel, session.spaceLabel, ...session.tags].join(" ").toLocaleLowerCase();
    return terms.every((term) => searchable.includes(term));
  });
  function close() { setOpen(false); toggle.current?.focus(); }
  function select(key: string) { change(key); close(); }
  return <div className="todos-writer-picker">
    <div className="settings-row">
      <span>{uiText("写入会话", "Writer session")}</span>
      <button ref={toggle} type="button" className="compact todos-writer-toggle" aria-expanded={open} aria-controls={id}
        title={writer?.title} onClick={() => setOpen(!open)}>
        {writer && <AgentLogo agent={writer.agent} />}
        <span>{writer?.title ?? (stale ? uiText("会话不可用", "Session unavailable") : uiText("选择会话", "Select a session"))}</span>
        <ChevronDown aria-hidden="true" />
      </button>
    </div>
    {open && <div id={id} className="todos-writer-results" onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
    }}>
      <div className="todos-writer-search">
        <Search aria-hidden="true" />
        <input ref={input} type="search" value={query} aria-label={uiText("搜索会话", "Search sessions")}
          onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => {
            if (event.key === "Enter" && matches.length === 1) { event.preventDefault(); select(matches[0].key); }
          }} />
        {terms.length > 0 && <button type="button" className="text-button" onClick={() => { setQuery(""); input.current?.focus(); }}>
          {uiText("全部", "Show all")}
        </button>}
      </div>
      <div className="todos-writer-options">
        {matches.map((session) => <button key={session.key} type="button" aria-current={session.key === writer?.key || undefined}
          className="nav-row todos-writer-option" onClick={() => select(session.key)}>
          <AgentLogo agent={session.agent} />
          <span><strong>{session.title}</strong><small>{[session.spaceLabel, session.machineLabel].filter(Boolean).join(" · ")}</small></span>
          <small>{status(session)}</small>
        </button>)}
        {!matches.length && <p className="settings-note">{uiText("没有匹配的会话。", "No matching sessions.")}</p>}
        {(writer || stale) && <button type="button" className="text-button" onClick={() => select("")}>{uiText("取消指定", "Clear writer")}</button>}
      </div>
    </div>}
  </div>;
}
