import { useId, useState } from "react";
import { readPreference } from "./preferences";
import { ChoiceRow } from "./setting-controls";
import { uiText } from "./ui-language";
import { preference } from "./settings-preferences";

const key = "happiest.android.terminalCorners";
const maxRadius = 36;
type Corners = { custom: boolean; radius: number };

export function readCorners(): Corners {
  const saved = readPreference<Partial<Corners>>(key, {});
  const radius = saved.radius;
  if (typeof radius !== "number" || !Number.isInteger(radius) || radius < 0 || radius > maxRadius) {
    return { custom: false, radius: 12 };
  }
  return { custom: saved.custom === true, radius };
}

export function applyCorners({ custom, radius }: Corners) {
  const style = document.documentElement.style;
  // The chosen radius is the final curve in dp, after system insets and layout zoom.
  if (custom) style.setProperty("--custom-terminal-radius", "calc(" + radius + "px / var(--interface-scale, 1))");
  else style.removeProperty("--custom-terminal-radius");
}

export function AndroidCorners() {
  const id = useId();
  const [corners, setCorners] = useState(readCorners);
  const { label } = preference("corners");
  function change(next: Corners) {
    setCorners(next);
    applyCorners(next);
    localStorage.setItem(key, JSON.stringify(next));
  }

  return <>
    <ChoiceRow label={label} preference="corners" value={corners.custom ? "custom" : "auto"}
      options={{ auto: uiText("自动", "Auto"), custom: uiText("自定义", "Custom") }}
      change={mode => change({ ...corners, custom: mode === "custom" })} />
    {corners.custom && <div className="settings-row corner-adjustment">
      <span className="corner-preview" aria-hidden="true" />
      <input id={id} type="range" min={0} max={maxRadius} step={1} value={corners.radius}
        aria-label={label} aria-valuetext={corners.radius + " dp"}
        onChange={event => change({ custom: true, radius: event.currentTarget.valueAsNumber })} />
      <output htmlFor={id}>{corners.radius} dp</output>
    </div>}
  </>;
}
