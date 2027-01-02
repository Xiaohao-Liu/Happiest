import { Channel, isTauri } from "@tauri-apps/api/core";
import { invoke } from "./native";
import { workspaceState } from "./workspace-client";
import { useEffect, useRef, useState } from "react";
import { agentNames, agents } from "./agents";
import { spaceQuota } from "./agent-usage";
import { sessionKey, type Session } from "./machines";
import { deriveMenu, publisher, type Destination } from "./menu-bar-model";
import { roomDecisionCards } from "./room-decisions";
import { SwitchRow } from "./setting-controls";
import type { TiedInbox, TiedMemberRequest, TiedMessage } from "./tied-exchange";
import type { TiedGroup } from "./tied-sessions";
import type { TiedQueueItem } from "./tied-queue";
import type { TodosController } from "./todos-controller";
import { todosDayOn, todosLocalDate } from "./todos-data";
import { getUiLanguage, uiText as t } from "./ui-language";

const preference = "happiest.menuBar";
const canShow = () => isTauri() && navigator.platform.startsWith("Mac");
const prefs = () => ({ enabled: localStorage.getItem(preference) !== "off", numbers: localStorage.getItem(preference + ".numbers") !== "off" });

export function MenuBarSettings() {
  const [options, update] = useState(prefs);
  useEffect(() => {
    const read = () => update(prefs());
    window.addEventListener("storage", read);
    return () => window.removeEventListener("storage", read);
  }, []);
  if (!canShow()) return null;
  const change = (key: string, value: boolean) => {
    localStorage.setItem(preference + key, value ? "on" : "off");
    update(prefs());
    window.dispatchEvent(new Event("menu-preferences"));
  };
  return <section aria-label={t("菜单栏","Menu bar")}>
    <h3>{t("菜单栏","Menu bar")}</h3>
    <SwitchRow label={t("在菜单栏显示","Show in menu bar")} checked={options.enabled} change={value => change("",value)} />
    {options.enabled && <SwitchRow label={t("显示数字","Show count")} checked={options.numbers} change={value => change(".numbers",value)} />}
  </section>;
}

type Options<S extends Session & { machineId: string }> = {
  prepareNew: () => boolean; active: S[]; title: (s:S) => string; space: (key:string) => string;
  fleet: {id:string; state:string}[]; ties:TiedGroup[]; name:(group:TiedGroup)=>string;
  inboxes: Record<string,TiedInbox>; queue:TiedQueueItem[]; messages:(group:TiedGroup)=>TiedMessage[];
  members:(group:TiedGroup)=>TiedMemberRequest[]; member:(key:string)=>string|undefined;
  todos: TodosController; jump:(target:Destination)=>void;
};

type Activity = Map<string, {state:string; since:number}>;
function snapshot<S extends Session & {machineId:string}>(o:Options<S>, history:Activity) {
  const {enabled,numbers} = prefs(), zh = getUiLanguage() === "zh";
  if (!enabled) return deriveMenu({enabled,numbers,zh,offline:0,sessions:[],rooms:[],approvals:[],quotas:[]});
  const seen = new Set<string>();
  const sessions = o.active.map(s => {
    const key = sessionKey(s), state = s.activity ?? "unknown";
    seen.add(key);
    const last = history.get(key);
    const group = o.ties.find(g=>g.members.some(member=>member.key===key));
    const member = group && o.inboxes[group.id]?.board?.members.find(m=>m.id===s.id);
    const started = state === "background" ? member?.backgroundSince : state === "running" ? member?.turnStartedAt : undefined;
    if (started && started > 0 && started * 1000 <= Date.now()) history.set(key, {state, since: started * 1000});
    else if (!last || last.state !== state) history.set(key, {state, since: Date.now()});
    return {key, title:o.title(s), space:o.space(key), agent:s.agent, state, since:history.get(key)!.since};
  });
  for (const key of history.keys()) if (!seen.has(key)) history.delete(key);
  const rooms = o.ties.flatMap(group => {
    const room = o.inboxes[group.id]?.room;
    if (!room || room.state === "closed") return [];
    const {cards,held} = roomDecisionCards(room);
    return [{group:group.id,name:o.name(group),id:room.id,count:cards.length+held,alerts:room.needs.length,cards}];
  });
  const approvals = o.queue.flatMap(({group,id,staged}) => {
    if (staged) return [];
    const message = o.messages(group).find(m=>m.id===id);
    const request = message ? undefined : o.members(group).find(m=>m.id===id);
    const name = (who?:string) => {
      const member = group.members.find(m => {
        try { return JSON.parse(m.key)[1] === who; } catch { return false; }
      });
      return member?.role || (member && o.member(member.key)) || o.name(group);
    };
    return [{group:group.id,id,from:message?.bridge?.chain[0] || name(message?.sender ?? request?.sender),
      to:message?.bridge?.targetName || (request?.kind==="spawn" ? request.role || request.agent : name(request?.member ?? message?.target))}];
  });
  const quotas: [string, number][] = [];
  for (const machine of o.fleet) for (const agent of agents) {
    const q = spaceQuota(machine.id,false,agent);
    for (const read of [q.fiveHour,q.weekly]) if (read) quotas.push([agentNames[agent],100-read.usedPercent]);
  }
  const item = o.todos.position.display;
  const tomorrow = !item && o.todos.settings.enabled ? todosDayOn(o.todos.content,todosLocalDate(o.todos.now,1))?.items?.[0] : undefined;
  const plan = item ?? tomorrow;
  const todo = o.todos.settings.enabled ? plan ? [tomorrow && t("明天","Tomorrow"),plan.time,plan.title].filter(Boolean).join(" ") : t("查看计划","View plan") : undefined;
  const { link, online } = workspaceState();
  const disconnected = link?.active && !online;
  const result = deriveMenu(disconnected
    ? {enabled,numbers,zh,sessions:[],rooms:[],approvals:[],quotas:[],offline:0}
    : {enabled,numbers,zh,sessions,rooms,approvals,quotas,todo,
      offline:o.fleet.filter(m=>["unreachable","offline","tailscaleOffline"].includes(m.state)).length});
  if (link?.active) result.workspace = { name:link.name, online, writable:online && link.role !== "view" };
  return result;
}

// Destination elements may be mounted after the workbench changes space. Observe only for this navigation.
export function revealMenuItem(selector:string, show = false) {
  const find = () => {
    const el = Array.from(document.querySelectorAll<HTMLElement>(selector)).find(node => show || node.getClientRects().length);
    if (!el) return false;
    if (show) { if (!el.matches(":popover-open")) el.showPopover(); }
    else { el.scrollIntoView({block:"center"}); el.focus({preventScroll:true}); }
    return true;
  };
  if (find()) return;
  const observer = new MutationObserver(() => { if (find()) { observer.disconnect(); clearTimeout(end); } });
  const end = setTimeout(() => observer.disconnect(), 3000);
  observer.observe(document.body, {subtree:true,childList:true,attributes:true,attributeFilter:["hidden","open"]});
}

export function useMenuBar<S extends Session & {machineId:string}>(native:boolean, options:Options<S>) {
  const latest = useRef(options);
  latest.current = options;
  const refresh = useRef<() => void>(() => {});
  useEffect(() => {
    if (!native) return;
    const history: Activity = new Map();
    const sender = publisher(snapshot => invoke("menu_update",{snapshot}));
    let live = true, owner = false;
    const update = () => { if (live && owner) sender.update(snapshot(latest.current, history)); };
    refresh.current = update;
    const events = new Channel<Destination>();
    events.onmessage = target => {
      if (!live) return;
      if (target[0] === "publish") { owner = true; update(); }
      else if (target[0] === "new" && latest.current.prepareNew()) {
        requestAnimationFrame(() => { if (live) latest.current.jump(target); });
      } else latest.current.jump(target);
    };
    void invoke("menu_subscribe",{events}).catch(() => {});
    const changed = (event:StorageEvent) => { if (event.key?.startsWith(preference)) update(); };
    window.addEventListener("storage",changed);
    window.addEventListener("menu-preferences",update);
    window.addEventListener("menu-usage",update);
    return () => {
      live = false; sender.stop();
      window.removeEventListener("storage",changed);
      window.removeEventListener("menu-preferences",update);
      window.removeEventListener("menu-usage",update);
    };
  },[native]);
  useEffect(() => { refresh.current(); });
}
