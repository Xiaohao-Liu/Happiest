import { Download, LoaderCircle } from "lucide-react";
import { AgentLogo } from "./agent-logo";
import { agentAvailable, agentNames, agents, type Agent, type AgentAvailability } from "./agents";
import { uiText } from "./ui-language";

export function SessionAgentChoices({ agent, selectedAgents, installing, issues, choose, install }: {
  agent: Agent; selectedAgents?: AgentAvailability; installing?: Agent | null; issues?: string[];
  choose: (agent: Agent) => void; install: (agent: Agent) => void;
}) {
  return <>
    <div className="agent-choices" role="group" aria-label={uiText("选择 Agent", "Select agent")}>
      {agents.map((choice) => {
        const available = agentAvailable(choice, selectedAgents);
        const pending = !available && (installing === choice || installing === null);
        return <button key={choice} type="button" className={"agent-choice " + choice}
          data-install={!available} aria-pressed={available ? agent === choice : undefined}
          disabled={!available && installing !== undefined}
          aria-label={available ? undefined : (pending ? "正在安装 " : "安装 ") + agentNames[choice]}
          onClick={() => {
            choose(choice);
            if (available) return;
            install(choice);
          }}>
          {pending ? <LoaderCircle className="spinner" aria-hidden="true" /> : <AgentLogo agent={choice} />}
          <span>{agentNames[choice]}</span>
          {!available && <small>{pending ? uiText("安装中", "Installing") : <><Download aria-hidden="true" />{uiText("安装", "Install")}</>}</small>}
        </button>;
      })}
    </div>
    {installing !== undefined && <p className="form-hint" role="status">{uiText("正在为所选机器安装 CLI…", "Installing CLIs on the selected machine…")}</p>}
    {issues?.map((issue) => <p key={issue} className="form-error" role="alert">{issue}</p>)}
  </>;
}
