import { preference } from "./settings-preferences";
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
      <ChoiceRow {...preference("language")} value={language} options={{ zh: "简体中文", en: "English" }} change={setLanguage} />
      <ChoiceRow {...preference("theme")} value={theme} options={{ system: uiText("跟随系统", "System"), dark: uiText("暗黑", "Dark"), light: uiText("明亮", "Light") }} change={setTheme} />
      {(!layout || androidClient) && <ChoiceRow {...preference("density")} value={appearance.look.density}
        options={{ comfortable: uiText("舒适", "Comfortable"), compact: uiText("紧凑", "Compact") }}
        change={density => appearance.change({ density })} />}
      {!layout && <DesktopChoices model={appearance} />}
      {!layout && <SwitchRow label={uiText("空白页动态云海", "Animate clouds on empty workspaces")}
        checked={preferences.animatedClouds === true}
        change={(animatedClouds) => setPreferences({ ...preferences, animatedClouds })} />}
      <div className="settings-row" data-preference="font"><span>{preference("font").label}</span>
        <SelectField label={preference("font").label} value={font} onChange={(value) => setFont(Number(value))}
          options={Array.from({ length: maxFont - minFont + 1 }, (_, index) => {
            const size = minFont + index;
            return { value: size, label: size + " px" + (size === defaultFont ? uiText("（默认）", " (default)") : "") };
          })} />
      </div>
      {androidClient && <AndroidCorners />}
      {layout && <ChoiceRow {...preference("layout")} value={layout} options={{ phone: uiText("普通版", "Standard"), hd: uiText("HD 版", "HD") }} change={setLayout} />}
      {interfaceScale !== undefined && <div className="settings-row" data-preference="scale">
        <span>{preference("scale").label}</span>
        <SelectField label={preference("scale").label} value={interfaceScale} onChange={(value) => {
          const scale = interfaceScaleOptions.find((option) => option === Number(value));
          if (scale !== undefined) setInterfaceScale(scale);
        }} options={interfaceScaleOptions.map((scale) => ({ value: scale, label: scale + "%" }))} />
      </div>}
    </section>
    {!layout && <MenuBarSettings />}
    <section aria-label={uiText("会话", "Sessions")}>
      <h3>{uiText("会话", "Sessions")}</h3>
      <ChoiceRow {...preference("agent")} value={preferences.defaultAgent} options={agentNames}
        change={(defaultAgent) => setPreferences({ ...preferences, defaultAgent })} />
      <SwitchRow {...preference("paths")} checked={preferences.insertDroppedPaths ?? false}
        change={(insertDroppedPaths) => setPreferences({ ...preferences, insertDroppedPaths })} />
      <SwitchRow {...preference("clipboard")} checked={preferences.allowTerminalClipboard !== false}
        change={(allowTerminalClipboard) => setPreferences({ ...preferences, allowTerminalClipboard })} />
      {allowDockDetails && <SwitchRow {...preference("dock")} checked={preferences.dockDetails}
        change={(dockDetails) => setPreferences({ ...preferences, dockDetails })} />}
    </section>
    <section aria-label={uiText("会话活动", "Session activity")}>
      <h3>{uiText("会话活动", "Session activity")}</h3>
      <ChoiceRow {...preference("activity")} value={preferences.activityLayout}
        options={{ expanded: uiText("展开", "Expanded"), collapsed: uiText("收起", "Collapsed") }}
        change={(activityLayout) => setPreferences({ ...preferences, activityLayout })} />
      <SwitchRow {...preference("notices")} checked={preferences.agentNotices}
        change={(agentNotices) => setPreferences({ ...preferences, agentNotices })} />
      <SwitchRow {...preference("animation")} checked={preferences.activityAnimation}
        change={(activityAnimation) => setPreferences({ ...preferences, activityAnimation })} />
    </section>
    <section aria-label={uiText("连接", "Connection")}>
      <h3>{uiText("连接", "Connection")}</h3>
      <SwitchRow {...preference("remember")} checked={preferences.rememberSsh}
        change={(rememberSsh) => setPreferences({ ...preferences, rememberSsh })} />
    </section>
  </div>;
}
