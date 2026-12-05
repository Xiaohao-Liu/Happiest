import { History } from "lucide-react";
import { useEffect, useRef } from "react";

export function MacTerminalResume({ disabled, onResume }: { disabled: boolean; onResume: () => Promise<void> }) {
  const pending = useRef(false);
  async function run() {
    if (disabled || pending.current) return;
    pending.current = true;
    try { await onResume(); }
    finally { pending.current = false; }
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (disabled || event.code !== "KeyR" || !event.metaKey || !event.ctrlKey || event.altKey || event.shiftKey ||
        event.isComposing || event.repeat || document.querySelector("dialog:modal")) return;
      if (event.target instanceof HTMLElement &&
        event.target.closest("input, textarea, select, [contenteditable=true]") &&
        !event.target.classList.contains("xterm-helper-textarea")) return;
      event.preventDefault();
      event.stopPropagation();
      void run();
    }
    window.addEventListener("keydown", shortcut, true);
    return () => window.removeEventListener("keydown", shortcut, true);
  }, [disabled, onResume]);

  return <button type="button" className="icon-button" aria-label="继续历史会话"
    title="继续历史会话 · ⌃⌘R" aria-keyshortcuts="Control+Meta+R"
    onClick={() => void run()} disabled={disabled}><History aria-hidden="true" /></button>;
}
