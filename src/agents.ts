export const agentNames = {
  claude: "Claude Code",
  codex: "Codex",
  antigravity: "Antigravity",
};

export type Agent = keyof typeof agentNames;
export type AgentAvailability = Partial<Record<Agent, boolean>> & { python?: boolean };
export const agents = Object.keys(agentNames) as Agent[];

export function agentAvailable(agent: Agent, availability?: AgentAvailability) {
  if (!availability) return true;
  return availability[agent] ?? agent !== "antigravity";
}
