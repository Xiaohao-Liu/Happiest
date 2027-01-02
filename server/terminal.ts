import { join } from "node:path";
import type { SessionListing } from "../src/machines";
import type { Args, Context, Engine } from "./engine";
import { check, read, sha, uuid, write } from "./storage";

type Viewport = { cols: number; rows: number };
function viewport(args: Args): Viewport | undefined {
  const { cols, rows } = args;
  if (Number.isInteger(cols) && cols > 0 && cols <= 1024 && Number.isInteger(rows) && rows > 0 && rows <= 512) {
    return { cols, rows };
  }
}
type Attachment = { view?: Viewport; publish?: Context["event"]; window: string; key?: string; attachment: string; slot: number; readOnly: boolean;
  parked: boolean; ready: boolean; lastInput?: number; createdAt?: number; instance?: string; takeoverCols?: number };
type Result = { owner: string; target: string; hash: string; at: number; state: "pending" | "filled" | "refused" | "unknown" };
export const sessionKey = (a: Args) => JSON.stringify([a.machineId, a.sessionId]);
export const terminalCommands = new Set(["session_terminal_state", "attach", "detach", "open_temporary_terminal", "terminal_input", "terminal_resize",
  "terminal_scroll_history", "terminal_stage_tied", "terminal_auto_tied", "set_terminal_parked", "apply_agent_setting"]);

/** Leases are per connection, not just per device. A delayed packet from an
 * old connection cannot claim another window's replacement attachment. */
export class Terminals {
  private readonly inspected = new Map<string, { key: string; at: number; createdAt: number }>();
  private readonly attachments = new Map<string, Attachment>();
  private readonly receipts: Map<string, Result>;
  private readonly file: string;
  private readonly busy = new Set<string>();
  constructor(private readonly engine: Engine) {
    this.file = join(engine.workspace.dir, "deliveries.json");
    this.receipts = new Map(read<[string, Result][]>(this.file, []));
  }
  private save() {
    for (const [id, row] of this.receipts) {
      if (Date.now() - row.at > 7 * 86400000 || this.receipts.size > 2048) this.receipts.delete(id);
    }
    write(this.file, [...this.receipts]);
  }
  private writer(key: string) {
    return [...this.attachments.values()].find(item => item.key === key && !item.readOnly);
  }
  private syncViews(writer?: Attachment) {
    if (!writer?.key || !writer.view || writer.readOnly || writer.parked || !writer.ready) return;
    const { cols, rows } = writer.view;
    for (const reader of this.attachments.values()) {
      if (!reader.readOnly || !reader.ready || reader.key !== writer.key || !reader.publish
          || (reader.view?.cols === cols && reader.view?.rows === rows)) continue;
      // A spectator's PTY follows the writer. Resizing the spectator's own
      // device never changes tmux geometry on the controlling terminal.
      reader.view = writer.view;
      reader.publish({ kind: "viewport", cols, rows });
      void this.engine.call("mirror_resize", { attachmentId:reader.attachment, cols, rows }, { window:reader.window })
        .catch(() => {
          if (reader.view?.cols === cols && reader.view?.rows === rows) reader.view = undefined;
        });
    }
  }
  private remove(item: Attachment) {
    const key = item.window + "/" + item.attachment;
    if (this.attachments.get(key) === item) this.attachments.delete(key);
  }
  close(window: string) {
    this.inspected.delete(window);
    for (const a of this.attachments.values()) if (a.window === window) this.remove(a);
    this.engine.closed(window);
  }
  lookup(owner: string, id: string) {
    const result = this.receipts.get(id);
    return result?.owner === owner ? result.state : "unknown";
  }
  stageAvailable(key: string, window: string) {
    const writer = this.writer(key);
    if (this.busy.has(key)) return false;
    if (writer && (!writer.ready || Date.now() - (writer.lastInput ?? 0) < 850)) return false;
    // An idle observer does not disable an authorized Room or Tied workflow.
    // Native paste_ready also checks the actual pane and composer twice.
    if (window === "host") return true;
    if (writer && !writer.parked && writer.window !== window) return false;
    return ![...this.attachments.values()].some(a => a.window === window && a.key === key && a.readOnly && !a.parked);
  }
  async reserve<T>(key: string, window: string, send: () => Promise<T>) {
    check(this.stageAvailable(key, window), "目标终端忙碌、只读或正在由另一台设备输入。");
    this.busy.add(key);
    try { return await send(); }
    finally { this.busy.delete(key); }
  }
  async stage(owner: string, window: string, id: string, args: Args, attachment?: Attachment, current = () => true) {
    const key = attachment?.key ?? sessionKey(args);
    const [machineId, sessionId] = JSON.parse(key);
    check(uuid(id) && machineId && sessionId && args.sessionId === sessionId && typeof args.text === "string", "目标会话无效。");
    if (args.machineId !== undefined && args.machineId !== machineId) return false;
    const expected = attachment?.createdAt ?? args.createdAt;
    const instance = attachment?.instance ?? args.agentSessionId;
    const hash = sha(JSON.stringify([key, args.text, expected, instance]));
    const previous = this.receipts.get(id);
    if (previous) {
      check(previous.owner === owner && previous.hash === hash && ["filled", "refused"].includes(previous.state), "请核对上次投递结果。");
      return previous.state === "filled";
    }
    if (!this.stageAvailable(key, window)) return false;
    const writer = this.writer(key);
    const lastInput = writer?.lastInput;
    const matching = () => current() && this.writer(key) === writer && writer?.lastInput === lastInput
      && (!attachment || (writer === attachment && writer.ready && !writer.parked));
    if (!matching()) return false;
    // Retrying a new button click after a missing response must not insert a
    // second copy of the draft. Only an explicit refusal is safe to retry.
    for (const row of this.receipts.values()) {
      if (row.hash === hash && row.state !== "refused" && Date.now() - row.at < (row.state === "filled" ? 5000 : 120_000)) {
        throw Error("相同内容已经投递或正在等待回执，请检查终端。");
      }
    }
    this.busy.add(key);
    try {
      const listing = await this.engine.call<SessionListing>("list_sessions", { machineId });
      const session = listing.sessions.find(item => item.id === sessionId);
      if (!matching() || !session || session.exited || (expected != null && session.createdAt !== expected)
        || (instance && session.agentSessionId !== instance)
        || (owner === "host" && (session.activitySource !== "cli" || session.activity !== "idle"))
        || (args.agent != null && args.agent !== session.agent)
        || (args.createdAt != null && args.createdAt !== session.createdAt)
        || (args.agentSessionId && args.agentSessionId !== session.agentSessionId)
        || (writer?.createdAt != null && writer.createdAt !== session.createdAt)
        || (writer?.instance && writer.instance !== session.agentSessionId)
        || (session.activity === "running" && session.agent !== "antigravity") || session.activity === "waiting") return false;
      const record: Result = { owner, target: key, hash, at: Date.now(), state: "pending" };
      this.receipts.set(id, record);
      this.save();
      try {
        const result = attachment
          ? await this.engine.call("terminal_stage_tied", args, { window })
          : await this.engine.call("terminal_auto_tied", args);
        check(typeof result === "boolean", "未收到明确回执。");
        record.state = result ? "filled" : "refused";
        this.save();
        return result;
      } catch (error) { record.state = "unknown"; this.save(); throw error; }
    } finally { this.busy.delete(key); }
  }
  async call(owner: string, id: string, command: string, args: Args, context: Context, alive: () => boolean) {
    const { window = "host", event } = context;
    if (command === "session_terminal_state") {
      const target = sessionKey(args);
      const state = await this.engine.call(command, args);
      if (!state || !alive()) return null;
      this.inspected.set(window, { key: target, at: Date.now(), createdAt: state.createdAt });
      // tmux counts viewers and warm background attachments. An actual
      // external client still makes a cold open read-only.
      const clients = [...this.attachments.values()].filter(a => a.key === target && a.ready);
      const passive = clients.filter(a => a.readOnly || a.parked).length;
      return { ...state, attached: clients.length > passive || state.clients > passive };
    }
    if (command === "terminal_auto_tied") return this.stage(owner, window, id, args, undefined, alive);
    const key = window + "/" + args.attachmentId;
    const active = this.attachments.get(key);
    if (command === "attach" || command === "open_temporary_terminal") {
      check(!active && event && typeof args.attachmentId === "string" && args.attachmentId.length <= 128, "终端连接标识不可用。");
      const target = command === "attach" ? sessionKey(args) : undefined;
      if (target && args.createdAt != null) {
        const previous = this.inspected.get(window);
        this.inspected.delete(window);
        const state = previous?.key === target && Date.now() - previous.at < 1500
          ? previous : await this.engine.call("session_terminal_state", args);
        check(alive() && !this.attachments.has(key) && state?.createdAt === args.createdAt, "目标会话已变化，请刷新后重新连接。");
      }
      const writer = target && this.writer(target);
      if (target && args.readOnly !== true && writer && args.takeControl === true) {
        // Do all fallible identity checks before invalidating a live writer.
        const listing = await this.engine.call<SessionListing>("list_sessions", { machineId: args.machineId });
        const session = listing.sessions.find(s => s.id === args.sessionId);
        check(alive() && this.writer(target) === writer && !this.attachments.has(key) && session && !session.exited
          && (args.createdAt == null || args.createdAt === session.createdAt)
          && (!args.agentSessionId || args.agentSessionId === session.agentSessionId), "目标会话已变化，请刷新后再接管。");
      }
      if (target && !args.readOnly) {
        check(!this.busy.has(target), "正在投递指令，请稍后再接管。");
        check(!writer || writer.window === window || writer.parked || args.takeControl === true, "另一台设备已取得输入权限。请以只读方式打开或接管终端。");
      }
      check([...this.attachments.values()].filter(a => a.window === window).length < 64, "打开的终端过多。");
      const next: Attachment = { key: target, slot: args.slot ?? 0, attachment: args.attachmentId, window,
        readOnly: args.readOnly === true, parked: false, ready: false, createdAt: args.createdAt, instance: args.agentSessionId };
      if (next.readOnly) {
        next.publish = event;
        if (writer && !writer.parked && writer.view) {
          next.view = writer.view;
          args = { ...args, ...next.view };
          event({ kind:"viewport", ...next.view });
        }
      } else next.view = viewport(args);
      if (writer && !next.readOnly) {
        // A visible writer can keep following a deliberate takeover. Never
        // reopen a parked tab or interpret an ordinary disconnect as consent.
        if (writer.ready && !writer.parked && writer.window !== window && args.takeControl === true
            && Number.isInteger(args.cols) && args.cols > 0 && args.cols <= 1024) {
          writer.takeoverCols = args.cols;
        }
        this.remove(writer);
      }
      this.attachments.set(key, next);
      try {
        await this.engine.call(command, args, { window, stream: "terminal/" + args.attachmentId, event: item => {
          if (item.kind === "closed") {
            this.remove(next);
            if (next.takeoverCols) return event({ kind:"closed", takeoverCols:next.takeoverCols });
          }
          event(item);
        } });
        check(alive() && this.attachments.get(key) === next, "终端已断开或被其他设备接管。");
        next.ready = true;
        if (target) this.syncViews(this.writer(target));
      } catch (e) {
        this.remove(next);
        await this.engine.call("detach", args, { window }).catch(() => {});
        throw e;
      }
      return;
    }
    if (command === "detach") {
      if (active) this.remove(active);
      this.engine.release(window + "/terminal/" + args.attachmentId);
      return this.engine.call(command, args, { window });
    }
    if (command === "set_terminal_parked") {
      if (!active || active.readOnly || !active.ready || active.key !== sessionKey(args) || !active.key || this.writer(active.key) !== active) return false;
      const ok = await this.engine.call(command, args, { window });
      if (!ok || this.attachments.get(key) !== active) return false;
      active.parked = args.parked;
      if (!active.parked) this.syncViews(active);
      return true;
    }
    if (active?.readOnly && command === "terminal_resize") return;
    check(active?.ready && !active.readOnly && !active.parked && (!active.key || this.writer(active.key) === active),
      "此终端为只读或已被其他设备接管。");
    if (command === "terminal_resize") {
      const result = await this.engine.call(command, args, { window });
      if (this.attachments.get(key) === active) {
        active.view = viewport(args);
        this.syncViews(active);
      }
      return result;
    }
    if (command === "terminal_input") active.lastInput = Date.now();
    if (command === "terminal_stage_tied") return this.stage(owner, window, id, args, active, alive);
    return this.engine.call(command, args, { window });
  }
}
