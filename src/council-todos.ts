import { invoke } from "./native";
import type { Delivery, Meeting, MeetingSource } from "./council-meetings";
import type { TodosDocument, TodosItem, TodosSnapshot } from "./todos-data";

type Dated = TodosItem & { date: string };
type Change = { before: Dated; after: Dated };
export type TodosDiff = {
  added: Dated[]; removed: Dated[]; rescheduled: Change[]; edited: Change[];
  conflicts: Array<{kind: "overlap"; ids: string[]} |
    {kind: "item" | "date" | "description"; id?: string; current: unknown; proposed: unknown}>;
};
export type PlanDraft = { revision: string; content: TodosDocument; diff: TodosDiff; stale?: boolean;
  current?: TodosDocument; updatedAt?: number; done?: string[]; unchanged?: boolean };
export type DraftWriter = { writerKey: string; machineId: string; throughMac: boolean };
type DraftCommand = { proposed: TodosDocument; base: string } & (
  { op: "preview" } | { op: "merge"; original: TodosDocument } | { op: "save"; confirmed: true });

export function councilPlan(writer: DraftWriter, request: DraftCommand) {
  return invoke<PlanDraft>("todos_action", { machineId: writer.machineId, paired: writer.throughMac,
    action: { kind: "draft", writerKey: writer.writerKey, request } });
}

export function councilSourceKey(source: MeetingSource) {
  return JSON.stringify([source.meeting,source.version,source.group,source.action]);
}

// The provided date and time come from the user or existing writer. Never invent
// a slot from an allocation or replace a whole day when adding one action.
export function scheduleAction(snapshot: TodosSnapshot, delivery: Delivery, date: string, time: string,
  id: string): TodosDocument {
  const source = delivery.source;
  if (!delivery.action.personal || delivery.warning || !snapshot.revision) throw new Error("Refresh the approved action and plan.");
  const plan: TodosDocument = structuredClone(snapshot.content ?? { version:2, date, items:[] });
  plan.version = 2;
  for (const day of [plan, ...plan.plans ?? []]) {
    if (day.items?.some(i => i.source && councilSourceKey(i.source)===councilSourceKey(source))) return plan;
  }
  let day = [plan,...plan.plans ?? []].find(d => d.date===date);
  if (!day) {
    day = {date,items:[]};
    (plan.plans ??= []).push(day);
  }
  const list = day.items ??= [];
  const position = list.findIndex(item => item.time > time);
  list.splice(position < 0 ? list.length : position, 0, { id, time, source, title: Array.from(delivery.action.text).slice(0,160).join("").replace(/\s+/g," "),
    actions: [{text:delivery.action.text.replace(/\s+/g," ")}] });
  return plan;
}

// A stored source is a locator, not authorization. The caller loads a fresh
// meeting first. Room and artifact access still use the original round guards.
export function resolveAction(source: MeetingSource, meeting?: Meeting) {
  if (!meeting || meeting.id!==source.meeting || meeting.state!=="accepted" || meeting.version!==source.version) return;
  const row = meeting.deliveries.find(d => !d.warning && councilSourceKey(d.source)===councilSourceKey(source));
  if (!row || row.source.machine!==source.machine || row.source.roomId!==source.roomId ||
      row.source.task!==source.task || row.source.host!==source.host || row.source.representative!==source.representative) return;
  return { group: source.group, roomId: source.roomId, task: source.task };
}
