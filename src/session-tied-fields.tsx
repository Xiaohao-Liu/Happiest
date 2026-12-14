import { Link2 } from "lucide-react";
import type { AgentAvailability } from "./agents";
import { SelectField } from "./select-field";
import { MonitorFields, type MonitorConfig } from "./tied-monitor";
import { uiText } from "./ui-language";

export function SessionTiedFields({ group, candidates, target, choose, role, setRole, monitor, setMonitor, agents }: {
  group?: { key: string; label: string };
  candidates: { key: string; label: string }[];
  target: string | null;
  choose: (key: string | null) => void;
  role: string;
  setRole: (value: string) => void;
  monitor: MonitorConfig;
  setMonitor: (value: MonitorConfig) => void;
  agents?: AgentAvailability;
}) {
  const joining = Boolean(group && group.key === target);
  return <>
    {group && <label className="settings-row session-tied-group">
      <span>{uiText("加入当前 Tied 组", "Join current Tied group")}<small title={group.label}>{group.label}</small></span>
      <input type="checkbox" role="switch" checked={joining} onChange={(event) => choose(event.target.checked ? group.key : null)} />
    </label>}
    {!joining && candidates.length > 0 && <div className="form-field">{uiText("关联已有会话", "Tie to an existing session")}
      <SelectField icon={Link2} label={uiText("关联已有会话", "Tie to an existing session")} value={target ?? ""}
        search={uiText("搜索会话", "Search sessions")} onChange={(value) => choose(value || null)}
        options={[{ value: "", label: uiText("独立会话", "Standalone session") },
          ...candidates.map(({ key, label }) => ({ value: key, label }))]} />
    </div>}
    {target !== null && <>
      <label>{uiText("角色名称", "Role name")}
        <input maxLength={80} value={role} onChange={(event) => setRole(event.target.value)}
          placeholder={uiText("可选，例如 Audit", "Optional, e.g. Audit")} />
      </label>
      {!joining && <MonitorFields value={monitor} change={setMonitor} agents={agents} seedGoal />}
    </>}
  </>;
}
