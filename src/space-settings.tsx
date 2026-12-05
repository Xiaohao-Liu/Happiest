import { useState, type FormEvent } from "react";
import { SelectField } from "./select-field";
import { spaceColors, type Space, type SpaceAppearance, type SpaceColor, type SpaceView } from "./spaces";
import { uiText } from "./ui-language";

type SpaceChanges = { name: string; color?: SpaceColor; appearance?: SpaceAppearance; view: SpaceView };

export function SpaceSettings({ space, view, tags, close, save }: {
  space: Space; view: SpaceView; tags: string[];
  close: () => void;
  save: (changes: SpaceChanges) => string | undefined;
}) {
  const [name, setName] = useState(space.name);
  const [appearance, setAppearance] = useState<SpaceAppearance | "inherit">(space.appearance ?? "inherit");
  const [color, setColor] = useState<SpaceColor>(space.color ?? "default");
  const [group, setGroup] = useState(view.group);
  const [tag, setTag] = useState(view.tag);
  const [error, setError] = useState("");
  const visibleTags = tag && !tags.includes(tag) ? [...tags, tag] : tags;
  const colors: Record<SpaceColor, string> = {
    default: uiText("默认紫", "Default purple"),
    indigo: uiText("靛蓝", "Indigo"),
    blue: uiText("蓝色", "Blue"),
    cyan: uiText("湖蓝", "Cyan"),
    teal: uiText("青绿", "Teal"),
    green: uiText("绿色", "Green"),
    lime: uiText("青柠", "Lime"),
    amber: uiText("琥珀色", "Amber"),
    orange: uiText("橙色", "Orange"),
    red: uiText("红色", "Red"),
    rose: uiText("玫瑰色", "Rose"),
    slate: uiText("岩灰", "Slate"),
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    const error = save({
      name: name.trim(), color: color === "default" ? undefined : color,
      appearance: appearance === "inherit" ? undefined : appearance, view: { group, tag },
    });
    if (error) setError(error);
  }

  return (
    <form className="space-settings-form" onSubmit={submit}>
      <label>{uiText("空间名称", "Space name")}
        <input value={name} onChange={(event) => { setName(event.target.value); setError(""); }} maxLength={40} required />
      </label>
      <label>{uiText("外观", "Appearance")}
        <SelectField aria-label={uiText("外观", "Appearance")} value={appearance} onChange={(event) => setAppearance(event.target.value as typeof appearance)}>
          <option value="inherit">{uiText("跟随应用", "Follow app")}</option>
          <option value="light">{uiText("明亮", "Light")}</option>
          <option value="dark">{uiText("暗黑", "Dark")}</option>
        </SelectField>
      </label>
      <fieldset className="space-settings-palette">
        <legend>{uiText("配色", "Color")}</legend>
        <div>
          {spaceColors.map((choice) => <label key={choice} title={colors[choice]} data-space-color={choice}>
            <input type="radio" name="space-color" value={choice} aria-label={colors[choice]}
              checked={choice === color} onChange={() => setColor(choice)} />
            <span aria-hidden="true" />
          </label>)}
        </div>
      </fieldset>
      <div className="space-settings-fields">
        <label>{uiText("分组", "Group")}
          <SelectField aria-label={uiText("分组", "Group")} value={group} onChange={(event) => setGroup(event.target.value as typeof group)}>
            <option value="all">{uiText("无", "None")}</option>
            <option value="group">{uiText("标签", "Tag")}</option>
            <option value="folders">{uiText("目录", "Directory")}</option>
          </SelectField>
        </label>
        <label>{uiText("标签筛选", "Tag filter")}
          <SelectField aria-label={uiText("标签筛选", "Tag filter")} value={tag} onChange={(event) => setTag(event.target.value)}>
            <option value="">{uiText("不限", "Any")}</option>
            {visibleTags.map((tag) => <option key={tag} value={tag}>{tag}</option>)}
          </SelectField>
        </label>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="dialog-actions">
        <button type="button" onClick={close}>{uiText("取消", "Cancel")}</button>
        <button className="primary" disabled={!name.trim()}>{uiText("保存", "Save")}</button>
      </footer>
    </form>
  );
}
