import { History } from "lucide-react";
import { useRef } from "react";
import { shortcutAria, shortcutText } from "./workbench-shortcuts";
import { uiText } from "./ui-language";

export function MacTerminalResume({ binding, disabled, onResume }: {
  binding?: string | null; disabled: boolean; onResume: () => Promise<void>;
}) {
  const pending = useRef(false);
  async function run() {
    if (disabled || pending.current) return;
    pending.current = true;
    try { await onResume(); }
    finally { pending.current = false; }
  }
  const label = uiText("继续历史会话", "Resume conversation");
  return <button type="button" className="icon-button" aria-label={label}
    title={binding ? label + " · " + shortcutText(binding) : label} aria-keyshortcuts={shortcutAria(binding)}
    onClick={() => void run()} disabled={disabled}><History aria-hidden="true" /></button>;
}
