import { useEffect, useRef } from "react";
import type { OverviewSource } from "./overview-data";
import { fingerprint, fields } from "./coordination";
import { reviews, shelf } from "./work-log";
import type { Check } from "./check-history";
import { add, area, context, current, flush, folder, library, pull, settings, update, useSettings, type Input, type Settings } from "./hindsight";
import type { Context } from "./experience";

const runs = shelf<Check>("autopilot", 50, () => true);
const age = 86400000;

export function collect(s: Settings, source: OverviewSource, emit: (ctx: Context,input: Input) => void) {
  const groups = new Map(source.ties.flatMap(group => group.members.map(m => [m.key,group.id] as const)));
  for (const group of source.ties) {
    const inbox = source.inboxes[group.id];
    if (!inbox) continue;
    const ctx = context(s,group.id);
    const state = inbox.coordination;
    const sourceName = group.external?.name || group.tags[0] || group.id;
    for (const [key, label] of Object.entries(fields())) {
      const text = state?.memory[key as keyof typeof state.memory];
      if (text) emit(ctx, { scope:"group", text, topic:label, origin:"decision", source:sourceName+" · "+key,
        event:"rule-"+key+"-"+fingerprint(text) });
    }
    for (const event of state?.history || []) {
      if (event.note && ["verify","return"].includes(event.kind)) emit(ctx,{
        scope:"group", text:event.note, origin:event.kind === "verify" ? "verified" : "decision", pending:event.kind==="return",
        source:sourceName+" · "+event.kind+" #"+event.index, event:"step-"+event.at+"-"+event.kind+"-"+event.index });
    }
    if (inbox.monitor?.enabled) {
      for (const lesson of inbox.board?.lessons || []) {
        const role = inbox.board?.members.find(m => m.id === lesson.member)?.role || lesson.member;
        emit(ctx, { scope:"group", text:lesson.text, origin:"monitor", pending:true,
          source:[sourceName,role,lesson.kind,lesson.turn+" L"+lesson.line].join(" · "),
          event:"lesson-"+lesson.member+"-"+lesson.turn+"-"+lesson.line });
      }
      for (const card of inbox.board?.cards || []) {
        if (card.col !== "done" || card.stale || !/(?:因为|原因|改用|必须|禁止|解决|避免|修复了|instead|because|avoid|fixed by|workaround)/i.test(card.text)) continue;
        emit({...ctx,agent:card.member},{scope:"agent", text:card.text, origin:"agent", source:sourceName+" · "+card.member+" · "+card.id,
          pending:true, event:"card-"+card.id+"-"+card.first, expires:(card.last*1000)+90*age });
      }
    }
    const latest = runs.read(group.id)?.history[0];
    if (latest && (latest.status !== "ok" || latest.suggestion)) emit(ctx,{scope:"group",text:[latest.summary,latest.suggestion].filter(Boolean).join(" · "),origin:"check",pending:true,
      source:"Autopilot · "+latest.status+" · "+sourceName,event:"check-"+latest.at,expires:latest.at+30*age});
  }
  const batches = reviews.all().filter(b => b.items.some(i => !!i.result));
  if (!batches.length) return;
  const sessions = new Map(source.sessions().map(s => [s.key,s]));
  for (const batch of batches) {
    const session = sessions.get(batch.key);
    if (!session) continue;
    const ctx = context(s,groups.get(batch.key),session.id,folder(session.machineId || "", session.directory || ""));
    for (const [index,item] of batch.items.entries()) {
      if (!item.result || !ctx.project) continue;
      const label = batch.source+" · "+batch.page.split(/[?#]/)[0]+" #"+(index+1);
      const text = [item.result === "accept" ? "Accepted" : "Needs revision", item.note, item.result === "return" ? item.reason : ""].filter(Boolean).join(" · ");
      emit(ctx,{scope:"project", text, origin:"design", source:label, topic:batch.source+" #"+batch.id.slice(0,8)+"-"+(index+1),
        event:"design-"+batch.id+"-"+index+"-"+fingerprint(text), pending:true});
    }
  }
}

export function harvest(s: Settings, source: OverviewSource) {
  const records = current(s);
  const seen = new Map(records.flatMap(x => x.events.map(e => [x.project+"|"+x.row.owner+"|"+e,x] as const)));
  // Explicitly replacing or clearing a curated rule retires the previous copy.
  for (const item of records) {
    if (item.row.origin !== "decision" || item.row.state !== "active") continue;
    const rule = item.events.find(e => e.startsWith("rule-"));
    const state = source.inboxes[item.row.owner]?.coordination;
    if (rule && state && context(s,item.row.owner).project===item.project) {
      const field = rule.split("-")[1] as keyof typeof state.memory;
      if (rule !== "rule-"+field+"-"+fingerprint(state.memory[field] || "")) update(item,{state:"retired",superseded:true});
    }
  }
  collect(s,source,(ctx,input) => {
    const key = ctx.project+"|"+(input.scope==="agent"?ctx.agent:input.scope==="project"?ctx.project:ctx.group)+"|"+input.event;
    const prior = seen.get(key);
    if (prior) {
      // A curated field can cycle back to its earlier value after a replacement.
      if (input.event?.startsWith("rule-") && prior.row.state === "retired" && prior.row.text === input.text &&
          !prior.row.confirmed && !prior.row.expires && prior.row.origin === "decision" && prior.row.superseded)
        update(prior,{state:"active",superseded:false});
      return;
    }
    const saved = add(ctx,input,s);
    if (saved) seen.set(key,saved);
  });
}

export function useMemoryEvents(source: OverviewSource) {
  const s = useSettings();
  const latest = useRef(source);
  latest.current = source;
  useEffect(() => {
    if (!s.enabled) return;
    let alive = true, refreshing = false;
    let nextPull = 0;
    async function tick() {
      if (!alive || refreshing || !navigator.locks) return;
      refreshing = true;
      try {
        await navigator.locks.request("happiest-experience", { ifAvailable:true }, async lock => {
          if (!lock || !alive || area(settings()) !== area(s)) return;
          if (s.capture) library.batch(() => harvest(s,latest.current));
          for (const item of current(s)) {
            if (item.row.state === "active" && item.row.expires && item.row.expires <= Date.now()) update(item,{state:"retired"});
          }
          if (!s.remote) return;
          void flush();
          if (Date.now() < nextPull || document.hidden) return;
          nextPull = Date.now()+300000;
          const projects = new Set(["", ...latest.current.ties.map(g => context(s,g.id).project), ...Object.values(s.bindings)]);
          for (const project of projects) {
            if (!alive) break;
            await pull(s,project).catch(() => {}); // Offline fallback retains the last good local copy.
          }
        });
      } catch (error) { console.warn("Project memory",String(error)); }
      finally { refreshing = false; }
    }
    let debounce: ReturnType<typeof setTimeout>;
    function feedback() {
      clearTimeout(debounce);
      debounce = setTimeout(tick,450);
    }
    window.addEventListener("happiest.work.review.",feedback);
    const start = setTimeout(tick,1200);
    const poll = setInterval(tick,15000);
    return () => { alive = false; clearTimeout(start); clearInterval(poll); clearTimeout(debounce); window.removeEventListener("happiest.work.review.",feedback); };
  }, [s]);
}
