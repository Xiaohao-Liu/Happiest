import { uiText } from "./ui-language";
import { AgentLogo } from "./agent-logo";
import type { Agent } from "./agents";
import { compactDirectory } from "./directory-label";
import { invoke } from "./native";
import { ArrowRight, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

export type HistoryItem = { id: string; title: string; cwd: string; updatedAt: number };
type HistoryPage = { items: HistoryItem[]; nextCursor: string | null };

function errorText(error: unknown) {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return uiText("无法读取本机会话历史。", "Could not read local session history.");
}

export function SessionHistory({ agent, disabled, onResume }: {
  agent: Agent;
  disabled: boolean;
  onResume: (item: HistoryItem) => void;
}) {
  const locale = uiText("zh-CN", "en");
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric" }), [locale]);
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void invoke<HistoryPage>("local_session_history", { agent, cursor: null })
      .then((result) => { if (active) { setItems(result.items); setCursor(result.nextCursor); } })
      .catch((error) => { if (active) setError(errorText(error)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [agent, retry]);

  async function loadMore() {
    if (loading || !cursor) return;
    setLoading(true);
    setError("");
    try {
      const page = await invoke<HistoryPage>("local_session_history", { agent, cursor });
      setCursor(page.nextCursor);
      setItems((previous) => {
        const ids = new Set(previous.map((item) => item.id));
        return [...previous, ...page.items.filter((item) => !ids.has(item.id))];
      });
    } catch (error) {
      setError(errorText(error));
    } finally {
      setLoading(false);
    }
  }

  const search = query.trim().toLocaleLowerCase();
  const matches = items.filter((item) => [item.title, item.cwd, item.id].some((value) => value.toLocaleLowerCase().includes(search)));

  return (
    <section className="session-history" aria-label={uiText("本机历史会话", "Local session history")}>
      {agent === "antigravity" && <p className="history-empty">{uiText("每个工作区显示最近一条。完整历史可在 Antigravity 终端输入 /resume。", "Shows the latest session in each workspace. Enter /resume in the Antigravity terminal for the full history.")}</p>}
      <label className="path-field history-search"><Search aria-hidden="true" />
        <input aria-label={uiText("搜索历史会话", "Search session history")} placeholder={uiText("搜索标题或目录", "Search title or directory")} value={query}
          onChange={(event) => setQuery(event.target.value)} />
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!loading && !error && !matches.length && (
        <p className="history-empty">{search ? uiText("已加载的会话中没有匹配结果。", "No matching sessions in the current list.") : uiText("这个 CLI 暂无可继续的本机对话。", "This CLI has no local sessions to resume yet.")}</p>
      )}
      {matches.length > 0 && (
        <ul className="history-list">
          {matches.map((item) => (
            <li key={item.id}>
              <button type="button" className="history-row" disabled={disabled} onClick={() => onResume(item)} title={item.title + (item.cwd ? "\n" + item.cwd : "")}>
                <AgentLogo agent={agent} />
                <span><strong>{item.title}</strong>{item.cwd && <small>{compactDirectory(item.cwd)}</small>}</span>
                {item.updatedAt > 0 && <small>{dateFormat.format(item.updatedAt * 1000)}</small>}
                <ArrowRight aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {loading && <p className="history-empty" role="status">{uiText("正在读取历史…", "Loading history…")}</p>}
      {!loading && cursor && <button type="button" className="text-button history-more" onClick={() => void loadMore()}>
        {error ? uiText("重试加载", "Retry") : uiText("加载更早的会话", "Load older sessions")}
      </button>}
      {!loading && error && !cursor && (
        <button type="button" className="text-button history-more" onClick={() => setRetry((revision) => revision + 1)}>{uiText("重试", "Retry")}</button>
      )}
    </section>
  );
}
