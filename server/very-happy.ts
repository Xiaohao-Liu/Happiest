import { agentSessions, VeryHappy, type Account, type Request } from "../src/very-happy-client";
import { pairInBrowser } from "../src/very-happy-pairing";
import type { Args, Engine, Listener } from "./engine";
import { check } from "./storage";

const savedAccount = "very-happy.web.v1";
type Machines = Awaited<ReturnType<VeryHappy["connect"]>>;
type Preview = { window: string; machine: string; event: Listener };
const errorText = (e: any) => String(e?.message ?? e).slice(0, 512);

export class AccountHost {
  private connection?: VeryHappy;
  private machines: Machines = [];
  private error = "";
  private working?: Promise<unknown>;
  private pair?: { window: string; controller: AbortController };
  private previews = new Map<string, Preview>();
  private stopped = false;
  constructor(private engine: Engine) {}
  status() {
    return { remembered: !!this.engine.workspace.vault.get(savedAccount), machines: this.machines, connected: !!this.connection, pending: !!this.working,
      error: this.error, access: this.error === "VH_NETWORK_RESTRICTED" ? "restricted" : undefined };
  }
  async restore() {
    if (!this.engine.workspace.vault.get(savedAccount) || this.connection || this.working || this.stopped) return;
    await this.authorize("host", { action: "restore" }, () => {}).catch(() => {});
  }
  async authorize(window: string, args: Args, event: Listener) {
    const { action } = args;
    if (action === "status") return this.status();
    if (action === "cancel" && this.pair?.window === window) { this.pair.controller.abort(); return; }
    check(["restore", "google", "login", "logout", "access"].includes(action), "未知的 Very Happy 操作。");
    check(!this.working, "主机正在处理登录，请稍候。");
    try {
      this.working = this.change(window, args, event);
      await this.working;
      this.error = "";
    } catch (error) {
      this.error = errorText(error);
      throw Error(this.error);
    } finally { this.working = undefined; this.pair = undefined; }
    return this.status();
  }
  private async change(window: string, { action, username, password, accessPass }: Args, event: Listener) {
    let pairing;
    if (action === "google") {
      const controller = new AbortController();
      this.pair = { window, controller };
      pairing = await pairInBrowser(controller.signal,
        (fingerprint, approvalUrl) => event({ fingerprint, approvalUrl }),
        async (name, args) => name === "open_web_link" ? undefined as never : this.engine.call("vh_account", args));
      controller.signal.throwIfAborted();
      action = "paired";
    }
    const auth = await this.engine.call<Account & { networkCookie?: string }>("vh_account", { action, username, password, accessPass, pairing });
    if (action === "access") return;
    if (action === "logout") {
      this.disconnect();
      await this.engine.call("vh_bind", { ids: [] });
      this.engine.release("host/vh");
      return;
    }
    check(!auth.nativeSocket || auth.networkCookie, "VH_NETWORK_RESTRICTED");
    const connection = new VeryHappy(auth.token, async (id, data) => {
      const preview = this.previews.get(id);
      if (preview) {
        preview.event(data == null ? { kind: "closed" } : { kind: "data", data });
        if (data == null) this.previews.delete(id);
      } else await this.engine.call("vh_output", { id, data });
    }, false, auth.networkCookie);
    try {
      const machines = await connection.connect(auth);
      if (this.stopped) throw Error("工作区已关闭。");
      const relay = async ({ machine, payload, request }: Args) => {
        let value, error;
        try { value = await connection.handle(machine, payload); }
        catch (reason) { error = errorText(reason); }
        if (request) await this.engine.call("vh_reply", { request, value, error }).catch(() => {});
      };
      await this.engine.call("vh_bind", { ids: machines.filter(m => !m.locked).map(m => m.id) },
        { stream: "vh", event: msg => void relay(msg) });
      this.disconnect();
      this.connection = connection;
      this.machines = machines;
      connection.onAccessDenied(() => {
        if (this.connection === connection) { this.disconnect(); this.error = "VH_NETWORK_RESTRICTED"; }
      });
    } catch (error) { connection.dispose(); throw error; }
  }
  async list({ machine, method }: Args) {
    check(this.connection && this.machines.some(item => item.id === machine), "请先登录 Very Happy。");
    if (method === "sessions") return agentSessions(await this.engine.call("vh_account", { action: "sessions" }), machine);
    check(method === "list-terminals" || method === "list-tmux-sessions", "未知列表。");
    return this.connection.rpc(machine, method, {});
  }
  async preview(window: string, { machine, request }: Args, event: Listener) {
    const { op, terminalId, cols, rows, data, existing, attachTmux } = request;
    check(this.connection && this.machines.some(item => item.id === machine), "请先登录 Very Happy。");
    check(typeof terminalId === "string" && terminalId.length <= 160 && /^[a-zA-Z0-9_-]+$/.test(terminalId), "终端标识无效。");
    if (op === "open") {
      check(!this.previews.has(terminalId), "该预览已在使用。");
      this.previews.set(terminalId, { window, machine, event });
    } else {
      const known = this.previews.get(terminalId);
      check(known?.window === window && known.machine === machine && ["close", "resize", "input"].includes(op), "当前终端已断开。");
    }
    try {
      return await this.connection.handle(machine, { op, terminalId, cols, rows, data, existing, attachTmux, priority: "foreground" } as Request);
    } catch (error) {
      if (op === "open") this.previews.delete(terminalId);
      throw error;
    }
  }
  closed(window: string) {
    if (this.pair?.window === window) this.pair.controller.abort();
    for (const [id, p] of this.previews) {
      if (p.window === window) {
        this.previews.delete(id);
        void this.connection?.handle(p.machine, { op: "close", terminalId: id } as Request).catch(() => {});
      }
    }
  }
  private disconnect() {
    this.connection?.dispose();
    this.connection = undefined;
    this.machines = [];
    this.previews.forEach(p => p.event({ kind: "closed" }));
    this.previews.clear();
  }
  stop() { this.stopped = true; this.pair?.controller.abort(); this.disconnect(); }
}
