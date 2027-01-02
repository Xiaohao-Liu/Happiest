import { hosted, workspaceState } from "./workspace-client";
import { workspaceStorage as localStorage } from "./workspace-storage";
import { useEffect, useState, type FormEvent } from "react";
import { invoke } from "./native";
import { endpointId, machineAddress, type Endpoint, type Profile, type SessionListing } from "./machines";
import { readPreference } from "./preferences";
import { keepUnchanged } from "./polling-value";
import { uiText } from "./ui-language";

export type SshChallenge = {
  id: string;
  name: string;
  instructions: string;
  prompts: { text: string; echo: boolean }[];
};

export function SshChallengeForm({ challenge, respond }: {
  challenge: SshChallenge; respond: (answers: string[] | null) => Promise<void>;
}) {
  const [answers, setAnswers] = useState<string[]>(() => challenge.prompts.map(() => ""));
  const [sending, setSending] = useState(false);
  function send(values: string[] | null) {
    setSending(true);
    setAnswers([]);
    void respond(values);
  }
  return <form onSubmit={(event: FormEvent) => { event.preventDefault(); send(answers); }}>
    <div className="security-notice">
      <strong>{uiText("SSH 交互认证", "SSH interactive authentication")}</strong>
      {challenge.name && <span>{challenge.name}</span>}
      {challenge.instructions && <span>{challenge.instructions}</span>}
    </div>
    {challenge.prompts.map(({ text, echo }, index) => <label key={index}>{text}
      <input disabled={sending} autoFocus={index === 0} type={echo ? "text" : "password"}
        autoComplete="off" spellCheck={false} maxLength={1024} value={answers[index] ?? ""}
        onChange={(event) => setAnswers((current) => current.map((value, i) => i === index ? event.target.value : value))} />
    </label>)}
    <footer className="dialog-actions">
      <button type="button" disabled={sending} onClick={() => send(null)}>{uiText("取消", "Cancel")}</button>
      <button type="submit" className="primary" disabled={sending}>{uiText("继续认证", "Continue authentication")}</button>
    </footer>
  </form>;
}

type Alias = { alias: string; host: string; port: number; username: string; proxyJump?: string };

export function SshConfigPicker({ profiles, removed, onChoose }: {
  profiles: Profile[]; removed: Record<string, number>; onChoose: (endpoint: Endpoint) => void;
}) {
  const [aliases, setAliases] = useState<Alias[]>([]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [restore, setRestore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    setError(false);
    void invoke<Alias[]>("ssh_config_aliases").then((items) => {
      if (active) setAliases(items);
    }).catch(() => { if (active) setError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open]);
  const candidates = aliases.map(({ alias, host, port, username, proxyJump }) => {
    const endpoint = { host, port: String(port), username, proxyJump, sshAlias: alias };
    const id = endpointId(endpoint);
    const added = profiles.some((machine) => endpointId(machine) === id);
    return { endpoint, alias, added, removed: !added && Boolean(removed[id]) };
  });
  const visible = candidates.filter((item) => item.removed === restore &&
    [item.alias, machineAddress(item.endpoint)].some((value) => value.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())));
  return <div className="ssh-config-picker">
    <button type="button" className="compact" aria-expanded={open} onClick={() => setOpen(!open)}>{uiText("从 SSH 配置选择", "Choose from SSH config")}</button>
    {open && <div className="ssh-config-results">
      <input aria-label={uiText("搜索 SSH 配置", "Search SSH config")} placeholder={uiText("搜索 Host 别名或地址", "Search Host aliases or addresses")}
        value={query} onChange={(event) => setQuery(event.target.value)} />
      {candidates.some((item) => item.removed) && <button type="button" className="text-button" aria-pressed={restore} onClick={() => setRestore(!restore)}>
        {restore ? uiText("返回 SSH 配置", "Back to SSH config") : uiText("恢复已删除的机器", "Restore removed machines")}
      </button>}
      {loading ? <p role="status">{uiText("正在读取 SSH 配置…", "Reading SSH config…")}</p> : error ? <p className="form-error">{uiText("无法读取 SSH 配置。", "Could not read SSH config.")}</p> :
        visible.length ? <ul>{visible.map(({ alias, endpoint, added }) => <li key={alias}>
          <button type="button" className="ssh-config-entry" disabled={added} onClick={() => { onChoose(endpoint); setOpen(false); }}>
            <strong>{alias}</strong><small title={machineAddress(endpoint)}>{machineAddress(endpoint)}{endpoint.proxyJump ? " · " + endpoint.proxyJump : ""}</small>
            {added && <span>{uiText("已添加", "Added")}</span>}
          </button>
        </li>)}</ul> : <p>{uiText("没有匹配的 SSH 机器。", "No matching SSH machines.")}</p>}
    </div>}
  </div>;
}

const cachedKey = "happiest.cachedMachineSessions";
const reconnectKey = "happiest.noAutoReconnect";
type CachedSession = Pick<SessionListing["sessions"][number], "id" | "title" | "agent" | "cwd" | "createdAt" | "agentSessionId"> & { machineId: string };

export function useMachineConnectionOptions() {
  const [cache, setCache] = useState<Record<string, CachedSession[]>>(() => readPreference(cachedKey, {}));
  const [paused, setPaused] = useState<string[]>(() => readPreference(reconnectKey, []));
  useEffect(() => {
    if (!hosted()) return;
    const refresh = (event: StorageEvent) => { if (event.key === reconnectKey) setPaused(readPreference(reconnectKey, [])); };
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);
  useEffect(() => { localStorage.setItem(cachedKey, JSON.stringify(cache)); }, [cache]);
  useEffect(() => {
    if (!hosted() || workspaceState().link?.role === "owner") localStorage.setItem(reconnectKey, JSON.stringify(paused));
  }, [paused]);
  return {
    cached: Object.values(cache).flat(),
    autoConnect: (id: string) => !paused.includes(id),
    toggleAutoConnect: (id: string) => setPaused((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]),
    record: (machineId: string, listing: SessionListing) => setCache((current) => {
      if (machineId === "local" && !hosted()) return current;
      const sessions = listing.sessions.slice(0, 128).map(({ id, title, agent, agentSessionId, cwd, createdAt }) =>
        ({ machineId, id, title, agent, agentSessionId, cwd, createdAt }));
      if (keepUnchanged(current[machineId], sessions) === current[machineId]) return current;
      return { ...current, [machineId]: sessions };
    }),
    remove: (id: string) => {
      setCache(({ [id]: _removed, ...current }) => current);
      setPaused((current) => current.filter((item) => item !== id));
    },
  };
}
