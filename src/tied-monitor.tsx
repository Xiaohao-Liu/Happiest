import { LoaderCircle } from "lucide-react";
import { useState } from "react";
import type { AgentAvailability } from "./agents";
import { SelectField } from "./select-field";
import { uiText } from "./ui-language";

export type MonitorProvider = "claude" | "codex";
export type MonitorConfig = { enabled: boolean; provider: MonitorProvider; goal: string; model?: string };
export type ProjectMemory = { project: string; members: { id: string; role: string; responsibility: string; activity: string }[] };
type DutiesProgress = { stage: "queued" | "reading" | "digesting" | "drafting" | "saving"; current?: number; total?: number };
export type ProjectMemoryState = { memory: ProjectMemory; revision: number; pending: boolean; canUndo: boolean; error: string; progress?: DutiesProgress | null };
type MemberState = "running" | "approval" | "background" | "waiting" | "decision" | "idle" | "offline";
type Member = {
  id: string; role: string; state: MemberState; doing?: string; turnStartedAt: number; backgroundSince?: number; todaySeconds?: number;
  decisionSince?: number; question?: string;
  jobs?: { pid: number; cmd: string; minutes: number; host?: string; name?: string }[];
};
type Alert = { kind: "approval" | "blocker" | "collaboration" | "offline" | "job-finished" | "extract-failed";
  member: string; text: string; ref: string; confirmed?: boolean; targetRole?: string };
type Card = { id: string; member: string; text: string; title?: string; col: "todo" | "done"; first: number; last: number; stale: boolean };
type Mainline = { line?: string; summary?: string };
export type TiedBoard = {
  version: 1 | 2; updatedAt: number;
  lessons?: { member: string; line: number; turn: string; kind: string; text: string }[];
  monitor: MonitorConfig & { lastRunAt: number; calls: number; errors: number; lastError: string };
  mainline: Mainline; members: Member[]; alerts: Alert[]; cards: Card[];
};

export const monitorModels: Record<MonitorProvider, string> = { claude: "Claude Haiku 5.5", codex: "GPT‑6 Luna" };
const modelIds: Record<MonitorProvider, string> = { claude: "claude-haiku-5-5", codex: "gpt-6-luna" };

export function initialMonitor(agents?: AgentAvailability, enabled = true): MonitorConfig {
  return { enabled, provider: agents?.claude === false && agents.codex ? "codex" : "claude", goal: "" };
}

export function MonitorFields({ value, change, agents, seedGoal, children }: {
  value: MonitorConfig; change: (value: MonitorConfig) => void; agents?: AgentAvailability;
  seedGoal?: boolean; children?: React.ReactNode;
}) {
  return <section className="monitor-fields">
    <h3>Tied Monitor</h3>
    <label className="settings-row"><span>{uiText("启用 Monitor", "Enable Monitor")}</span>
      <input type="checkbox" role="switch" checked={value.enabled}
        onChange={(event) => change({ ...value, enabled: event.target.checked })} /></label>
    <div className="settings-row monitor-controls"><span>{uiText("模型", "Model")}</span>
      <SelectField value={value.provider} label={uiText("Monitor 模型", "Monitor model")}
        disabled={!value.enabled} onChange={(selected) => {
          const provider = selected as MonitorProvider;
          change({ ...value, provider, model: modelIds[provider] });
        }}
        options={(Object.keys(monitorModels) as MonitorProvider[]).map((provider) => ({
          value: provider, label: monitorModels[provider], disabled: agents?.[provider] === false,
          description: modelIds[provider] + (agents?.[provider] === false ? uiText(" · CLI 未安装", " · CLI missing") : ""),
        }))} />
    </div>
    {seedGoal && value.enabled && <label className="monitor-goal">{uiText("项目目标（可选）", "Project goal (optional)")}
      <textarea rows={2} maxLength={1200} value={value.goal} onChange={(event) => change({ ...value, goal: event.target.value })}
        placeholder={uiText("例如，把实验结果整理成可复现的报告", "e.g. Turn the experiment results into a reproducible report")} />
    </label>}
    <p className="settings-note">{uiText("更新 Tied 职责时，所选模型会收到组内历史片段。", "Updating Tied duties sends history excerpts to the selected model.")}</p>
    {children}
  </section>;
}

export function ProjectMemoryEditor({ state, enabled, action, memberTitle }: {
  state: ProjectMemoryState; enabled: boolean;
  action: (kind: "memory_refresh" | "memory_save" | "memory_undo", payload?: { revision: number; memory?: ProjectMemory }) => Promise<boolean>;
  memberTitle: (id: string) => string;
}) {
  const [draft, setDraft] = useState<{ revision: number; data: ProjectMemory }>();
  const displayed = draft?.data ?? state.memory;
  const progress = state.progress;
  const stages: Record<DutiesProgress["stage"], string> = {
    queued: uiText("等待 Monitor 处理", "Waiting for Monitor"),
    reading: uiText("正在读取会话", "Reading conversations"),
    digesting: uiText("正在整理历史", "Summarizing history"),
    drafting: uiText("正在整理项目主线和成员职责", "Drafting the objective and member duties"),
    saving: uiText("正在保存职责", "Saving duties"),
  };
  const progressText = (stages[progress?.stage ?? "queued"] ?? stages.queued)
    + (progress?.total ? ` · ${progress.current ?? 0}/${progress.total}` : "");
  const error = state.error === "tied_duties_no_history" || state.error === "No readable Tied conversation history yet."
    ? uiText("暂时没有可读取的组内对话。可以先手动填写职责，或在会话有内容后再更新。", "There is no readable group history yet. Edit the duties or retry after a conversation has more content.")
    : state.error === "tied_duties_insufficient_evidence" || state.error.startsWith("The available history")
      ? uiText("暂时没有足够信息补充职责。可以先填写项目目标或成员分工。", "There is not enough information to add duties yet. You can enter the objective or member responsibilities.")
      : state.error;

  function editMember(id: string, field: "responsibility" | "activity", text: string) {
    setDraft((current) => current && { ...current, data: { ...current.data, members: current.data.members.map((member) =>
      member.id === id ? { ...member, [field]: text } : member) } });
  }

  return <div className="monitor-memory">
    <div className="monitor-memory-heading"><strong>{uiText("Tied 职责", "Tied duties")}</strong>
      <div className="monitor-memory-actions">{draft ? <>
        <button type="button" className="compact" onClick={() => setDraft(undefined)}>{uiText("取消", "Cancel")}</button>
        <button type="button" className="compact primary" onClick={async () => {
          if (await action("memory_save", { revision: draft.revision, memory: draft.data })) setDraft(undefined);
        }}>{uiText("保存职责", "Save duties")}</button>
      </> : <>
        {state.canUndo && <button type="button" className="compact" onClick={() => void action("memory_undo", { revision: state.revision })}>
          {uiText("撤销", "Undo")}
        </button>}
        <button type="button" className="compact" onClick={() => setDraft({ revision: state.revision, data: state.memory })}>{uiText("编辑", "Edit")}</button>
        <button type="button" className="compact" disabled={!enabled || state.pending} onClick={() => void action("memory_refresh")}>
          {state.pending ? uiText("正在更新…", "Updating…") : uiText("从组内历史更新", "Update from history")}
        </button>
      </>}</div>
    </div>
    {state.pending && <div className="monitor-duty-progress" role="status" title={progressText}>
      <LoaderCircle className="spinner" aria-hidden="true" /><span>{progressText}</span>
    </div>}
    {error && <p className="form-hint" role="status">{error}</p>}
    {draft ? <label>{uiText("项目主线", "Project objective")}
      <textarea rows={3} maxLength={1200} value={displayed.project}
        onChange={(event) => setDraft({ ...draft, data: { ...displayed, project: event.target.value } })} />
    </label> : displayed.project && <p className="monitor-memory-project">{displayed.project}</p>}
    {(draft || displayed.members.some((member) => member.responsibility || member.activity)) && <details open={draft ? true : undefined}>
      <summary>{uiText("成员职责和活动", "Member responsibilities and activity")}</summary>
      {displayed.members.map((member) => <div className="monitor-memory-member" key={member.id}>
        <strong title={memberTitle(member.id)}>{member.role || memberTitle(member.id)}</strong>
        {draft ? <>
          <label>{uiText("职责", "Responsibility")}<textarea rows={2} maxLength={240} value={member.responsibility}
            onChange={(event) => editMember(member.id, "responsibility", event.target.value)} /></label>
          <label>{uiText("活动总结", "Activity summary")}<textarea rows={2} maxLength={400} value={member.activity}
            onChange={(event) => editMember(member.id, "activity", event.target.value)} /></label>
        </> : <>
          {member.responsibility && <p>{member.responsibility}</p>}
          {member.activity && <p>{member.activity}</p>}
        </>}
      </div>)}
    </details>}
  </div>;
}

