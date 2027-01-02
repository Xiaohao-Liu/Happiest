import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { layoutRect } from "./workbench-scale";
import type { Preference } from "./settings-preferences";

export function ChoiceRow<T extends string>({ label, value, options, change, preference }: {
  label: string; value: T; options: Record<T, string>; change: (value: T) => void; preference?: Preference;
}) {
  const name = useId();
  return <div className="settings-row" role="group" aria-labelledby={name} data-preference={preference}>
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

export function SwitchRow({ label, checked, change, preference }: { label: string; checked: boolean; change: (value: boolean) => void; preference?: Preference }) {
  return <label className="settings-row" data-preference={preference}>
    <span>{label}</span>
    <input type="checkbox" role="switch" checked={checked} onChange={(event) => change(event.target.checked)} />
  </label>;
}


/** Keep a selected category visible without moving focus from an external control. */
export function SettingsNav({ label, value, tied, children }: {
  label: string; value: string; tied?: boolean; children: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const nav = ref.current!;
    const active = nav.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!active) return;
    function reveal() {
      const bounds = layoutRect(nav);
      const item = layoutRect(active!);
      if (!bounds.width) return;
      if (item.right > bounds.right - 6) nav.scrollLeft += item.right - bounds.right + 6;
      else if (item.left < bounds.left + 6) nav.scrollLeft -= bounds.left - item.left + 6;
    }
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(nav);
    for (const child of nav.children) observer.observe(child);
    return () => observer.disconnect();
  }, [value, label]);
  return <nav ref={ref} className={"settings-nav" + (tied ? " tied-settings-nav" : "")} aria-label={label}
    onClickCapture={event => {
      // Safari does not focus a clicked button. Avoid leaving focus in the pane being hidden.
      (event.target as Element).closest("button")?.focus({ preventScroll: true });
    }}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.altKey || event.metaKey || event.ctrlKey) return;
      const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
      const index = buttons.indexOf(event.target as HTMLButtonElement);
      if (index === -1) return;
      const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
        : event.key === "ArrowLeft" ? (index + buttons.length - 1) % buttons.length
          : event.key === "ArrowRight" ? (index + 1) % buttons.length : -1;
      if (next < 0) return;
      event.preventDefault();
      event.stopPropagation();
      buttons[next].click();
    }}>{children}</nav>;
}
