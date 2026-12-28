import type { TiedGroup } from "./tied-sessions";
import type { TiedMessage } from "./tied-exchange";
import type { OverviewMember, OverviewGroup } from "./overview-data";

export type Step = { member: string; text: string; gate: boolean };
export type Flow = { mode: "free" | "lead" | "sequence"; steps: Step[]; index: number };
export type Coordination = {
  revision: number; workflow: Flow; marks: Record<string, number>;
  proposal: { at?: number; pending?: boolean; draft?: Flow; error?: string };
  /** Monitor's draft of directed routes, by session ID; the user previews and applies it in Tied settings. */
  routesProposal?: { at?: number; pending?: boolean; error?: string; summary?: string; routes?: { from: string; to: string; why?: string }[]; roles?: Record<string, string> };
  history: { at: number; kind: string; index: number; note: string }[];
};
export const initial: Coordination = { revision: 0, workflow: { mode: "free", steps: [], index: 0 },
  marks: {}, proposal: {}, history: [] };
export type Controls = {
  reviewing: Set<string>;
  stage: (key: string, text: string) => Promise<void>;
  save: (group: TiedGroup, payload: object) => Promise<void>;
  requests: (group: TiedGroup) => TiedMessage[];
  resolve: (group: TiedGroup, message: TiedMessage, action: "approve" | "reject", editedText?: string, files?: string[]) => Promise<void>;
  error: string; busy: boolean;
};
export function fingerprint(value: string) {
  let hash = 2166136261;
  for (const c of value) hash = Math.imul(hash ^ c.codePointAt(0)!, 16777619);
  return (hash >>> 0).toString(36);
}
export function decisionKey(member: OverviewMember) {
  const s = member.session;
  return fingerprint(JSON.stringify([member.group ? s.id : s.key, s.completionToken, member.state, member.detail, s.waitingReason]));
}
export function column(g: OverviewGroup, flow: Flow) {
  if (g.issues.some(m => m.state === "blocked" || g.board?.alerts.some(a => a.member === m.session.id && a.kind === "blocker" && a.confirmed))) return 2;
  if (g.pending || g.issues.length) return 0;
  if (g.running.length) return 1;
  if (flow.steps[flow.index]?.gate) return 3;
  if (flow.steps.length ? flow.index === flow.steps.length : g.done.length && !g.todo.length) return 4;
  return 0;
}
export function snooze(time: string, now: number) {
  const date = new Date(now * 1000);
  if (time === "hour") return now + 3600;
  if (time === "tomorrow" || date.getHours() >= 19) date.setDate(date.getDate() + 1);
  date.setHours(time === "tomorrow" ? 9 : 19, 0, 0, 0);
  return Math.floor(date.getTime() / 1000);
}
