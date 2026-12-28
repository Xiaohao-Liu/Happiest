import { pendingCards, type RoomSummary } from "./tied-room";

/** What waits for the user's decision, counted one way everywhere (the 你 node, the Needs-me chip, Needs me in the
 * sidebar, each Room capsule and each list row): every pending room decision card counts 1, including the cards a room
 * holds back to keep its summary small. */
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

export type DecisionTally = { cards: number; total: number };

/** `rows` are room rows whose `pending` came from roomDecisions. Lead meetings are the coordinator's own room, so
 * their action cards are counted with the other room cards. */
export function decisionTally(rows: readonly { pending: number }[]): DecisionTally {
  const cards = rows.reduce((count, row) => count + row.pending, 0);
  return { cards, total: cards };
}

/** "3 项待决定", as the Room header says it. `t` picks the Chinese or English text. */
export function decisionText({ total }: DecisionTally, t: (zh: string, en: string) => string) {
  return total ? t(`${total} 项待决定`, `${total} to decide`) : t("暂无待决定", "Nothing to decide");
}
