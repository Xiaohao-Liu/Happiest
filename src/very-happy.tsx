import { hosted, watchWorkspace, workspaceState, refreshWorkspace, type HostedAccount } from "./workspace-client";
import { workspaceStorage as localStorage } from "./workspace-storage";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Channel } from "@tauri-apps/api/core";
import { invoke } from "./native";
import { Terminal } from "@xterm/xterm";
import { terminalBytes } from "./terminal-bytes";
import { FitAddon } from "@xterm/addon-fit";
import { Cloud } from "lucide-react";
import type { Profile, SessionListing } from "./machines";
import { TmuxInstallPanel } from "./tmux-install-panel";
import { PluginDetail, PluginEntry } from "./plugin-settings";
import { uiText } from "./ui-language";
import { pairInBrowser } from "./very-happy-pairing";
import { VeryHappy, agentSessions, type SessionIndex, encode, type Account, type Request } from "./very-happy-client";

type Machine = { id: string; active: boolean; name: string; locked?: boolean };
type Status = { fingerprint?: string; approvalUrl?: string; access?: "restricted" | "verified";
  machines: Machine[]; connected: boolean; pending: boolean; error: string };
const empty: Status = { machines: [], connected: false, pending: false, error: "" };
const listeners = new Set<() => void>();
let status = empty;
let browserLogin: AbortController | undefined;
let client: VeryHappy | undefined;
const previews = new Map<string, Terminal>();
const remember = "happiest.veryHappy.enabled";
const errorMessage = (error: unknown) => String((error as { message?: string })?.message ?? error);
const admin = () => !hosted() || workspaceState().link?.role === "owner";
let requesting = false;
function remoteAccountStatus(next: HostedAccount) {
  const sameMachines = JSON.stringify(next.machines) === JSON.stringify(status.machines);
  update({ ...next, machines: sameMachines ? status.machines : next.machines,
    error: next.error ? accountError(next.error) : "" });
}
async function remoteAccount(action: string, options: object = {}) {
  requesting = true;
  const events = new Channel<{ fingerprint: string; approvalUrl: string }>(event => {
    if (!requesting || !/^https:\/\/veryhappy\.dev\/terminal\/connect#key=[\w-]+$/.test(event.approvalUrl)) return;
    update({ ...status, fingerprint: event.fingerprint, approvalUrl: event.approvalUrl });
    void invoke("open_web_link", { url: event.approvalUrl }).catch(() => {});
  });
  try {
    const next = await invoke<HostedAccount>("workspace_vh", { action, events, ...options });
    remoteAccountStatus(next);
    if (action === "access") update({ ...status, access: "verified" });
    await refreshWorkspace();
  } catch (error) {
    update({ ...status, fingerprint: undefined, approvalUrl: undefined });
    accountFailure(error);
  } finally { requesting = false; }
}
const restricted = "VH_NETWORK_RESTRICTED";
function accountError(error: unknown) {
  const message = errorMessage(error);
  if (message === restricted) return uiText("Very Happy 限制了当前网络的访问（403）。请连接获准的网络或 VPN，再验证访问。",
    "Very Happy restricted access from this network (403). Connect to an authorized network or VPN, then verify access.");
  if (message === "VH_ACCESS_INVALID") return uiText("请只填写有效的 vh_edge_pass，不能包含其他 Cookie。", "Enter only a valid vh_edge_pass without other cookies.");
  if (message === "VH_ACCESS_CHECK_FAILED") return uiText("访问验证失败，请检查网络授权。", "Access check failed. Check your network authorization.");
  return message;
}
function accountFailure(error: unknown) {
  update({ ...status, pending: false, error: accountError(error),
    access: errorMessage(error) === restricted ? "restricted" : status.access === "verified" ? undefined : status.access });
}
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
  if (hosted()) return remoteAccount(action, { username, password });
  let next: VeryHappy | undefined;
  try {
    let pairing;
    if (action === "google") {
      const controller = new AbortController();
      browserLogin = controller;
      try {
        pairing = await pairInBrowser(controller.signal, (fingerprint, approvalUrl) => update({ ...status, fingerprint, approvalUrl }));
        controller.signal.throwIfAborted();
      } catch (error) {
        if (controller.signal.aborted) { update(empty); return; }
        throw error;
      } finally {
        browserLogin = undefined;
        update({ ...status, fingerprint: undefined, approvalUrl: undefined });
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
        else terminal.write(terminalBytes(data));
      } else await invoke("vh_output", { id, data });
    }, auth.nativeSocket);
    next = connection;
    const machines = await connection.connect(auth);
    connection.onAccessDenied(() => {
      if (client !== connection || status.pending) return;
      update({ ...empty, access: "restricted", error: accountError(restricted) });
    });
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
    accountFailure(error);
  }
}

async function verifyAccess(accessPass: string) {
  if (status.pending) return;
  update({ ...status, pending: true, error: "" });
  if (hosted()) return remoteAccount("access", { accessPass });
  try {
    await invoke("vh_account", { action: "access", accessPass });
    update({ ...status, pending: false, access: "verified" });
    if (localStorage.getItem(remember)) await account("restore");
  } catch (error) { accountFailure(error); }
}

function NetworkAccess({ state }: { state: Status }) {
  const blocked = state.access === "restricted";
  return <details className="vh-access" open={blocked}>
    <summary>{uiText("网络访问", "Network access")}</summary>
    <p className="settings-note">{hosted() ? uiText("访问验证和凭据保存都在工作区主机上完成。", "The workspace host verifies network access and stores the pass.") : uiText(
      "在获准的网络上直接验证。如已获发本设备的访问凭证，可在下方填写。登录成功后仅保存在本机。",
      "Verify on an authorized network, or enter the pass issued for this device. It stays on this device after sign-in.")}</p>
    <form autoComplete="off" onSubmit={event => {
      event.preventDefault();
      const field = event.currentTarget.elements.namedItem("networkPass") as HTMLInputElement;
      void verifyAccess(field.value);
      field.value = "";
    }}>
      <label className="settings-row">{uiText("访问凭证（可选）", "Access pass (optional)")}
        <input type="password" autoComplete="off" autoCapitalize="none" spellCheck={false}
          name="networkPass" placeholder="vh_edge_pass" disabled={state.pending} />
      </label>
      <div className="settings-actions"><button type="submit" disabled={state.pending}>
        {uiText("验证访问", "Verify access")}</button></div>
    </form>
  </details>;
}

function ApprovalLink({ url }: { url: string }) {
  const [result, setResult] = useState("");
  return <button type="button" onClick={async () => {
    try {
      await invoke("terminal_clipboard_write", { text: url }).catch(() => navigator.clipboard.writeText(url));
      setResult(uiText("已复制", "Copied"));
    } catch { setResult(uiText("复制失败，请重试", "Copy failed. Retry")); }
  }}>{result || uiText("复制授权链接", "Copy approval link")}</button>;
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
    if (hosted()) {
      let last: HostedAccount | undefined;
      const refresh = () => {
        const next = workspaceState().snapshot?.vh;
        if (!requesting && next && JSON.stringify(next) !== JSON.stringify(last)) {
          last = next;
          remoteAccountStatus(next);
        }
      };
      refresh();
      const remove = watchWorkspace(refresh);
      return () => { stop(); remove(); };
    }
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

type Target = { create?: boolean; machine: string; id: string; label: string; tmux?: { id: string; name: string } };
function TerminalView({ target }: { target: Target }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const connection = client;
    if ((!connection && !hosted()) || !ref.current) return;
    const terminal = new Terminal({ fontSize: 12, disableStdin: true });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(ref.current);
    fit.fit();
    const id = target.id;
    previews.set(id, terminal);
    let closed = false;
    let pending = Promise.resolve();
    const events = new Channel<{ kind: string; data: string }>(event => {
      if (closed) return;
      if (event.kind === "closed") { terminal.options.disableStdin = true; terminal.writeln("\r\n[Disconnected]"); }
      else if (event.kind === "data") terminal.write(terminalBytes(event.data));
    });
    const send = (op: string, data?: string) => {
      const request = { op, terminalId: id, cols: terminal.cols, rows: terminal.rows, existing: !target.create && !target.tmux,
        attachTmux: target.tmux, data, priority: "foreground" } as Request;
      return hosted() ? invoke("workspace_vh_preview", { machine: target.machine, request, events: op === "open" ? events : undefined })
        : connection!.handle(target.machine, request);
    };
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

export function VeryHappyProbe({ refresh, machine }: {
  refresh: () => Promise<SessionListing>;
  machine: string;
}) {
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState("");
  const [install, setInstall] = useState<SessionListing["tmuxInstall"]>(null);
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    let live = true;
    setFailure("");
    setInstall(null);
    void latest.current().then(listing => {
      if (!live) return;
      if (listing.tmuxInstall) setInstall(listing.tmuxInstall);
    }).catch(error => {
      if (live) setFailure(errorMessage(error?.message ?? error));
    });
    return () => { live = false; };
  }, [attempt]);
  const retry = () => setAttempt(count => count + 1);
  if (install) return <TmuxInstallPanel machineName={machine} command={install.command} busy={false} onRefresh={retry} />;
  if (!failure) return <p className="form-hint" role="status">{uiText("正在检查远端 tmux 和 Agent…", "Checking remote tmux and agents…")}</p>;
  return <>
    <p role="alert" className="form-error">{failure}</p>
    <button type="button" onClick={retry}>{uiText("重新连接", "Retry connection")}</button>
  </>;
}

export type VeryHappyActions = {
  newAgent?: (id: string) => void;
  inspect: (machineId: string, tab: "files" | "forwarding") => void;
};

function MachineBrowser({ machine, open, newAgent, inspect }: VeryHappyActions & { machine: Machine; open: (target: Target) => void }) {
  const [web, setWeb] = useState<Target[]>();
  const [tmux, setTmux] = useState<Target[]>();
  const [agents, setAgents] = useState<Awaited<ReturnType<typeof agentSessions>>>();
  const [errors, setErrors] = useState<string[]>([]);
  useEffect(() => {
    const connection = client;
    if (!connection && !hosted()) return;
    const list = (method: string) => hosted() ? invoke<Record<string, any>>("workspace_vh_list", { machine: machine.id, method })
      : connection!.rpc(machine.id, method, {});
    let live = true;
    const id = machine.id;
    function failed(source: string, error: unknown) {
      if (!live) return;
      if (errorMessage(error) === restricted && !status.pending) {
        accountFailure(error);
        if (source === "Agent") setAgents({sessions: [], unreadable: 0});
        return;
      }
      setErrors(current => [...current, source + " · " + accountError(error)]);
    }
    if (machine.active) {
      void list("list-terminals").then(({ terminals }) => {
        if (live) setWeb(terminals.map((item: {id: string; title?: string}) =>
          ({ machine: id, id: item.id, label: item.title || item.id })));
      }).catch(error => failed("Web", error));
      void list("list-tmux-sessions").then(({ sessions }) => {
        if (live) setTmux(sessions.map((item: {id: string; name: string}) =>
          ({ machine: id, tmux: item, id: crypto.randomUUID(), label: "tmux · " + item.name })));
      }).catch(error => failed("tmux", error));
    }
    void (hosted() ? invoke<Awaited<ReturnType<typeof agentSessions>>>("workspace_vh_list", { machine: id, method: "sessions" })
      : invoke<SessionIndex>("vh_account", { action: "sessions" }).then(index => agentSessions(index, id)))
      .then(result => { if (live) setAgents(result); }).catch(error => failed("Agent", error));
    return () => { live = false; };
  }, [machine]);
  return <section>
    <h3>{machine.name}</h3>
    {machine.active && <div className="settings-actions">
      <button type="button" className="primary" disabled={!newAgent} onClick={() => newAgent?.("vh:" + machine.id)}>
        {uiText("新建 Agent 会话", "New agent session")}
      </button>
      <button type="button" onClick={() => open({
        machine: machine.id, id: crypto.randomUUID(), label: "Web", create: true,
      })}>{uiText("新建 Web 终端", "New Web terminal")}</button>
      <button type="button" onClick={event => { event.currentTarget.focus({ preventScroll: true }); inspect(machine.id, "files"); }}>{uiText("文件", "Files")}</button>
      <button type="button" onClick={event => { event.currentTarget.focus({ preventScroll: true }); inspect(machine.id, "forwarding"); }}>{uiText("端口转发", "Port forwarding")}</button>
    </div>}
    {[...(web ?? []), ...(tmux ?? [])].map(target => <button className="settings-row" type="button"
      key={target.id} onClick={() => open(target)}>{target.label}</button>)}
    {web?.length === 0 && tmux?.length === 0 && <p className="settings-note">
      {uiText("这台机器没有 Web 终端或可接入的 tmux 会话。", "No Web terminals or attachable tmux sessions on this machine.")}
    </p>}
    {agents && <h3>{uiText("Agent 会话", "Agent sessions")} · {agents.sessions.length}</h3>}
    {agents?.sessions.map(item => <button type="button" key={item.id} className="settings-row"
      onClick={() => void invoke("open_web_link", { url: "https://veryhappy.dev/session/" + item.id })
        .catch(error => setErrors(current => [...current, errorMessage(error)]))}>
      <span>{item.flavor} · {item.label}</span>
      <small>{uiText("在网页打开 ↗", "Open on Web ↗")}</small>
    </button>)}
    {!!agents?.unreadable && <p className="settings-note">{uiText("部分会话无法解密，已跳过。", "Some sessions could not be decrypted.")}</p>}
    {(!agents || (machine.active && (!web || !tmux))) && !errors.length && <p role="status">{uiText("正在读取会话…", "Loading sessions…")}</p>}
    {errors.map((text, i) => <p role="alert" className="form-error" key={i}>{text}</p>)}
  </section>;
}

export function VeryHappySettings({ close, newAgent, inspect }: VeryHappyActions & { close: () => void }) {
  const state = useSyncExternalStore(subscribe, () => status);
  const [selected, setSelected] = useState<Machine>();
  const [active, setActive] = useState<Target>();
  useEffect(() => {
    if (!state.connected) { setActive(undefined); setSelected(undefined); }
  }, [state.connected]);
  return <PluginDetail close={close}>
    <section className="plugin-card">
      <h3>Very Happy</h3>
      {state.error && <p role="alert" className="form-error">{state.error}</p>}
      {state.access === "verified" && !state.pending && <p className="settings-note" role="status">
        {uiText("网络访问已验证，请继续登录。", "Network access verified. Continue signing in.")}</p>}
      {admin() && !active && !state.fingerprint && (!state.connected || state.access === "restricted") &&
        <NetworkAccess key={state.access} state={state} />}
      {!state.connected && !admin() ? <p className="settings-note">{uiText("请由主机管理员登录。", "Ask the workspace owner to sign in.")}</p> : !state.connected ? <form onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        void account("login", String(form.get("username")), String(form.get("password")));
        event.currentTarget.reset();
      }}>
        <p className="settings-note">{hosted() ? uiText("登录 veryhappy.dev，机器和登录凭据由工作区主机管理。", "Sign in to veryhappy.dev. The host manages your machines and credentials.") : uiText("登录 veryhappy.dev，同步账号下的机器。凭证保存在此设备的安全存储中。", "Sign in to veryhappy.dev to sync your machines. Credentials stay in this device’s secure storage.")}</p>
        {state.fingerprint ? <div>
          <p role="status" className="settings-note">{uiText(
            "请在浏览器选择 Google 登录，核对指纹后批准连接。已登录时可直接批准。",
            "Sign in with Google in the browser, then verify the fingerprint and approve. If signed in, approve directly.")} <code>{state.fingerprint}</code></p>
          <p className="settings-note">{uiText("如需换用其他浏览器个人资料，请复制授权链接。", "Copy the link to approve in another browser profile.")}</p>
          <div className="settings-actions">
            {state.approvalUrl && <ApprovalLink url={state.approvalUrl} />}
            <button type="button" onClick={() => hosted() ? void invoke("workspace_vh", { action: "cancel" }).catch(() => {}) : browserLogin?.abort()}>{uiText("取消授权", "Cancel sign-in")}</button>
          </div>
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
        <p className="settings-note">{uiText("在工作台的机器列表启动 Agent 并使用 Tied。选择机器查看终端和 Agent 会话。", "Start agents and use Tied from the workbench machine list. Select a machine to view terminals and agent sessions.")}</p>
        {state.machines.map(machine => <button key={machine.id} type="button" className="settings-row"
          disabled={machine.locked || state.pending} aria-pressed={selected === machine} onClick={() => setSelected(machine)}>{machine.name}
          <small>{machine.locked ? uiText("无法解密", "Locked") : machine.active ? uiText("在线", "Online") : uiText("离线", "Offline")}</small></button>)}
        {selected && state.machines.includes(selected) && <MachineBrowser inspect={inspect} newAgent={newAgent} key={selected.id} machine={selected} open={setActive} />}
      </>}
      {!active && admin() && (hosted() ? state.connected || workspaceState().snapshot?.vh.remembered : localStorage.getItem(remember)) && <div className="settings-actions">
        <button type="button" disabled={state.pending} onClick={() => {
          setSelected(undefined);
          void account("restore");
        }}>{uiText("重新连接并刷新机器", "Reconnect and refresh machines")}</button>
        <button type="button" disabled={state.pending} onClick={() => {
          setSelected(undefined);
          void account("logout");
        }}>{uiText("退出并清除凭证", "Sign out and remove credentials")}</button>
      </div>}
    </section>
  </PluginDetail>;
}
