import { inboxReceipt, clearInboxReceipt } from "./council-task-target";
import { Copy, Link2, Pencil, Plus, Unlink } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { initialMonitor, MonitorFields, ProjectMemoryEditor, type MonitorConfig, type ProjectMemory } from "./tied-monitor";
import type { Agent, AgentAvailability } from "./agents";
import { parseTags } from "./preferences";
import { Dialog } from "./dialog";
import { PendingButton } from "./async-feedback";
import { SettingsNav, SwitchRow } from "./setting-controls";
import { SelectField } from "./select-field";
import { TiedGraph } from "./tied-graph";
import { OrganizeRoutes, proposalDiffers, routeProposal } from "./tied-organize";
import { mergeTiedTags, validBridgeName, type TiedGroup, type TiedRoute } from "./tied-sessions";
import { tiedBrief, type MemoryOperation, type TiedInbox, type TiedMessage } from "./tied-exchange";
import { TiedHosts, tiedHostIssues, type HostAction } from "./tied-hosts";
import { RelayFiles, BridgeRisk, emptyExternal, TiedExternalSettings } from "./tied-external";
import { CouncilFields, type CouncilOptions } from "./tied-council";
import type { CouncilSettings } from "./tied-sessions";
import type { BridgePeer } from "./tied-bridge";
import { uiText } from "./ui-language";

type Option = { key: string; title: string; agent?: Agent; sessionId?: string; tags: string[] };
export type TiedSettingsTab = "collaboration" | "external" | "hosts" | "shared" | "inbox";

// Only fields edited in this window override the current shared values.
function useTiedField<T>(current: T): [T, (value: T) => void, boolean] {
  const [local, setLocal] = useState<{ value: T }>();
  const saved = JSON.stringify(current);
  useEffect(() => {
    setLocal((previous) => previous && JSON.stringify(previous.value) === saved ? undefined : previous);
  }, [saved]);
  return [local ? local.value : current, (value) => setLocal(JSON.stringify(value) === saved ? undefined : { value }), !!local];
}

export function TiedSettings({ group, members, candidates, close, save, inbox, pending, busy, error, onResolve, initialTab, otherInboxes, openInbox, agents, onMemory, onOrganize, onHosts, peers, groupNames, memberRequests, councilOptions }: {
  councilOptions?: CouncilOptions;
  group: TiedGroup;
  members: Option[];
  candidates: Option[];
  close: () => void;
  save: (group: TiedGroup, monitor?: MonitorConfig) => Promise<void>;
  agents?: AgentAvailability;
  inbox?: TiedInbox;
  pending: TiedMessage[];
  busy: boolean;
  error: string;
  onResolve: (message: TiedMessage, action: "approve" | "reject" | "copy", editedText?: string, files?: string[]) => void;
  initialTab: TiedSettingsTab;
  otherInboxes: { id: string; label: string; title: string; count: number }[];
  openInbox: (id: string) => void;
  onMemory: (kind: MemoryOperation, payload?: { revision: number; memory?: ProjectMemory }) => Promise<boolean>;
  /** Ask Monitor to draft directed routes, or clear its draft. */
  onOrganize?: (kind: "routes" | "routes_clear") => Promise<boolean>;
  onHosts: HostAction;
  peers: BridgePeer[];
  groupNames: string[];
  /** Spawn and retire requests for the inbox, and who may make them, for the collaboration tab. */
  memberRequests?: { inbox: ReactNode; collaboration: ReactNode; count: number };
}) {
  const [receipt] = useState(() => initialTab === "inbox" ? inboxReceipt(group.id) : undefined);
  useEffect(() => { if (receipt) clearInboxReceipt(receipt); }, [receipt]);
  const [relays, selectFiles] = useState<Record<string, string[]>>({});
  const [monitor, setMonitor] = useState<MonitorConfig>();
  const monitorValue = monitor ?? inbox?.monitor ?? initialMonitor(agents, false);
  const memory = inbox?.projectMemory;
  const [tab, setTab] = useState(initialTab);
  useEffect(() => setTab(initialTab), [initialTab]);
  const externalPage = useRef<HTMLDivElement>(null);
  const focusLiaison = () => {
    const control = externalPage.current?.querySelector<HTMLButtonElement>(".tied-liaison .select-trigger");
    control?.focus({preventScroll:true});
    control?.scrollIntoView({block:"nearest"});
  };
  useEffect(() => {
    if (initialTab !== "external" || tab !== "external") return;
    const frame = requestAnimationFrame(focusLiaison);
    return () => cancelAnimationFrame(frame);
  }, [initialTab, tab]);
  const [draft, setDraft, draftEdited] = useTiedField(group.members);
  const [autoMode, setAutoMode, autoModeEdited] = useTiedField(group.autoMode !== false);
  const [external, setExternal, externalEdited] = useTiedField(group.external ?? emptyExternal);
  const [council, setCouncil, councilEdited] = useTiedField<CouncilSettings>(group.council ?? {});
  const [externalError, setExternalError] = useState("");
  const [routes, setRoutes, routesEdited] = useTiedField<TiedRoute[] | undefined>(group.routes);
  const [previewing, setPreviewing] = useState(true);
  const proposal = routeProposal(inbox?.coordination?.routesProposal, (id) => members.find((member) => member.sessionId === id)?.key);
  const roleOf = (key: string) => draft.find((member) => member.key === key)?.role ?? "";
  const [adding, setAdding] = useState(false);
  const [tags, setTags, tagsEdited] = useTiedField(group.tags.join("，"));
  const [candidate, setCandidate] = useState("");
  const [dissolving, setDissolving] = useState(false);
  const [copyStatus, setCopyStatus] = useState<{ key: string; text: string }>();
  const [messageDrafts, setMessageDrafts] = useState<Record<string, { original: string; text: string; editing: boolean }>>({});
  const memberTitle = (id: string) => members.find((member) => member.sessionId === id)?.title ?? id;
  const memberName = (id: string) => group.members.find(({ key }) =>
    members.some((member) => member.key === key && member.sessionId === id))?.role.trim() || memberTitle(id);
  const routeLabel = (message: TiedMessage) => message.bridge
    ? <strong className="tied-bridge-route"><small>{uiText("跨组", "Cross-group")}</small>{message.bridge.chain.join(" → ")}</strong>
    : <strong title={memberTitle(message.sender) + " → " + memberTitle(message.target)}>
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
    external: uiText("对外", "External"),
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

  const dirty = councilEdited || draftEdited || autoModeEdited || externalEdited || routesEdited || tagsEdited ||
    (!!monitor && JSON.stringify(monitor) !== JSON.stringify(inbox?.monitor ?? initialMonitor(agents, false)));
  const [discard, setDiscard] = useState<{ leave: () => void }>();
  const [saving, setSaving] = useState(false);
  function requestLeave(leave: () => void) {
    if (busy) return;
    if (dirty) setDiscard({ leave });
    else leave();
  }
  return <Dialog settings title={uiText("Tied 设置", "Tied settings")} busy={busy} close={() => requestLeave(close)}>
  <form className="tied-settings-form" onSubmit={(event) => {
    event.preventDefault();
    if (tab === "inbox" || tab === "hosts" || busy || saving) return;
    const name = external.name.trim();
    const changedExternal = JSON.stringify(external) !== JSON.stringify(group.external ?? emptyExternal);
    if (changedExternal && ((name && (!validBridgeName(name) || groupNames.includes(name.toLowerCase()))) ||
      (!name && external.targets.length))) {
      setExternalError(uiText("请填写唯一组名，最多 32 个字母、数字、短横线或下划线。", "Enter a unique group name using up to 32 letters, numbers, hyphens or underscores."));
      setTab("external");
      return;
    }
    const hasExternal = !!group.external || !!(name || external.description || external.liaison || external.targets.length);
    setSaving(true);
    void save({ ...group, council: councilEdited ? council : group.council, autoMode: autoMode ? undefined : false, routes, members: draft.map((member) => ({ ...member, role: member.role.trim() })), tags: parseTags(tags),
      external: hasExternal ? { ...external, name, description: external.description.trim(),
        liaison: draft.some(({ key }) => key === external.liaison) ? external.liaison : "" } : undefined }, monitor)
      .finally(() => setSaving(false));
  }}>
    <SettingsNav tied value={tab} label={uiText("Tied 设置分类", "Tied settings categories")}>
      {(Object.keys(tabs) as TiedSettingsTab[]).map((key) =>
        <button key={key} type="button" tabIndex={tab === key ? 0 : -1} aria-pressed={tab === key} onClick={() => setTab(key)}>
          {tabs[key]}{key === "inbox" && pending.length + (memberRequests?.count ?? 0) > 0 && <span className="tied-pending-count">{pending.length + (memberRequests?.count ?? 0)}</span>}
          {key === "hosts" && tiedHostIssues(inbox?.hosts) > 0 && <span className="tied-pending-count" data-tone="warning">{tiedHostIssues(inbox?.hosts)}</span>}
        </button>)}
    </SettingsNav>
    <fieldset disabled={busy}>
      <div className="settings-content tied-settings-content" hidden={tab !== "collaboration"}>
        <TiedGraph members={draft.map((member) => {
          const item = [...members, ...candidates].find(({ key }) => member.key === key);
          return { ...member, title: item?.title ?? uiText("会话暂不可用", "Session unavailable"), agent: item?.agent,
            briefing: item?.sessionId ? inbox?.briefings?.[item.sessionId] : "unloaded" as const };
        })} routes={routes} onRoutes={setRoutes} busy={busy} briefingAction={briefingAction}
          preview={previewing && proposal && !proposal.pending && proposal.routes.length && proposalDiffers(proposal, routes ?? [], roleOf) ? proposal.routes : undefined}
          organize={onOrganize && <OrganizeRoutes enabled={Boolean(inbox?.monitor?.enabled)} proposal={proposal} routes={routes ?? []} busy={busy}
            label={(key) => draft.find((member) => member.key === key)?.role.trim() || [...members, ...candidates].find((item) => item.key === key)?.title || key}
            roleOf={roleOf}
            previewing={previewing} setPreviewing={setPreviewing}
            request={() => { setPreviewing(true); void onOrganize("routes"); }} dismiss={() => void onOrganize("routes_clear")}
            apply={(next) => {
              setRoutes(next.routes.map(({ from, to }) => ({ from, to })));
              setDraft(draft.map((member) => !member.role.trim() && next.roles[member.key] ? { ...member, role: next.roles[member.key]! } : member));
              setPreviewing(false);
              void onOrganize("routes_clear");
            }} />}
          hosts={inbox?.hosts ?? []} openHosts={() => setTab("hosts")}
          bridges={peers.filter(({ id }) => external.targets.includes(id))} openBridges={() => setTab("external")}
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
            <SelectField icon={Link2} label={uiText("添加当前空间的会话", "Add a session from this space")}
              value={candidate} onChange={setCandidate} placeholder={uiText("选择会话", "Select a session")}
              search={uiText("搜索会话", "Search sessions")}
              options={available.map((item) => ({ value: item.key, label: item.title }))} />
            <button type="button" className="compact" disabled={!selected} onClick={addMember}>{uiText("添加", "Add")}</button>
          </div>} />
        <MonitorFields value={monitorValue} change={setMonitor} agents={agents}
          seedGoal={!inbox?.monitor?.enabled && !memory?.memory.project && !memory?.revision}>
          {memory && (inbox?.monitor?.enabled || memory.revision > 0 || memory.memory.project) &&
            <ProjectMemoryEditor state={memory} enabled={Boolean(inbox?.monitor?.enabled && monitorValue.enabled)}
              action={onMemory} memberTitle={memberTitle} />}
        </MonitorFields>
        <section className="tied-auto-mode">
          <SwitchRow label={uiText("Tied 自动准入", "Tied Auto Mode")} checked={autoMode} change={setAutoMode} />
          <p className="tied-settings-note">{uiText(
            "保存后生效。开启时 Mac 将任务填入空闲且无草稿的 CLI，由你按回车提交。跨组需双方开启，增减成员仍需审批。",
            "Takes effect on save. Mac fills an empty, idle CLI. Press Enter to submit. Both groups must opt in for bridges. Member changes still need approval.")}</p>
        </section>
        {memberRequests?.collaboration}
      </div>
      <div ref={externalPage} className="settings-content tied-settings-content" hidden={tab !== "external"}>
        <TiedExternalSettings council={councilOptions && <CouncilFields group={{...group,members:draft}} focusLiaison={focusLiaison} value={council}
          change={value => { setCouncil(value); setExternalError(""); }} options={councilOptions} external={external} />} draft={external} change={(value) => { setExternal(value); setExternalError(""); }}
          peers={peers} members={draft.map(({ key, role }) => ({ key, title: role || [...members, ...candidates].find((item) => item.key === key)?.title || uiText("成员", "Member") }))} />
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
        {receipt && <section className="cm-group-receipt">
          <h3>{uiText("负责人会议 · 组收件箱决议", "Council meeting · Group inbox decision")} · V{receipt.source.version}</h3>
          <article className="tied-inbox-row"><strong>{receipt.name} · {receipt.source.representative}</strong>
            <p>{receipt.action.text}</p>
            <small>{uiText("已送达组收件箱，未新建房间任务。","Delivered to the group inbox. No Room task was created.")}</small>
          </article>
        </section>}
        {otherInboxes.length > 0 && <section aria-label={uiText("其他待审批组", "Other groups awaiting approval")}>
          <h3>{uiText("其他待审批组", "Other groups awaiting approval")}</h3>
          {otherInboxes.map((item) => <button type="button" className="settings-row tied-inbox-switch" key={item.id}
            title={item.title} onClick={() => requestLeave(() => openInbox(item.id))}>
            <span>{item.label}</span><span className="tied-pending-count">{item.count}</span>
          </button>)}
        </section>}
        {memberRequests?.inbox}
        {queued.length > 0 && <section>
          <h3>{uiText("待批准的任务", "Tasks to approve")}</h3>
          {queued.map((message) => {
            const saved = messageDrafts[message.id];
            const draft = saved?.original === message.text ? saved : undefined;
            const text = draft?.text ?? message.text;
            const editing = Boolean(draft?.editing);
            const files = relays[message.id] ?? [];
            function updateDraft(text: string, editing: boolean) {
              selectFiles(current => ({ ...current, [message.id]: [] }));
              setMessageDrafts((current) => ({ ...current, [message.id]: { original: message.text, text, editing } }));
            }
            return <article className="tied-inbox-row" key={message.id}>
              {routeLabel(message)}
              {editing
                ? <textarea className="tied-message-draft" rows={3} autoFocus aria-label={uiText("批准前编辑任务", "Edit the task before approving")} maxLength={message.bridge ? 1200 : undefined}
                    value={text} onChange={(event) => updateDraft(event.target.value, true)} />
                : !message.bridge && <p className="tied-message-preview">{text}</p>}
              {message.bridge && <BridgeRisk text={text} editing={editing} />}
              {message.bridge?.relayKey && <RelayFiles text={text} selected={files} busy={busy}
                change={next => selectFiles(current => ({ ...current, [message.id]: next }))} />}
              {message.bridge?.blocked && <p className="settings-note">{message.bridge.macOffline ? uiText("Mac 离线，任务仍留在发送组。", "The Mac is offline. The task stays with its sending group.")
                : uiText("对接人的机器离线或会话已退出。", "The liaison’s machine is offline or their session has exited.")}</p>}
              <div className="tied-message-actions">
                {editing ? <>
                  <button type="button" className="compact" onClick={() => updateDraft(message.text, false)}>{uiText("取消编辑", "Cancel edit")}</button>
                  <button type="button" className="compact" onClick={() => updateDraft(text, false)}>{uiText("完成编辑", "Done editing")}</button>
                </> : <button type="button" className="compact" onClick={() => updateDraft(text, true)}><Pencil aria-hidden="true" />{uiText("编辑", "Edit")}</button>}
                <button type="button" className="compact" onClick={() => onResolve(message, "reject")}>{uiText("拒绝", "Reject")}</button>
                <button type="button" className="primary compact" disabled={!text.trim() || message.bridge?.blocked}
                  onClick={() => onResolve(message, "approve", text === message.text ? undefined : text, files)}>{uiText("批准并填入终端", "Approve and fill terminal")}</button>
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
        {!receipt && !queued.length && !staged.length && !memberRequests?.count && <p className="tied-settings-note">{inbox
          ? uiText("收件箱为空。", "The inbox is empty.")
          : uiText("等待 Tied 组所在的机器提供收件箱。", "Waiting for the Tied group’s machine.")}</p>}

      </div>
    </fieldset>
    {(error || externalError) && <p className="form-error tied-save-error" role="alert">{error || externalError}</p>}
    <footer className="dialog-actions tied-settings-footer">
      {dirty && <span className="tied-unsaved" role="status">{uiText("未保存", "Unsaved")}</span>}
      <button type="button" disabled={busy} onClick={close}>{dirty ? uiText("放弃修改", "Discard changes") : tab === "inbox" || tab === "hosts" ? uiText("关闭", "Close") : uiText("取消", "Cancel")}</button>
      {tab !== "inbox" && tab !== "hosts" && <PendingButton type="submit" className="primary" disabled={busy} pending={saving}
        label={uiText("保存", "Save")} pendingLabel={uiText("正在保存", "Saving")} />}
    </footer>
  </form>
  {discard && <Dialog title={uiText("放弃未保存的修改？", "Discard unsaved changes?")} busy={busy} close={() => setDiscard(undefined)}>
    <div className="dialog-actions tied-discard">
      <button type="button" onClick={() => setDiscard(undefined)}>{uiText("继续编辑", "Keep editing")}</button>
      <button type="button" className="danger-button" onClick={discard.leave}>{uiText("放弃修改", "Discard changes")}</button>
    </div>
  </Dialog>}
  </Dialog>;
}
