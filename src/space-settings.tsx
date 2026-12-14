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
      <div className="form-field">{uiText("外观", "Appearance")}
        <SelectField label={uiText("外观", "Appearance")} value={appearance} onChange={(value) => setAppearance(value as typeof appearance)}
            options={[{ value: "inherit", label: uiText("跟随应用", "Follow app") },
              { value: "light", label: uiText("明亮", "Light") },
              { value: "dark", label: uiText("暗黑", "Dark") }]} />
      </div>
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
        <div className="form-field">{uiText("分组", "Group")}
          <SelectField label={uiText("分组", "Group")} value={group} onChange={(value) => setGroup(value as typeof group)}
            options={[{ value: "all", label: uiText("无", "None") },
              { value: "group", label: uiText("标签", "Tag") },
              { value: "folders", label: uiText("目录", "Directory") }]} />
        </div>
        <div className="form-field">{uiText("标签筛选", "Tag filter")}
          <SelectField label={uiText("标签筛选", "Tag filter")} value={tag} onChange={setTag}
            options={[{ value: "", label: uiText("不限", "Any") }, ...visibleTags.map((tag) => ({ value: tag, label: tag }))]} />
        </div>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="dialog-actions">
        <button type="button" onClick={close}>{uiText("取消", "Cancel")}</button>
        <button className="primary" disabled={!name.trim()}>{uiText("保存", "Save")}</button>
      </footer>
    </form>
  );
}
