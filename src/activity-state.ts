import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useSyncExternalStore } from "react";
import { maxDeferral, networkPace } from "./network-pace";

type Activity = "foreground" | "background" | "hidden";
let nativeFocus: boolean | undefined;
let activity: Activity = readActivity();
const listeners = new Set<() => void>();

function readActivity(): Activity {
  if (document.hidden) return "hidden";
  return (nativeFocus ?? document.hasFocus()) ? "foreground" : "background";
}

function updateActivity() {
  const next = readActivity();
  if (next === activity) return;
  activity = next;
  document.documentElement.toggleAttribute("data-idle", activity !== "foreground");
  for (const listener of listeners) listener();
}

export function getActivity() { return activity; }

export function subscribeActivity(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useActivity() {
  return useSyncExternalStore(subscribeActivity, getActivity);
}

document.documentElement.toggleAttribute("data-idle", activity !== "foreground");
document.addEventListener("visibilitychange", updateActivity);
window.addEventListener("focus", updateActivity);
window.addEventListener("blur", updateActivity);
if (isTauri() && navigator.platform.startsWith("Mac") && navigator.maxTouchPoints <= 1) {
  const nativeWindow = getCurrentWindow();
  let focusEventSeen = false;
  void nativeWindow.onFocusChanged(({ payload }) => {
    if (typeof payload !== "boolean") return;
    focusEventSeen = true;
    nativeFocus = payload;
    updateActivity();
  }).catch(() => {});
  void nativeWindow.isFocused().then((focused) => {
    if (focusEventSeen || typeof focused !== "boolean") return;
    nativeFocus = focused;
    updateActivity();
  }).catch(() => {});
}

/** All UI polling shares one timer. Hidden windows have no scheduled polls. */
type Poll = { refresh: () => void; period: number; due: number; deferred?: number };
const polls = new Set<Poll>();
const backgroundMultiplier = 6;
let timer: number | undefined;

/** Background windows poll six times less often; a slow or failing network stretches every poll by its factor. */
function delay(poll: Poll) {
  return poll.period * (activity === "background" ? backgroundMultiplier : 1) * networkPace.state().factor;
}

function schedule() {
  if (timer !== undefined) window.clearTimeout(timer);
  timer = undefined;
  if (activity === "hidden" || !polls.size) return;
  const next = Math.min(...Array.from(polls, ({ due }) => due));
  timer = window.setTimeout(tick, Math.max(0, next - performance.now()));
}

function tick() {
  const now = performance.now();
  const waiting = networkPace.state().waiting > 0;
  for (const poll of polls) {
    if (poll.due > now) continue;
    // A listing or preview the user is waiting for goes first: due polls wait, for ten seconds at most.
    if (waiting && now - (poll.deferred ??= now) < maxDeferral) {
      poll.due = now + 1_000;
      continue;
    }
    poll.deferred = undefined;
    poll.due = now + delay(poll);
    poll.refresh();
  }
  schedule();
}

let lastScheduledActivity = activity;
subscribeActivity(() => {
  const resumed = activity === "foreground" || (lastScheduledActivity === "hidden" && activity !== "hidden");
  lastScheduledActivity = activity;
  const now = performance.now();
  for (const poll of polls) {
    poll.due = now + delay(poll);
    if (resumed) poll.refresh();
  }
  schedule();
});

export function pollWhileVisible(refresh: () => void, period: number, immediate = true) {
  const poll = { refresh, period, due: 0 };
  poll.due = performance.now() + delay(poll);
  polls.add(poll);
  if (immediate && activity !== "hidden") refresh();
  schedule();
  return () => { polls.delete(poll); schedule(); };
}
