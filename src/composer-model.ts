import { sessionKey, type Session } from "./machines";
import { validBridgeName, type TiedGroup } from "./tied-sessions";
import { uiText as t } from "./ui-language";
import type { ReviewItem } from "./work-log";

type Owner = Pick<Session, "id" | "createdAt"> & { machineId: string };
export type Reference = { label: string; text: string; design?: { page: string; items: ReviewItem[] } };
export type Draft = { text: string; refs: Reference[]; target: string };
type Entry = { draft: Draft; history: Draft[]; busy?: boolean; notice?: string; error?: string; check?: boolean };
const blank = (): Draft => ({ text: "", refs: [], target: "" });
const records = new Map<string, Entry>();
const listeners = new Set<() => void>();
export const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const draftKey = (s: Owner) => "happiest.composer." + JSON.stringify([s.machineId, s.id, s.createdAt]);
export function read(key: string) {
  let value = records.get(key);
  if (!value) {
    value = { draft: blank(), history: [] };
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) ?? "null");
      if (saved?.draft && Array.isArray(saved.draft.refs) && Array.isArray(saved.history)) {
        value = { draft: saved.draft, history: saved.history, check: Boolean(saved.busy || saved.check) };
      }
    } catch { /* Window storage is optional. */ }
    records.set(key, value);
  }
  return value;
}
export function patch(key: string, change: Partial<Entry>) {
  const next = { ...read(key), ...change };
  records.set(key, next);
  try { sessionStorage.setItem(key, JSON.stringify(next)); } catch { /* Keep the in-memory draft. */ }
  listeners.forEach(fn => fn());
}
export function update(key: string, change: Partial<Draft>) {
  const current = read(key);
  if (!current.busy) patch(key, { draft: { ...current.draft, ...change }, notice: "", error: "" });
}
export function attach(key: string, refs: Reference[]) {
  const { draft, busy } = read(key);
  if (busy || draft.target) throw Error(t("请先切回当前 CLI 并等待投递完成。", "Select the current CLI and wait for delivery to finish."));
  const unique = new Map([...draft.refs, ...refs].map(ref => [ref.text, ref]));
  update(key, { refs: [...unique.values()] });
}
export function attachPaths(s: Owner, paths: string[]) {
  attach(draftKey(s), paths.filter(path => path && !/[\x00-\x1f\x7f-\x9f]/u.test(path)).map(path => ({
    label: path.split("/").pop() || path, text: JSON.stringify(path),
  })));
}
export function composeDesign(s: Owner, text: string, page: string, items: ReviewItem[]) {
  attach(draftKey(s), [{ label: "Design · " + (page || "request.md"), text, design: { page, items } }]);
  focusComposer();
}
export function focusComposer() {
  if (!document.querySelector(".retained-space-view:not([hidden]) .session-composer")) return false;
  window.dispatchEvent(new Event("happiest-focus-composer"));
  return true;
}
export function body(draft: Draft) {
  return [draft.text.trim(), ...draft.refs.map(r => r.text)].filter(Boolean).join("\n");
}
export function complete(key: string, draft: Draft, notice: string) {
  const state = read(key);
  const history = [draft, ...state.history.filter(item => item.target !== draft.target || body(item) !== body(draft))].slice(0, 12);
  patch(key, { draft: state.draft === draft ? blank() : state.draft, history, notice, busy: false, check: false });
}

export type Destination = { id: string; label: string; target: string; group?: string; liaison?: string; detail: string };
export function destinations(sender: Owner, group: TiedGroup | undefined, groups: TiedGroup[], sessions: Owner[], label: (key: string) => string) {
  const key = sessionKey(sender);
  const result: Destination[] = [];
  if (!group?.members.some(m => m.key === key)) return result;
  for (const m of group.members) {
    if (m.key === key || group.routes && !group.routes.some(r => r.from === key && r.to === m.key)) continue;
    const peer = sessions.find(s => sessionKey(s) === m.key && s.machineId === sender.machineId);
    if (peer) result.push({ id: JSON.stringify([group.id, draftKey(peer)]), label: m.role || label(m.key), target: peer.id, detail: peer.id });
  }
  if (!group.external || !validBridgeName(group.external.name)) return result;
  for (const other of groups) {
    const data = other.external;
    if (!data || !group.external.targets.includes(other.id) || !validBridgeName(data.name)) continue;
    const peer = other.members.find(m => m.key === data.liaison);
    const session = sessions.find(s => sessionKey(s) === data.liaison);
    if (!peer || !session) continue;
    result.push({ id: JSON.stringify([group.id, other.id, data.name, draftKey(session)]), label: data.name,
      target: "@" + data.name, group: other.id, liaison: session.id, detail: peer.role || label(peer.key) });
  }
  return result;
}

export function trigger(text: string, cursor: number) {
  const match = /(?:^|\s)(@[^@\s]*|\/[\p{L}\p{N}_-]*)$/u.exec(text.slice(0, cursor));
  if (!match || (match[1][0] === "/" && text.slice(0, cursor - match[1].length).trim())) return;
  return { kind: match[1][0], query: match[1].slice(1), start: cursor - match[1].length, end: cursor };
}
export function matches(name: string, query: string) {
  const input = name.toLowerCase();
  let at = -1;
  for (const char of query.toLowerCase()) {
    at = input.indexOf(char, at + 1);
    if (at === -1) return false;
  }
  return true;
}
