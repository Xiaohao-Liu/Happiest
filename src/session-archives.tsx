import { Archive, Link2 } from "lucide-react";
import { ArchiveDashboard, type ArchiveSummary, type ArchivedSession } from "./archive-dashboard";
import { useEffect, useState } from "react";
import { Dialog } from "./dialog";
import { agentNames } from "./agents";
import { invoke, macTerminal } from "./native";
import { endpointId, machineName, type Profile } from "./machines";
import { SelectField } from "./select-field";
import { archiveSpace, type ArchiveStamp, type Space, type Spaces } from "./spaces";
import type { TiedGroup } from "./tied-sessions";
import type { SessionDetails } from "./preferences";
import { uiText as t } from "./ui-language";

type Entry<T> = ArchiveStamp & { keys: string[]; members: T[]; group?: string };
type ArchiveRequest<T> = { job: string; members: T[]; group?: string };
const keyOf = (session: ArchivedSession) => JSON.stringify([session.machineId, session.id]);

export function archivedKey<T>(spaces: Spaces<T>, key: string) {
  return spaces.assignments[key]?.space === archiveSpace;
}

function operation<T>(profiles: Profile[], machineId: string, action: string, payload: object) {
  return profiles.some((profile) => profile.syncMac && endpointId(profile) === machineId)
    ? macTerminal<T>("archiveWorkspace", { operation: action, payload })
    : invoke<T>("archive_workspace", { machineId, operation: action, payload });
}

export function useSessionArchives<T extends ArchivedSession>({
  spaces, profiles, details, update, detach, activate, showBoard,
}: {
  spaces: Spaces<T>; profiles: Profile[]; details: Record<string, SessionDetails>; showBoard: () => void; update: (change: (value: Spaces<T>) => Spaces<T>) => void;
  detach: (keys: string[]) => Promise<void>; activate: (space: string) => void;
}) {
  const [intent, setIntent] = useState<ArchiveRequest<T>>();
  const [selected, setSelected] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState<ArchiveSummary>();
  const [provider, setProvider] = useState("claude");
  const [destination, setDestination] = useState("");

  const entries = new Map<string, Entry<T>>();
  for (const [key, { space, session, archive }] of Object.entries(spaces.assignments)) {
    if (space !== archiveSpace || !archive) continue;
    const entry = entries.get(archive.job);
    if (entry) { entry.keys.push(key); entry.members.push(session); }
    else entries.set(archive.job, { ...archive, keys: [key], members: [session],
      group: spaces.ties.find(({ members }) => members.some((member) => member.key === key))?.id });
  }

  function request(session: T, group?: TiedGroup) {
    const members = group ? group.members.flatMap(({ key }) => spaces.assignments[key]?.session ?? []) : [session];
    if (group && members.length !== group.members.length) return;
    setError("");
    setProvider("claude");
    setIntent({ job: crypto.randomUUID(), group: group?.id, members: members.map((item) => item.id === session.id ? session : item) });
  }

  function open(entry: Entry<T>) {
    showBoard();
    if (selected === entry.job) return;
    setError("");
    setDestination("");
    setSummary(undefined);
    setSelected(entry.job);
  }

  const reading = spaces.active === archiveSpace && selected ? entries.get(selected) : undefined;
  useEffect(() => {
    if (!reading) return;
    let active = true;
    let timer: number;
    async function read() {
      try {
        const result = await operation<ArchiveSummary>(profiles, reading!.members[0].machineId, "summary", { job: reading!.job });
        if (active) {
          setSummary(result);
          if (result.status === "pending") timer = window.setTimeout(() => void read(), 2500);
        }
      } catch {
        if (active) setSummary({ status: "failed" });
      }
    }
    void read();
    return () => { active = false; window.clearTimeout(timer); };
  }, [reading?.job]);

  async function confirm(entry?: Entry<T>) {
    if (busy || (!entry && !intent) || (entry && !spaces.items.some(({ id }) => id === destination && id !== archiveSpace))) return;
    setBusy(true);
    setError("");
    try {
      if (!entry) {
        const { members, job, group } = intent!;
        const result = await operation<{ at: number; members: { id: string; nativeId: string }[] }>(profiles, members[0].machineId,
          "archive", { job, group, provider, members: members.map(({ id, title, agentSessionId }) => ({ id, title, nativeId: agentSessionId })) });
        await detach(members.map(keyOf));
        update((current) => ({
          ...current,
          items: current.items.some(({ id }) => id === archiveSpace) ? current.items : [...current.items, { id: archiveSpace, name: "Archive" }],
          assignments: { ...current.assignments, ...Object.fromEntries(members.map((member) => [keyOf(member), {
            space: archiveSpace, archive: { job, at: result.at },
            session: { ...member, agentSessionId: result.members.find(({ id }) => id === member.id)?.nativeId || member.agentSessionId },
          }])) },
        }));
        setIntent(undefined);
      } else {
        await operation(profiles, entry.members[0].machineId, "restore", { job: entry.job, group: entry.group });
        update((current) => ({
          ...current, assignments: { ...current.assignments, ...Object.fromEntries(entry.keys.flatMap((key) => {
            const record = current.assignments[key];
            return record?.archive?.job === entry.job ? [[key, { space: destination, session: record.session }]] : [];
          })) },
        }));
        setSelected(undefined);
        activate(destination);
      }
    } catch (failure) {
      setError(typeof failure === "object" && failure && "message" in failure ? String(failure.message) : String(failure));
    } finally { setBusy(false); }
  }

  const spaceOptions = spaces.items.filter(({ id }) => id !== archiveSpace).map(({ id, name }: Space) => ({
    value: id, label: name === "默认空间" ? t("默认空间", "Default space") : name,
  }));
  const items = [...entries.values()].sort((a, b) => b.at - a.at);
  const groupOf = (entry: Entry<T>) => spaces.ties.find(({ id }) => id === entry.group);
  const titleOf = (session: T) => details[keyOf(session)]?.name || session.title || agentNames[session.agent] + " · " + session.id.slice(-8);
  const entryTitle = (entry: Entry<T>) => groupOf(entry)?.external?.name ||
    (titleOf(entry.members[0]) + (entry.members.length > 1 ? " +" + (entry.members.length - 1) : ""));
  const list = <div className="archive-list">
    {!items.length && <p className="settings-note">{t("暂无已归档会话。", "No archived sessions.")}</p>}
    {items.map((entry) => <button type="button" className="archive-entry" key={entry.job} disabled={busy}
      aria-current={selected === entry.job ? "true" : undefined} onClick={() => open(entry)}>
      {entry.group ? <Link2 aria-hidden="true" /> : <Archive aria-hidden="true" />}
      <span><strong>{entryTitle(entry)}</strong>
        <small>{new Date(entry.at).toLocaleString()}{entry.group && " · Tied"}</small></span>
    </button>)}
  </div>;
  const group = reading && groupOf(reading);
  const machine = reading && profiles.find((profile) => endpointId(profile) === reading.members[0].machineId);
  const board = reading ? <ArchiveDashboard key={reading.job} at={reading.at} title={entryTitle(reading)}
    machine={machine ? machineName(machine) : reading.members[0].machineId} group={group}
    bridgeNames={group?.external?.targets.map((id) => spaces.ties.find((item) => item.id === id)?.external?.name).filter((name): name is string => Boolean(name)) ?? []}
    members={(group ? group.members.flatMap(({ key }) => reading.members.filter((session) => keyOf(session) === key)) : reading.members)
      .map((session) => ({ key: keyOf(session), session, title: titleOf(session) }))}
    tags={group?.tags ?? details[reading.keys[0]]?.tags ?? []} summary={summary}
    error={error} busy={busy} destination={destination} options={spaceOptions} choose={setDestination} restore={() => void confirm(reading)} />
    : <div className="archive-dashboard archive-dashboard-empty"><Archive aria-hidden="true" />
      <p>{t("选择一条归档查看详情。", "Select an archive to see its details.")}</p></div>;
  const dialog = intent && <Dialog busy={busy} close={() => setIntent(undefined)} title={intent.group
    ? t("归档 Tied 组", "Archive Tied group") : t("归档会话", "Archive session")}>
    <form onSubmit={(event) => { event.preventDefault(); void confirm(); }}>
      <p>{t("归档会结束这些终端中运行的任务。Tied 组的 Monitor 和通信将暂停，CLI 对话历史可供恢复。",
        "Archiving ends tasks in these terminals. Tied Monitor and messaging pause. CLI conversation history stays available to resume.")}</p>
      <SelectField label={t("摘要模型", "Summary model")} value={provider} onChange={setProvider}
        options={[{ value: "claude", label: "Claude Haiku 5.5" }, { value: "codex", label: "GPT-6 Luna" }]} />
      {error && <p role="alert" className="detail-inline-error">{error}</p>}
      <footer className="dialog-actions">
        <button type="button" disabled={busy} onClick={() => setIntent(undefined)}>{t("取消", "Cancel")}</button>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? t("正在处理…", "Working…") : <><Archive />{t("归档", "Archive")}</>}
        </button>
      </footer>
    </form>
  </Dialog>;
  return { request, list, dialog, board };
}
