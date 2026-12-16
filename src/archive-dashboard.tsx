import { Archive, ArchiveRestore, ArrowRight, Link2, Settings2, Tag, Users } from "lucide-react";
import { AgentLogo } from "./agent-logo";
import { agentNames, type Agent } from "./agents";
import { SelectField } from "./select-field";
import { monitorModels, type MonitorProvider } from "./tied-monitor";
import type { TiedGroup } from "./tied-sessions";
import { uiText as t } from "./ui-language";

export type ArchivedSession = {
  machineId: string; id: string; title: string | null; agentSessionId?: string;
  agent: Agent; cwd: string;
};
export type ArchiveSummary = {
  status: "pending" | "ready" | "failed"; text?: string;
  collaboration?: {
    monitor: { enabled?: boolean; provider?: MonitorProvider; model?: string; goal?: string };
    project: string; mainline: string;
    duties: { id: string; responsibility: string; activity: string }[];
    hosts: { name: string; destination: string; note: string }[];
  };
};

export function ArchiveDashboard({ title, members, at, machine, group, bridgeNames, tags, summary, error, busy, destination, options, choose, restore }: {
  members: { key: string; session: ArchivedSession; title: string }[];
  title: string; at: number; machine: string; group?: TiedGroup; bridgeNames: string[];
  tags: string[]; summary?: ArchiveSummary; error: string; busy: boolean;
  destination: string; options: { value: string; label: string }[];
  choose: (destination: string) => void; restore: () => void;
}) {
  const collaboration = summary?.collaboration;
  const label = (key: string) => group?.members.find((member) => member.key === key)?.role ||
    members.find((member) => member.key === key)?.title || key;
  const configuration = collaboration?.monitor;
  return <section className="archive-dashboard" aria-label={t("归档详情", "Archive details")}>
    <div className="archive-dashboard-scroll">
      <div className="archive-dashboard-content">
        <header className="archive-dashboard-header">
          <span className="archive-dashboard-type">{group ? <Link2 aria-hidden="true" /> : <Archive aria-hidden="true" />}
            {group ? t("已归档 Tied 组", "Archived Tied group") : t("已归档会话", "Archived session")}</span>
          <h2>{title}</h2>
          <p>{machine} · <time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleString()}</time></p>
          {tags.length > 0 && <ul className="archive-tags" aria-label={t("标签", "Tags")}>
            {tags.map((tag) => <li key={tag}><Tag aria-hidden="true" />{tag}</li>)}
          </ul>}
        </header>
        <section className="archive-card">
          <h3>{t("归档摘要", "Archive summary")}</h3>
          <p className="archive-summary" role="status">{summary?.text ?? (summary?.status === "failed"
            ? t("摘要暂不可用。", "Summary unavailable.") : t("正在获取摘要…", "Fetching summary…"))}</p>
          {collaboration?.mainline && <p className="archive-mainline">{collaboration.mainline}</p>}
        </section>
        <section className="archive-card">
          <h3><Users aria-hidden="true" />{group ? t("成员", "Members") : t("会话信息", "Session information")}</h3>
          <ul className="archive-members">
            {members.map(({ key, session, title }) => {
              const duty = collaboration?.duties.find(({ id }) => id === session.id);
              const role = group?.members.find((member) => member.key === key)?.role;
              return <li key={key}>
                <AgentLogo agent={session.agent} /><div><strong>{title}</strong>{role && <span className="tied-member-role">{role}</span>}
                  <p>{agentNames[session.agent]}{session.cwd && <> · <code>{session.cwd}</code></>}</p>
                  {session.agentSessionId && <p><code>{session.agentSessionId}</code></p>}
                  {duty?.responsibility && <p>{duty.responsibility}</p>}{duty?.activity && <p>{duty.activity}</p>}
                </div>
              </li>;
            })}
          </ul>
        </section>
        {group && <section className="archive-card">
          <h3><Link2 aria-hidden="true" />{t("协作", "Collaboration")}</h3>
          {collaboration?.project && <p>{collaboration.project}</p>}
          <p>{group.routes ? t("定向协作", "Directed collaboration") : t("自由协作", "Open collaboration")}</p>
          {group.routes?.length ? <ul className="archive-routes">{group.routes.map(({ from, to }) =>
            <li key={JSON.stringify([from, to])}><span>{label(from)}</span><ArrowRight aria-label={t("发给", "to")} /><span>{label(to)}</span></li>)}</ul> : null}
        </section>}
        {group && <section className="archive-card">
          <h3><Settings2 aria-hidden="true" />{t("Tied 设置", "Tied settings")}</h3>
          <dl>
            {configuration && <><dt>Monitor</dt><dd>{configuration.enabled === undefined ? t("未保存", "Unavailable")
              : configuration.enabled ? t("归档前已启用", "Enabled before archiving") : t("已关闭", "Off")}
              {configuration.provider && " · " + (monitorModels[configuration.provider] ?? configuration.model)}</dd></>}
            {configuration?.goal && configuration.goal !== collaboration?.project && <><dt>{t("项目目标", "Project goal")}</dt><dd>{configuration.goal}</dd></>}
            <dt>{t("置顶", "Pinned")}</dt><dd>{group.pinned ? t("是", "Yes") : t("否", "No")}</dd>
            {group.external && <><dt>{t("对外", "External")}</dt><dd>{[group.external.name, group.external.description, label(group.external.liaison)].filter(Boolean).join(" · ")}
              {bridgeNames.length > 0 && <p>{t("桥接", "Bridges")} · {bridgeNames.join(" · ")}</p>}</dd></>}
            {!!collaboration?.hosts.length && <><dt>{t("远程主机", "Remote hosts")}</dt><dd><ul>
              {collaboration.hosts.map(({ name, destination, note }, index) => <li key={index}>{[name, destination, note].filter(Boolean).join(" · ")}</li>)}
            </ul></dd></>}
          </dl>
        </section>}
      </div>
    </div>
    <form className="archive-restore" onSubmit={(event) => { event.preventDefault(); restore(); }}>
      {error && <p className="detail-inline-error" role="alert">{error}</p>}
      <div className="archive-restore-controls">
        <SelectField label={t("恢复到空间", "Restore to space")} placeholder={t("选择空间", "Select a space")}
          value={destination} onChange={choose} options={options} disabled={busy} />
        <button type="submit" className="primary" disabled={busy || !destination}>
          <ArchiveRestore aria-hidden="true" />{busy ? t("正在恢复…", "Restoring…") : t("恢复", "Restore")}
        </button>
      </div>
    </form>
  </section>;
}
