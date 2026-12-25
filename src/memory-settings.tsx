import { Brain } from "lucide-react";
import { useState } from "react";
import { PluginDetail, PluginEntry } from "./plugin-settings";
import { api, configure, settings, useSettings, type Settings } from "./hindsight";
import { uiText as t } from "./ui-language";
import "./memory.css";

export function MemoryEntry({open}:{open:()=>void}) {
  const s = useSettings();
  return <PluginEntry name="Hindsight" icon={Brain} open={open}
    status={s.enabled ? s.remote ? s.namespace : t("本机记忆","Device only") : t("已关闭","Off")} />;
}
export function MemorySettings({close}:{close:()=>void}) {
  return <PluginDetail close={close}><section aria-label="Hindsight"><MemoryConfig /></section></PluginDetail>;
}
export function MemoryConfig() {
  const [s,set] = useState(settings);
  const [token,edit] = useState("");
  const [busy,wait] = useState(false);
  const [notice,report] = useState("");
  function change(patch: Partial<Settings>) { set({...s,...patch}); report(""); }
  async function apply(test: boolean) {
    wait(true);
    report("");
    try {
      const next = { ...s, bindings:settings().bindings, address:s.address.trim().replace(/\/+$/,"") };
      if (s.remote && (test || s.enabled)) {
        await api(next,{kind:"test",token:token.trim() || null,remember:!test});
        if (token.trim()) next.authenticated = true;
      }
      if (!test) { configure(next); edit(""); set(next); }
      report(test ? t("连接正常","Connected") : t("已保存","Saved"));
    } catch(e) { report(String(e)); }
    finally { wait(false); }
  }
  return <fieldset className="memory-config" disabled={busy}>
    <h3><Brain size={17} /> Hindsight</h3>
    <small>{t("在记忆总览集中确认各项目的经验。确认后可在新会话和交接中引用。","Review suggestions from every project in Memory. Approved items can be recalled in new sessions and handoffs.")}</small>
    <label><input type="checkbox" checked={s.enabled} onChange={e=>change({enabled:e.target.checked})}/>{t("启用长期记忆","Enable long-term memory")}</label>
    <label><input type="checkbox" checked={s.capture} onChange={e=>change({capture:e.target.checked})}/>{t("整理 Monitor、工作流、检查和设计反馈","Collect Monitor, workflow, check and design feedback")}</label>
    <label><input type="checkbox" checked={s.inject} onChange={e=>change({inject:e.target.checked})}/>{t("新建会话、轮转与工作流自动检索","Recall for new sessions, rotations and workflows")}</label>
    <label><input type="checkbox" checked={s.remote} onChange={e=>change({remote:e.target.checked})}/>{t("连接 Hindsight 服务","Connect a Hindsight server")}</label>
    {s.remote ? <>
      <label>{t("服务根地址","Server URL")}<input type="url" value={s.address} onChange={e=>{
        edit(""); change({address:e.target.value, authenticated:false});
      }} /></label>
      <label>{t("个人命名空间","Personal namespace")}<input maxLength={48} value={s.namespace} onChange={e=>change({namespace:e.target.value})}/></label>
      <label>API Key<input type="password" autoComplete="off" value={token} onChange={e=>edit(e.target.value)}
        placeholder={s.authenticated?t("已保存在系统凭据库","Stored on this device"):t("可选","Optional")} /></label>
      <small>{t("远端使用 HTTPS，本机可用 HTTP。服务将收到检索词和已启用的记忆，包括采集的项目规则与验收说明。请使用受信任的服务和独立命名空间。待确认条目留在本机。","Use HTTPS or loopback HTTP. Queries and active memories, including collected rules and verification notes, go to this server. Choose a trusted service and private namespace. Pending items stay local.")}</small>
    </> : <small>{t("仅保存在本机。切换服务或命名空间将使用独立的记忆库。","Device only. Changing server or namespace selects a separate library.")}</small>}
    <div className="co-row">
      <button type="button" className="compact" onClick={()=>void apply(false)}>{t("保存设置","Save settings")}</button>
      {s.remote && <button type="button" className="compact" onClick={()=>void apply(true)}>{t("测试连接","Test connection")}</button>}
      {s.remote && s.authenticated && <button type="button" className="compact" onClick={async()=>{
        try {
          await api(s,{kind:"forget"});
          const current=settings();
          if (current.address === s.address) configure({...current,enabled:false,authenticated:false});
          change({authenticated:false,enabled:false}); edit("");
        } catch(e) {report(String(e));}
      }}>{t("移除密钥并停用","Forget key and disable")}</button>}
    </div>
    <small role="status">{busy ? t("正在连接…","Connecting…") : notice}</small>
  </fieldset>;
}
