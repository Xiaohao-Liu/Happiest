import { uiText, type UiLanguage } from "./ui-language";
import { ChoiceRow, SwitchRow } from "./setting-controls";
import { agentNames, type Agent } from "./agents";
import { SelectField } from "./select-field";
import type { Theme } from "./preferences";
import { interfaceScaleOptions } from "./workbench-scale";

export type WorkbenchDefaults = {
  defaultAgent: Agent;
  dockDetails: boolean;
  rememberSsh: boolean;
  agentNotices: boolean;
  activityLayout: "expanded" | "collapsed";
  activityAnimation: boolean;
  insertDroppedPaths?: boolean;
  allowTerminalClipboard?: boolean;
};

export function WorkbenchSettings({ theme, setTheme, font, setFont, minFont, maxFont, defaultFont, layout, setLayout,
  interfaceScale, setInterfaceScale, preferences, setPreferences, allowDockDetails, language, setLanguage }: {
  theme: Theme; setTheme: (theme: Theme) => void;
  font: number; setFont: (font: number) => void; minFont: number; maxFont: number; defaultFont: number;
  layout?: "phone" | "hd"; setLayout: (layout: "phone" | "hd") => void;
  interfaceScale?: typeof interfaceScaleOptions[number]; setInterfaceScale: (scale: typeof interfaceScaleOptions[number]) => void;
  allowDockDetails: boolean; preferences: WorkbenchDefaults; setPreferences: (preferences: WorkbenchDefaults) => void;
  language: UiLanguage; setLanguage: (language: UiLanguage) => void;
}) {
  return <div className="settings-content">
    <section aria-label={uiText("外观", "Appearance")}>
      <h3>{uiText("外观", "Appearance")}</h3>
      <ChoiceRow label={uiText("语言", "Language")} value={language} options={{ zh: "简体中文", en: "English" }} change={setLanguage} />
      <ChoiceRow label={uiText("主题", "Theme")} value={theme} options={{ dark: uiText("暗黑", "Dark"), light: uiText("明亮", "Light") }} change={setTheme} />
      <label className="settings-row"><span>{uiText("终端字号", "Terminal font size")}</span>
        <SelectField aria-label={uiText("终端字号", "Terminal font size")} value={font} onChange={(event) => setFont(Number(event.target.value))}>
          {Array.from({ length: maxFont - minFont + 1 }, (_, index) => minFont + index).map((size) =>
            <option key={size} value={size}>{size} px{size === defaultFont ? uiText("（默认）", " (default)") : ""}</option>)}
        </SelectField>
      </label>
      {layout && <ChoiceRow label={uiText("手机布局", "Mobile layout")} value={layout} options={{ phone: uiText("普通版", "Standard"), hd: uiText("HD 版", "HD") }} change={setLayout} />}
      {interfaceScale !== undefined && <label className="settings-row">
        <span>{uiText("界面缩放", "Interface scale")}</span>
        <SelectField value={interfaceScale} onChange={(event) => {
          const scale = interfaceScaleOptions.find((option) => option === Number(event.target.value));
          if (scale !== undefined) setInterfaceScale(scale);
        }}>
          {interfaceScaleOptions.map((scale) => <option key={scale} value={scale}>{scale}%</option>)}
        </SelectField>
      </label>}
    </section>
    <section aria-label={uiText("会话", "Sessions")}>
      <h3>{uiText("会话", "Sessions")}</h3>
      <ChoiceRow label={uiText("新会话默认 Agent", "Default agent for new sessions")} value={preferences.defaultAgent} options={agentNames}
        change={(defaultAgent) => setPreferences({ ...preferences, defaultAgent })} />
      <SwitchRow label={uiText("拖入文件后插入路径", "Insert paths after dropping files")} checked={preferences.insertDroppedPaths ?? false}
        change={(insertDroppedPaths) => setPreferences({ ...preferences, insertDroppedPaths })} />
      <SwitchRow label={uiText("允许终端写入系统剪贴板", "Allow terminal clipboard writes")} checked={preferences.allowTerminalClipboard !== false}
        change={(allowTerminalClipboard) => setPreferences({ ...preferences, allowTerminalClipboard })} />
      {allowDockDetails && <SwitchRow label={uiText("宽屏详情默认固定到右侧", "Dock details by default on wide screens")} checked={preferences.dockDetails}
        change={(dockDetails) => setPreferences({ ...preferences, dockDetails })} />}
    </section>
    <section aria-label={uiText("会话活动", "Session activity")}>
      <h3>{uiText("会话活动", "Session activity")}</h3>
      <ChoiceRow label={uiText("活动条默认状态", "Activity bar on startup")} value={preferences.activityLayout}
        options={{ expanded: uiText("展开", "Expanded"), collapsed: uiText("收起", "Collapsed") }}
        change={(activityLayout) => setPreferences({ ...preferences, activityLayout })} />
      <SwitchRow label={uiText("显示完成提示", "Show completion notices")} checked={preferences.agentNotices}
        change={(agentNotices) => setPreferences({ ...preferences, agentNotices })} />
      <SwitchRow label={uiText("状态动画", "Animate activity status")} checked={preferences.activityAnimation}
        change={(activityAnimation) => setPreferences({ ...preferences, activityAnimation })} />
    </section>
    <section aria-label={uiText("连接", "Connection")}>
      <h3>{uiText("连接", "Connection")}</h3>
      <SwitchRow label={uiText("默认保存 SSH 凭据", "Save SSH credentials by default")} checked={preferences.rememberSsh}
        change={(rememberSsh) => setPreferences({ ...preferences, rememberSsh })} />
    </section>
  </div>;
}
