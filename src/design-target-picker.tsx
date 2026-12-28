import { Check, ChevronDown, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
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
  const [activeKey, setActive] = useState<string>();
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useId();
  const sections = useMemo(() => designTargetSections(targets, query), [targets, query]);
  const flat = sections.flatMap(({ groups }) => groups.flatMap(({ items }) => items));
  const selected = targets.find(({ key }) => key === value);
  // A polling refresh must never silently move the Enter target to another row.
  const active = flat.findIndex(({ key }) => key === activeKey);
  const activeId = active < 0 ? undefined : list + "-" + active;
  useEffect(() => {
    if (open && activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [open, activeId]);
  useEffect(() => {
    if (open && disabled) setOpen(false);
  }, [open, disabled]);

  function dismiss() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  function choose(key: string) {
    if (disabled || !flat.some(item => item.key === key)) return;
    onChange(key);
    dismiss();
    setQuery("");
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || disabled) {
      event.stopPropagation();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const down = event.key === "ArrowDown";
      const next = active < 0 ? (down ? 0 : flat.length - 1) : (active + (down ? 1 : flat.length - 1)) % flat.length;
      setActive(flat[next]?.key);
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      const target = flat[active];
      if (target) choose(target.key);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
    }
  }

  const label = (target: DesignTarget) => [target.space, target.group, target.tie ? undefined : target.detail].filter(Boolean).join(" › ");
  let index = -1;
  return <div className="design-target-picker" data-open={open || undefined}>
    <button type="button" ref={trigger} className="design-target-button" aria-expanded={open} aria-controls={open ? list : undefined} disabled={disabled}
      title={selected ? [selected.title, label(selected)].filter(Boolean).join(" · ") : undefined}
      aria-label={uiText("目标会话", "Target session") + (selected ? ": " + selected.title : "")}
      onClick={() => {
        if (open) return dismiss();
        setActive((flat.find(item => item.key === value) ?? flat[0])?.key);
        setOpen(true);
        requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
      }}>
      <span className="design-target-title">{selected?.title ?? uiText("选择会话", "Choose a session")}</span>
      {selected && <span className="design-target-context">{label(selected)}</span>}
      <ChevronDown aria-hidden="true" />
    </button>
    {open && <div className="design-target-menu">
      <label className="design-target-search">
        <Search aria-hidden="true" />
        <input ref={input} value={query} role="combobox" aria-expanded="true" aria-controls={list} aria-autocomplete="list"
          aria-activedescendant={activeId}
          placeholder={uiText("搜索会话、角色、空间或分组", "Search sessions, roles, spaces or groups")}
          aria-label={uiText("搜索目标会话", "Search target sessions")}
          onChange={(event) => {
            const text = event.target.value;
            setQuery(text);
            setActive(designTargetSections(targets, text)[0]?.groups[0]?.items[0]?.key);
          }} onKeyDown={onKeyDown} />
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
                <div id={list + "-" + current} role="option" aria-selected={target.key === value} data-active={current === active || undefined}
                  data-tied={target.tie ? "" : undefined} className="design-target-option"
                  onPointerMove={() => setActive(target.key)} onClick={() => choose(target.key)}>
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
