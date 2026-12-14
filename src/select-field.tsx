import { Check, ChevronDown, Search, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { uiText } from "./ui-language";
import { interfaceScale, layoutRect } from "./workbench-scale";

type Option = { value: string | number; label: string; description?: string; keywords?: string; disabled?: boolean };
type SelectFieldProps = {
  label: string; value: string | number; options: Option[]; onChange: (value: string) => void;
  icon?: LucideIcon; placeholder?: string; search?: string; empty?: string; disabled?: boolean;
};

function folded(text: string) { return text.normalize("NFKC").toLocaleLowerCase(); }

export function SelectField({ icon: Icon, label, value, options, onChange, placeholder, search, empty, disabled }: SelectFieldProps) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<string>();
  const selected = options.find((option) => String(option.value) === String(value));
  const terms = folded(query).trim().split(/\s+/).filter(Boolean);
  const visible = options.filter((option) => terms.every((term) =>
    folded(option.label + " " + (option.keywords ?? "")).includes(term)));
  const enabled = visible.filter((option) => !option.disabled);
  const highlighted = enabled.find((option) => String(option.value) === active) ?? enabled[0];
  const optionId = (option: Option) => id + "-option-" + encodeURIComponent(String(option.value));
  const activeId = highlighted ? optionId(highlighted) : undefined;

  function place() {
    if (!panel.current || !trigger.current) return;
    const rect = layoutRect(trigger.current);
    const scale = interfaceScale();
    const width = window.innerWidth / scale;
    const height = (window.visualViewport?.height ?? window.innerHeight) / scale;
    const minWidth = Math.min(Math.max(search ? 280 : 180, rect.width), width - 16);
    const above = rect.top - 12;
    const below = height - rect.bottom - 12;
    const up = below < 260 && above > below;
    const left = trigger.current.closest(".settings-row") ? rect.right - minWidth : rect.left;
    Object.assign(panel.current.style, {
      left: Math.max(8, Math.min(left, width - minWidth - 8)) + "px",
      top: up ? "auto" : rect.bottom + 4 + "px",
      bottom: up ? height - rect.top + 4 + "px" : "auto",
      width: minWidth + "px",
      maxHeight: Math.min(320, Math.max(0, up ? above : below)) + "px",
    });
  }

  function close(restore: boolean) {
    panel.current?.hidePopover();
    if (restore) trigger.current?.focus({ preventScroll: true });
  }
  function choose(option: Option) {
    if (option.disabled || disabled) return;
    close(true);
    onChange(String(option.value));
  }
  function navigate(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === "Tab") {
      close(true);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp" ||
        (!search && (event.key === "Home" || event.key === "End"))) {
      event.preventDefault();
      const index = highlighted ? enabled.indexOf(highlighted) : -1;
      const next = event.key === "Home" ? enabled[0] : event.key === "End" ? enabled.at(-1)
        : enabled[Math.max(0, Math.min(enabled.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)))];
      if (next) setActive(String(next.value));
    } else if (event.key === "Enter" || (!search && event.key === " ")) {
      event.preventDefault();
      if (highlighted) choose(highlighted);
    } else if (!search && event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
      const match = enabled.find((option) => folded(option.label).startsWith(folded(event.key)));
      if (match) setActive(String(match.value));
    }
  }

  useEffect(() => {
    if (!open) return;
    const viewport = window.visualViewport;
    window.addEventListener("resize", place);
    viewport?.addEventListener("resize", place);
    return () => {
      window.removeEventListener("resize", place);
      viewport?.removeEventListener("resize", place);
    };
  }, [open, search]);
  useEffect(() => {
    if (open && activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [open, activeId]);
  useEffect(() => { if (disabled) close(false); }, [disabled]);

  return <div className="select-field">
    <button ref={trigger} type="button" className="select-trigger" aria-label={label + (selected ? " · " + selected.label : "")}
      title={selected?.label} aria-haspopup="listbox" aria-expanded={open} aria-controls={id + "-list"}
      disabled={disabled || !options.length} popoverTarget={id} onClick={place}
      onKeyDown={(event) => {
        if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
          event.preventDefault();
          event.currentTarget.click();
        }
      }}>
      {Icon && <Icon className="select-icon" aria-hidden="true" />}
      <span className="select-value" data-placeholder={!selected || undefined}>{selected?.label ?? placeholder ?? uiText("请选择", "Select an option")}</span>
      <ChevronDown className="select-chevron" aria-hidden="true" />
    </button>
    <div ref={panel} id={id} popover="auto" className="select-menu" onKeyDown={navigate}
      onToggle={(event) => {
        const shown = event.newState === "open";
        setOpen(shown);
        setQuery("");
        setActive(String(value));
        if (shown) {
          place();
          (input.current ?? list.current)?.focus({ preventScroll: true });
        }
      }}>
      {search && <div className="select-search">
        <Search aria-hidden="true" />
        <input ref={input} type="search" role="combobox" aria-label={search} aria-autocomplete="list" aria-expanded={open}
          aria-controls={id + "-list"} aria-activedescendant={activeId} placeholder={search} value={query}
          onChange={(event) => { setQuery(event.target.value); setActive(undefined); }} />
      </div>}
      <ul ref={list} id={id + "-list"} className="select-options" role="listbox" aria-label={label}
        aria-activedescendant={!search ? activeId : undefined} tabIndex={search ? undefined : -1}>
        {visible.map((option) => <li key={option.value} id={optionId(option)} role="option"
          aria-selected={String(option.value) === String(value)} aria-disabled={option.disabled || undefined}
          data-active={option === highlighted || undefined} onPointerMove={() => { if (!option.disabled) setActive(String(option.value)); }}
          onMouseDown={(event) => event.preventDefault()} onClick={() => choose(option)}>
          <span className="select-option-copy"><span>{option.label}</span>{option.description && <small>{option.description}</small>}</span>
          {String(option.value) === String(value) && <Check className="select-check" aria-hidden="true" />}
        </li>)}
      </ul>
      {!visible.length && <p role="status" className="select-empty">{empty ?? uiText("没有匹配的选项", "No matching options")}</p>}
    </div>
  </div>;
}
