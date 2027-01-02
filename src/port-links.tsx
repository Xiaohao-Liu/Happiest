import { uiText } from "./ui-language";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowUpRight } from "lucide-react";
import { invoke } from "./native";
import type { OpenWebLink } from "./web-preview";

export type Forward = {
  id: string; localPort: number; remotePort: number; remoteHost: string; name: string | null; active: boolean; error: string | null;
};

export type LoopbackLink = { url: string; remoteHost: string; remotePort: number };

export function loopbackLink(text: string): LoopbackLink | undefined {
  let url: URL;
  try { url = new URL(text); }
  catch { return; }
  if (url.username || url.password || url.port === "0" || (url.protocol !== "http:" && url.protocol !== "https:")) return;
  const remoteHost = url.hostname.replace(/\.$/, "").replace(/^\[(.+)\]$/, "$1");
  if (remoteHost !== "localhost" && remoteHost !== "::1" && !remoteHost.startsWith("127.")) return;
  // URL's parser canonicalizes IPv4, but an ordinary domain can also begin with 127.
  if (remoteHost.startsWith("127.") && !/^127(?:\.\d{1,3}){3}$/.test(remoteHost)) return;
  return { url: url.href, remoteHost, remotePort: Number(url.port || (url.protocol === "https:" ? 443 : 80)) };
}

function localUrl(link: LoopbackLink, port: number) {
  const url = new URL(link.url);
  url.hostname = link.remoteHost === "localhost" ? "localhost" : "127.0.0.1";
  url.port = String(port);
  return url.href;
}

function matchingForward(list: Forward[], link: LoopbackLink) {
  return list.find((item) => item.remotePort === link.remotePort && item.remoteHost === link.remoteHost)
    ?? (link.remoteHost === "localhost"
      ? list.find((item) => item.remotePort === link.remotePort && item.remoteHost === "127.0.0.1")
      : undefined);
}

export function PortLinkPrompt({ machineId, machineName, link: initial, onBusy, close, onOpen, onOpened }: {
  machineId: string; machineName: string; link: LoopbackLink; onBusy: (busy: boolean) => void; close: () => void;
  onOpen?: OpenWebLink;
  onOpened?: (url: string) => void;
}) {
  const [draft, setDraft] = useState(initial.url);
  const link = loopbackLink(draft.trim());
  const [forwards, setForwards] = useState<Forward[]>([]);
  const existing = link && matchingForward(forwards, link);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [name, setName] = useState("");

  useEffect(() => {
    let current = true;
    void invoke<Forward[]>("list_port_forwards", { machineId }).then((list) => {
      if (current) setForwards(list);
    }).catch(() => {}).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [machineId]);

  async function open(event: FormEvent) {
    event.preventDefault();
    if (loading || working || !link) return;
    setWorking(true);
    onBusy(true);
    setError("");
    try {
      // Refresh before binding in case another view created or stopped a tunnel.
      const current = matchingForward(await invoke<Forward[]>("list_port_forwards", { machineId }), link);
      const forward = current
        ? current.active ? current : await invoke<Forward>("retry_port_forward", { id: current.id })
        : await invoke<Forward>("start_port_forward", {
          machineId, remotePort: link.remotePort, remoteHost: link.remoteHost, localPort: 0, name: name.trim() || null,
        });
      setForwards(list => [forward, ...list.filter(item => item.id !== forward.id)]);
      if (forward.active === false) throw Error(forward.error || uiText("转发未启动。", "Forward unavailable."));
      const url = localUrl(link, forward.localPort);
      const submitter = (event.nativeEvent as SubmitEvent).submitter;
      if (onOpen) await onOpen(url, submitter instanceof HTMLButtonElement && submitter.value === "window" ? "window" : "preview",
        { machineId, machineName, forward, originalUrl: link.url, forwardedUrl: url });
      else await invoke("open_web_link", { url });
      onOpened?.(link.url);
      close();
    } catch (error) {
      setError(typeof error === "string" ? error : error && typeof error === "object" && "message" in error
        ? String(error.message) : uiText("无法打开机器上的链接。", "Could not open the link on the machine."));
    } finally {
      setWorking(false);
      onBusy(false);
    }
  }

  return <form onSubmit={(event) => void open(event)}>
    <label>{uiText(`${machineName} 上的地址`, `Address on ${machineName}`)}
      <input className="forward-link-address" value={draft} disabled={working} spellCheck={false}
        autoCapitalize="none" autoCorrect="off" aria-invalid={!link} onChange={event => { setDraft(event.target.value); setError(""); }} />
    </label>
    {!link && <p className="form-error" role="alert">{uiText("请输入有效的本地服务地址，例如 http://localhost:3000。", "Enter a local service URL such as http://localhost:3000.")}</p>}
    {existing
      ? <p className="form-hint">{uiText(`使用已有转发 ${existing.name ?? ""}（本机端口 ${existing.localPort}）。`, `Using existing forward ${existing.name ?? ""} on local port ${existing.localPort}.`)}</p>
      : !loading && <label>{uiText("转发名称（可选）", "Forward name (optional)")}<input maxLength={60} value={name} onChange={(event) => setName(event.target.value)} disabled={working} /></label>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <footer className="dialog-actions">
      <button type="button" onClick={close} disabled={working}>{uiText("取消", "Cancel")}</button>
      {onOpen && <button type="submit" value="window" disabled={loading || working || !link}>{uiText("独立窗口", "Separate window")}</button>}
      <button className="primary" disabled={loading || working || !link}><ArrowUpRight aria-hidden="true" />
        {loading ? uiText("正在检查转发", "Checking port forwards") : working ? uiText("正在打开", "Opening") : onOpen ? uiText("在右侧预览", "Preview on the right")
          : existing ? uiText("使用转发并打开", "Use forwarding and open") : uiText("绑定并打开", "Forward and open")}
      </button>
    </footer>
  </form>;
}
