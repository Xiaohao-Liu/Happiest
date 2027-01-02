import { Channel } from "@tauri-apps/api/core";
import { invoke } from "./native";
import { WebSocket as EngineWebSocket } from "engine.io-client";

type Event = { type: "open" | "close" } | { type: "error"; message: string } |
  { type: "text"; data: string } | { type: "binary"; data: number[] };

// Engine.IO keeps its packet framing, heartbeat and reconnect logic. The
// native side alone owns the grant and the fixed secure WebSocket URL.
export class VeryHappySocket extends EngineWebSocket {
  private readonly id = crypto.randomUUID();
  private writes = Promise.resolve();
  private stopped = false;

  override doOpen() {
    const events = new Channel<Event>();
    events.onmessage = event => {
      if (this.stopped) return;
      switch (event.type) {
        case "open": this.onOpen(); break;
        case "text": this.onData(event.data); break;
        case "binary": this.onData(Uint8Array.from(event.data).buffer); break;
        case "error": this.fail(event.message); break;
        case "close": this.stopped = true; this.onClose({ description: "websocket connection closed" }); break;
      }
    };
    void invoke("vh_socket_open", { id: this.id, events }).then(() => {
      if (this.stopped) this.release();
    }, error => this.fail(error));
    return this;
  }

  override doWrite(_packet: Parameters<EngineWebSocket["doWrite"]>[0], data: unknown) {
    // Very Happy sends encrypted payloads in text packets. Preserve IPC order.
    if (typeof data !== "string") { this.fail("Invalid Very Happy frame"); return; }
    this.writes = this.writes.then(async () => {
      if (!this.stopped) await invoke("vh_socket_write", { id: this.id, data });
    }).catch(error => this.fail(error));
  }

  private fail(reason: unknown) {
    if (this.stopped) return;
    this.doClose();
    this.onError(String(reason), "Very Happy");
  }

  private release() { void invoke("vh_socket_close", { id: this.id }).catch(() => {}); }

  override doClose() {
    if (!this.stopped) this.release();
    this.stopped = true;
  }
}
