import { Check, ChevronDown, Search } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { designTargetSections, type DesignTarget } from "./design-targets";
import { uiText } from "./ui-language";

/** Chooses the session a design request goes to. Opens inline (never over the native preview) and searches
 * by session, role, machine, space and group, listed in the sidebar's order. */
export function DesignTargetPicker({ targets, value, onChange, onOpenChange, disabled }: {
  targets: DesignTarget[]; value: string; onChange: (key: string) => void; onOpenChange?: (open: boolean) => void; disabled?: boolean;
}) {
  const [open, setExpanded] = useState(false);
  function setOpen(next: boolean) {
    setExpanded(next);
    onOpenChange?.(next);
  }
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useId();
  const sections = useMemo(() => designTargetSections(targets, query), [targets, query]);
  const flat = sections.flatMap(({ groups }) => groups.flatMap(({ items }) => items));
  const selected = targets.find(({ key }) => key === value);

  function choose(key: string) {
    onChange(key);
    setOpen(false);
    setQuery("");
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => flat.length ? (index + (event.key === "ArrowDown" ? 1 : flat.length - 1)) % flat.length : 0);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const target = flat[Math.min(active, flat.length - 1)];
      if (target) choose(target.key);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  }

  const label = (target: DesignTarget) => [target.space, target.group, target.tie ? undefined : target.detail].filter(Boolean).join(" › ");
  let index = -1;
  return <div className="design-target-picker" data-open={open || undefined}>
    <button type="button" className="design-target-button" aria-expanded={open} aria-controls={open ? list : undefined} disabled={disabled}
      title={selected ? [selected.title, label(selected)].filter(Boolean).join(" · ") : undefined}
      aria-label={uiText("目标会话", "Target session") + (selected ? ": " + selected.title : "")}
      onClick={() => { setOpen(!open); setActive(Math.max(0, flat.findIndex(({ key }) => key === value))); requestAnimationFrame(() => input.current?.focus()); }}>
      <span className="design-target-title">{selected?.title ?? uiText("选择会话", "Choose a session")}</span>
      {selected && <span className="design-target-context">{label(selected)}</span>}
      <ChevronDown aria-hidden="true" />
    </button>
    {open && <div className="design-target-menu">
      <label className="design-target-search">
        <Search aria-hidden="true" />
        <input ref={input} value={query} role="combobox" aria-expanded="true" aria-controls={list} aria-autocomplete="list"
          aria-activedescendant={flat.length ? list + "-" + Math.min(active, flat.length - 1) : undefined}
          placeholder={uiText("搜索会话、角色、空间或分组", "Search sessions, roles, spaces or groups")}
          aria-label={uiText("搜索目标会话", "Search target sessions")}
          onChange={(event) => { setQuery(event.target.value); setActive(0); }} onKeyDown={onKeyDown} />
      </label>
      <div id={list} role="listbox" className="design-target-list" aria-label={uiText("会话", "Sessions")}>
        {!flat.length && <p className="design-target-empty">{targets.length ? uiText("没有匹配的会话。", "No matching sessions.")
          : uiText("还没有可发送的会话。", "No sessions to send to yet.")}</p>}
        {sections.map((space) => <div key={space.space} role="group" aria-label={space.space || uiText("空间", "Space")}>
          {space.space && <div className="design-target-space" aria-hidden="true">{space.space}</div>}
          {space.groups.map((group) => <div key={group.group} role="group" aria-label={group.group || space.space}>
            {group.group && <div className="design-target-group" aria-hidden="true">{group.group}</div>}
            {group.items.map((target, position) => {
              index++;
              const current = index;
              const tieStarts = target.tie && group.items[position - 1]?.tie !== target.tie;
              return <div key={target.key}>
                {tieStarts && <div className="design-target-tie" aria-hidden="true">{uiText("Tied · ", "Tied · ")}{target.tie}</div>}
                <div id={list + "-" + current} role="option" aria-selected={target.key === value} data-active={current === Math.min(active, flat.length - 1) || undefined}
                  data-tied={target.tie ? "" : undefined} className="design-target-option"
                  onPointerMove={() => setActive(current)} onClick={() => choose(target.key)}>
                  <span className="design-target-title">{target.title}</span>
                  <span className="design-target-context">{target.detail}{target.focused ? " · " + uiText("正在看", "Viewing") : ""}</span>
                  {target.key === value && <Check aria-hidden="true" />}
                </div>
              </div>;
            })}
          </div>)}
        </div>)}
      </div>
    </div>}
  </div>;
}
