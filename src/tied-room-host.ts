import { hosted, canScheduleLocally } from "./workspace-client";
import { invoke } from "./native";
import { useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from "react";
import { spaceQuota, type QuotaAgent } from "./agent-usage";
import { endpointId, type Profile, type SessionListing } from "./machines";
import { androidClient } from "./native";
import { tiedSettingsExchange, type TiedInbox } from "./tied-exchange";
import { belowQuotaFloor, phoneAsks, validRoom, wakeBackoff, wakeCandidates, type RoomCall, type RoomSummary, type WakeOutcome } from "./tied-room";
import type { TiedGroup } from "./tied-sessions";

type Assignments = Record<string, { session: { id: string; machineId: string } }>;
type Options = {
  ties: TiedGroup[]; assignments: Assignments; profiles: Profile[]; connected: Profile[]; useMacRelay: boolean;
  inboxes: Record<string, TiedInbox>; setInboxes: Dispatch<SetStateAction<Record<string, TiedInbox>>>; revision: RefObject<number>;
  listings: Record<string, SessionListing>; scheduler: boolean;
};

/** The machine that holds a Tied group's exchange: the first member's machine, directly or through the paired Mac. */
export function tiedEndpoint(group: TiedGroup, assignments: Assignments, profiles: Profile[], connected: Profile[], useMacRelay: boolean) {
  const first = group.members[0];
  const anchor = first && assignments[first.key]?.session;
  const machine = profiles.find((profile) => endpointId(profile) === anchor?.machineId);
  if (!anchor || (!machine && !useMacRelay)) return;
  return { machine, machineId: anchor.machineId, anchor: anchor.id, throughMac: useMacRelay && !connected.some((item) => endpointId(item) === anchor.machineId) };
}

const quotaAgent = (agent?: string): QuotaAgent | undefined => agent === "agy" ? "antigravity" : agent === "claude" || agent === "codex" ? agent : undefined;

/** Room operations for every client, and on the Mac the wake scheduler: one claimed window wakes idle members with queued events. */
export function useTiedRooms(options: Options) {
  const current = useRef(options);
  current.current = options;
  // Set by the scheduler: run a tick soon, so an answer or a new task reaches the member without waiting for the poll.
  const kick = useRef<() => void>(undefined);
  const updates = useRef(new Map<string, number>());
  const call = useRef<RoomCall>(async (groupId, operation, payload) => {
    const { ties, assignments, profiles, connected, useMacRelay, setInboxes, revision } = current.current;
    const group = ties.find(({ id }) => id === groupId);
    const endpoint = group && tiedEndpoint(group, assignments, profiles, connected, useMacRelay);
    if (!endpoint) throw new Error("找不到 Tied 组所在的机器。");
    if (operation === "coord_archive_view") {
      return tiedSettingsExchange<never>(endpoint.machine, endpoint.machineId, groupId, operation, payload, (androidClient && !hosted()) || endpoint.throughMac);
    }
    const previous = current.current.inboxes[groupId]?.room?.id;
    const update = (updates.current.get(groupId) ?? 0) + 1;
    if (operation !== "room_view") updates.current.set(groupId, update);
    const answer = payload as { action?: string; ask?: string; roomId?: string; coordCard?: string };
    let throughMac = endpoint.throughMac;
    if (androidClient && !hosted() && operation === "room_user" && "attachments" in payload) {
      if (!useMacRelay) throw new Error("发送附件需要连接已配对的 Mac。");
      throughMac = true;
    }
    if (operation === "room_answer" && answer.action === "accept") {
      const card = current.current.inboxes[groupId]?.room?.asks.find(a => a.id === answer.ask);
      if (!card || answer.roomId !== previous || card.state !== "pending") throw new Error("决策卡已变化，请重新查看。");
      if (answer.coordCard || (card.kind === "confirm" && card.body.startsWith("Happiest · coord\n"))) {
        if (!answer.coordCard || (!card.short && answer.coordCard !== card.body)) throw new Error("协调组提议已变化，请重新查看。");
        // Only the Mac executing the action can persist the approval. Never send a second
        // answer over direct SSH if a relay reply is lost. The helper checks the full body.
        if (androidClient && !hosted()) {
          if (!useMacRelay) throw new Error("请先连接已配对的 Mac，再批准协调组操作。");
          throughMac = true;
        }
      }
    }
    const result = await tiedSettingsExchange<{ room?: RoomSummary | null }>(endpoint.machine, endpoint.machineId, groupId, operation, payload, throughMac);
    const room = result && "room" in result ? validRoom(result.room) : undefined;
    if (operation !== "room_view" && room && updates.current.get(groupId) === update && current.current.ties.some(t => t.id === groupId && t.members[0]?.key === group?.members[0]?.key)) {
      revision.current += 1;
      setInboxes((inboxes) => inboxes[groupId] && (inboxes[groupId].room?.id === previous || inboxes[groupId].room?.id === room.id) ? { ...inboxes, [groupId]: { ...inboxes[groupId]!, room } } : inboxes);
    }
    if (["room_answer", "room_user", "room_open", "room_state", "room_import"].includes(operation)) kick.current?.();
    return result as never;
  }).current;

  useEffect(() => {
    if (!options.scheduler) return;
    let stopped = false;
    let running = false;
    let published = "";
    const backoff = new Map<string, number>();
    const attempts = new Map<string, number>();
    const unresolved = new Set<string>();
    const retry = (member: string, outcome: WakeOutcome | "error" | "quota") => {
      const count = (attempts.get(member) ?? 0) + 1;
      attempts.set(member, count);
      backoff.set(member, Date.now() + wakeBackoff(outcome, count - 1));
    };
    async function wake(group: TiedGroup, member: string, room: RoomSummary) {
      const { assignments, listings, profiles } = current.current;
      const key = group.members.find(({ key }) => assignments[key]?.session.id === member)?.key;
      const machineId = key && assignments[key]?.session.machineId;
      if (!machineId) return;
      const session = listings[machineId]?.sessions.find(({ id }) => id === member);
      const agent = quotaAgent(session?.agent);
      const paired = !!profiles.find((profile) => endpointId(profile) === machineId)?.syncMac;
      const begin = await call<{ packet?: string | null; receipt?: string }>(group.id, "room_wake_begin", { member });
      if (!begin.packet || !begin.receipt) return;
      const release = (reason: string) => call(group.id, "room_wake_release", { member, receipt: begin.receipt, reason });
      if (agent && belowQuotaFloor(spaceQuota(machineId, paired, agent).fiveHour?.usedPercent, room.budget.quotaFloor)) {
        await release("quota");
        retry(member, "quota");
        return;
      }
      let outcome: WakeOutcome;
      try {
        // Submitted even into a terminal the user is watching; the terminal refuses while they type.
        unresolved.add(member);
        let timer: number | undefined;
        const delivery = invoke<WakeOutcome>("tied_room_wake", { machineId, sessionId: member, text: begin.packet })
          .finally(() => unresolved.delete(member));
        try {
          outcome = await Promise.race([delivery, new Promise<never>((_, reject) => {
            timer = window.setTimeout(() => reject(new Error("Room wake acknowledgement timed out")), 45_000);
          })]);
        } finally { window.clearTimeout(timer); }
      } catch (error) {
        // The paste may have happened if tmux answered nothing; the room flags it for the user to check the terminal.
        if (String(error).includes("未收到 tmux 的粘贴结果") || String(error).includes("Room wake acknowledgement timed out")) {
          await call(group.id, "room_wake_finish", { member, receipt: begin.receipt, outcome: "uncertain" });
        } else await release("error");
        retry(member, "error");
        return;
      }
      if (outcome === "submitted" || outcome === "filled") {
        attempts.delete(member);
        await call(group.id, "room_wake_finish", { member, receipt: begin.receipt, outcome, token: session?.completionToken ?? null });
      } else {
        await release(outcome);
        retry(member, outcome);
      }
    }
    async function tick() {
      if (running || stopped) return;
      running = true;
      try {
        if (!await invoke<boolean>("tied_room_claim")) return;
        const { ties, inboxes, listings, assignments } = current.current;
        const asks = JSON.stringify(phoneAsks(ties.map((group) => ({ group: group.id, project: group.external?.name || group.tags[0] || "Tied", room: inboxes[group.id]?.room }))));
        if (asks !== published) {
          await invoke("tied_publish_room_asks", { asks: JSON.parse(asks) }).catch(() => {});
          published = asks;
        }
        for (const group of ties) {
          const room = inboxes[group.id]?.room;
          if (stopped || room?.state !== "open") continue;
          const queue = await call<{ state?: string; members?: Record<string, { waking: boolean; staged: boolean }> }>(group.id, "room_queue", {}).catch(() => undefined);
          if (queue?.state !== "open" || !queue.members) continue;
          const sessions = new Map(group.members.flatMap(({ key }) => {
            const session = assignments[key]?.session;
            const listed = session && listings[session.machineId]?.sessions.find(({ id }) => id === session.id);
            return listed ? [[listed.id, listed] as const] : [];
          }));
          // One wake at a time across all rooms keeps terminal writes serialized.
          for (const member of wakeCandidates(queue.members, sessions, backoff, Date.now())) {
            if (stopped) break;
            if (unresolved.has(member)) continue;
            await wake(group, member, room).catch(() => retry(member, "error"));
          }
        }
      } finally { running = false; }
    }
    const timer = window.setInterval(() => void tick(), 6_000);
    let soon: number | undefined;
    kick.current = () => {
      window.clearTimeout(soon);
      // A refused member keeps its backoff; the answer's wake reaches the card's creator on this tick.
      soon = window.setTimeout(() => void tick(), 400);
    };
    void tick();
    return () => { stopped = true; kick.current = undefined; window.clearTimeout(soon); window.clearInterval(timer); };
  }, [options.scheduler, call]);

  const anyRoom = options.ties.some((group) => options.inboxes[group.id]?.room);
  useEffect(() => {
    if (androidClient && anyRoom) void invoke("android_room_notifications").catch(() => {});
  }, [anyRoom]);
  return call;
}
