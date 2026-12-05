import { Copy, Folder } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { uiText } from "./ui-language";
import type { Agent } from "./agents";

async function writeClipboard(value: string, button: HTMLButtonElement) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const field = document.createElement("textarea");
    field.value = value;
    field.readOnly = true;
    field.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none";
    (button.closest("dialog, [popover]") ?? document.body).append(field);
    try {
      field.focus({ preventScroll: true });
      field.select();
      if (!document.execCommand("copy")) throw new Error("Clipboard unavailable");
    } finally {
      field.remove();
      button.focus({ preventScroll: true });
    }
  }
}

function CopyActionButton({ value, label, unavailableLabel, icon, iconOnly = false }: {
  value?: string; label: string; unavailableLabel?: string; icon: ReactNode; iconOnly?: boolean;
}) {
  const [status, setStatus] = useState<"idle" | "copied" | "error">("idle");
  useEffect(() => {
    if (status === "idle") return;
    const timer = window.setTimeout(() => setStatus("idle"), 2200);
    return () => window.clearTimeout(timer);
  }, [status]);
  if (!value) {
    if (iconOnly) return null;
    const hint = unavailableLabel ?? label;
    return <button type="button" disabled title={hint} aria-label={hint}>
      {icon}
      <span>{label}</span>
    </button>;
  }
  const feedback = status === "copied" ? uiText("已复制", "Copied")
    : status === "error" ? uiText("复制失败", "Copy failed") : label;
  return <button type="button" className={iconOnly ? "icon-button" : undefined} title={feedback + " · " + value}
    aria-label={status === "idle" ? label : feedback} onClick={(event) => {
      void writeClipboard(value, event.currentTarget).then(() => setStatus("copied"), () => setStatus("error"));
    }}>
    {icon}
    {iconOnly ? status !== "idle" && <span className="copy-id-feedback" role="status">{feedback}</span>
      : <span aria-live="polite">{feedback}</span>}
  </button>;
}

export function SessionDirectoryCopy({ cwd }: { cwd: string }) {
  return <CopyActionButton value={cwd} label={uiText("复制目录", "Copy directory")} icon={<Folder aria-hidden="true" />} />;
}

export function SessionIdCopy({ id, agent, iconOnly = false }: {
  id?: string; agent: Agent; iconOnly?: boolean;
}) {
  let value = id;
  if (id && agent === "codex") value = "codex://threads/" + encodeURIComponent(id);
  if (id && agent === "antigravity") value = "agy --conversation '" + id.replaceAll("'", "'\\''") + "'";
  return <CopyActionButton value={value} label={uiText("复制 Agent 会话 ID", "Copy agent session ID")}
    unavailableLabel={uiText("尚未识别到原生会话 ID", "Native session ID not available yet")}
    icon={<Copy aria-hidden="true" />} iconOnly={iconOnly} />;
}
