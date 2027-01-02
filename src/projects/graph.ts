import { experimentKey, experimentSession, phaseText, type Experiment } from "../experiments-controller";
import type { OverviewGroup, OverviewMember } from "../overview-data";
import type { FleetMachine } from "../remote-details";
import { roomStatusName, type RoomSummary, type RoomCardState } from "../tied-room";
import { roomDecisionCards } from "../room-decisions";
import { uiText as t } from "../ui-language";
import { fileKey, fileName, fileVersion, nodeKey, sessionIdentity, type Project, type ProjectFile, type ProjectNote, type Tile, type Wire } from "./model";
import type { ProjectSource } from "./types";

export type Kind = "goal" | "agent" | "run" | "jobs" | "room" | "workflow" | "todo" | "machine" | "quota" | "note" | "file" | "brief";
export type Item = Tile & {
  originProject?:string; kind: Kind; title: string; subtitle: string; detail: string; status?: string; tone?: "live" | "warn" | "muted";
  member?: OverviewMember; group?: OverviewGroup; run?: Experiment; room?: RoomSummary; file?: ProjectFile; note?: ProjectNote;
  machine?: FleetMachine; at?: number; version?: string;
};
export type Event = { id: string; at: number; title: string; text: string };
export type Graph = ReturnType<typeof buildGraph>;
export function roomTaskLabel(status: keyof typeof roomStatusName) {
  const names = roomStatusName[status];
  return Array.isArray(names) ? t(...names) : t("状态未知", "Unknown status");
}
export const agentId = (key: string) => nodeKey("agent", key);
export const noteId = (id: string) => nodeKey("note", id);
export const isMaterial = (node: Item) => ["run", "jobs", "note", "file", "todo"].includes(node.kind);
const decisionState = (state: RoomCardState) => t({
  pending: "待处理", accepted: "已接受", rejected: "已拒绝", answered: "已回答", expired: "已过期", withdrawn: "已撤回",
}[state], state);
const memberName = (m: OverviewMember) => m.role || m.session.title;
const titleOf = (g: OverviewGroup, label: string, many: boolean) => many ? label + " · " + g.name : label;
const toSeconds = (stamp: number) => stamp >= 1e11 ? Math.floor(stamp / 1000) : stamp;

/** Rebuild projections from source records. Only authored links, references and positions are stored.
 * A process observation belongs to one monitor sample, never re-associate by PID alone. */
export function buildGraph(p: Project, source: ProjectSource) {
  const nodes: Item[] = [], links: Wire[] = [], events: Event[] = [];
  const link = (from: string, to: string, label: string) => links.push({ from, to, label });
  const log = (id: string, at: number | null | undefined, title: string, text: string) => {
    if (at && text) events.push({ id, at: toSeconds(at), title, text });
  };
  const members = new Map(p.members.map(m => [m.session.key, m]));
  const many = p.groups.length > 1;
  const { experiments } = source;
  const doc = p.doc;
  if (doc.goal || doc.stage || doc.acceptance) {
    const id = nodeKey("goal");
    nodes.push({ id, kind: "goal", title: doc.stage || t("项目目标", "Project goal"), w: 310, h: 178,
      subtitle: [p.lead?.session.title, source.spaces.find(s => s.id === doc.primary)?.name].filter(Boolean).join(" · ") || p.name,
      detail: [doc.goal, doc.acceptance && t("验收 · ", "Review · ") + doc.acceptance].filter(Boolean).join("\n") });
    if (p.lead) link(agentId(p.lead.session.key), id, t("项目负责人", "Project lead"));
  }
  for (const m of p.members) {
    const { session: s } = m;
    const id = agentId(s.key);
    const at = m.group && source.inboxes[m.group.id]?.board?.updatedAt;
    nodes.push({ kind: "agent", id, w: 310, h: 156, title: memberName(m), member: m,
      subtitle: [m.spaceName, s.machine].filter(Boolean).join(" · "), detail: m.detail, at,
      tone: m.issue ? "warn" : m.running ? "live" : "muted", version: sessionIdentity(s) });
  }
  if (experiments.enabled) for (const run of experiments.entries) {
    const member = members.get(experimentSession(run, experiments.macId));
    if (!member || run.mark) continue;
    const id = nodeKey("run", experimentKey(run)), at = toSeconds(run.updated);
    nodes.push({ kind: "run", id, w: 310, h: 222, title: run.meta.name || run.meta.id, subtitle: member.session.machine,
      status: member.session.offline ? t("上次采样", "Last sample") : phaseText(run.phase), detail: run.meta.goal || run.meta.watch, member, run, at,
      version: JSON.stringify([run.meta.id, run.meta.startedAt, run.updated]),
      tone: run.phase === "running" && !member.session.offline ? "live" : run.phase === "failed" || run.phase === "stalled" ? "warn" : "muted" });
    link(agentId(member.session.key), id, t("登记", "Registered"));
    log(id, at, run.meta.name, phaseText(run.phase));
    for (const e of run.events) log(id, e.at, run.meta.name, [e.text, ...e.artifacts ?? []].filter(Boolean).join(" · "));
  }
  for (const f of p.doc.files) {
    const member = members.get(f.owner);
    const connected = member && sessionIdentity(member.session) === f.instance && member.session.cwd === f.root;
    const id = fileKey(f);
    nodes.push({ kind: "file", id, w: 310, h: 176, title: fileName(f.path), subtitle: connected ? member.session.machine : t("来源已失联", "Disconnected"),
      detail: source.writable ? f.path : t("文件访问已暂停", "File access paused"), file: f, member: connected ? member : undefined, at: f.modifiedAt ?? 0, version: fileVersion(f),
      tone: connected ? "muted" : "warn" });
    if (connected) link(agentId(f.owner), id, t("所在目录", "Directory"));
    log(id, f.modifiedAt, t("文件修订", "File revision"), fileName(f.path));
  }
  for (const note of p.doc.notes) {
    const id = noteId(note.id);
    nodes.push({ kind: "note", id, w: 310, h: 164, title: note.done ? t("已处理", "Resolved") : t("项目便签", "Project note"),
      subtitle: t("仅此设备", "This device only"), detail: note.text, note, at: note.at, version: String(note.at) });
    if (note.anchor) link(note.anchor, id, t("批注", "Note"));
    log(id, note.at, note.done ? t("便签已处理", "Resolved note") : t("项目便签", "Project note"), note.text);
  }
  for (const m of p.members) {
    if (!m.jobs.length || !m.group || !doc.groups.includes(m.group.id)) continue;
    const at = source.inboxes[m.group.id]?.board?.updatedAt;
    const id = nodeKey("jobs", m.session.key);
    nodes.push({ id, kind: "jobs", member: m, title: t("后台作业", "Background jobs"), subtitle: m.session.machine, at,
      w: 310, h: 168, detail: m.jobs.map(j => j.cmd).join("\n"), status: String(m.jobs.length), version: String(at) });
    link(agentId(m.session.key), id, "Monitor");
  }
  for (const g of p.groups) {
    const inbox = source.inboxes[g.id];
    const room = inbox?.room ?? undefined;
    const roomId = nodeKey("room", g.id);
    const { cards, held } = roomDecisionCards(room);
    const waiting = cards.length + held + g.pending;
    const at = room?.activity.at(-1)?.t || room?.openedAt || g.board?.updatedAt;
    nodes.push({ kind: "room", id: roomId, w: 310, h: 186, title: g.name, subtitle: "Room", group: g, room, at,
      detail: room?.goal || g.line || t("尚无房间摘要", "No room summary"),
      status: waiting ? t(waiting + " 待处理", waiting + " pending") : room ? ({ open: t("进行中", "Open"), paused: t("暂停", "Paused"), closed: t("已结束", "Closed") })[room.state] : "Tied",
      tone: waiting ? "warn" : room?.state === "open" ? "live" : "muted" });
    const lead = g.members.find(m => m.session.id === room?.lead);
    if (lead) link(agentId(lead.session.key), roomId, t("负责", "Leads"));
    for (const task of room?.tasks ?? []) log(roomId, task.updatedAt, g.name, task.title + " · " + roomTaskLabel(task.status));
    for (const a of room?.activity ?? []) if (!a.ask && !a.task) log(roomId, a.t, g.name, a.text);
    for (const ask of room?.asks ?? []) log(roomId, ask.resolvedAt || ask.createdAt, g.name, ask.title + " · " + decisionState(ask.state));
    for (const note of room?.notes ?? []) log(roomId, note.t, g.name, note.text);
    const coord = inbox?.coordination, flow = coord?.workflow, step = flow?.steps[flow.index];
    const workflow = nodeKey("workflow", g.id);
    nodes.push({ id: workflow, kind: "workflow", group: g, title: titleOf(g, t("工作流", "Workflow"), many), subtitle: g.name, w: 310, h: 144,
      detail: step?.text || (flow?.steps.length ? t("没有进行中的步骤", "No active step") : t("查看流程和 Autopilot", "Workflow and Autopilot")),
      status: step?.gate ? t("待验收", "Verify") : step ? (flow!.index + 1) + " / " + flow!.steps.length : "", tone: step?.gate ? "warn" : "muted" });
    link(roomId, workflow, "Tied");
    for (const e of coord?.history ?? []) log(workflow, e.at, g.name, e.note || e.kind);
    const todo = nodeKey("todo", g.id);
    nodes.push({ id: todo, kind: "todo", group: g, title: titleOf(g, t("项目待做", "Open tasks"), many), subtitle: g.name, w: 310, h: 172,
      detail: g.todo.map(c => c.title || c.text).join("\n"), at: g.board?.updatedAt, version: String(g.board?.updatedAt),
      status: String(g.todo.length) });
    for (const row of g.done) log(todo, row.last, t("已完成", "Done") + " · " + g.name, row.title || row.text);
    for (const row of g.todo) log(todo, row.last, t("待做", "Open") + " · " + g.name, row.title || row.text);
    if (g.todo.length) link(roomId, todo, "Monitor");
  }
  for (const machine of source.resources.machines) {
    if (!p.members.some(m => m.session.machineId === machine.id)) continue;
    const id = nodeKey("machine", machine.id);
    nodes.push({ id, kind: "machine", machine, title: machine.name, subtitle: machine.address, w: 310, h: 154,
      detail: t(machine.active + " 运行中 · " + machine.waiting + " 等待 · " + machine.sessions + " 个会话",
        machine.active + " running · " + machine.waiting + " waiting · " + machine.sessions + " sessions"),
      tone: machine.state === "online" ? "live" : "muted" });
  }
  if (p.members.length) nodes.push({ kind: "quota", id: nodeKey("quota"), title: t("Agent 余量", "Agent limits"),
    subtitle: t("项目机器", "Project machines"), w: 310, h: 168, detail: "" });
  if (p.groups.length) nodes.push({ kind: "brief", id: nodeKey("brief"), title: t("项目简报", "Project brief"),
    subtitle: "Monitor", w: 310, h: 164, detail: p.groups.map(g => g.line).filter(Boolean).join(" · ") });
  for (const row of doc.history ?? []) {
    const person = members.get(row.key);
    const recipient = person && sessionIdentity(person.session) === row.instance ? person : undefined;
    const state = row.result === "filled" ? t("已填入 CLI", "Filled CLI") : row.result === "uncertain"
      ? t("回执不明，请核对", "Check receipt in CLI") : t("未填入", "Not filled");
    log(recipient ? agentId(row.key) : "", row.at, state,
      [recipient?.session.title || t("原会话已失联", "Original session disconnected"), recipient?.session.machine,
        t(row.count + " 份资料", row.count + " references")].filter(Boolean).join(" · "));
  }
  const byId = new Map(nodes.map(node => [node.id, node]));
  const seen = new Set<string>();
  const timeline = events.sort((a, b) => b.at - a.at).filter(e => {
    // The title is part of the identity: a retry that fills the CLI in the same second as an unclear receipt is its own event.
    const key = JSON.stringify([e.id, e.at, e.title, e.text]);
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
  const wires = [...links, ...p.doc.layout.links].filter(l => byId.has(l.from) && byId.has(l.to));
  return { nodes, byId, timeline, wires };
}
