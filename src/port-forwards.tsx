import { uiText } from "./ui-language";
import { ArrowUpRight, Pencil, Plus } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { invoke } from "./native";
import { pollWhileVisible } from "./activity-state";
import { keepUnchanged } from "./polling-value";
import type { Forward } from "./port-links";

function describe(error: unknown) {
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return typeof error === "string" ? error : uiText("端口转发操作失败。", "Port forwarding failed.");
}

export function PortForwards({ machineId, onOpenWebLink, onForwardRenamed }: {
  machineId: string;
  onOpenWebLink?: (url: string, forward: Forward) => Promise<void>;
  onForwardRenamed?: (forward: Forward) => void;
}) {
  const [forwards, setForwards] = useState<Forward[]>([]);
  const [remote, setRemote] = useState("");
  const [local, setLocal] = useState("");
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const revision = useRef(0);

  useEffect(() => {
    let mounted = true;
    let pending = false;
    const refresh = async () => {
      if (pending || busyRef.current || document.visibilityState !== "visible") return;
      pending = true;
      const before = revision.current;
      try {
        const list = await invoke<Forward[]>("list_port_forwards", { machineId });
        if (mounted && before === revision.current) setForwards((current) => keepUnchanged(current, list));
      } catch (error) {
        if (mounted && before === revision.current) setError(describe(error));
      } finally {
        pending = false;
      }
    };
    const stop = pollWhileVisible(refresh, 2500);
    return () => { mounted = false; stop(); };
  }, [machineId]);

  async function change(action: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    revision.current += 1;
    setError("");
    setBusy(true);
    try { await action(); }
    catch (error) { setError(describe(error)); }
    finally { busyRef.current = false; setBusy(false); }
  }

  function add(event: FormEvent) {
    event.preventDefault();
    void change(async () => {
      const forward = await invoke<Forward>("start_port_forward", {
        machineId, remotePort: Number(remote), localPort: local ? Number(local) : 0, name: name.trim() || null,
      });
      setForwards((items) => [...items.filter((item) => item.id !== forward.id), forward]
        .sort((a, b) => a.localPort - b.localPort));
      setRemote("");
      setLocal("");
      setName("");
    });
  }

  function rename(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    void change(async () => {
      const forward = await invoke<Forward>("rename_port_forward", { id: editing.id, name: editing.name.trim() || null });
      setForwards((items) => items.map((item) => item.id === forward.id ? forward : item));
      onForwardRenamed?.(forward);
      setEditing(undefined);
    });
  }

  function stop(id: string) {
    void change(async () => {
      await invoke("stop_port_forward", { id });
      setForwards((items) => items.filter((item) => item.id !== id));
    });
  }

  function retry(id: string) {
    void change(async () => {
      const forward = await invoke<Forward>("retry_port_forward", { id });
      setForwards((items) => items.map((item) => item.id === id ? forward : item));
    });
  }

  function open(forward: Forward) {
    setError("");
    const url = `http://127.0.0.1:${forward.localPort}`;
    void (onOpenWebLink ? onOpenWebLink(url, forward) : invoke("open_web_link", { url }))
      .catch((error) => setError(describe(error)));
  }

  return <section className="port-forwards" aria-label={uiText("端口转发", "Port forwarding")}>
    <form className="port-forward-form" onSubmit={add}>
      <label>{uiText("名称", "Name")}<input maxLength={60} placeholder={uiText("可选", "Optional")} value={name}
        onChange={(event) => setName(event.target.value)} disabled={busy} /></label>
      <label>{uiText("机器端口", "Machine port")}<input type="number" min={1} max={65535} required inputMode="numeric" placeholder="3000"
        value={remote} onChange={(event) => setRemote(event.target.value)} disabled={busy} /></label>
      <label>{uiText("本机端口", "Local port")}<input type="number" min={1} max={65535} inputMode="numeric" placeholder={uiText("自动分配", "Automatic")}
        value={local} onChange={(event) => setLocal(event.target.value)} disabled={busy} /></label>
      <button className="primary" disabled={busy || !remote}><Plus aria-hidden="true" />{uiText("添加转发", "Add forward")}</button>
    </form>
    {error && <p className="detail-inline-error" role="alert">{error}</p>}
    <p className="file-origin">{uiText("通过 SSH 访问这台机器的 127.0.0.1，转发地址仅供本设备访问。", "Access this machine’s 127.0.0.1 over SSH. The forwarded address is available on this device only.")}</p>
    {forwards.map((forward) => <article className="port-forward" key={forward.id}>
      <div>{forward.name && <strong>{forward.name}</strong>}<code>127.0.0.1:{forward.localPort}</code><small>{uiText("机器", "Machine")} {forward.remoteHost || "127.0.0.1"} · {forward.remotePort}</small></div>
      {forward.active
        ? <button type="button" className="icon-button" aria-label={(onOpenWebLink ? uiText("预览端口 ", "Preview port ") : uiText("在浏览器打开本机端口 ", "Open local port in browser ")) + forward.localPort}
          title={onOpenWebLink ? uiText("在右侧预览", "Preview on the right") : uiText("在浏览器打开", "Open in browser")} onClick={() => open(forward)}><ArrowUpRight /></button>
        : <button type="button" disabled={busy} onClick={() => retry(forward.id)}>{uiText("重试", "Retry")}</button>}
      <button type="button" className="icon-button" aria-label={`重命名转发 ${forward.localPort}`} title={uiText("重命名转发", "Rename forward")}
        disabled={busy} onClick={() => setEditing({ id: forward.id, name: forward.name ?? "" })}><Pencil /></button>
      <button type="button" disabled={busy} title={uiText("移除转发配置", "Remove forward configuration")}
        onClick={() => stop(forward.id)}>{forward.active ? uiText("停止", "Stop") : uiText("移除", "Remove")}</button>
      {editing?.id === forward.id && <form className="port-forward-rename" onSubmit={rename}>
        <input aria-label={uiText("编辑转发名称", "Edit forward name")} autoFocus maxLength={60} value={editing.name} disabled={busy}
          onChange={(event) => setEditing({ id: forward.id, name: event.target.value })} />
        <button type="button" onClick={() => setEditing(undefined)} disabled={busy}>{uiText("取消", "Cancel")}</button>
        <button className="primary" disabled={busy}>{uiText("保存", "Save")}</button>
      </form>}
      {forward.error && <p className="detail-inline-error" role="status">{forward.error}</p>}
    </article>)}
  </section>;
}
