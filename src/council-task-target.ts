import { useEffect, useRef } from "react";
import type { RoomSummary } from "./tied-room";
import type { Delivery, MeetingSource } from "./council-meetings";

// One navigation in this window only. Never resolve a task by number across rounds.
type Target = { source: MeetingSource; until: number };
let next: Target | undefined;
let reveal: Target | undefined;
const threads = new Set<() => void>();
const listeners = new Set<() => void>();
export function targetCouncilTask(source: MeetingSource) {
  reveal = undefined;
  next = { source, until: Date.now() + 10000 };
  for (const notify of listeners) notify();
}

export function useCouncilTaskTarget(id: string, room: RoomSummary | undefined, visible: boolean, select: (task: string) => void) {
  useEffect(() => {
    if (!visible || !room) return;
    const take = () => {
      if (!next || next.source.group !== id || next.source.roomId !== room.id) return;
      const { source, until } = next;
      next = undefined;
      // A large Room may omit the target in its summary. RoomPanel resolves
      // selection only against that round’s complete task index once loaded.
      if (until > Date.now() && source.task &&
          ((room.taskCount ?? 0) > room.tasks.length || room.tasks.some(task => task.id === source.task))) {
        reveal = {source, until};
        select(source.task);
        for (const show of threads) show();
      }
    };
    listeners.add(take);
    take();
    return () => { listeners.delete(take); };
  }, [id, room, visible, select]);
}

// A decision stack can leave the selected thread below the fold. Scroll
// only its own panel once, including when the thread was already open.
export function useCouncilThread(group: string, room: string, task: string, visible: boolean) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!visible) return;
    const show = () => {
      const node = ref.current, source = reveal?.source;
      if (!node || !reveal || source?.group !== group || source.roomId !== room || source.task !== task) return;
      const panel = node.closest(".room-panel-scroll");
      if (!panel || !node.getClientRects().length) return;
      if (reveal.until > Date.now()) panel.scrollTop += node.getBoundingClientRect().top - panel.getBoundingClientRect().top - 8;
      reveal = undefined;
    };
    threads.add(show);
    show();
    return () => { threads.delete(show); };
  }, [group,room,task,visible]);
  return ref;
}

// Carry only this group's freshly checked receipt across the modal transition.
let receipt: { item: Delivery; until: number } | undefined;
export function targetCouncilInbox(item: Delivery) {
  receipt = { item, until: Date.now() + 5000 };
}
export function inboxReceipt(group: string) {
  return receipt && receipt.until >= Date.now() && receipt.item.source.group === group ? receipt.item : undefined;
}
export function clearInboxReceipt(item: Delivery) {
  if (receipt?.item === item) receipt = undefined;
}
