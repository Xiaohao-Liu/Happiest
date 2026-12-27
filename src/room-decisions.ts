import { pendingCards, type RoomSummary } from "./tied-room";

/** What waits for the user's decision, counted one way everywhere (the 你 node, the Needs-me chip, Needs me in the
 * sidebar, each Room capsule and each list row): every pending room decision card counts 1, including the cards a room
 * holds back to keep its summary small, and every lead meeting waiting for the user counts 1. */
type Room = Pick<RoomSummary, "state" | "asks" | "hiddenAsks">;

/** A room's pending cards that are shown, and how many more it holds back. A closed room asks nothing. */
export function roomDecisionCards(room?: Room | null) {
  if (!room || room.state === "closed") return { cards: [], held: 0 };
  return { cards: pendingCards(room as RoomSummary), held: room.hiddenAsks ?? 0 };
}

export function roomDecisions(room?: Room | null) {
  const { cards, held } = roomDecisionCards(room);
  return cards.length + held;
}

/** A lead meeting waits for the user while its invitations are previewed or its decision card is open. */
export const meetingWaits = (meeting: { phase: string }) => meeting.phase === "preview" || meeting.phase === "decision";

export type DecisionTally = { cards: number; meetings: number; total: number };

/** `rows` are room rows whose `pending` came from roomDecisions. */
export function decisionTally(rows: readonly { pending: number }[], meetings: readonly { phase: string }[]): DecisionTally {
  const cards = rows.reduce((count, row) => count + row.pending, 0);
  const waiting = meetings.filter(meetingWaits).length;
  return { cards, meetings: waiting, total: cards + waiting };
}

/** "4 项（3 张房间决策卡 · 1 场会议）". `t` picks the Chinese or English text. */
export function decisionText({ cards, meetings, total }: DecisionTally, t: (zh: string, en: string) => string) {
  if (!total) return t("暂无待决定", "Nothing to decide");
  const s = (count: number) => count === 1 ? "" : "s";
  const parts = [cards && t(`${cards} 张房间决策卡`, `${cards} room card${s(cards)}`),
    meetings && t(`${meetings} 场会议`, `${meetings} meeting${s(meetings)}`)].filter(Boolean);
  return t(`${total} 项（${parts.join(" · ")}）`, `${total} item${s(total)} (${parts.join(" · ")})`);
}
