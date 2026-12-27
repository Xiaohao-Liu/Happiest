// Headless page for Overview → Rooms with seeded data (scripts/test-overview-rooms.mjs). Renders the real RoomsView in
// the overview's layout. ?seed=s0 is test-plan S0 (P, A–E); ?seed=50 is P0-16 (5 spaces × 10 groups × 6 members).
// ?offline=R takes machine R offline after a good read at 09:00; ?nocoord drops the coordinator; ?phone narrows it.
// ?meeting adds two live lead meetings (council rows as src/council-meetings.ts returns them).
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { RoomsView, useRoomsState } from "../../src/overview-rooms";
import type { OverviewSource } from "../../src/overview-data";
import "../../src/style.css";
import "../../src/overview.css";
import "../../src/tied-room.css";

const query = new URLSearchParams(location.search);
const now = Math.floor(Date.parse("2027-01-04T09:00:00+08:00") / 1000) + (query.has("offline") ? 1200 : 0);
// Machine R was last read at 09:00; everything else a few seconds ago.
const readAt = (machine: string) => offline.has(machine) ? now - 1200 : now - 10;
const machines: Record<string, { id: string; name: string }> = { M: { id: "local", name: "MacBook Pro" }, R: { id: "lab-r", name: "lab-r" } };
const offline = new Set(query.get("offline")?.split(",") ?? []);
const spaces = query.get("seed") === "50"
  ? Array.from({ length: 5 }, (_, i) => ({ id: "s" + i, name: ["论文", "实验", "评审", "数据", "运维"][i] }))
  : [{ id: "mgmt", name: "管理" }, { id: "paper", name: "论文" }, { id: "lab", name: "实验" }];
const sessions: ReturnType<OverviewSource["sessions"]> = [];
const ties: OverviewSource["ties"] = [];
const inboxes: OverviewSource["inboxes"] = {};
const roomReads = new Map<string, { syncedAt?: number; readFailed?: boolean }>();

type Role = [role: string, agent: "codex" | "claude" | "antigravity", activity?: string];
type RoomSeed = { id: string; state: "open" | "paused"; goal: string; lead: number; done: number; total: number; blocked?: string; asks?: number;
  next?: string; history?: string[]; working?: Record<number, string> };
function group(id: string, seed: { tags: string[]; name: string; space: string; machine: string; roles: Role[]; routes?: [number, number][];
  liaison: number; room?: RoomSeed; monitor?: boolean; targets?: string[]; council?: object }) {
  const machine = machines[seed.machine];
  const members = seed.roles.map(([role, agent, activity], j) => {
    const sid = id + "-" + j, key = JSON.stringify([machine.id, sid]);
    sessions.push({ key, id: sid, title: role.toLowerCase() + "@" + machine.name, agent, machine: machine.name, machineId: machine.id, space: seed.space,
      activity: (activity ?? "idle") as never, offline: offline.has(seed.machine) || undefined, exited: activity === "exited" || undefined } as never);
    return { key, role };
  });
  ties.push({ id, members, tags: seed.tags, pinned: false, routes: seed.routes?.map(([a, b]) => ({ from: members[a].key, to: members[b].key })),
    external: { name: seed.name, description: "", liaison: members[seed.liaison].key, targets: seed.targets ?? [] }, ...(seed.council ? { council: seed.council } : {}) } as never);
  const r = seed.room;
  const tasks = r ? Array.from({ length: r.total }, (_, i) => ({ id: "T-" + (i + 1), title: i === 0 ? "根任务" : r.blocked && i === r.total - 1 ? r.blocked : "任务 " + (i + 1),
    status: i > 0 && i <= r.done ? "done" : r.blocked && i === r.total - 1 ? "blocked" : "in_progress", assignee: id + "-0" })) : [];
  if (r && r.done >= r.total) tasks.forEach(task => { task.status = "done"; });
  const room = r && { version: 1, id: r.id, state: r.state, goal: r.goal, lead: id + "-" + r.lead, charter: [], budget: {}, pingPong: 6, template: null,
    pauseReason: null, openedAt: now - 7200, closedAt: null, usage: { wakes: 3, openSeconds: 3600, ratio: 0.1 }, warn: false, notes: [], pairs: [], watchdog: {}, needs: [],
    deliverables: r.next ? [{ title: r.next, status: "pending", order: 0 }] : [], tasks,
    asks: Array.from({ length: r.asks ?? 0 }, (_, i) => ({ id: "A-" + (i + 1), title: "决策 " + (i + 1), state: "pending", createdBy: id + "-0", source: "agent" })),
    activity: [{ t: now - 300, by: id + "-0", kind: "note", text: "提交了 " + r.goal + " 的进展" }],
    members: Object.fromEntries(Object.entries(r.working ?? {}).map(([j, task]) => [id + "-" + j, { queued: 0, waking: false, staged: false, awaiting: false, flag: null, task, lastWakeAt: null }])),
    history: r.history?.map((room, i) => ({ id: room, state: "closed", goal: "上一轮", lead: id + "-0", openedAt: now - 86400 * (i + 3), closedAt: now - 86400 * (i + 2), taskCount: 3, doneCount: 3 })) };
  const read = readAt(seed.machine);
  inboxes[id] = { syncedAt: read, path: "", messages: [], room, ...(seed.monitor === false ? {} : { monitor: { enabled: true }, board: { updatedAt: read - 60, monitor: {} } }) } as never;
  roomReads.set(id, { syncedAt: read, readFailed: offline.has(seed.machine) || undefined });
}

if (query.get("seed") === "50") {
  for (let i = 0; i < 50; i++) {
    const id = "G" + String(i + 1).padStart(2, "0");
    group(id, { tags: [id], name: id, space: "s" + Math.floor(i / 10), machine: i % 2 ? "R" : "M", liaison: 1, monitor: i !== 48,
      roles: [["Lead", "codex", "running"], ["Liaison", "claude"], ["Build", "codex"], ["Check", "claude", "waiting"], ["Data", "antigravity"], ["Docs", "claude"]],
      routes: [[0, 1], [0, 2], [2, 3], [0, 4], [4, 5]], targets: i % 10 === 0 && i < 40 ? ["G" + String(i + 11).padStart(2, "0")] : [],
      room: { id: "room-" + id, state: "open", goal: "第 " + (i + 1) + " 组本周目标", lead: 0, done: i % 4, total: 4, asks: i === 0 || i === 49 ? 1 : 0,
        blocked: i === 24 ? "等待数据" : undefined, next: "交付物 " + (i + 1) } });
  }
} else {
  group("p", { tags: ["Profiling"], name: "Profiler", space: "mgmt", machine: "M", liaison: 0, targets: ["a", "c"],
    roles: [["Liaison-P", "claude"], ["Analyst", "codex"]], ...(query.has("nocoord") ? {} : { council: { scope: { mode: "groups", ids: ["a", "c"] } } }) });
  group("a", { tags: ["Fusion Gap"], name: "FusionA", space: "paper", machine: "M", liaison: 3, targets: ["c"],
    roles: [["Write", "codex", "running"], ["Build", "claude"], ["Check", "claude", "waiting"], ["Liaison-A", "codex"]], routes: [[0, 1], [1, 2], [0, 2], [0, 3]],
    room: { id: "a2a2c0de-0000-4000-8000-000000000002", state: "open", goal: "投稿核查", lead: 0, done: 2, total: 4, blocked: "缺图 3", asks: 1, next: "核查表",
      history: ["a1a1c0de-0000-4000-8000-000000000001"], working: { 0: "T-1", 1: "T-4" } } });
  group("b", { tags: ["Fusion Gap"], name: "FusionB", space: "lab", machine: "R", liaison: 1,
    roles: [["Writer", "claude"], ["Liaison-B", "codex"]], routes: [[0, 1]],
    room: { id: "b7b7c0de-0000-4000-8000-000000000007", state: "paused", goal: "重跑消融", lead: 0, done: 1, total: 3 } });
  group("c", { tags: ["KBL"], name: "KBL", space: "paper", machine: "R", liaison: 0,
    roles: [["Review", "claude", "running"], ["Reader", "codex"]], routes: [[0, 1]],
    room: { id: "c3c3c0de-0000-4000-8000-000000000003", state: "open", goal: "阶段评审", lead: 0, done: 1, total: 2, asks: 2 } });
  group("d", { tags: ["Model Collapse"], name: "ModelCollapse", space: "lab", machine: "M", liaison: 1, monitor: false,
    roles: [["Edit", "codex"], ["Liaison-D", "claude"], ["Figure", "antigravity", "exited"]],
    room: { id: "d4d4c0de-0000-4000-8000-000000000004", state: "open", goal: "修订验收", lead: 0, done: 0, total: 2 } });
  group("e", { tags: ["Sandbox"], name: "Sandbox", space: "lab", machine: "M", liaison: 1, roles: [["Runner", "codex"], ["Liaison-E", "claude"]] });
}

// Same display label, no public names: the two Fusion Gap groups must still read differently.
if (query.has("samename")) for (const tie of ties) if (tie.id === "a" || tie.id === "b") delete (tie as { external?: unknown }).external;
const source: OverviewSource = { spaces: spaces as never, ties, inboxes, queue: [], roomReads, sessions: () => sessions };
const R = (prefix: string, n: number) => `${prefix}c0de-0000-4000-8000-00000000000${n}`;
// M1 collects input: A represented by its liaison, C submitted, B declined, D absent. M2 is a preview: C, plus D's previous
// round, which must not reach D's current card.
const meetings = query.has("meeting") ? [
  { id: "m1", topic: "下周时间分配", state: "collecting", projects: {
    FusionA: { group: "a", roomId: R("a2a2", 2), status: "represented", role: "Liaison-A" },
    KBL: { group: "c", roomId: R("c3c3", 3), status: "submitted", role: "Review" },
    FusionB: { group: "b", roomId: R("b7b7", 7), status: "declined" },
    ModelCollapse: { group: "d", roomId: R("d4d4", 4), status: "absent" } } },
  { id: "m2", topic: "评审排期", state: "preview", projects: {
    KBL: { group: "c", roomId: R("c3c3", 3), status: "preview" },
    ModelCollapse: { group: "d", roomId: R("d0d0", 0), status: "invited" } } },
] as never : undefined;
const calls = (window as never as { __rooms: Record<string, unknown[]> }).__rooms = { room: [], member: [], settings: [], you: [], meeting: [], start: [] };
function Harness() {
  const ui = useRoomsState();
  const [scope, setScope] = useState("");
  return <div className="ov-body" style={{ height: "100vh", display: "flex", flexDirection: "column" }}>
    <div className="ov-layout" data-view="rooms"><div className="ov-feed">
      <RoomsView source={source} now={now} scope={scope} setScope={setScope} query="" ui={ui} meetings={meetings}
        openMeeting={id => calls.meeting.push(id)} meeting={rows => calls.start.push(rows.map(row => [row.id, row.roomId]))}
        act={{ openRoom: (id, roomId) => calls.room.push([id, roomId]), open: key => calls.member.push(key), settings: id => calls.settings.push(id), needsMe: () => calls.you.push(1) }} />
    </div></div>
  </div>;
}
createRoot(document.getElementById("root")!).render(<Harness />);
