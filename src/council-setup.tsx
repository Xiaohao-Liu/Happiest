import { useState } from "react";
import { Dialog } from "./dialog";
import type { OverviewSource } from "./overview-data";
import type { OrgModel } from "./rooms-data";
import { SelectField } from "./select-field";
import { uiText as t } from "./ui-language";

/** Choosing the global coordinator from Rooms. Its room is the lead meeting; nothing else needs setting up. */
export function useCoordinatorHost(source: OverviewSource, model: OrgModel, settings: (id: string) => void) {
  const [open, show] = useState(false);
  const [hostId, choose] = useState("");
  const save = source.saveCouncil;
  const host = model.coordinator;
  const chosen = source.ties.find(item => item.id === hostId);
  const close = () => { show(false); choose(""); };
  const title = t("选择协调组", "Choose coordinator");
  const dialog = open && <Dialog title={title} busy={false} close={close}>
    <div className="cm-setup">
      <p>{t("协调组的 Room 就是负责人会议。默认可联系全部 Tied 组，可在协调设置中收窄范围。",
        "The coordinator's room is the lead meeting. It reaches all Tied groups by default; you can narrow this in coordination settings.")}</p>
      <SelectField label={title} value={hostId} onChange={choose} search={t("搜索组", "Search groups")}
        options={[{ value: "", label: title, disabled: true }, ...model.rows.map(row => ({ value: row.id, label: row.name,
          description: [row.spaceName, row.machine].filter(Boolean).join(" · ") }))]} />
    </div>
    <footer className="dialog-actions cm-setup-footer">
      <button type="button" className="compact" onClick={close}>{t("关闭", "Close")}</button>
      <button type="button" className="primary" disabled={!chosen || !!host} onClick={() => {
        if (!chosen || host) return;
        if (!save) settings(chosen.id);
        else save({ ...chosen, council: { ...chosen.council, scope: { mode: "all", ids: [] } } });
        close();
      }}>{save ? t("设为协调组", "Set coordinator") : t("去设置", "Set up")}</button>
    </footer>
  </Dialog>;
  return { dialog, chooseHost: () => show(true) };
}
