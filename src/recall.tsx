import { useEffect, useMemo, useState } from "react";
import { area, context, folder, localRecall, provenance, recall, useSettings } from "./hindsight";
import { pack, type Entry } from "./experience";
import { uiText as t } from "./ui-language";

type Request = { group?: string; agent?: string; directory?: string; query: string; enabled?: boolean; budget?: number };
export function useExperience({ group, agent, query, enabled = true, directory, budget }: Request) {
  const s = useSettings();
  const ctx = context(s,group,agent,directory);
  const key = JSON.stringify([area(s),ctx,enabled,s.enabled,s.inject]);
  const active = enabled && s.enabled && s.inject;
  const local = useMemo(() => active ? localRecall(s,ctx,query) : [],[key,query]);
  const [remote, setRemote] = useState<{ key:string; query:string; rows:Entry[] }>();
  const [omitted, omit] = useState<string[]>([]);
  useEffect(() => { omit([]); },[key]);
  useEffect(() => {
    const invalidate = (e: Event) => {
      if (e instanceof StorageEvent && !e.key?.startsWith("happiest.work.experience.")) return;
      if (active) setRemote({key,query,rows:localRecall(s,ctx,query)});
    };
    if (!active) return;
    window.addEventListener("happiest.work.experience.", invalidate);
    window.addEventListener("storage",invalidate);
    return () => { window.removeEventListener("happiest.work.experience.",invalidate); window.removeEventListener("storage",invalidate); };
  },[key,query]);
  useEffect(() => {
    if (!active || !s.remote) return;
    let live = true;
    const timer = setTimeout(() => {
      void recall(s,ctx,query).then(rows => { if (live) setRemote({key,query,rows}); }).catch(() => {});
    },350);
    return () => { live=false; clearTimeout(timer); };
  },[key,query]);
  const rows = remote?.key === key && remote.query === query ? remote.rows : local;
  const { text, used } = pack(rows.filter(row => !omitted.includes(row.id)),budget);
  function record(by: string) {
    try { provenance(s,ctx,used,by); } catch { /* Never replay a successful paste because a usage stamp failed. */ }
  }
  const panel = active && !!rows.length && <details className="memory-recall">
    <summary>{t("带入记忆", "Include memory")} · {used.length}/{rows.length}</summary>
    <small>{t("仅供参考。取消勾选可排除，超长条目自动跳过。", "Reference only. Uncheck to omit. Oversize entries are skipped.")}</small>
    {rows.map(row => <label key={row.id}>
      <input type="checkbox" checked={!omitted.includes(row.id)} onChange={e => omit(e.target.checked ? omitted.filter(id => id !== row.id) : [...omitted,row.id])} />
      <span>{row.text}<small>{row.source}{!used.includes(row.id) && " · "+t("未带入", "Omitted")}</small></span>
    </label>)}
  </details>;
  return { text, record, panel, ctx };
}

export function useStartupMemory(open: boolean, machine: string, cwd: string, group: string | undefined, role: string, agent: string) {
  const memory = useExperience({ group, directory: folder(machine,cwd), query:[agent,role,"project conventions 决策 偏好 构建 测试"].join(" "),enabled:open });
  return memory;
}
