import { useState } from "react";
import { Check, LoaderCircle, Minus, Plus, Sparkles, Tag } from "lucide-react";
import type { Coordination } from "./coordination";
import type { TiedRoute } from "./tied-sessions";
import { uiText } from "./ui-language";
import "./tied-organize.css";

// Monitor organizes a directed group's routes: it drafts them from the members' duties and recent tasks; the user
// previews the draft on the canvas, applies it to the settings draft and saves as usual.

export type ProposedRoute = TiedRoute & { why?: string };
export type RouteProposal = { at?: number; pending: boolean; error?: string; summary?: string; routes: ProposedRoute[]; roles: Record<string, string> };

const pendingFor = 420;
const pair = ({ from, to }: TiedRoute) => from + ">" + to;

/** The Monitor draft with session IDs turned into member keys; routes to members no longer in the group are dropped. */
export function routeProposal(raw: Coordination["routesProposal"], keyOf: (sessionId: string) => string | undefined, now = Date.now() / 1000): RouteProposal | undefined {
  if (!raw?.at) return undefined;
  const seen = new Set<string>();
  const routes = (raw.routes ?? []).flatMap((route) => {
    const from = keyOf(route.from), to = keyOf(route.to);
    if (!from || !to || from === to || seen.has(from + ">" + to)) return [];
    seen.add(from + ">" + to);
    return [{ from, to, why: route.why || undefined }];
  });
  const roles = Object.fromEntries(Object.entries(raw.roles ?? {}).flatMap(([id, role]) => {
    const key = keyOf(id);
    return key && role ? [[key, role]] : [];
  }));
  return { at: raw.at, pending: Boolean(raw.pending) && now - raw.at < pendingFor, error: raw.error, summary: raw.summary, routes, roles };
}

/** What applying the draft would change: routes added, removed and kept, and roles for members that have none. */
export function proposalChanges(proposal: RouteProposal, routes: TiedRoute[], roleOf: (key: string) => string) {
  const current = new Set(routes.map(pair)), next = new Set(proposal.routes.map(pair));
  const roles = Object.entries(proposal.roles).filter(([key]) => !roleOf(key).trim());
  return { added: proposal.routes.filter((route) => !current.has(pair(route))), removed: routes.filter((route) => !next.has(pair(route))),
    kept: proposal.routes.filter((route) => current.has(pair(route))).length, roles };
}

export function proposalDiffers(proposal: RouteProposal, routes: TiedRoute[], roleOf: (key: string) => string) {
  const changes = proposalChanges(proposal, routes, roleOf);
  return changes.added.length + changes.removed.length + changes.roles.length > 0;
}

export function OrganizeRoutes({ enabled, proposal, routes, label, roleOf, busy, previewing, setPreviewing, request, dismiss, apply }: {
  enabled: boolean; proposal?: RouteProposal; routes: TiedRoute[]; label: (key: string) => string; roleOf: (key: string) => string; busy: boolean;
  previewing: boolean; setPreviewing: (value: boolean) => void; request: () => void; dismiss: () => void; apply: (proposal: RouteProposal) => void;
}) {
  const [applied, setApplied] = useState(false);
  const pending = proposal?.pending ?? false;
  const changes = proposal && !pending && proposal.routes.length ? proposalChanges(proposal, routes, roleOf) : undefined;
  const differs = changes && (changes.added.length + changes.removed.length + changes.roles.length > 0);
  return <>
    <div className="tied-organize">
      <button type="button" className="compact tied-organize-button" disabled={!enabled || pending || busy} onClick={() => { setApplied(false); request(); }}>
        {pending ? <LoaderCircle className="spinner" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
        {pending ? uiText("Monitor 正在整理…", "Monitor is organizing…") : uiText("让 Monitor 整理关系", "Ask Monitor to organize")}
      </button>
      <small>{!enabled ? uiText("启用并保存下方的 Monitor 后可用。", "Enable and save Monitor below first.")
        : pending ? uiText("根据职责和最近的派活记录拟定，约一分钟。", "Drafting from duties and recent tasks, about a minute.")
        : uiText("按成员职责和最近的派活记录建议连线，你确认后保存。", "Suggests routes from duties and recent tasks for you to review.")}</small>
    </div>
    {applied && !proposal?.routes.length && !pending && <p className="tied-settings-note tied-organize-applied" role="status"><Check aria-hidden="true" />
      {uiText("已应用 Monitor 的建议，点「保存」后生效。", "Monitor's suggestion is applied. Save to make it take effect.")}</p>}
    {proposal?.error && !pending && <p className="form-error tied-organize-error" role="alert">{uiText("Monitor 未能整理：", "Monitor could not organize: ") + proposal.error}</p>}
    {changes && !differs && <p className="tied-settings-note">{uiText("Monitor 的建议与当前连线一致。", "Monitor's suggestion matches the current routes.")}
      <button type="button" className="text-button" onClick={dismiss}>{uiText("清除", "Clear")}</button></p>}
    {proposal && changes && differs && <section className="tied-organize-card" aria-label={uiText("Monitor 的建议", "Monitor's suggestion")}>
      <header>
        <Sparkles aria-hidden="true" /><strong>{uiText("Monitor 的建议", "Monitor's suggestion")}</strong>
        <small>{new Date(proposal.at! * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</small>
        <label className="tied-organize-preview"><input type="checkbox" checked={previewing} onChange={(event) => setPreviewing(event.target.checked)} />
          {uiText("在画布上预览", "Preview on canvas")}</label>
      </header>
      {proposal.summary && <p>{proposal.summary}</p>}
      <ul>
        {changes.added.map((route) => <li key={pair(route)} data-change="added"><Plus aria-hidden="true" />
          <span><b>{label(route.from)}</b> → <b>{label(route.to)}</b>{(route as ProposedRoute).why && <small>{(route as ProposedRoute).why}</small>}</span></li>)}
        {changes.removed.map((route) => <li key={pair(route)} data-change="removed"><Minus aria-hidden="true" />
          <span><b>{label(route.from)}</b> → <b>{label(route.to)}</b><small>{uiText("断开", "Removed")}</small></span></li>)}
        {changes.roles.map(([key, role]) => <li key={key} data-change="role"><Tag aria-hidden="true" />
          <span><b>{label(key)}</b>{uiText(" 的角色：", " as ")}<b>{role}</b></span></li>)}
      </ul>
      {changes.kept > 0 && <small className="tied-organize-kept">{uiText(`保留 ${changes.kept} 条现有连线`, `Keeps ${changes.kept} existing route${changes.kept > 1 ? "s" : ""}`)}</small>}
      <footer>
        <small>{uiText("应用后点「保存」才生效。", "Applied changes take effect when you save.")}</small>
        <button type="button" className="compact" disabled={busy} onClick={dismiss}>{uiText("忽略", "Dismiss")}</button>
        <button type="button" className="compact primary" disabled={busy} onClick={() => { setApplied(true); apply(proposal); }}>{uiText("应用到画布", "Apply to canvas")}</button>
      </footer>
    </section>}
  </>;
}
