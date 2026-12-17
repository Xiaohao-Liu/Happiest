import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Channel, invoke } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { Cloud } from "lucide-react";
import type { Profile } from "./machines";
import { PluginDetail, PluginEntry } from "./plugin-settings";
import { uiText } from "./ui-language";
import { pairInBrowser } from "./very-happy-pairing";
import { VeryHappy, encode, type Account, type Request } from "./very-happy-client";

type Machine = { id: string; active: boolean; name: string; locked?: boolean };
type Status = { fingerprint?: string; machines: Machine[]; connected: boolean; pending: boolean; error: string };
const empty: Status = { machines: [], connected: false, pending: false, error: "" };
const listeners = new Set<() => void>();
let status = empty;
let browserLogin: AbortController | undefined;
let client: VeryHappy | undefined;
const previews = new Map<string, Terminal>();
const remember = "happiest.veryHappy.enabled";
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);
function update(next: Status) {
  status = next;
  listeners.forEach(listener => listener());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

type Event = { machine: string; request?: string; payload: Request };
async function account(action: "restore" | "login" | "logout" | "google", username?: string, password?: string) {
  if (status.pending) return;
  update({ ...status, pending: true, error: "" });
  let next: VeryHappy | undefined;
  try {
    let pairing;
    if (action === "google") {
      const controller = new AbortController();
      browserLogin = controller;
      try {
        pairing = await pairInBrowser(controller.signal, fingerprint => update({ ...status, fingerprint }));
        controller.signal.throwIfAborted();
      } catch (error) {
        if (controller.signal.aborted) { update(empty); return; }
        throw error;
      } finally {
        browserLogin = undefined;
        update({ ...status, fingerprint: undefined });
      }
    }
    const auth = await invoke<Account>("vh_account", { action: pairing ? "paired" : action, username, password, pairing });
    const events = new Channel<Event>();
    if (action === "logout") {
      client?.dispose();
      client = undefined;
      localStorage.removeItem(remember);
      await invoke("vh_bind", { ids: [], events });
      update(empty);
      return;
    }
    localStorage.setItem(remember, "1");
    const connection = new VeryHappy(auth.token, async (id, data) => {
      const terminal = previews.get(id);
      if (terminal) {
        if (data === undefined) terminal.writeln("\r\n[Disconnected]");
        else terminal.write(Uint8Array.from(atob(data), c => c.charCodeAt(0)));
      } else await invoke("vh_output", { id, data });
    });
    next = connection;
    const machines = await connection.connect(auth);
    events.onmessage = async ({ machine, request, payload }) => {
      let value: unknown = null;
      let error: string | undefined;
      try { value = await connection.handle(machine, payload); }
      catch (reason) { error = errorMessage(reason); }
      if (request) await invoke("vh_reply", { request, value, error });
    };
    await invoke("vh_bind", { ids: machines.filter(m => !m.locked).map(m => m.id), events });
    client?.dispose();
    client = connection;
    update({ machines, pending: false, connected: true, error: "" });
  } catch (error) {
    next?.dispose();
    update({ ...status, pending: false, error: errorMessage(error) });
  }
}

export function useVeryHappy(enabled: boolean, publish: (profiles: Profile[]) => void) {
  const current = useRef(publish);
  current.current = publish;
  useEffect(() => {
    if (!enabled) return;
    let previous = status.machines;
    const stop = subscribe(() => {
      if (previous === status.machines) return;
      previous = status.machines;
      current.current(previous.filter(m => !m.locked).map(m => ({
        veryHappy: m.id, name: m.name, host: m.name, username: "Very Happy", port: "", remembered: false,
      })));
    });
    if (localStorage.getItem(remember)) void account("restore");
    const onStorage = (event: StorageEvent) => {
      if (event.key !== remember) return;
      if (event.newValue) void account("restore");
      else {
        client?.dispose();
        client = undefined;
        update(empty);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => { stop(); window.removeEventListener("storage", onStorage); };
  }, [enabled]);
}

export function VeryHappyEntry({ open }: { open: () => void }) {
  const state = useSyncExternalStore(subscribe, () => status);
  return <PluginEntry icon={Cloud} name="Very Happy" open={open} status={state.connected
    ? uiText("已连接", "Connected") : uiText("登录并访问已有机器", "Sign in to existing machines")} />;
}

type Target = { machine: string; id: string; label: string; tmux?: { id: string; name: string } };
function TerminalView({ target }: { target: Target }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const connection = client;
    if (!connection || !ref.current) return;
    const terminal = new Terminal({ fontSize: 12, disableStdin: true });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(ref.current);
    fit.fit();
    const id = target.id;
    previews.set(id, terminal);
    let closed = false;
    let pending = Promise.resolve();
    const send = (op: string, data?: string) => connection.handle(target.machine, {
      op, terminalId: id, cols: terminal.cols, rows: terminal.rows, existing: !target.tmux, attachTmux: target.tmux, data,
    } as Request);
    const observer = new ResizeObserver(() => fit.fit());
    const fail = (e: unknown) => { if (!closed) terminal.writeln(errorMessage(e)); };
    void send("open").then(() => {
      if (closed) return send("close");
      terminal.options.disableStdin = false;
      terminal.onData(text => {
        pending = pending.then(() => send("input", encode(new TextEncoder().encode(text)))).then(() => {}).catch(fail);
      });
      terminal.onResize(() => void send("resize").catch(fail));
      observer.observe(ref.current!);
      terminal.focus();
    }).catch(fail);
    return () => {
      closed = true;
      observer.disconnect();
      if (!terminal.options.disableStdin) void send("close").catch(() => {});
      previews.delete(id);
      terminal.dispose();
    };
  }, [target]);
  return <div ref={ref} style={{ height: "46vh", overflow: "hidden" }} />;
}

export function VeryHappySettings({ close }: { close: () => void }) {
  const state = useSyncExternalStore(subscribe, () => status);
  const browsing = useRef(0);
  const [targets, setTargets] = useState<Target[]>();
  const [active, setActive] = useState<Target>();
  const [error, setError] = useState("");
  async function browse(machine: string) {
    const revision = ++browsing.current;
    setError("");
    setTargets(undefined);
    try {
      const connection = client!;
      const [{ terminals }, { sessions }] = await Promise.all([
        connection.rpc(machine, "list-terminals", {}),
        connection.rpc(machine, "list-tmux-sessions", {}).catch(() => ({ sessions: [] })),
      ]);
      if (revision !== browsing.current || connection !== client) return;
      setTargets([
        ...terminals.map((item: {id: string; title?: string}) => ({ machine, id: item.id, label: item.title || item.id })),
        ...sessions.map((tmux: {id: string; name: string}) => ({ machine, tmux, id: crypto.randomUUID(), label: "tmux · " + tmux.name })),
      ]);
    } catch (e) { setError(errorMessage(e)); }
  }
  return <PluginDetail close={close}>
    <section className="plugin-card">
      <h3>Very Happy</h3>
      {!state.connected ? <form onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void account("login", String(form.get("username")), String(form.get("password")));
        event.currentTarget.reset();
      }}>
        <p className="settings-note">{uiText("登录 veryhappy.dev，凭证存入 Mac 钥匙串。本机不会注册为机器。", "Sign in to veryhappy.dev. Credentials stay in Keychain. This Mac won't be registered.")}</p>
        {state.fingerprint ? <div>
          <p role="status" className="settings-note">{uiText(
            "请在浏览器选择 Google 登录，核对指纹后批准连接。已登录时可直接批准。",
            "Sign in with Google in the browser, then verify the fingerprint and approve. If signed in, approve directly.")} <code>{state.fingerprint}</code></p>
          <button type="button" onClick={() => browserLogin?.abort()}>{uiText("取消授权", "Cancel sign-in")}</button>
        </div> : <button type="button" disabled={state.pending} onClick={() => void account("google")}>
          {uiText("使用 Google 登录", "Continue with Google")}
        </button>}
        <label className="settings-row">{uiText("用户名", "Username")}<input name="username" autoComplete="username" required /></label>
        <label className="settings-row">{uiText("密码", "Password")}<input type="password" name="password" autoComplete="current-password" required /></label>
        <button disabled={state.pending} className="primary">{uiText("登录", "Sign in")}</button>
      </form> : active ? <>
        <button type="button" onClick={() => setActive(undefined)}>{uiText("断开终端", "Detach")}</button>
        <TerminalView target={active} />
      </> : <>
        <p className="settings-note">{uiText("在工作台的机器列表启动 Agent 并使用 Tied。点击下方机器查看已有终端。", "Start agents and use Tied from the workbench machine list. Select a machine below to view existing terminals.")}</p>
        {state.machines.map(machine => <button key={machine.id} type="button" className="settings-row"
          disabled={!machine.active} onClick={() => void browse(machine.id)}>{machine.name}
          <small>{machine.locked ? uiText("无法解密", "Locked") : machine.active ? uiText("在线", "Online") : uiText("离线", "Offline")}</small></button>)}
        {targets?.map(target => <button className="settings-row" type="button" key={target.id} onClick={() => setActive(target)}>{target.label}</button>)}
        {targets?.length === 0 && <p>{uiText("暂无终端", "No terminals")}</p>}
      </>}
      {!active && localStorage.getItem(remember) && <div className="settings-actions">
        <button type="button" disabled={state.pending} onClick={() => {
          setTargets(undefined);
          void account("restore");
        }}>{uiText("重新连接并刷新机器", "Reconnect and refresh machines")}</button>
        <button type="button" disabled={state.pending} onClick={() => {
          setTargets(undefined);
          void account("logout");
        }}>{uiText("退出并清除凭证", "Sign out and remove credentials")}</button>
      </div>}
      {(state.error || error) && <p role="alert" className="form-error">{state.error || error}</p>}
    </section>
  </PluginDetail>;
}
