import { useEffect, useRef, useState } from "react";
import { addMeetingContact, councilPeer, splitKey } from "./council";
import { Dialog } from "./dialog";
import type { OverviewSource } from "./overview-data";
import { participationIssue } from "./overview-rooms-text";
import type { OrgModel, RoomRow } from "./rooms-data";
import { SelectField } from "./select-field";
import type { TiedGroup } from "./tied-sessions";
import { uiText as t } from "./ui-language";

export function ContactPicker({ group, titles, save }: {
  group: TiedGroup; titles?: Map<string,string>; save: (next: TiedGroup) => void;
}) {
  const member = councilPeer(group);
  return <SelectField className="cm-pick-contact" label={t("对接人", "Liaison")}
    value={member?.liaison ?? ""}
    options={[{value:"", label:t("选择对接人", "Choose liaison"), disabled:true}, ...group.members.map(({key,role}) => ({
      value:key, label:role || titles?.get(key) || splitKey(key)[1],
      description:role ? titles?.get(key) || splitKey(key)[1] : undefined,
    }))]} onChange={key => {
      if (group.members.some(m => m.key === key)) save({ ...group, external: {
        ...(group.external ?? {name:"", description:"", targets:[]}), liaison:key,
      }});
    }} />;
}

type Setup = { mode:"host" | "check" } | { mode:"scope" | "contact"; id:string; coordinator?:string };
export function useCouncilSetup(source: OverviewSource, model: OrgModel, settings: (id:string) => void,
  add: (row:RoomRow) => void) {
  const [panel, show] = useState<Setup>();
  const [hostId, choose] = useState("");
  const pending = useRef<{ key:string; host?:string } | undefined>(undefined);
  const save = source.saveCouncil;
  const host = model.coordinator;
  const group = (id?:string) => source.ties.find(item => item.id === id);
  const find = (id:string) => model.rows.find(row => row.id === id);
  const close = () => { show(undefined); choose(""); };
  const after = (row:RoomRow) => { pending.current = {key:row.key, host:host?.id}; };
  // Membership, round, machine and scope can change while a dialog is open.
  // Only select a currently eligible row after the saved change is projected.
  useEffect(() => {
    const request = pending.current;
    if (!request) return;
    const row = model.rows.find(r => r.key === request.key);
    if (!row || host?.id !== request.host) { pending.current = undefined; return; }
    if (!row.liaison || row.inScope === false) return;
    pending.current = undefined;
    if (!row.coordinator && !participationIssue(row)) add(row);
  }, [model, host?.id]);
  const repair = (row: RoomRow, inline = false) => {
    const problem = participationIssue(row);
    if (problem?.kind === "host") {
      if (!host) show({mode:"host"});
      else settings(host.id);
    } else if (problem?.kind === "scope" && host) {
      if (save) show({mode:"scope",id:row.id,coordinator:host.id});
      else settings(host.id);
    } else if (inline && save && !row.coordinator && !row.liaison) show({mode:"contact",id:row.id});
    else {
      if (!row.coordinator && !row.liaison && host?.liaison) after(row);
      settings(row.id);
    }
  };
  const chosen = group(hostId);
  const coordinator = group(host?.id);
  const target = panel && "id" in panel ? group(panel.id) : undefined;
  const mode = coordinator?.council?.scope?.mode;
  const next = panel?.mode === "scope" && coordinator && panel.coordinator === coordinator.id
    ? addMeetingContact(source.ties, coordinator.id, panel.id, g => find(g.id)?.space) : undefined;
  function contact(row:RoomRow) {
    const item = group(row.id);
    return item && <div className="cm-contact-item" key={row.key}>
      <div><strong>{row.name}</strong><small>{row.spaceName} · {row.machine}</small></div>
      {row.liaison ? <span>{t("对接人 ", "Liaison ")}{row.liaisonRole}</span> : save ?
        <ContactPicker group={item} titles={new Map(row.members.map(m=>[m.key,m.title]))}
          save={value => {
            if (panel?.mode === "contact") { after(row); close(); }
            save(value);
          }} /> : <button type="button" onClick={()=>settings(row.id)}>{t("去设置","Set up")}</button>}
    </div>;
  }
  const title = panel?.mode === "host" ? t("选择协调组","Choose coordinator")
    : panel?.mode === "scope" ? t("加入协调范围","Include in scope")
    : panel?.mode === "check" ? t("批量检查对接人","Check liaisons") : t("设置对接人","Set liaison");
  const dialog = panel && <Dialog title={title} busy={false} close={close}>
    <div className="cm-setup">
      {panel.mode === "host" ? <>
        <p>{t("新协调组默认可联系所有设置了对接人的组，可在协调设置中收窄范围。","The coordinator can reach all groups with a liaison. You can narrow this in coordination settings.")}</p>
        <SelectField label={title} value={hostId} onChange={choose} search={t("搜索组","Search groups")}
          options={[{value:"", label:title,disabled:true}, ...model.rows.map(row=>({value:row.id,label:row.name,
            description:[row.spaceName,row.machine,row.liaisonRole || t("未设对接人","No liaison")].join(" · ")}))]} />
      </> : panel.mode === "scope" ? <>
        <b>{host?.name} → {find(panel.id)?.name}</b>
        <p>{mode === "spaces" ? t("将指定空间改为逐组，保留当前范围内的组，仅添加此组。以后新建的组不会自动加入。",
          "Switch from spaces to individual groups, keep current groups and add only this one. Future groups won’t join automatically.")
          : mode === "trusted" ? t("将此组列为受信任组，允许协调组联系它。","Mark this group as trusted so the coordinator can reach it.")
          : t("仅添加此组。普通跨组任务权限不变。","Only include this group. Ordinary task permissions stay unchanged.")}</p>
        {!next && <p role="alert">{t("范围已变化或达到上限，请重新检查。","Scope changed or full. Check again.")}</p>}
      </> : <>
        <p>{t("选择成员后立即保存。对接人也用于该组已配置的普通跨组任务。","Selecting a member saves immediately. The liaison also receives configured cross-group tasks.")}</p>
        {panel.mode === "check" ? model.rows.map(contact) : target && find(target.id) && contact(find(target.id)!)}
      </>}
    </div>
    <footer className="dialog-actions cm-setup-footer">
      <button type="button" className="compact" onClick={close}>{t("关闭","Close")}</button>
      {panel.mode === "host" && <button type="button" className="primary" disabled={!chosen || !!host}
        onClick={()=>{
          if (!chosen || host) return;
          if (!save) settings(chosen.id);
          else save({...chosen,council:{...chosen.council,scope:{mode:"all",ids:[]}}});
          close();
        }}>{save ? t("设为协调组","Set coordinator") : t("去设置","Set up")}</button>}
      {panel.mode === "scope" && <button type="button" className="primary" disabled={!next} onClick={()=>{
        const row = find(panel.id);
        if (next && row && save) { after(row); save(next); close(); }
      }}>{t("加入范围并勾选","Include and select")}</button>}
    </footer>
  </Dialog>;
  return {repair, dialog, chooseHost:()=>show({mode:"host"}), check:()=>show({mode:"check"})};
}
