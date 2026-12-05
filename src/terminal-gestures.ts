import type { Terminal } from "@xterm/xterm";

type Axis = "x" | "y";
type Scroll = { axis: Axis; lineHeight: number; remainder: number; attachment?: string; local: boolean };
type Drag = {
  id: number; x: number; y: number; time: number; velocity: number;
  scroll?: Scroll;
};

const lockDistance = 7;
const remoteInterval = 32;
const friction = 0.007; // Exponential decay per millisecond after releasing a local drag.
const minimumVelocity = 0.04;
const maximumVelocity = 2.5;

export function bindTerminalGestures(
  terminal: Terminal,
  viewport: HTMLElement,
  attachment: () => { id: string; managed: boolean } | undefined,
  scrollHistory: (id: string, lines: number) => Promise<void>,
  browse: () => void,
) {
  let drag: Drag | undefined;
  let motion: { scroll: Scroll; pixels: number } | undefined;
  let frame = 0;
  let fling: { scroll: Scroll; velocity: number; time: number } | undefined;
  let remote: { id: string; lines: number } | undefined;
  let inFlight: Promise<void> | undefined;
  let disposed = false;
  let timer: number | undefined;
  let lastRemote = -Infinity;
  const screen = terminal.element?.querySelector<HTMLElement>(".xterm-screen");
  let wheelScroll: Scroll | undefined;
  let remoteScrolled: string | undefined;

  function flushRemote() {
    window.clearTimeout(timer);
    timer = undefined;
    if (disposed || inFlight || !remote) return;
    const delay = remoteInterval - (performance.now() - lastRemote);
    if (delay > 0) {
      timer = window.setTimeout(flushRemote, delay);
      return;
    }
    const update = remote;
    remote = undefined;
    if (update.lines && attachment()?.id === update.id) {
      lastRemote = performance.now();
      remoteScrolled = update.id;
      inFlight = scrollHistory(update.id, update.lines).catch(() => {}).finally(() => {
        inFlight = undefined;
        flushRemote();
      });
    }
  }

  function moveBy(scroll: Scroll, pixels: number) {
    if (scroll.attachment !== attachment()?.id) return false;
    if (scroll.axis === "x") {
      const before = viewport.scrollLeft;
      viewport.scrollLeft += pixels;
      return viewport.scrollLeft !== before || Math.abs(pixels) < 1;
    }

    if (scroll.local && terminal.buffer.active.type !== "normal") return false;
    scroll.remainder += pixels;
    const lines = Math.trunc(scroll.remainder / scroll.lineHeight);
    if (!lines) return true;
    scroll.remainder -= lines * scroll.lineHeight;
    if (scroll.local) {
      const buffer = terminal.buffer.active;
      if (lines < 0 ? buffer.viewportY <= 0 : buffer.viewportY >= buffer.baseY) return false;
      terminal.scrollLines(lines);
    } else if (scroll.attachment) {
      if (remote?.id !== scroll.attachment) {
        remote = { id: scroll.attachment, lines: 0 };
      }
      remote.lines = Math.max(-24, Math.min(24, remote.lines + lines));
      if (timer === undefined) flushRemote();
    }
    return true;
  }

  function animate(time: number) {
    frame = 0;
    const pending = motion;
    motion = undefined;
    if (pending && !moveBy(pending.scroll, pending.pixels)) fling = undefined;
    if (!fling) return;
    const dt = Math.min(32, Math.max(0, time - fling.time));
    const decay = Math.exp(-friction * dt);
    const pixels = fling.velocity * (1 - decay) / friction;
    fling.time = time;
    fling.velocity *= decay;
    if (Math.abs(fling.velocity) < minimumVelocity || !moveBy(fling.scroll, pixels)) {
      fling = undefined;
      return;
    }
    schedule();
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(animate);
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    motion = undefined;
    fling = undefined;
    remote = undefined;
    window.clearTimeout(timer);
    timer = undefined;
    lastRemote = -Infinity;
    wheelScroll = undefined;
  }

  function start(event: TouchEvent) {
    stop();
    const touch = event.touches[0];
    drag = event.touches.length === 1
      ? { id: touch.identifier, x: touch.clientX, y: touch.clientY, time: event.timeStamp, velocity: 0 }
      : undefined;
  }

  function move(event: TouchEvent) {
    const touch = event.touches[0];
    if (!drag || event.touches.length !== 1 || touch.identifier !== drag.id) {
      drag = undefined;
      stop();
      return;
    }
    const dx = drag.x - touch.clientX;
    const dy = drag.y - touch.clientY;
    if (!drag.scroll) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < lockDistance) return;
      const axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (axis === "x" && !viewport.classList.contains("terminal-mirror")) {
        drag = undefined;
        return;
      }
      const current = attachment();
      const local = axis === "x" || (terminal.buffer.active.type === "normal" && terminal.buffer.active.baseY > 0);
      if (!local && !current?.managed) {
        drag = undefined;
        return;
      }
      drag.scroll = {
        axis, lineHeight: Math.max(1, (screen?.clientHeight ?? 0) / terminal.rows || 16),
        remainder: 0, attachment: current?.id, local,
      };
      if (axis === "y") browse();
    }

    const pixels = drag.scroll.axis === "x" ? dx : dy;
    const elapsed = Math.max(1, event.timeStamp - drag.time);
    const speed = Math.max(-maximumVelocity, Math.min(maximumVelocity, pixels / elapsed));
    drag.velocity = elapsed > 70 || Math.sign(speed) !== Math.sign(drag.velocity)
      ? speed : drag.velocity * 0.35 + speed * 0.65;
    drag.x = touch.clientX;
    drag.y = touch.clientY;
    drag.time = event.timeStamp;

    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
    if (motion) motion.pixels += pixels;
    else motion = { scroll: drag.scroll, pixels };
    schedule();
  }

  function finish(event: TouchEvent) {
    if (drag?.scroll) {
      if (event.cancelable) event.preventDefault();
      if (drag.scroll.local && event.timeStamp - drag.time < 70 && Math.abs(drag.velocity) > 0.15
        && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        fling = { scroll: drag.scroll, velocity: drag.velocity, time: performance.now() };
        schedule();
      }
    }
    drag = undefined;
  }

  function cancel() {
    drag = undefined;
    stop();
  }

  function wheel(event: WheelEvent) {
    if (event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    const current = attachment();
    if (!current) return;
    const buffer = terminal.buffer.active;
    const local = buffer.type === "normal" && buffer.baseY > 0;
    if (!local && !current.managed) return;
    if (local && event.deltaY > 0 && buffer.viewportY >= buffer.baseY) return;
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
    browse();
    const lineHeight = Math.max(1, (screen?.clientHeight ?? 0) / terminal.rows || 16);
    if (!wheelScroll || wheelScroll.attachment !== current.id || wheelScroll.local !== local) {
      wheelScroll = { axis: "y", lineHeight, remainder: 0, attachment: current.id, local };
    }
    const pixels = event.deltaY * (event.deltaMode === 1 ? lineHeight : event.deltaMode === 2 ? lineHeight * terminal.rows : 1);
    moveBy(wheelScroll, pixels);
  }

  function leaveCopyMode(force = false) {
    const current = attachment();
    if (!current?.managed || (!force && remoteScrolled !== current.id)) return;
    remoteScrolled = undefined;
    return (inFlight ?? Promise.resolve()).then(async () => {
      if (attachment()?.id === current.id) await scrollHistory(current.id, 0);
    });
  }

  viewport.addEventListener("touchstart", start, { capture: true, passive: true });
  viewport.addEventListener("touchmove", move, { capture: true, passive: false });
  viewport.addEventListener("touchend", finish, { capture: true, passive: false });
  viewport.addEventListener("touchcancel", cancel, true);
  viewport.addEventListener("wheel", wheel, { capture: true, passive: false });

  return {
    reset() {
      cancel();
      remoteScrolled = undefined;
    },
    leave() {
      cancel();
      return leaveCopyMode();
    },
    bottom() {
      cancel();
      terminal.scrollToBottom();
      return leaveCopyMode(true);
    },
    dispose() {
      disposed = true;
      cancel();
      viewport.removeEventListener("touchstart", start, true);
      viewport.removeEventListener("touchmove", move, true);
      viewport.removeEventListener("touchend", finish, true);
      viewport.removeEventListener("touchcancel", cancel, true);
      viewport.removeEventListener("wheel", wheel, true);
    },
  };
}
