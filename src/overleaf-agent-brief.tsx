import { Check, Clipboard } from "lucide-react";
import { useState } from "react";
import { invoke } from "./native";
import { uiText as t } from "./ui-language";
import writingGuide from "../src-tauri/src/overleaf/writing-guide.json";

const contextCommand = 'python3 "$HOME/.cache/happiest/overleaf/happiest-overleaf.py" context';

export function OverleafAgentBriefButton({ compact = false }: { compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);
  const label = copied ? t("已复制，粘贴到 Agent 对话中", "Copied. Paste it into the Agent conversation.")
    : t("复制给 Agent 的项目说明", "Copy project instructions for Agent");

  async function copy() {
    setError(false);
    setCopied(false);
    const text = `${t(
        "我已为当前 Happiest 会话打开 Overleaf 模式。先在本会话运行下面的命令，确认绑定的项目、权限和用法。",
        "I enabled Overleaf mode for this Happiest session. Run the command below in this session to discover the bound project, permissions, and commands.",
      )}\n\n${contextCommand}\n\n${t(
        "你可以查看文件树和读取源码。PDF 编译由用户在 Happiest 中操作。需要修改时，先获取文档的当前版本，再提交建议等我审批。上传或删除文件也需要我审批。相关文件可合并到一批，每个文件分别说明删除理由。",
        "You can list files and read source. The user controls PDF compilation in Happiest. To make a change, read the current document revision, then propose the edit for my approval. Uploads and file deletions also require my approval. Group related deletions and explain the reason for each file.",
      )}\n\n${t("写作协作规范", "Writing collaboration guide")}\n${writingGuide.map(({ zh, en }) => "- " + t(zh, en)).join("\n")}`;
    try {
      await invoke("terminal_clipboard_write", { text }).catch(() => navigator.clipboard.writeText(text));
      setCopied(true);
    } catch {
      setError(true);
    }
  }

  return <>
    <button type="button" className={compact ? "compact overleaf-copy-brief" : "icon-button"} title={label} aria-label={label} onClick={() => void copy()}>
      {copied ? <Check aria-hidden="true" /> : <Clipboard aria-hidden="true" />}
      {compact && <span>{label}</span>}
    </button>
    {copied && !compact && <span role="status" className="overleaf-copy-feedback">{label}</span>}
    {error && <small role="alert">{t("无法复制", "Copy failed")}</small>}
  </>;
}
