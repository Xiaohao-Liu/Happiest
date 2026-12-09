import { CircleAlert, Copy, RefreshCw } from "lucide-react";
import { useRef, useState } from "react";
import { uiText } from "./ui-language";

export function TmuxInstallPanel({ machineName, command, busy, onRefresh }: {
  machineName: string;
  command: string | null;
  busy: boolean;
  onRefresh: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [copyStatus, setCopyStatus] = useState("");
  async function copyCommand() {
    if (!command) return;
    try {
      await navigator.clipboard.writeText(command);
      setCopyStatus(uiText("已复制", "Copied"));
    } catch {
      inputRef.current?.select();
      setCopyStatus(document.execCommand("copy") ? uiText("已复制", "Copied") : uiText("复制失败", "Copy failed"));
    }
  }
  return (
    <section className="setup-panel" aria-labelledby="tmux-title">
      <span className="empty-icon warning"><CircleAlert aria-hidden="true" /></span>
      <h2 id="tmux-title">{uiText("这台机器缺少 tmux", "tmux is missing on this machine")}</h2>
      <p>在 {machineName} 上安装 tmux 后，即可启动和接回会话。</p>
      {command && (
        <div className="command-field">
          <input ref={inputRef} aria-label={uiText("tmux 安装命令", "tmux install command")} readOnly
            value={command} onFocus={(event) => event.currentTarget.select()} />
          <button className="icon-button" aria-label={uiText("复制命令", "Copy command")} title={uiText("复制命令", "Copy command")}
            onClick={() => void copyCommand()}><Copy /></button>
        </div>
      )}
      <div className="setup-actions">
        <button className="primary" disabled={busy} onClick={onRefresh}>
          <RefreshCw aria-hidden="true" /> {uiText("重新检测", "Check again")}
        </button>
        {copyStatus && <span role="status">{copyStatus}</span>}
      </div>
    </section>
  );
}
