import { councilName, shareGrant, topology, type ContactInfo } from "./council";
import { SwitchRow } from "./setting-controls";
import { SelectField } from "./select-field";
import type { Space } from "./spaces";
import type { ContactScope, CouncilSettings, TiedExternal, TiedGroup } from "./tied-sessions";
import { uiText as t } from "./ui-language";

export type CouncilOptions = { saveCouncil?: (group: TiedGroup) => void; groups: TiedGroup[]; spaces: Space[]; space: string; info?: (group: TiedGroup) => ContactInfo };
export function CouncilFields({ group, external, value, change, options }: {
  group: TiedGroup; external: TiedExternal; value: CouncilSettings; change: (value: CouncilSettings) => void; options: CouncilOptions;
}) {
  const scope = value.scope;
  const self = { ...group, external, council: value };
  const previous = options.groups.find(g => g.id !== group.id && g.council?.scope);
  const net = topology(options.groups.map(g => g.id === group.id ? self : g), () => options.space, options.info);
  const project = net.contacts.get(group.id);
  const coordinator = net.coordinator;
  const grant = coordinator && project && net.projects.has(group.id) ? shareGrant(coordinator, project) : undefined;
  const toggle = (id:string, on:boolean) => scope && change({...value, scope:{...scope,
    ids:on ? [...scope.ids,id] : scope.ids.filter(current=>current!==id)}});
  const label = t("可联系范围", "Contact scope");
  return <section>
    <h3>{t("全局协调", "Coordination")}</h3>
    <SwitchRow label={t("设为全局协调组", "Set as global coordinator")} checked={!!scope}
      change={on => change({ ...value, scope: on ? { mode: "all", ids: [] } : undefined })} />
    {scope ? <>
      {previous && <p className="settings-note">{t("保存后将替换当前协调组", "Saving replaces the current coordinator")} {councilName(previous, options.info?.(previous))}</p>}
      <div className="settings-row tied-setting-input"><span>{label}</span>
        <SelectField label={label} value={scope.mode}
          onChange={mode => change({ ...value, scope: { mode: mode as ContactScope["mode"], ids: [] } })}
          options={[{value:"all",label:t("全部 Tied 组","All Tied groups")}, {value:"trusted",label:t("全部受信任组","All trusted groups")}, {value:"spaces",label:t("指定空间","Selected spaces")},
            {value:"groups",label:t("逐组","Selected groups")}]} /></div>
      {scope.mode === "spaces" && options.spaces.filter(s => s.id !== "archive").map(item =>
        <SwitchRow key={item.id} label={item.name} checked={scope.ids.includes(item.id)} change={on=>toggle(item.id,on)} />)}
      {scope.mode === "groups" && options.groups.filter(g=>g.id!==group.id).map(item => {
        const info = options.info?.(item);
        return <SwitchRow key={item.id} label={[councilName(item,info),info?.spaceName,info?.machine].filter(Boolean).join(" · ")}
          checked={scope.ids.includes(item.id)} change={on=>toggle(item.id,on)} />;
      })}
      <p className="settings-note">{t("负责人会议就是这个组的 Room：开会时只读范围内各组的活动，不需要对接人、公开名或开启任务。「允许发送到」只控制普通跨组任务。",
        "The lead meeting is this group's Room. It reads the activity of groups in scope; no liaison, public name or open task is needed. Allowed destinations applies only to ordinary tasks.")}</p>
    </> : <>
      <SwitchRow label={t("列为受信任组", "Include in trusted groups")} checked={!!value.trusted}
        change={on => change({ ...value, trusted: on || undefined })} />
      {grant && coordinator ? <>
        <label className="settings-row tied-setting-input"><span>{t("共享给", "Share with")} @{coordinator.name}</span>
          <input type="text" maxLength={360} placeholder={t("议题摘要（可选）", "Topic summary (optional)")}
            value={value.share?.grant === grant ? value.share.text : ""}
            onChange={event => change({ ...value, share: event.target.value.trim() ? {
              grant, text: event.target.value, updatedAt: Math.floor(Date.now() / 1000),
            } : undefined })} /></label>
        <p className="settings-note">{t("仅共享这段摘要和公开资料。清空并保存可撤回摘要。", "Only this summary and the public profile are shared. Clear and save to withdraw it.")}</p>
      </> : <p className="settings-note">{t("协调组可发现范围内各组的公开资料。内部任务和会话保持私密。", "The coordinator can discover public profiles in scope. Tasks and sessions stay private.")}</p>}
    </>}
  </section>;
}
