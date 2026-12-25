import { alternatives, reviewMemories } from "./memory-overview";
import { Brain, Check, ChevronDown, Ellipsis, Pin, RefreshCw, Search, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { add, area, context, current, flush, folder, inProject, library, linkProject, pull, recommend, update,
  useSettings, type Saved } from "./hindsight";
import { conflicts, usable, visible, weight, type Context, type Entry, type Scope } from "./experience";
import { MemoryConfig } from "./memory-settings";
import type { OverviewGroup, OverviewMember } from "./overview-data";
import { getUiLanguage, uiText as t } from "./ui-language";

const scopes = () => ({ user:t("个人","Personal"),project:t("项目","Project"),group:t("组内","Group"),agent:"Agent" });
export const origins = () => ({manual:t("手动","Manual"),decision:t("用户决策","Decision"),verified:t("验收","Verification"),
  design:t("设计","Design"),check:"Autopilot",agent:"Agent",monitor:"Monitor",transfer:t("迁入","Imported")});
function expiration(days:number) { return days ? Date.now()+days*86400000 : undefined; }
export function MemoryRow({item,all,ctx,report,members=[],label,selection,compact=false}:{
  members?:OverviewMember[];item:Saved; all:Saved[]; ctx?:Context; report:(msg:string)=>void;
  label?:ReactNode;selection?:ReactNode;compact?:boolean;
}) {
  const {row} = item;
  const [editing,edit] = useState(false);
  const [text,set] = useState(row.text);
  const [topic,title] = useState(row.topic);
  const [removing,remove] = useState(false);
  const [days,expires] = useState(-1);
  const isLive = usable(row,Date.now());
  const pending = row.state === "pending";
  const competing = alternatives(item,all);
  const expired = !!row.expires && row.expires <= Date.now();
  function decide(approve:boolean) {
    try { reviewMemories([item],approve,competing); report(""); }
    catch (e) { report(String(e)); }
  }
  function commit(patch:Partial<Entry>, replace=false) {
    try {
      const candidate = {...row,...patch};
      const others = all.filter(it => it.project === item.project && usable(it.row,Date.now()) && conflicts(candidate,it.row));
      if (replace) for (const old of others) update(old,{state:"retired"});
      else if (others.length && (patch.text || patch.topic)) patch.state="pending";
      update(item,patch);
      edit(false); report("");
    } catch(e) { report(String(e)); }
  }
  const status = isLive ? row.confirmed || weight(row)===5 ? t("已确认","Confirmed") : t("生效中","Active")
    : row.state==="pending" ? t("待确认","Pending") : row.state==="rejected" ? t("已否决","Rejected") : t("已过期","Retired");
  const date = new Date(row.at);
  return <article className="mem-row" data-pending={pending} data-compact={compact}>
    <div className="mem-meta">
      {selection}{label}
      <small>{row.scope === "agent" && row.origin === "agent" ? t("成员经验","Agent insight") : scopes()[row.scope]+" · "+origins()[row.origin]}</small>
      {!compact && <small className="mem-status">{status}</small>}
      {row.pinned && <Pin/>}{item.dirty && <small>{item.error || t("等待同步","Sync pending")}</small>}
      <time title={date.toLocaleString()}>{date.toLocaleDateString(getUiLanguage()==="zh"?"zh-CN":"en-US",{month:"short",day:"numeric"})}</time>
    </div>
    {editing ? <>
      <input value={topic} maxLength={80} onChange={e=>title(e.target.value)} aria-label={t("主题","Topic")}/>
      <textarea rows={3} value={text} maxLength={1100} onChange={e=>set(e.target.value)}/>
      <div className="co-row"><Expiry days={days} set={expires} keep/>
        <button disabled={!text.trim()} onClick={()=>commit({text,topic,confirmed:true,expires:days<0?row.expires:expiration(days)})}>{t("保存","Save")}</button>
        <button onClick={()=>edit(false)}>{t("取消","Cancel")}</button></div>
    </> : <>
      <div className="mem-text">{row.topic && <strong>{row.topic}</strong>}<p>{row.text}</p></div>
      {!!competing.length && !isLive && <div className="mem-conflict" role="alert">
        <strong>{t("将替换同主题规则","Will replace")}</strong>{competing.map(it=><p key={it.id}>{it.row.text}</p>)}</div>}
      {pending && expired && <small role="alert">{t("有效期已过，确认后将长期生效。","Expired. Confirming removes the expiry.")}</small>}
      <div className="co-row mem-actions">
        <details className="mem-source"><summary>{t("来源","Source")}{item.used.length>0 && " · "+item.used.length}<ChevronDown/></summary>
          <small>{row.source} · {row.owner}</small>
          <small>{t("权重","Weight")} {weight(row)}/5 · {date.toLocaleString()}{row.expires ? " · "+t("到期 ","Expires ")+new Date(row.expires).toLocaleDateString() : ""}</small>
          {item.used.map((event,i)=><small key={i}>{new Date(event.at).toLocaleString()} · {event.by}</small>)}
        </details>
        {!compact && !selection && <details className="mem-more"><summary aria-label={t("更多操作","More actions")} title={t("更多操作","More actions")}><Ellipsis/></summary><div className="co-row">
        {isLive && <button onClick={()=>commit({state:"retired"})}>{t("过期","Retire")}</button>}
        {isLive && <button onClick={()=>commit({state:"rejected"})}>{t("否决","Reject")}</button>}
        {isLive && ctx && (row.scope==="agent" || row.scope==="group") && <button onClick={()=>{
          const result = add(ctx,{scope:"project",origin:"transfer",text:row.text,topic:row.topic,source:row.source,previous:row.id,pending:true});
          report(result?t("已加入项目待确认区","Added for project review"):t("无法迁入","Cannot import"));
        }}>{t("提给项目","Suggest for project")}</button>}
        {isLive && members.some(m=>m.session.id!==row.owner) && ctx?.project && <select value="" aria-label={t("迁给成员","Transfer to agent")} onChange={e=>{
          const copy=add({...ctx,agent:e.target.value},{scope:"agent",origin:"transfer",source:row.owner+" · "+row.source,previous:row.id,text:row.text,topic:row.topic,pending:true});
          report(copy?t("已加入接收成员的待确认区","Added for member review"):t("内容重复或无法迁入","Duplicate or unavailable"));
        }}>
          <option value="" disabled>{t("迁给成员","Transfer to agent")}</option>
          {members.filter(m=>m.session.id!==row.owner).map(m=><option key={m.session.key} value={m.session.id}>{m.role||m.session.title}</option>)}
        </select>}
        <button onClick={()=>removing?commit({state:"deleted"}):remove(true)}>{removing?t("确认删除","Confirm deletion"):t("删除","Delete")}</button>
        {removing && <button onClick={()=>remove(false)}>{t("取消","Cancel")}</button>}
        </div></details>}
        {!selection && <>
        {pending && <button onClick={()=>decide(false)}><X/>{t("否决","Reject")}</button>}
        <button onClick={()=>{set(row.text);title(row.topic);edit(true);expires(-1);}}>{t("编辑","Edit")}</button>
        {(!isLive || !row.confirmed && weight(row)<5) && <button className="mem-confirm" onClick={()=>pending ? decide(true) : commit({state:"active",confirmed:true,
          expires:expired?undefined:row.expires},true)}>
          <Check/>{competing.length?t("替换并确认","Replace and confirm"):t("确认","Confirm")}</button>}
        {isLive && <button aria-pressed={!!row.pinned} onClick={()=>commit({pinned:!row.pinned})}>{row.pinned?t("取消固定","Unpin"):t("固定","Pin")}</button>}
        </>}
      </div>
    </>}
  </article>;
}
function Expiry({days,set,keep}:{days:number;set:(n:number)=>void;keep?:boolean}) {
  return <select aria-label={t("过期时间","Expiration")} value={days} onChange={e=>set(+e.target.value)}>
    {keep && <option value="-1">{t("保留有效期","Keep expiry")}</option>}
    <option value="0">{t("长期","No expiry")}</option>
    {[7,30,90,365].map(n=><option key={n} value={n}>{n+t(" 天"," days")}</option>)}
  </select>;
}
function Knowledge({group,members,directory}:{group?:OverviewGroup;members:OverviewMember[];directory?:string}) {
  const s=useSettings(), list=current(s,library.useRows());
  const [agent,choose] = useState("");
  const ctx=context(s,group?.id,agent || undefined,directory);
  const binding=group?.id || directory;
  const [project,rename] = useState(ctx.project);
  const [bindFolders,bind] = useState(false);
  const [scope,select] = useState<Scope>(ctx.project?"project":"user");
  const [query,search]=useState("");
  const [tab,view]=useState("all");
  const [notice,report]=useState("");
  const [topic,title]=useState(""), [text,edit]=useState("");
  const [days,expires]=useState(0);
  const [limit,more]=useState(25);
  const [busy,wait]=useState(false);
  const rows = inProject(ctx,list).filter(x => x.row.state !== "deleted" &&
    (visible(x.row,ctx) || !agent && x.row.scope==="agent" && members.some(m=>m.session.id===x.row.owner)));
  const live=rows.filter(x=>usable(x.row,Date.now()));
  const pending=rows.filter(x=>x.row.state==="pending");
  const old=rows.filter(x=>x.row.state!=="pending" && !usable(x.row,Date.now()));
  const tabs = {all:t("全部","All"),pending:t("待确认","Pending")+" "+pending.length,decisions:t("决策","Decisions"),
    lessons:t("经验","Lessons"),history:t("历史","History")};
  const filtered=(tab==="history"?old:tab==="pending"?pending:tab==="decisions"?live.filter(x=>x.row.confirmed || weight(x.row)===5):
    tab==="lessons"?live.filter(x=>x.row.origin!=="decision" && x.row.origin!=="manual"):[...live,...pending])
    .filter(({row})=>[row.text,row.topic,row.source].join(" ").toLowerCase().includes(query.toLowerCase()))
    .sort((a,b)=>Number(!!b.row.pinned)-Number(!!a.row.pinned)||b.at-a.at);
  const delayed = inProject(ctx,list).filter(r => !!r.error);
  const suggestions=recommend(ctx,query || [group?.name,group?.line,...live.slice(0,5).map(x=>x.row.topic)].join(" "),list);
  async function sync() {
    wait(true); report("");
    try {
      await flush(true);
      await pull(s,"");
      if(ctx.project) await pull(s,ctx.project);
      report(t("已刷新","Refreshed"));
    } catch(e) { report(String(e)); } finally { wait(false); }
  }
  return <div className="co-stack memory-library">
    <div className="co-row mem-count"><strong>{live.length} {t("条有效记忆","active")}</strong>
      <small>{s.remote?s.namespace:t("本机","Local")}{binding && s.bindings[binding] ? " · "+s.bindings[binding] : ""}</small>
      {s.remote && <button disabled={busy} onClick={()=>void sync()}><RefreshCw/>{t("同步","Sync")}</button>}</div>
    {!!delayed.length && <small role="alert">{t("同步失败，保留本机副本并自动重试","Sync failed. Local changes will retry.")} · {delayed.length} · {delayed[0].error}</small>}
    <div className="mem-library-actions">
    {binding && <details><summary>{t("关联同一项目","Link project")}</summary>
      <small>{t("在不同机器或组填写相同的项目 ID，共享项目级经验。更改后保留旧库，已有记录不会自动迁移。","Use the same project ID on other machines or groups. Existing records remain in the original library.")}</small>
      <input aria-label={t("项目 ID","Project ID")} placeholder="happiest" value={project} maxLength={48} onChange={e=>rename(e.target.value)}/>
      {group && <label><input type="checkbox" checked={bindFolders} onChange={e=>bind(e.target.checked)}/> {t("同时关联成员目录，新建独立会话时也可检索","Also link member folders for new standalone sessions")}</label>}
      {bindFolders && members.map(m=><small key={m.session.key}>{m.session.machine} · {m.session.directory}</small>)}
      <button onClick={()=>{
        try {linkProject(binding,project.trim());
          if(bindFolders) for(const {session} of members) if (session.machineId && session.directory) linkProject(folder(session.machineId,session.directory),project.trim());report(t("关联已更新","Link updated"));select(project.trim()||group?"project":"user");}
        catch(e) {report(String(e));}
      }}>{t("保存关联","Save link")}</button>
    </details>}
    <details className="memory-add"><summary>＋ {t("添加记忆","Add memory")}</summary>
      <div className="co-row"><select aria-label={t("范围","Scope")} value={scope} onChange={e=>select(e.target.value as Scope)}>
        {Object.entries(scopes()).filter(([key])=>key==="user" || ctx.project && (key==="project" || key==="group" && group || key==="agent" && agent))
          .map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select><Expiry days={days} set={expires}/></div>
      <input placeholder={t("主题（同范围同主题会提示冲突）","Topic for conflict checks")} maxLength={80} value={topic} onChange={e=>title(e.target.value)}/>
      <textarea rows={3} maxLength={1100} value={text} onChange={e=>edit(e.target.value)} placeholder={t("决定、原因或可复用的经验…","Decision, reason or lesson…")}/>
      <button disabled={!text.trim()} onClick={()=>{
        try {
          const saved=add(ctx,{scope,text,topic,source:t("用户录入","User"),origin:"manual",expires:expiration(days)});
          if(!saved) throw Error(t("请检查范围或移除敏感信息","Check scope or remove sensitive content"));
          edit(""); title(""); search(""); view(saved.row.state==="pending"?"pending":"all"); report(t("已保存","Saved"));
        } catch(e) {report(String(e));}
      }}>{t("保存记忆","Save memory")}</button>
    </details>
    </div>
    <div className="co-row mem-tabs">{Object.entries(tabs).map(([key,label])=><button key={key} aria-pressed={tab===key} onClick={()=>{view(key);more(25);}}>{label}</button>)}</div>
    <div className="mem-library-filters">
    <label className="memory-search"><Search/><input type="search" value={query} placeholder={t("搜索内容、主题或来源","Search memories, topics or sources")} onChange={e=>search(e.target.value)}/></label>
    {!!members.length && <select value={agent} aria-label="Agent" onChange={e=>{choose(e.target.value);if(!e.target.value && scope==="agent")select("project");}}>
      <option value="">{t("所有成员","All members")}</option>
      {members.map(m=><option key={m.session.key} value={m.session.id}>{m.role || m.session.title} · {m.session.agent}</option>)}
    </select>}
    </div>
    {notice && <small role="status">{notice}</small>}
    {ctx.project && !!suggestions.length && <details><summary>{t("其他项目的相关经验","Related lessons from other projects")} · {suggestions.length}</summary>
      <small>{t("只在本机匹配。迁入后需确认，才会用于当前项目。","Matched on this device. Review imports before use.")}</small>
      {suggestions.map(({row,project})=><article key={row.id}><small>{project} · {row.source}</small><p>{row.text}</p>
        <button onClick={()=>{
          const result=add(ctx,{scope:"project",origin:"transfer",source:project+" · "+row.source,previous:row.id,text:row.text,topic:row.topic,pending:true});
          if (!result) { report(t("已有相同内容或包含敏感信息","Duplicate or sensitive content")); return; }
          search(""); view("pending");
        }}>{t("迁入待确认","Import for review")}</button>
      </article>)}
    </details>}
    {!filtered.length && <small>{t("没有匹配的记忆。","No matching memories.")}</small>}
    {filtered.slice(0,limit).map(item=><MemoryRow key={item.id} members={members} item={item} all={rows} ctx={ctx} report={report}/>)}
    {filtered.length>limit && <button onClick={()=>more(limit+25)}>{t("加载更多","Show more")}</button>}
  </div>;
}

export function MemoryPanel({projects,members,embedded=false,initial=""}:{projects:OverviewGroup[];members:OverviewMember[];embedded?:boolean;initial?:string}) {
  const s=useSettings();
  const [selected,choose]=useState(initial);
  const directories=new Map<string,OverviewMember[]>();
  for (const m of members) {
    if (!m.session.machineId || !m.session.directory) continue;
    const key=folder(m.session.machineId,m.session.directory);
    directories.set(key,[...(directories.get(key) || []),m]);
  }
  const group=projects.find(g=>g.id===selected) || (!selected?projects[0]:undefined);
  const directory=directories.has(selected)?selected:undefined;
  const key=group?.id || directory || "user";
  return <div className="co co-stack memory-panel">
    {embedded && <h3><Brain/>{t("长期记忆","Long-term memory")}</h3>}
    {!s.enabled ? <MemoryConfig/> : <>
      {!embedded && <select value={key} aria-label={t("项目记忆库","Library")} onChange={e=>choose(e.target.value)}>
        <option value="user">{t("个人记忆","Personal")}</option>
        {projects.map(g=><option key={g.id} value={g.id}>{g.name} · Tied</option>)}
        {[...directories].map(([id,rows])=><option key={id} value={id}>{rows[0].session.machine} · {rows[0].session.directory}</option>)}
      </select>}
      <Knowledge key={area(s)+key} group={group} members={group?.members || directories.get(key) || []} directory={directory}/>

    </>}
  </div>;
}
