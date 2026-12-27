// Production hook and dialogs, private RPC fixture. No workspace or network credentials.
import { useState } from "react";
import { TiedSettings } from "../../src/tied-settings";
import { createRoot } from "react-dom/client";
import { useOverview } from "../../src/overview";
import { useCouncil } from "../../src/council-meeting-view";
import { setUiLanguage, uiText as t } from "../../src/ui-language";
import { MeetingLink } from "../../src/council-source";
import "../../src/style.css";
import "../../src/desktop.css";
import "../../src/overview.css";
import "../../src/tied-room.css";
const query = new URLSearchParams(location.search);
setUiLanguage(query.get("language") === "zh" ? "zh" : "en");
document.documentElement.dataset.theme = query.get("theme");
const layout = query.get("layout");
document.documentElement.dataset[layout === "desktop" ? "desktop" : "mobile"] = "";
const uid = (n: number) => n.toString().padEnd(8, "a") + "-01a0-4e7a-9b3c-17acb9a15cda";
const names = ["Council", "FusionA", "KBL", "Review", "Archive", "Relay", "Paper"];
const roles = ["Host", "Writing", "Research", "Reviewer", "Alpha", "Beta", "Gamma"];
const ids = names.map((_, i) => uid(i));
const now = Math.floor(Date.now() / 1000);
const sessions = names.map((name, i) => ({
  id: "codex-" + uid(10 + i),
  key: JSON.stringify(["local", "codex-" + uid(10 + i)]),
  machine: "Mac " + i,
  machineId: "local",
  title: name,
  space: "P" + i,
  agent: "codex",
  activity: "idle",
}));
const ties = names.map((name, i) => ({
  id: ids[i],
  members: [{ role: roles[i], key: sessions[i].key }],
  external: { name, description: "", liaison: sessions[i].key, targets: i ? [] : ids.slice(1) },
  tags: [],
  ...(i ? {} : { council: { scope: { mode: "groups", ids: ids.slice(1) } } }),
}));
const inboxes = Object.fromEntries(
  ties.map((g, i) => [
    g.id,
    {
      syncedAt: now - 60,
      room: {
        id: uid(i + 20),
        state: "open",
        lead: sessions[i].id,
        members: {},
        asks: [],
        tasks: [],
        deliverables: [],
        activity: [],
        goal: ["协调项目节奏","复核论文实验数据","整理实验结果","复核结论","汇总阶段产出","核对任务依赖","整理参考文献"][i],
      },
    },
  ])
);
const plans = window.plan;
const project = (i, status) => ({
  group: ids[i],
  roomId: uid(i + 20),
  machine: "local",
  role: status === "submitted" ? roles[i] : null,
  lead: sessions[i].id,
  liaison: sessions[i].id,
  status,
  online: status !== "offline",
  evidence: "summary:42",
  at: now - 100,
  ...(status === "submitted"
    ? {
        answered: 1,
        opinion: {
          ideal: [0, 18, 12, 10][i],
          minimum: [0, 14, 4, 8][i],
          evidence: ["summary:42"],
          missing: [],
          deliverable: [0, t("论文初稿", "Draft"), t("评测报告", "Benchmark"), t("复核清单", "Checklist")][i],
          due: "2027-01-12",
          impact: t("推迟一轮评审", "Delays peer review"),
          needs: t("复核时间", "Review time"),
        },
      }
    : {}),
});
const topic = t("下周 30 小时如何分配，确保按时提交论文？", "How should we split 30 hours to meet next week’s deadline?");
const m = {
  id: uid(50),
  topic,
  owner: sessions[0].id,
  state: "decision",
  rev: 4,
  version: 1,
  hours: 30,
  used: 6,
  round: 2,
  rounds: 2,
  budget: 12,
  deadline: now + 1200,
  expires: now + 87600,
  updatedAt: now,
  projects: Object.fromEntries(
    ["submitted", "submitted", "submitted", "absent", "declined", "offline"].map((s, i) => [names[i + 1], project(i + 1, s)])
  ),
  deliveries: [],
  todos: [],
  card: {
    version: 1,
    ideal: 40,
    minimum: 26,
    below: [],
    total: 30,
    reduction: 10,
    recommendation: t(
      "优先完成论文初稿，保留完整的独立复核时间。",
      "Prioritize the manuscript and protect the independent review slot."
    ),
    alternative: t("暂缓扩展实验，保留写作时间。", "Postpone extra runs and protect writing time."),
    tradeoff: t("仅复核关键消融结果。", "Review only the key ablations."),
    assumptions: [t("实验资源按期可用", "Compute is available on time")],
    allocations: {},
  },
};
for (const i of [1, 2, 3]) {
  const a = names[i],
    reason = [
      0,
      t("留出两小时统一图表", "Reserve two hours for figures"),
      t("聚焦核心指标", "Focus on core metrics"),
      t("保持独立复核时段", "Protect independent review"),
    ][i];
  m.card.allocations[a] = {
    opinion: m.projects[a].opinion,
    representative: roles[i],
    reason,
    hours: [0, 16, 6, 8][i],
    actions: [
      {
        id: "a1",
        task: "T-1",
        text: [
          0,
          t("完成方法章节", "Finish methods"),
          t("导出指标对照表", "Export results"),
          t("核对评审清单", "Check the review list"),
        ][i],
      },
      ...(i === 1 ? [{ id: "a2", task: "T-3", personal: true, text: t("审阅论文插图", "Review figures") }] : []),
    ],
  };
}
const seed = structuredClone(m);
window.calls = [];
function accept() {
  m.state = "accepted";
  m.deliveries = ["pending", "delivered", "received", "running", "verified", "pending"].map((status, k) => {
    const i = [1, 1, 2, 3, 2, 3][k],
      name = names[i],
      p = m.projects[name];
    const action = m.card.allocations[name].actions[k === 1 ? 1 : 0];
    const id = k >= 4 ? "a3" : action.id;
    return {
      status,
      name,
      at: now,
      action: { ...action, id, ...(k >= 4 ? { text: t("复核附录", "Check appendix") } : {}) },
      error: k === 0 ? "deliveryUnconfirmed" : undefined,
      warning: k === 5 ? "reviewDelivered" : undefined,
      source: {
        group: p.group,
        roomId: p.roomId,
        machine: p.machine,
        representative: p.role,
        meeting: m.id,
        host: ids[0],
        version: m.version,
        action: id,
        task: action.task,
      },
    };
  });
  m.todos = [m.deliveries[1]];
}
window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
  if (cmd === "todos_action") {
    const job = args.action.request;
    window.calls.push(job);
    return new Promise((resolve, reject) => {
      window.reply = (v, e) => (e ? reject(Error(e)) : resolve(v));
      window.todoRPC(JSON.stringify(job));
    });
  }
  const req = (args.request?.args || args).payload;
  if (!req) return;
  window.calls.push(req);
  if (req.op === "list") return { meetings: [structuredClone(m)] };
  if (req.op === "show") return structuredClone(req.cardVersion === 1 && m.version > 1 ? { ...seed, readOnly: true, rev: m.rev } : m);
  if (req.op !== "start" && (req.rev !== m.rev || req.version !== m.version)) throw Error("Stale");
  if (req.op === "start") {
    Object.assign(m, {
      state: "preview",
      version: 0,
      used: 0,
      topic: req.topic,
      hours: req.hours,
      card: undefined,
      projects: Object.fromEntries(
        req.groups.map((id, index) => {
          const i = ids.indexOf(id);
          const room = inboxes[id].room;
          return [names[i], { ...project(i, "preview"), roomId: room?.state === "open" ? room.id : "",
            lead: room?.state === "open" ? room.lead : null, online: index !== 2 }];
        })
      ),
    });
  } else if (req.op === "edit") {
    m.version++;
    Object.assign(m.card, {
      ...req,
      version: m.version,
      below: Object.keys(req.allocations).filter((k) => req.allocations[k].hours < m.card.allocations[k].opinion.minimum),
      allocations: Object.fromEntries(Object.entries(req.allocations).map(([k, v]) => [k, { ...m.card.allocations[k], ...v }])),
    });
  } else if (req.op === "accept") accept();
  else if (req.op === "retry_action")
    delete m.deliveries.find((d) => d.source.group === req.group && d.action.id === req.action).error;
  else m.state = { reject: "rejected", invite: "collecting", cancel: "cancelled", return: "returned" }[req.op];
  m.rev++;
  return structuredClone(m);
};
window.record = m;
window.withReceipts = () => {
  accept();
  for (const d of m.deliveries.filter(d=>d.name==="KBL")) {
    d.source.roomId = "";
    d.source.task = "";
  }
};
const opts = {
  endpointOf: () => ({ machineId: "local", machine: {}, throughMac: layout !== "desktop" }),
  sessions: () => sessions,
  ties,
  inboxes,
  active: true,
  spaces: sessions.map((s, i) => ({ id: s.space, name: i === 2 ? "ML" : "Papers" })),
  todo: {
    snapshot: plans,
    today: plans.content.date,
    settings: { enabled: true, writer: "writer" },
    writer: { machineId: "local", title: "Personal" },
  },
  openRoom: (id, roomId) => {
    window.link = [id, roomId];
  },
};
function Overview() {
  const [editing,setEditing]=useState(null);
  const [,rerender]=useState(0);
  const saveCouncil = value => {
    window.savedContact = value;
    Object.assign(ties.find(g=>g.id===value.id),value);
    rerender(i=>i+1);
  };
  const info = item => {
    const session = sessions.find(s=>s.key===item.members[0].key);
    return {title:session.title, machine:session.machine,spaceName:opts.spaces.find(s=>s.id===session.space)?.name};
  };
  const group = ties.find(g=>g.id===editing?.id);
  const phone = layout==="phone";
  const view = useOverview({
    ...opts,
    visible: true,
    saveCouncil, group:(id,tab)=>setEditing({id,tab}),
    queue: [],
    controls: {},
    resources: { machines: [] },
    refresh: async () => {},
    todo: { ...opts.todo, now: new Date(), done: new Set(), content: null, sessions: [], matches: new Map(), position: {} },
  });
  return (
    <main className={phone ? "app mobile-workbench layout-phone show-terminal" : "app"} style={{display:"grid",gridTemplateColumns:phone?"minmax(0,1fr)":"235px 1fr"}}>
      <div hidden={phone}>{view.index}</div>
      <section className="workspace overview-workspace">{view.content}</section>
      {view.councilPanel}
      {group && <TiedSettings key={group.id} group={group} members={group.members.map(m=>({...m,title:m.role,tags:[]}))}
        candidates={[]} peers={[]} groupNames={[]} initialTab={editing.tab} otherInboxes={[]} pending={[]} busy={false}
        error="" close={()=>setEditing(null)} save={async value=>{
          window.savedContact=value;
          Object.assign(group,value);
          setEditing(null);
        }}
        councilOptions={{groups:ties,spaces:opts.spaces,space:"P1",info,saveCouncil}} />}
    </main>
  );
}
function App() {
  const c = useCouncil(opts);
  window.control = c;
  return (
    <main className={layout === "desktop" ? "app" : "app mobile-workbench layout-" + layout}>
      <div style={{ position: "absolute", left: "46%", top: "50%" }}>
        {c.button}
        <button id="launch" onClick={() => c.start([1, 2, 3].map((i) => ({ id: ids[i], roomId: uid(20 + i) })))}>
          +
        </button>
        {c.decisions.map((d) => (
          <button id="need" key={d.key} onClick={d.click}>
            {d.label}
          </button>
        ))}
        {plans.content.items
          .filter((i) => i.source)
          .map((i) => (
            <MeetingLink source={i.source} key={i.id} open={c.source} />
          ))}
      </div>
      {c.panel}
    </main>
  );
}
const root = createRoot(document.getElementById("root"));
root.render(<App />);
window.mountOverview = (idle = false, unappointed = false, mode = "") => {
  if (idle) {
    sessions.forEach((s,i) => { s.space = i === 2 ? "P2" : "P1"; });
    opts.spaces = [{id:"P1",name:"Papers"},{id:"P2",name:"ML"}];
    ties[0].council.scope = {mode:"all",ids:[]};
    for (const group of ties) {
      group.tags = [group.external.name];
      group.external = { ...group.external,name:"",targets:[] };
      if (group === ties[4]) group.external.liaison = "";
    }
    if(unappointed) ties[0].external.liaison = "";
    m.projects.Archive = {group:ids[4],status:"revoked",needsLiaison:true};
    if (mode === "none") delete ties[0].council.scope;
    if (mode === "few") ties[0].council.scope = {mode:"groups",ids:ids.slice(1,5)};
    sessions[6].offline=true;
    delete inboxes[ids[2]].room;
    inboxes[ids[3]].room.state = "closed";
    Object.assign(m.projects.KBL, {roomId:"", lead:null});
  }
  root.render(<Overview />);
};
