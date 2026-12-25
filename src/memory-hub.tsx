import { ArrowLeft, ArrowUpRight, Brain, Check, CheckCheck, CircleCheck, FolderOpen, History, Inbox, Pin, Search, Settings2, X } from "lucide-react";
import { useState } from "react";
import { usable } from "./experience";
import { type Settings, type Saved } from "./hindsight";
import { safeSelections, reviewMemories, type MemoryItem } from "./memory-overview";
import { MemoryPanel, MemoryRow, origins } from "./memory-panel";
import { MemoryConfig } from "./memory-settings";
import type { OverviewGroup, OverviewMember } from "./overview-data";
import { uiText as t } from "./ui-language";

type Tab = "pending" | "active" | "pinned" | "history";
const revision = (item: Saved) => JSON.stringify([item.id,item.row.at]);
const name = (m:MemoryItem) => [m.label,m.owner].filter(Boolean).join(" · ");

export function MemorySummary({items,open}:{items:MemoryItem[];open:()=>void}) {
  const [notice,report] = useState("");
  const pending = items.filter(m=>m.saved.row.state === "pending");
  const recent = items.filter(({saved:{row}})=>usable(row,Date.now()) && (row.confirmed || ["decision","manual","verified"].includes(row.origin)));
  if (!pending.length && !recent.length && !notice) return null;
  const first = pending[0];
  const all = items.map(m=>m.saved);
  return <section className="co mem-summary">
    <h3><Brain/>{pending.length ? t("待确认记忆","Memory review") : t("近期决策","Recent decisions")}
      {!!pending.length && <small>{pending.length}</small>}
      <button onClick={open}>{t("记忆总览","All memories")}<ArrowUpRight/></button></h3>
    {notice && <small role="alert">{notice}</small>}
    {first ? <MemoryRow key={first.saved.id} item={first.saved} all={all} compact
      label={<b>{name(first)}</b>} report={report}/> : recent.slice(0,3).map(m=>
      <p key={m.saved.id}><small>{name(m)} · </small>{m.saved.row.text}</p>)}
  </section>;
}

type Props = {items: MemoryItem[]; settings: Settings; projects: OverviewGroup[]; members: OverviewMember[]};
export function MemoryHub({items,settings:s,projects,members}:Props) {
  const [page,navigate] = useState<"review"|"library"|"settings">("review");
  const [initial,choose] = useState("");
  const [query,search] = useState("");
  const [project,filter] = useState("*");
  const [origin,source] = useState("");
  const [notice,report] = useState("");
  const [limit,more] = useState(25);
  const [selected,select] = useState<string[]>([]);
  const [selecting,toggle] = useState(false);
  const [tab,setTab] = useState<Tab>(()=>items.some(m=>m.saved.row.state==="pending")?"pending":"active");
  const all = items.map(m=>m.saved);
  function clear() { select([]); toggle(false); report(""); more(25); }
  function manage(key="") { clear(); choose(key); navigate("library"); }
  const projectsById = new Map(items.map(m=>[m.project,m.label]));
  const names = origins();
  const terms = query.toLowerCase().trim().split(/\s+/);
  const filtered = items.filter(m=>{
    const {row} = m.saved;
    if ((project!=="*" && m.project!==project) || (origin && origin!==row.origin)) return false;
    const hay = [name(m),m.project,row.text,row.topic,row.source,names[row.origin]].join(" ").toLowerCase();
    return terms.every(word=>hay.includes(word));
  });
  const now = Date.now();
  const live = filtered.filter(m=>usable(m.saved.row,now));
  const rows = {
    pending:filtered.filter(m=>m.saved.row.state==="pending"),
    active:live, pinned:live.filter(m=>m.saved.row.pinned),
    history:filtered.filter(m=>m.saved.row.state!=="pending" && !usable(m.saved.row,now)),
  };
  const tabs = [
    ["pending", t("待确认","Pending"), Inbox], ["active",t("生效中","Active"),CircleCheck],
    ["pinned", t("已固定","Pinned"),Pin], ["history",t("历史","History"),History],
  ] as const;
  const shown = rows[tab].slice(0,limit);
  const checked = shown.map(m=>m.saved).filter(m=>selected.includes(revision(m)));
  const eligible = safeSelections(checked,all);
  const safe = eligible.length === checked.length;
  const totals = new Map<string,number>();
  for (const item of items) if (item.saved.row.state === "pending") totals.set(item.project,(totals.get(item.project) ?? 0)+1);
  const projectCount = new Set(rows[tab].map(m=>m.project).filter(Boolean)).size;
  function decide(approve:boolean) {
    try {
      reviewMemories(checked,approve);
      clear();
      report((approve?t("已确认 ","Confirmed "):t("已否决 ","Rejected "))+checked.length+t(" 条记忆"," memories"));
    } catch (error) { select([]); report(String(error)); }
  }
  if (!s.enabled) return <div className="co memory-panel mem-setup"><MemoryConfig/></div>;
  if (page!=="review") return <div className="co co-stack mem-manage">
    <h3><button className="mem-back" onClick={()=>navigate("review")}><ArrowLeft/>{t("记忆总览","All memories")}</button>
      {page==="settings"?t("记忆设置","Memory settings"):t("管理记忆库","Manage libraries")}</h3>
    {page==="settings"?<MemoryConfig/>:<MemoryPanel initial={initial} projects={projects} members={members}/>}
  </div>;
  const dirty = all.filter(r=>r.error);
  const narrowed = !!(query || origin || project!=="*");
  return <div className="co mem-hub" data-selecting={selecting} data-current={tab}>
    <div className="mem-top">
      <Brain/><strong>Hindsight</strong>
      <small title={s.remote?s.namespace:undefined}>{s.remote?s.namespace:t("本机","On device")}</small>
      <button className="mem-manage-open" onClick={()=>manage()}><FolderOpen/>{t("管理记忆库","Libraries")}</button>
      <button className="mem-options" aria-label={t("记忆设置","Memory settings")} title={t("记忆设置","Memory settings")} onClick={()=>{clear();navigate("settings");}}><Settings2/></button>
    </div>
    <div className="mem-metrics">
      {tabs.map(([id,title,Icon])=><button key={id} data-tab={id} aria-pressed={tab===id} onClick={()=>{clear();setTab(id);}}>
        <span><Icon/>{title}</span><strong>{rows[id].length}</strong>
      </button>)}
    </div>
    <div className="mem-tools">
      <label className="memory-search"><Search/><input type="search" aria-label={t("搜索记忆","Search memory")}
        placeholder={t("搜索记忆、项目、来源","Search memories, projects, sources")} value={query} onChange={e=>{clear();search(e.target.value);}}/></label>
      <select aria-label={t("按项目筛选","Filter by project")} value={project} onChange={e=>{clear();filter(e.target.value);}}>
        <option value="*">{t("全部项目","All projects")}</option>
        {[...projectsById].map(([id,label])=><option key={id} value={id}>{label}{totals.has(id) ? " · "+totals.get(id)+t(" 待确认"," pending") : ""}</option>)}
      </select>
      <select aria-label={t("按来源筛选","Filter by source")} value={origin} onChange={e=>{clear();source(e.target.value);}}>
        <option value="">{t("全部来源","All sources")}</option>
        {Object.entries(names).filter(([key])=>items.some(m=>m.saved.row.origin===key)).map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select>
    </div>
    {!!dirty.length && <small role="alert">{t("同步失败，将自动重试","Sync failed. Will retry")} · {dirty.length}</small>}
    <div className="mem-list-head">
      <span>{projectCount ? projectCount+t(" 个项目",projectCount===1?" project":" projects") : tabs.find(([id])=>id===tab)![1]} · {rows[tab].length}{t(" 条记忆"," memories")}</span>
      {narrowed && <button onClick={()=>{clear();filter("*");search("");source("");}}>{t("清除筛选","Reset filters")}</button>}
      {tab==="pending" && (!!shown.length || selecting) && <button className="mem-batch" aria-pressed={selecting} onClick={()=>{clear();toggle(!selecting);}}>
        <CheckCheck/>{selecting?t("取消选择","Cancel"):t("批量处理","Select")}
      </button>}
    </div>
    {selecting && <div className="mem-bulk">
      <label><input type="checkbox" checked={!!shown.length && checked.length===shown.length}
        onChange={e=>select(e.target.checked?shown.map(m=>revision(m.saved)):[])}/>{t("全选当前列表","Select shown")} · {checked.length}/{shown.length}</label>
      <button disabled={!checked.length} onClick={()=>decide(false)}><X/>{t("否决","Reject")}</button>
      <button className="mem-confirm" disabled={!checked.length || !safe} onClick={()=>decide(true)}><Check/>{t("确认所选","Confirm selected")}</button>
      {!safe && <small role="alert">{checked.length-eligible.length}{t(" 条冲突或已过期，需单独确认。"," conflicting or expired. Review individually.")}
        {!!eligible.length && <button className="mem-skip" onClick={()=>select(eligible.map(revision))}>{t("只选其余 ","Select remaining ")}{eligible.length}{t(" 条","")}</button>}
      </small>}
    </div>}
    {notice && <small role="status">{notice}</small>}
    {shown.map(m=>{
      const id = revision(m.saved), title = name(m);
      const label = m.libraryKey ? <button className="mem-project" title={title} onClick={()=>manage(m.libraryKey)}>{title}<ArrowUpRight/></button> : <b>{title}</b>;
      return <MemoryRow key={m.saved.id+String(selecting)} item={m.saved} all={all} label={label} report={report}
        selection={selecting && <input type="checkbox" aria-label={t("选择 ","Select ")+m.saved.row.text} checked={selected.includes(id)}
          onChange={e=>select(e.target.checked?[...selected,id]:selected.filter(k=>k!==id))}/>}/>;
    })}
    {rows[tab].length>limit && <button onClick={()=>more(limit+25)}>{t("加载更多","Show more")}</button>}
    {!shown.length && <div className="mem-empty">
      {tab==="pending" && !narrowed?<CircleCheck/>:<Brain/>}
      <strong>{narrowed?t("没有匹配的记忆","No matching memories"):tab==="pending"?t("待确认记忆已处理完","All caught up"):
        tab==="active"?t("暂无生效的记忆","No active memories"):tab==="pinned"?t("还没有固定的记忆","No pinned memories"):t("暂无历史记录","No history")}</strong>
      {tab==="pending" && !!live.length && <button onClick={()=>{clear();setTab("active");}}>{t("查看生效中的记忆","View active memories")}</button>}
      {!items.length && <button onClick={()=>manage()}>{t("添加第一条记忆","Add your first memory")}</button>}
    </div>}
  </div>;
}
