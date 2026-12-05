import { useId } from "react";

export function ChoiceRow<T extends string>({ label, value, options, change }: {
  label: string; value: T; options: Record<T, string>; change: (value: T) => void;
}) {
  const name = useId();
  return <div className="settings-row" role="group" aria-labelledby={name}>
    <span id={name}>{label}</span>
    <div className="settings-choices">
      {(Object.keys(options) as T[]).map((key) =>
        <label key={key}>
          <input type="radio" name={name} checked={value === key} onChange={() => change(key)} />
          <span>{options[key]}</span>
        </label>)}
    </div>
  </div>;
}

export function SwitchRow({ label, checked, change }: { label: string; checked: boolean; change: (value: boolean) => void }) {
  return <label className="settings-row">
    <span>{label}</span>
    <input type="checkbox" role="switch" checked={checked} onChange={(event) => change(event.target.checked)} />
  </label>;
}

