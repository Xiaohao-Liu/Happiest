import { uiText } from "./ui-language";

export type WaitingReason = "approval" | "answer" | "login";

export function waitingLabel(reason?: WaitingReason) {
  if (reason === "approval") return uiText("待确认 · 等待批准", "Needs input · Approval");
  if (reason === "answer") return uiText("待确认 · 等待回答", "Needs input · Answer");
  if (reason === "login") return uiText("等待登录", "Waiting for sign-in");
  return uiText("待确认", "Needs input");
}
