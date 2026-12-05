import { Copy, Link2, Pencil, Plus, Unlink } from "lucide-react";
import { useState } from "react";
import { initialMonitor, MonitorFields, ProjectMemoryEditor, type MonitorConfig, type ProjectMemory } from "./tied-monitor";
import type { Agent, AgentAvailability } from "./agents";
import { parseTags } from "./preferences";
import { SelectField } from "./select-field";
import { TiedGraph } from "./tied-graph";
import { mergeTiedTags, type TiedGroup, type TiedRoute } from "./tied-sessions";
import { tiedBrief, type MemoryOperation, type TiedInbox, type TiedMessage } from "./tied-exchange";
import { TiedHosts, tiedHostIssues, type HostAction } from "./tied-hosts";
import { uiText } from "./ui-language";

type Option = { key: string; title: string; agent?: Agent; sessionId?: string; tags: string[] };
export type TiedSettingsTab = "collaboration" | "hosts" | "shared" | "inbox";

export function TiedSettings({ group, members, candidates, close, save, inbox, pending, busy, error, onResolve, initialTab, otherInboxes, openInbox, agents, onMemory, onHosts }: {
  group: TiedGroup;
  members: Option[];
  candidates: Option[];
  close: () => void;
  save: (group: TiedGroup, monitor?: MonitorConfig) => void;
  agents?: AgentAvailability;
  inbox?: TiedInbox;
  pending: TiedMessage[];
  busy: boolean;
  error: string;
  onResolve: (message: TiedMessage, action: "approve" | "reject" | "copy", editedText?: string) => void;
  initialTab: TiedSettingsTab;
  otherInboxes: { id: string; label: string; title: string; count: number }[];
  openInbox: (id: string) => void;
  onMemory: (kind: MemoryOperation, payload?: { revision: number; memory?: ProjectMemory }) => Promise<boolean>;
  onHosts: HostAction;
}) {
  const [monitor, setMonitor] = useState<MonitorConfig>();
  const monitorValue = monitor ?? inbox?.monitor ?? initialMonitor(agents, false);
  const memory = inbox?.projectMemory;
  const [tab, setTab] = useState(initialTab);
  const [draft, setDraft] = useState(group.members);
  const [routes, setRoutes] = useState<TiedRoute[] | undefined>(group.routes);
  const [adding, setAdding] = useState(false);
  const [tags, setTags] = useState(group.tags.join("，"));
  const [candidate, setCandidate] = useState("");
  const [dissolving, setDissolving] = useState(false);
  const [copyStatus, setCopyStatus] = useState<{ key: string; text: string }>();
  const [messageDrafts, setMessageDrafts] = useState<Record<string, { original: string; text: string; editing: boolean }>>({});
  const memberTitle = (id: string) => members.find((member) => member.sessionId === id)?.title ?? id;
  const memberName = (id: string) => group.members.find(({ key }) =>
    members.some((member) => member.key === key && member.sessionId === id))?.role.trim() || memberTitle(id);
  const routeLabel = (message: TiedMessage) => <strong title={memberTitle(message.sender) + " → " + memberTitle(message.target)}>
    {memberName(message.sender)} → {memberName(message.target)}
  </strong>;

  function briefingAction(key: string) {
    const source = members.find((member) => member.key === key);
    if (!source?.sessionId || !inbox) return null;
    return <span className="tied-briefing-copy">
      {copyStatus?.key === key && <small role="status">{copyStatus.text}</small>}
      <button type="button" className="compact" onClick={() => {
        const targets = members.filter((member) => member.key !== key && member.sessionId && (!group.routes ||
          group.routes.some(({ from, to }) => from === key && to === member.key))).map((member) => member.sessionId!);
        void navigator.clipboard.writeText(tiedBrief(inbox.path, source.sessionId!, targets)).then(
          () => setCopyStatus({ key, text: uiText("已复制", "Copied") }),
          () => setCopyStatus({ key, text: uiText("无法访问剪贴板", "Clipboard unavailable") }),
        );
      }}><Copy aria-hidden="true" />{uiText("复制协作说明", "Copy briefing")}</button>
    </span>;
  }
  const available = candidates.filter((item) => !draft.some((member) => member.key === item.key));
  const selected = available.find((item) => item.key === candidate);
  const queued = pending.filter((message) => !message.receipt);
  const staged = pending.filter((message) => message.receipt && message.delivery);
  const tabs: Record<TiedSettingsTab, string> = {
    collaboration: uiText("协作", "Collaboration"),
    hosts: uiText("远程主机", "Remote hosts"),
    shared: uiText("共享", "Sharing"),
    inbox: uiText("收件箱", "Inbox"),
  };

  function addMember() {
    if (!selected) return;
    setDraft([...draft, { key: selected.key, role: "" }]);
    setTags(mergeTiedTags(parseTags(tags), selected.tags).join("，"));
    setCandidate("");
    setAdding(false);
  }

  return <form className="tied-settings-form" onSubmit={(event) => {
    event.preventDefault();
    if (tab === "inbox" || tab === "hosts" || busy) return;
    save({ ...group, routes, members: draft.map((member) => ({ ...member, role: member.role.trim() })), tags: parseTags(tags) }, monitor);
  }}>
    <nav className="settings-nav tied-settings-nav" aria-label={uiText("Tied 设置分类", "Tied settings categories")}>
      {(Object.keys(tabs) as TiedSettingsTab[]).map((key) =>
        <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>
          {tabs[key]}{key === "inbox" && pending.length > 0 && <span className="tied-pending-count">{pending.length}</span>}
          {key === "hosts" && tiedHostIssues(inbox?.hosts) > 0 && <span className="tied-pending-count" data-tone="warning">{tiedHostIssues(inbox?.hosts)}</span>}
        </button>)}
    </nav>
    <fieldset disabled={busy}>
      <div className="settings-content tied-settings-content" hidden={tab !== "collaboration"}>
        <TiedGraph members={draft.map((member) => {
          const item = [...members, ...candidates].find(({ key }) => member.key === key);
          return { ...member, title: item?.title ?? uiText("会话暂不可用", "Session unavailable"), agent: item?.agent,
            briefing: item?.sessionId ? inbox?.briefings?.[item.sessionId] : "unloaded" as const };
        })} routes={routes} onRoutes={setRoutes} busy={busy} briefingAction={briefingAction}
          hosts={inbox?.hosts ?? []} openHosts={() => setTab("hosts")}
          setRole={(key, role) => setDraft(draft.map((member) => member.key === key ? { ...member, role } : member))}
          remove={(key) => {
            setDraft(draft.filter((member) => member.key !== key));
            setRoutes(routes?.filter(({ from, to }) => from !== key && to !== key));
          }}
          memberAction={available.length > 0 && draft.length < 24 &&
            <button type="button" className="compact" aria-expanded={adding} onClick={() => setAdding(!adding)}>
              <Plus aria-hidden="true" />{uiText("添加会话", "Add session")}
            </button>}
          memberPicker={adding && available.length > 0 && <div className="settings-row tied-add">
            <SelectField icon={Link2} aria-label={uiText("添加当前空间的会话", "Add a session from this space")}
              value={candidate} onChange={(event) => setCandidate(event.target.value)}>
              <option value="">{uiText("选择会话", "Select a session")}</option>
              {available.map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}
            </SelectField>
            <button type="button" className="compact" disabled={!selected} onClick={addMember}>{uiText("添加", "Add")}</button>
          </div>} />
        <MonitorFields value={monitorValue} change={setMonitor} agents={agents}
          seedGoal={!inbox?.monitor?.enabled && !memory?.memory.project && !memory?.revision}>
          {memory && (inbox?.monitor?.enabled || memory.revision > 0 || memory.memory.project) &&
            <ProjectMemoryEditor state={memory} enabled={Boolean(inbox?.monitor?.enabled && monitorValue.enabled)}
              action={onMemory} memberTitle={memberTitle} />}
        </MonitorFields>
      </div>
      <div className="settings-content tied-settings-content" hidden={tab !== "hosts"}>
        <TiedHosts hosts={inbox?.hosts ?? []} ready={Boolean(inbox)} action={onHosts} />
      </div>
      <div className="settings-content tied-settings-content" hidden={tab !== "shared"}>
        <section aria-label={uiText("组设置", "Group settings")}>
          <h3>{uiText("组设置", "Group settings")}</h3>
          <label className="settings-row tied-setting-input"><span>{uiText("共享标签", "Shared tags")}</span>
            <input maxLength={500} value={tags} onChange={(event) => setTags(event.target.value)} /></label>
        </section>
        <section aria-label={uiText("解散 Tied 组", "Dissolve Tied group")}>
          <div className="settings-row tied-dissolve">
            <span>{dissolving ? uiText("解散后保留会话、文件和标签。", "Dissolving keeps sessions, files, and tags.") : uiText("解散 Tied 组", "Dissolve Tied group")}</span>
            {dissolving && <button type="button" className="compact" onClick={() => setDissolving(false)}>{uiText("返回", "Back")}</button>}
            <button type="button" className={dissolving ? "danger-button compact" : "text-button"} onClick={() => {
              if (dissolving) save({ ...group, members: [], tags: parseTags(tags) });
              else setDissolving(true);
            }}><Unlink aria-hidden="true" />{dissolving ? uiText("确认解散", "Dissolve group") : uiText("解散", "Dissolve")}</button>
          </div>
        </section>
      </div>
      <div className="settings-content tied-settings-content" hidden={tab !== "inbox"}>
        {otherInboxes.length > 0 && <section aria-label={uiText("其他待审批组", "Other groups awaiting approval")}>
          <h3>{uiText("其他待审批组", "Other groups awaiting approval")}</h3>
          {otherInboxes.map((item) => <button type="button" className="settings-row tied-inbox-switch" key={item.id}
            title={item.title} onClick={() => openInbox(item.id)}>
            <span>{item.label}</span><span className="tied-pending-count">{item.count}</span>
          </button>)}
        </section>}
        {queued.length > 0 && <section>
          <h3>{uiText("待批准的任务", "Tasks to approve")}</h3>
          {queued.map((message) => {
            const saved = messageDrafts[message.id];
            const draft = saved?.original === message.text ? saved : undefined;
            const text = draft?.text ?? message.text;
            const editing = Boolean(draft?.editing);
            function updateDraft(text: string, editing: boolean) {
              setMessageDrafts((current) => ({ ...current, [message.id]: { original: message.text, text, editing } }));
            }
            return <article className="tied-inbox-row" key={message.id}>
              {routeLabel(message)}
              {editing
                ? <textarea className="tied-message-draft" rows={3} autoFocus aria-label={uiText("批准前编辑任务", "Edit the task before approving")}
                    value={text} onChange={(event) => updateDraft(event.target.value, true)} />
                : <p className="tied-message-preview">{text}</p>}
              <div className="tied-message-actions">
                {editing ? <>
                  <button type="button" className="compact" onClick={() => updateDraft(message.text, false)}>{uiText("取消编辑", "Cancel edit")}</button>
                  <button type="button" className="compact" onClick={() => updateDraft(text, false)}>{uiText("完成编辑", "Done editing")}</button>
                </> : <button type="button" className="compact" onClick={() => updateDraft(text, true)}><Pencil aria-hidden="true" />{uiText("编辑", "Edit")}</button>}
                <button type="button" className="compact" onClick={() => onResolve(message, "reject")}>{uiText("拒绝", "Reject")}</button>
                <button type="button" className="primary compact" disabled={!text.trim()}
                  onClick={() => onResolve(message, "approve", text === message.text ? undefined : text)}>{uiText("批准并填入终端", "Approve and fill terminal")}</button>
              </div>
            </article>;
          })}
        </section>}
        {staged.length > 0 && <section>
          <h3>{uiText("已批准，待手动复制", "Approved, awaiting manual copy")}</h3>
          {staged.map((message) => <article className="tied-inbox-row" key={message.id}>
            {routeLabel(message)}
            <p>{message.delivery}</p>
            <div className="tied-message-actions">
              <button type="button" className="compact" onClick={() => onResolve(message, "copy")}>
                <Copy aria-hidden="true" />{uiText("复制并移除", "Copy and remove")}
              </button>
            </div>
          </article>)}
        </section>}
        {!queued.length && !staged.length && <p className="tied-settings-note">{inbox
          ? uiText("收件箱为空。", "The inbox is empty.")
          : uiText("等待 Tied 组所在的机器提供收件箱。", "Waiting for the Tied group’s machine.")}</p>}

      </div>
    </fieldset>
    {error && <p className="form-error tied-save-error" role="alert">{error}</p>}
    <footer className="dialog-actions tied-settings-footer">
      <button type="button" disabled={busy} onClick={close}>{tab === "inbox" || tab === "hosts" ? uiText("关闭", "Close") : uiText("取消", "Cancel")}</button>
      {tab !== "inbox" && tab !== "hosts" && <button type="submit" className="primary" disabled={busy}>{busy ? uiText("正在保存", "Saving") : uiText("保存", "Save")}</button>}
    </footer>
  </form>;
}
