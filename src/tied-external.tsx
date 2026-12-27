import { ArrowRight, TriangleAlert } from "lucide-react";
import { SelectField } from "./select-field";
import type { BridgePeer } from "./tied-bridge";
import type { TiedExternal } from "./tied-sessions";
import { bridgeRiskParts, relayPaths } from "./tied-bridge-risk";
import { uiText } from "./ui-language";

export const emptyExternal: TiedExternal = { name: "", liaison: "", description: "", targets: [] };

export function TiedExternalSettings({ draft, change, members, peers, coordinator, council }: {
  coordinator?: boolean; council?: React.ReactNode;
  draft: TiedExternal; change: (updated: TiedExternal) => void;
  members: { key: string; title: string }[]; peers: BridgePeer[];
}) {
  return <>
    <section>
      <h3>{uiText("公开资料", "Public profile")}</h3>
      <label className="settings-row tied-setting-input"><span>{uiText("组名", "Group name")}</span>
        <input value={draft.name} maxLength={32} placeholder="@project" spellCheck={false}
          onChange={(event) => change({ ...draft, name: event.target.value })} /></label>
      <div className="settings-row tied-setting-input"><span>{coordinator ? uiText("默认对接人", "Default liaison") : uiText("对接人", "Liaison")}</span>
        <SelectField label={coordinator ? uiText("默认对接人", "Default liaison") : uiText("对接人", "Liaison")} value={draft.liaison} onChange={(value) => change({ ...draft, liaison: value })}
          options={[{ value: "", label: uiText("不接收跨组任务", "Do not receive cross-group tasks") },
            ...members.map(({ key, title }) => ({ value: key, label: title }))]} /></div>
      <label className="settings-row tied-setting-input"><span>{uiText("公开说明", "Public description")}</span>
        <input value={draft.description} maxLength={80} onChange={(event) => change({ ...draft, description: event.target.value })} /></label>
    </section>
    {council}
    <section>
      <h3>{uiText("允许发送到", "Allowed destinations")}</h3>
      {peers.length === 0 && <p className="settings-note">{uiText("其他组设置组名和对接人后，会出现在这里。", "Other groups appear here after they set a name and liaison.")}</p>}
      {peers.map(({ id, name, role }) => <label className="settings-row" key={id}>
        <span className="tied-bridge-label"><ArrowRight aria-hidden="true" /><strong>@{name}</strong><small>{role}</small></span>
        <input type="checkbox" role="switch" checked={draft.targets.includes(id)} disabled={!draft.targets.includes(id) && draft.targets.length >= 32}
          onChange={(event) => change({ ...draft, targets: event.target.checked ? [...draft.targets, id] : draft.targets.filter((value) => value !== id) })} />
      </label>)}
    </section>
  </>;
}

export function BridgeRisk({ text, editing }: { text: string; editing: boolean }) {
  const risks = bridgeRiskParts(text);
  let start = 0;
  return <>
    {!editing && <p className="tied-message-preview">{risks.map((risk) => {
      const before = start;
      start = risk.end;
      return <span key={risk.start}>{text.slice(before, risk.start)}<mark>{text.slice(risk.start, risk.end)}</mark></span>;
    })}{text.slice(start)}</p>}
    {risks.length > 0 && <p className="settings-note tied-bridge-warning"><TriangleAlert aria-hidden="true" />
      {uiText("正文可能包含路径、机器地址或凭据。批准前请核对。", "This task may contain paths, machine addresses, or credentials. Review before approving.")}</p>}
  </>;
}

export function RelayFiles({ text, selected, change, busy }: {
  text: string; selected: string[]; change: (files: string[]) => void; busy: boolean;
}) {
  const paths = relayPaths(text);
  if (!paths.length) return null;
  return <div className="tied-relay">
    <small>{uiText("跨机器只发送文本。勾选后，Happiest 会中转发送方工作目录内的文件并替换路径（最多 4 个，共 4 MiB）。",
      "Only text travels between machines by default. Select files in the sender’s working directory to copy and replace their paths (4 files, 4 MiB total).")}</small>
    {paths.map(path => <label key={path}><input type="checkbox" checked={selected.includes(path)}
      disabled={busy || (selected.length >= 4 && !selected.includes(path))}
      onChange={event => change(event.target.checked ? [...selected, path] : selected.filter(p => p !== path))} />
      <code>{path}</code></label>)}
  </div>;
}
