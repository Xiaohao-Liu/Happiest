import { memo } from "react";
import { agentNames, type Agent } from "./agents";

export const AgentLogo = memo(function AgentLogo({ agent, tooltip = true }: { agent: Agent; tooltip?: boolean }) {
  return <img className={"agent-logo agent-logo-" + agent} src={`/agents/${agent}.svg`}
    width={14} height={14} alt="" aria-hidden="true" title={tooltip ? agentNames[agent] : undefined} />;
});
