import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
import { check, type Workspace } from "./storage";

export type Args = Record<string, any>;
export type Listener = (event: any) => void;
export type Context = {
  window?: string; event?: Listener; stream?: string; file?: string;
  confirm?: (message: string, action: string) => Promise<boolean>;
};
type Pending = {
  done: (result: any) => void; fail: (reason: unknown) => void; context: Context;
};

export class Engine {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<string, Pending>();
  private readonly channels = new Map<string, { key: string; send: Listener }>();
  private closing = false;
  constructor(binary: string, readonly workspace: Workspace, onFailure: () => void) {
    const env = { ...process.env };
    delete env.HAPPIEST_KEY_FILE;
    this.child = spawn(binary, [workspace.dir], { env, stdio: "pipe" });
    this.child.stderr.pipe(process.stderr, { end: false });
    this.child.stdin.on("error", () => this.child.kill());
    createInterface({ input: this.child.stdout, crlfDelay: Infinity }).on("line", line => {
      try {
        const frame = JSON.parse(line);
        if (frame.ask) { void this.answer(frame); return; }
        if (frame.event) {
          const channel = this.channels.get(frame.event);
          if (channel) {
            channel.send(frame.data);
            if (frame.data?.kind === "closed") this.channels.delete(frame.event);
          }
          return;
        }
        const job = this.pending.get(frame.id);
        if (!job) return;
        this.pending.delete(frame.id);
        if (frame.error || !job.context.stream) this.channels.delete(frame.id);
        if (frame.error) job.fail(frame.error);
        else job.done(frame.value);
      } catch { this.child.kill(); }
    });
    this.child.on("error", () => {});
    this.child.once("close", () => {
      this.pending.forEach(job => job.fail(Error("工作区执行进程已关闭。")));
      this.pending.clear();
      this.channels.clear();
      if (!this.closing) onFailure();
    });
  }

  private async answer({ ask, kind, id, args }: Args) {
    const response: Args = { answer: ask };
    try {
      const pending = this.pending.get(id);
      check(pending, "操作已过期。");
      const vault = this.workspace.vault;
      if (kind === "confirm") response.value = await pending.context.confirm?.(args.message, args.action) ?? false;
      else if (kind === "load") response.value = vault.get(args.account);
      else if (kind === "save") vault.set(args.account, args.login);
      else if (kind === "forget") vault.set(args.account);
      else throw Error("未知主机操作。");
    } catch { response.error = "主机凭据或用户确认不可用。"; }
    if (!this.closing) this.child.stdin.write(JSON.stringify(response) + "\n");
  }

  get busy() { return this.pending.size > 0 || this.channels.size > 0; }
  call<T = any>(command: string, args: Args = {}, context: Context = {}): Promise<T> {
    return new Promise<T>((done, fail) => {
      check(!this.closing && this.pending.size < 1024 && this.child.stdin.writable && this.child.stdin.writableLength < 48 * 1024 * 1024, "主机暂时无法接收请求。");
      const id = randomUUID();
      const window = context.window ?? "host";
      if (context.event) {
        const key = window + "/" + (context.stream || id);
        if (context.stream) this.release(key);
        this.channels.set(id, { key, send: context.event });
      }
      const timer = setTimeout(() => {
        this.pending.delete(id);
        this.channels.delete(id);
        fail(Error("主机未返回结果。请先核对目标状态，避免重复操作。"));
      }, command === "install_missing_agents" || command === "experiments_action" || context.file ? 600_000 : 180_000);
      this.pending.set(id, { context, done: value => { clearTimeout(timer); done(value); }, fail: e => { clearTimeout(timer); fail(e); } });
      this.child.stdin.write(JSON.stringify({ id, window, command, args, file: context.file }) + "\n");
    });
  }

  release(key: string, prefix = false) {
    for (const [id, channel] of this.channels) {
      if (prefix ? channel.key.startsWith(key) : channel.key === key) this.channels.delete(id);
    }
  }
  closed(window: string) {
    this.release(window + "/", true);
    void this.call("window_closed", {}, { window }).catch(() => {});
  }
  close() { this.closing = true; this.child.stdin.end(); this.child.kill(); }
}
