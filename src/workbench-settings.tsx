import { MenuBarSettings } from "./menu-bar";
import { uiText, type UiLanguage } from "./ui-language";
import { ChoiceRow, SwitchRow } from "./setting-controls";
import { agentNames, type Agent } from "./agents";
import { SelectField } from "./select-field";
import { DesktopChoices, type Appearance } from "./desktop";
import { androidClient } from "./native";
import { AndroidCorners } from "./android-corners";
import { interfaceScaleOptions } from "./workbench-scale";

export type WorkbenchDefaults = {
  defaultAgent: Agent;
  dockDetails: boolean;
  rememberSsh: boolean;
  agentNotices: boolean;
  activityLayout: "expanded" | "collapsed";
  activityAnimation: boolean;
  animatedClouds?: boolean;
  insertDroppedPaths?: boolean;
  allowTerminalClipboard?: boolean;
};

export function WorkbenchSettings({ appearance, theme, setTheme, font, setFont, minFont, maxFont, defaultFont, layout, setLayout,
  interfaceScale, setInterfaceScale, preferences, setPreferences, allowDockDetails, language, setLanguage }: {
  appearance: Appearance; theme: Appearance["theme"]; setTheme: (theme: Appearance["theme"]) => void;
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
      <ChoiceRow label={uiText("主题", "Theme")} value={theme} options={{ system: uiText("跟随系统", "System"), dark: uiText("暗黑", "Dark"), light: uiText("明亮", "Light") }} change={setTheme} />
      {(!layout || androidClient) && <ChoiceRow label={uiText("会话密度", "Session density")} value={appearance.look.density}
        options={{ comfortable: uiText("舒适", "Comfortable"), compact: uiText("紧凑", "Compact") }}
        change={density => appearance.change({ density })} />}
      {!layout && <DesktopChoices model={appearance} />}
      {!layout && <SwitchRow label={uiText("空白页动态云海", "Animate clouds on empty workspaces")}
        checked={preferences.animatedClouds === true}
        change={(animatedClouds) => setPreferences({ ...preferences, animatedClouds })} />}
      <div className="settings-row"><span>{uiText("终端字号", "Terminal font size")}</span>
        <SelectField label={uiText("终端字号", "Terminal font size")} value={font} onChange={(value) => setFont(Number(value))}
          options={Array.from({ length: maxFont - minFont + 1 }, (_, index) => {
            const size = minFont + index;
            return { value: size, label: size + " px" + (size === defaultFont ? uiText("（默认）", " (default)") : "") };
          })} />
      </div>
      {androidClient && <AndroidCorners />}
      {layout && <ChoiceRow label={uiText("手机布局", "Mobile layout")} value={layout} options={{ phone: uiText("普通版", "Standard"), hd: uiText("HD 版", "HD") }} change={setLayout} />}
      {interfaceScale !== undefined && <div className="settings-row">
        <span>{uiText("界面缩放", "Interface scale")}</span>
        <SelectField label={uiText("界面缩放", "Interface scale")} value={interfaceScale} onChange={(value) => {
          const scale = interfaceScaleOptions.find((option) => option === Number(value));
          if (scale !== undefined) setInterfaceScale(scale);
        }} options={interfaceScaleOptions.map((scale) => ({ value: scale, label: scale + "%" }))} />
      </div>}
    </section>
    {!layout && <MenuBarSettings />}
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
