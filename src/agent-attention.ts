import { getActivity, subscribeActivity } from "./activity-state";
import { useEffect, useState } from "react";
import { CircleAlert, CircleHelp, KeyRound, ShieldCheck } from "lucide-react";
import { uiText } from "./ui-language";

export type WaitingReason = "approval" | "answer" | "login";

export function waitingLabel(reason?: WaitingReason) {
  if (reason === "approval") return uiText("待确认 · 等待批准", "Needs input · Approval");
  if (reason === "answer") return uiText("待确认 · 等待回答", "Needs input · Answer");
  if (reason === "login") return uiText("等待登录", "Waiting for sign-in");
  return uiText("待确认", "Needs input");
}

export function waitingIcon(reason?: WaitingReason) {
  if (reason === "approval") return ShieldCheck;
  if (reason === "answer") return CircleHelp;
  if (reason === "login") return KeyRound;
  return CircleAlert;
}

export function sessionIsLive(session: { exited?: boolean; needsConnection?: boolean }, reachable = true) {
  return reachable && !session.exited && !session.needsConnection;
}

export function useViewedSession(key: string | undefined) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!key) return;
    const refresh = () => setVisible(getActivity() === "foreground" && !document.querySelector("dialog:modal, .detail-terminal-overlay[open]"));
    const observer = new MutationObserver((entries) => {
      if (entries.some((entry) => entry.type === "attributes" ||
        [...entry.addedNodes, ...entry.removedNodes].some((node) =>
          node instanceof Element && (node.matches("dialog") || node.querySelector("dialog"))))) refresh();
    });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] });
    const stop = subscribeActivity(refresh);
    refresh();
    return () => { observer.disconnect(); stop(); };
  }, [key]);
  return visible ? key : undefined;
}
