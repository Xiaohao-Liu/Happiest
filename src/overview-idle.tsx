import { ChevronDown, ChevronRight, ChevronUp, Link2 } from "lucide-react";
import type { IdleSpace } from "./overview-org-idle";
import { uiText as t } from "./ui-language";

export function IdlePill({ item, toggle }: {item:IdleSpace; toggle:(id:string)=>void}) {
  const {id, summary, open, name, count, offline, bridges} = item;
  const title = summary ? (name || t("未分配空间","No space")) : open ? t("收起空闲组织","Hide idle groups") : t(`+${count} 个空闲组织`,`+${count} idle groups`);
  const Arrow = summary ? ChevronRight : open ? ChevronUp : ChevronDown;
  return <button type="button" className="org-idle-pill" aria-expanded={open} onClick={()=>toggle(id)}>
    <span title={title}>{title}</span>
    {summary && <b>{count}</b>}
    {!open && offline > 0 && <small>{t(`${offline} 离线`,`${offline} offline`)}</small>}
    {!open && bridges > 0 && <small title={t("与活跃组织的跨组连线","Bridges to active groups")}><Link2 />{bridges}</small>}
    <Arrow />
  </button>;
}
