import { Channel } from "@tauri-apps/api/core";
import { invoke, mobileClient } from "./native";
import { terminalBytes } from "./terminal-bytes";
import { sessionKey, type Profile, type Session } from "./machines";
import { fitTerminalPane, type TerminalPane, type TerminalSurface } from "./terminal-deck";

type Target = Session & { machine: Profile; machineId: string };
type Pane = TerminalPane<Target, Profile>;
type Attachment = NonNullable<Pane["active"]["current"]>;
type Entry = { pane: Pane; attachment: Attachment; surface: TerminalSurface };

const detach = (attachmentId: string) => invoke("detach", { attachmentId }).catch(() => {});
const park = (pane: Pane, attachment: Attachment, target: Target, parked: boolean) =>
  invoke<boolean>("set_terminal_parked", { slot: pane.address, attachmentId: attachment.id,
    machineId: target.machineId, sessionId: target.id, parked }).catch(() => false);

export class TerminalPool {
  private entries = new Map<string, Entry>();
  readonly snapshots = new Map<string, { screen: string; cols: number; rows: number }>();

  snapshot(pane: Pane, removed?: readonly string[]) {
    const { selected } = pane.state.current;
    const xterm = pane.terminal.current;
    if (!selected || !xterm || !pane.active.current?.painted || !pane.serializer.current) return;
    const key = sessionKey(selected);
    if (removed?.includes(key)) return;
    const screen = pane.serializer.current.serialize({ scrollback: 200, excludeModes: true });
    this.snapshots.delete(key);
    if (screen.length > 512_000) return;
    this.snapshots.set(key, { screen, cols: xterm.cols, rows: xterm.rows });
    if (this.snapshots.size > 8) this.snapshots.delete(this.snapshots.keys().next().value!);
  }

  discard(key: string, closed = false) {
    const entry = this.entries.get(key);
    if (!entry) return;
    this.entries.delete(key);
    entry.surface.xterm.dispose();
    if (!closed) return detach(entry.attachment.id);
  }

  prune(remove: (key: string, pane: Pane, machine: Profile) => boolean) {
    for (const [key, entry] of this.entries)
      if (remove(key, entry.pane, entry.attachment.machine)) void this.discard(key);
  }

  // Frames sent just before parking still belong to this parser, even after a swap.
  accepts(key: string, id: string, closed: boolean) {
    if (this.entries.get(key)?.attachment.id !== id) return false;
    if (closed) this.discard(key, true);
    return !closed;
  }

  async switchTo(pane: Pane, target: Target | null, release: (slot: number, key: string) => void,
    snapshot: () => void) {
    const old = pane.active.current;
    const previous = pane.state.current.selected;
    const key = target && sessionKey(target);
    const keep = key && pane.swap.current && previous && old?.managed && old.ready && !old.readOnly &&
      !old.machine.syncMac && old.sessionKey !== key && old.sessionKey === sessionKey(previous) &&
      await park(pane, old, previous, true);
    if (old?.managed && !keep) {
      snapshot();
      await detach(old.id);
    }
    if (!key || !target || !pane.swap.current) return false;
    if (this.entries.get(key)?.pane !== pane && this.entries.has(key)) await this.discard(key);
    const next = this.entries.get(key);
    if (!pane.swap.current || (pane.active.current && pane.active.current !== old)) return false;
    this.entries.delete(key);
    const parked = keep && old && pane.active.current === old;
    if (parked || next) {
      pane.active.current = null;
      const surface = pane.swap.current(next?.surface);
      if (parked && old.sessionKey) {
        this.entries.set(old.sessionKey, { pane, attachment: old, surface });
        this.snapshots.delete(old.sessionKey);
        if (this.entries.size > 3) void this.discard(this.entries.keys().next().value!);
      } else surface.xterm.dispose();
    }
    if (old?.sessionKey && old.sessionKey !== key) {
      if (pane.active.current === old) pane.active.current = null;
      release(pane.address, old.sessionKey);
    }
    if (!next) return false;
    // Install the original channel's destination before native replay can start.
    const active = next.attachment;
    active.ready = false;
    pane.active.current = active;
    if (!await park(pane, active, target, false) || pane.active.current !== active) {
      if (pane.active.current === active) pane.active.current = null;
      await detach(active.id);
      return false;
    }
    active.ready = true;
    fitTerminalPane(pane);
    return true;
  }
}

export type TerminalEvent = { kind: "data"; data: string } | { kind: "closed"; takeoverCols?: number }
  | { kind: "viewport"; cols: number; rows: number };
type ShellBuffer = { id: string; pending: string[]; pendingSize: number };

export function terminalStream(pool: TerminalPool, pane: Pane, id: string, session: Target | null,
  shell: ShellBuffer | null, live: { current: ShellBuffer | null }, resetSnapshot: string, closed: (id: string) => void) {
  const xterm = pane.terminal.current!;
  return (event: TerminalEvent) => {
    if (event.kind === "viewport") {
      const observer = pane.active.current;
      if (session && observer?.id === id && observer.readOnly && observer.sessionKey === sessionKey(session)
          && pane.terminal.current === xterm && Number.isInteger(event.cols) && event.cols > 0 && event.cols <= 1024
          && Number.isInteger(event.rows) && event.rows > 0 && event.rows <= 512) {
        const first = !observer.mirror;
        observer.mirror = { cols:event.cols, rows:event.rows };
        const selected = pane.state.current.selected;
        if (first && mobileClient && selected && sessionKey(selected) === observer.sessionKey) {
          pane.set("selected", { ...selected, attached:true, windowCols:event.cols });
        }
        fitTerminalPane(pane);
      }
      return;
    }
    if (shell && live.current?.id !== id) return;
    if (pane.active.current?.id !== id) {
      if (shell) {
        if (event.kind === "closed") closed(id);
        else {
          shell.pending.push(event.data);
          shell.pendingSize += event.data.length;
          while (shell.pendingSize > 1_000_000 && shell.pending.length)
            shell.pendingSize -= shell.pending.shift()!.length;
        }
        return;
      }
      if (!session || !pool.accepts(sessionKey(session), id, event.kind === "closed")) return;
    }
    if (event.kind === "closed") {
      const previous = pane.active.current;
      const cols = event.takeoverCols;
      if (session && previous?.id === id && previous.ready && !previous.readOnly && previous.managed
          && previous.sessionKey === sessionKey(session) && pane.terminal.current === xterm
          && cols && Number.isInteger(cols) && cols > 0 && cols <= 1024) {
        // Never re-claim focus, change the selected session or reuse the old
        // input queue. The original attachment can only become a spectator.
        const nextId = crypto.randomUUID();
        const next = { ...previous, id:nextId, readOnly:true, ready:false, painted:false,
          sharedCols:mobileClient ? cols : undefined };
        pane.active.current = next;
        pane.gestures.current?.reset();
        pane.set("readOnly", true);
        pane.set("link", "opening");
        pane.set("selected", { ...session, attached:true, windowCols:cols });
        fitTerminalPane(pane);
        const events = new Channel<TerminalEvent>();
        events.onmessage = terminalStream(pool, pane, nextId, session, null, live, "\x1b[?1049l\x1bc", closed);
        void invoke("attach", { slot:pane.address, attachmentId:nextId, cols:xterm.cols, rows:xterm.rows, events,
          machineId:session.machineId, sessionId:session.id, createdAt:session.createdAt, agentSessionId:session.agentSessionId,
          readOnly:true, takeControl:false }).then(() => {
          if (pane.active.current !== next || pane.terminal.current !== xterm) { void detach(nextId); return; }
          next.ready = true;
          pane.set("link", "live");
        }).catch(() => closed(nextId));
        return;
      }
      return closed(id);
    }
    if (resetSnapshot) {
      xterm.write(resetSnapshot);
      resetSnapshot = "";
    }
    xterm.write(terminalBytes(event.data), () => {
      if (pane.active.current?.id === id) pane.active.current.painted = true;
    });
  };
}
