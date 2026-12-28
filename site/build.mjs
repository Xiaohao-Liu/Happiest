import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const repo = "https://github.com/Xiaohao-Liu/Happiest",
  releases = repo + "/releases";
const base = new URL(
  process.env.SITE_URL || "https://xiaohao-liu.github.io/Happiest/",
);
const escape = (s) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const notes = readFileSync("../RELEASES.md", "utf8")
  .split(/^## /m)
  .slice(1, 4)
  .map((entry) => {
    const match = entry.match(
      /^(\d+\.\d+\.\d+) — (\d{4}-\d\d-\d\d).*?\r?\n\s*- (.+)/,
    );
    if (!match)
      throw Error("Unexpected release format: " + entry.split("\n")[0]);
    return match;
  });
if (!notes.length) throw Error("No releases found");
// Release notes may be written in English or Chinese; mark each summary with its language.
const chinese = (line) => /[\u3400-\u9fff]/.test(line);
const firstSentence = (line) => line.split(chinese(line) ? /(?<=。)/ : /(?<=\.)\s+/)[0];
const download =
  '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg>';
const brand =
  '<a class="brand" href="#top"><img src="assets/happiest.svg" alt="" width="36" height="36">Happiest</a>';
// The hero uses Happiest's new-session cloud background, rendered by site/clouds.js.
const clouds = '<div class="clouds" aria-hidden="true"><canvas></canvas></div>';
const logo = { claude: "Claude Code", codex: "Codex", antigravity: "Antigravity" };

// Tied diagram: three machines, one relay. Coordinates for a wide and a tall layout.
const layouts = {
  wide: {
    box: "0 0 720 460",
    labelAtTop: true,
    frames: { A: [20, 20, 280, 170], B: [420, 20, 280, 170], C: [215, 315, 290, 130, "bottom"] },
    nodes: { a1: [95, 115], a2: [220, 115], b1: [500, 115], b2: [625, 115], c1: [295, 385], c2: [425, 385] },
    hub: [360, 235],
    links: {
      a1a2: "M95 93 C95 62 220 62 220 93",
      a2h: "M220 137 C220 200 296 235 324 235",
      hb1: "M396 235 C432 235 500 200 500 137",
      b1b2: "M500 93 C500 62 625 62 625 93",
      b2h: "M625 137 C625 220 512 256 394 247",
      ha2: "M324 235 C296 235 220 200 220 137",
      hc1: "M360 271 C360 312 295 322 295 363",
      c1c2: "M353 385 L367 385",
    },
  },
  tall: {
    box: "0 0 380 660",
    labelAtTop: false,
    frames: { A: [40, 12, 320, 152], B: [40, 316, 320, 152], C: [40, 494, 320, 152] },
    nodes: { a1: [115, 100], a2: [282, 100], b1: [115, 404], b2: [282, 404], c1: [115, 582], c2: [282, 582] },
    hub: [200, 240],
    links: {
      a1a2: "M115 78 C115 52 282 52 282 78",
      a2h: "M282 122 C282 192 254 240 236 240",
      hb1: "M164 240 C115 240 115 330 115 382",
      b1b2: "M115 382 C115 356 282 356 282 382",
      b2h: "M282 382 C282 318 252 262 228 258",
      ha2: "M236 240 C254 240 282 192 282 122",
      hc1: "M200 276 L200 520 C200 545 115 534 115 560",
      c1c2: "M173 582 L224 582",
    },
  },
};
function tiedSvg(kind, t) {
  const L = layouts[kind];
  const frame = (k, label) => {
    const [x, y, w, h, at] = L.frames[k];
    const ty = L.labelAtTop && at !== "bottom" ? y + 24 : y + h - 14;
    return `<g class="frame" data-f="${k}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="18"/><circle cx="${x + 20}" cy="${ty - 4}" r="3.5"/><text x="${x + 31}" y="${ty}">${label}</text></g>`;
  };
  const node = (k, agent, role) => {
    const [x, y] = L.nodes[k];
    return `<g class="node" data-n="${k}" transform="translate(${x} ${y})"><rect x="-58" y="-22" width="116" height="44" rx="12"/><image href="assets/${agent}.svg" x="-48" y="-11" width="22" height="22"/><text class="nm" x="-20" y="-3">${logo[agent]}</text><text class="rl" x="-20" y="12">${role}</text></g>`;
  };
  const [hx, hy] = L.hub;
  const [ex, ey] = L.nodes.b1;
  return `<svg class="tied-map ${kind}" viewBox="${L.box}" role="img" aria-label="${t("Agents on three machines exchange tasks through Happiest and your inbox", "三台机器上的 Agent 通过 Happiest 和你的收件箱交换任务")}">
${frame("A", "MacBook · payments")}${frame("B", "gpu-01 · perf-lab")}${frame("C", "studio-mac · paper")}
${Object.entries(L.links)
  .map(([k, d]) => `<path class="link" data-l="${k}" d="${d}"/><path class="flow" data-l="${k}" d="${d}"/>`)
  .join("")}
${node("a1", "claude", t("Reviewer", "审查"))}${node("a2", "codex", t("Builder · liaison", "实现 · 对接人"))}${node("b1", "codex", t("Liaison", "对接人"))}${node("b2", "antigravity", t("Runner", "压测"))}${node("c1", "claude", t("Writer · liaison", "写作 · 对接人"))}${node("c2", "antigravity", t("Editor", "编辑"))}
<g class="enter" transform="translate(${ex + 46} ${ey - 34})"><rect x="-17" y="-13" width="34" height="26" rx="7"/><text y="5">↵</text></g>
<g class="hub" transform="translate(${hx} ${hy})"><circle class="halo" r="50"/><circle r="36"/><image href="assets/happiest.svg" x="-18" y="-18" width="36" height="36"/><text class="status" y="-48" data-idle="${t("Inbox", "收件箱")}" data-wait="${t("Needs you", "待你审核")}" data-ok="${t("Approved ✓", "已批准 ✓")}" data-relay="${t("Relaying", "转交中")}">${t("Inbox", "收件箱")}</text></g>
<circle class="packet" r="6" cx="-20" cy="-20"/></svg>`;
}

for (const lang of ["en", "zh"]) {
  const zh = lang === "zh",
    t = (a, b) => (zh ? b : a);
  const file = t("index.html", "zh.html"),
    other = t("zh.html", "index.html");
  const doc = repo + "/blob/main/" + t("README.md", "README.zh-CN.md");
  const title = t(
    "Happiest — A workspace for CLI agent teams",
    "Happiest — 让命令行 Agent 组队协作",
  );
  const desc = t(
    "Bring Claude Code, Codex and Antigravity into one workspace. Run autonomous Rooms, hold lead meetings with a global coordinator, and confirm every decision.",
    "在同一个工作台里组织 Claude Code、Codex 和 Antigravity。开启 Room 按任务自主协作，通过全局协调组开负责人会议，关键决定与每次下派始终由你拍板。",
  );
  const lead = t(
    "Bring Claude Code, Codex and Antigravity into one workspace. Hand off tasks across machines, run autonomous Rooms, and steer every group from one coordinator.",
    "在同一个工作台里组织 Claude Code、Codex 和 Antigravity。跨机器交接任务、开启 Room 自主协作，并通过全局协调组统筹所有小组。",
  );
  // Each product shot exists for both themes; CSS shows the one matching the page, and the hidden
  // copy is lazy so it is not fetched. Wide shots also come in a 1080-pixel version.
  const img = (k, alt, w, h, hero = false) =>
    ["dark", "light"]
      .map((theme) => {
        const f = `assets/${k}-${lang}-${theme}`;
        const eager = hero && theme === "dark";
        return `<a class="zoom ${k} shot-${theme}" aria-label="${t("Enlarge", "放大查看")} · ${alt}" href="${f}.webp"><img src="${f}.webp" ${w === 2160 ? `srcset="${f}-small.webp 1080w, ${f}.webp 2160w" sizes="(min-width: 950px) 60vw, 100vw"` : ""} width="${w}" height="${h}" alt="${alt}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'}></a>`;
      })
      .join("");
  const dl = (s) => `<a class="btn" href="${releases}">${download}${s}</a>`;
  const nav = `<a href="#tied">Tied</a><a href="#room">Room</a><a href="#spaces">${t("Spaces", "空间")}</a><a href="#plugins">${t("Plugins", "插件")}</a><a href="#setup">${t("Install", "安装")}</a><a href="#updates">${t("Changelog", "更新日志")}</a><a href="${repo}">GitHub ↗</a>`;
  const share = new URL("assets/share-" + lang + ".jpg", base);

  // A Tied handoff, a Room decision card, a lead-meeting assignment and a Room result, all in the same three states.
  const feed = [
    ["claude", t("Claude Code · Reviewer", "Claude Code · 审查"), "Perf Lab · gpu-01", t("Load-test checkout retries and verify zero duplicate charges.", "对结账重试做压力测试，确认不会重复扣款。")],
    ["codex", "Codex · Room T-4", t("You · Decision card", "你 · 决策卡"), t("Keep the 24h retry lease or switch to per-request idempotency keys?", "沿用 24 小时重试租约，还是改为按请求幂等键？")],
    ["antigravity", t("Antigravity · Coordinator", "Antigravity · 协调主持"), t("Paper", "论文组") + " · studio-mac", t("Open an autonomous Room to tighten evaluation figures before Friday.", "开启自主协作 Room，周五前完成实验图表与正文复核。")],
    ["codex", "Perf Lab · Room T-7", "Payments", t("p99 latency 412 ms → 188 ms. Zero duplicate charges. Report attached.", "p99 延迟从 412 ms 降到 188 ms，无重复扣款，报告已附在任务中。")],
  ];
  const states = `<em class="state"><span class="s-wait">${t("Needs you", "待你审核")}</span><span class="s-ok">${t("Approved", "已批准")}</span><span class="s-sent">↵ ${t("Sent", "已发送")}</span></em>`;
  const liveFeed = `<ol class="feed" aria-label="${t("Example handoffs", "交接示例")}">${feed
    .map(
      ([a, from, to, text], i) =>
        `<li class="toast${i < 2 ? " pos" + i : ""}" data-agent="${a}"><img src="assets/${a}.svg" alt="" width="26" height="26"><div><b>${from}</b><span class="route">→ ${to}</span><p>${text}</p></div>${states}</li>`,
    )
    .join("")}</ol>`;
  const chips = `<div class="chips" aria-hidden="true">${Object.entries(logo)
    .map(([k, n]) => `<span data-agent="${k}"><img src="assets/${k}.svg" alt="" width="18" height="18">${n}</span>`)
    .join("")}<span class="you"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4.5 4.5-6.5 8-6.5s7 2 8 6.5"/></svg>${t("You", "你")}</span></div>`;

  const steps = [
    [t("Propose", "提议"), t("Builder on your MacBook asks Perf Lab for a load test.", "MacBook 上的 Builder 请 Perf Lab 做压测。")],
    [t("You review", "你来审核"), t("The task waits in your inbox. Edit, approve or reject it.", "任务停在收件箱，可以编辑、批准或拒绝。")],
    [t("Cross machines", "跨机器转交"), t("Happiest relays it to the liaison on gpu-01. No password or key is forwarded.", "Happiest 把任务交给 gpu-01 上的对接人，不转发密码或密钥。")],
    [t("Press Enter", "按回车执行"), t("It fills the destination terminal. Results come back the same way.", "任务填入目标终端，结果沿同一路径返回。")],
  ];

  const points = (items) => `<ul class="points">${items.map(([h, d]) => `<li><b>${h}</b><span>${d}</span></li>`).join("")}</ul>`;
  const roomPoints = points([
    [t("One goal, clear tasks", "目标与任务树"), t("Tasks track owners, blockers, deliverables and thread replies—no more scrolling through five terminals to see what finished.", "任务树记录负责人、阻塞原因、交付物和讨论线程，不用在五个终端间来回翻找进展。")],
    [t("Live org chart", "实时组织图"), t("You sit at the top as the board. Click any member card to jump straight to their terminal, or click your node to jump to pending decisions.", "你位于组织图顶端的董事会位置。点任意成员卡片直达终端，点「你」直达待你决定的卡片。")],
    [t("Decision cards on demand", "按需决策卡"), t("Scope changes, trade-offs and risky actions pause for a structured card—choose an option, add a note, and the lead wakes immediately.", "涉及方向选择、范围变更或高风险操作时自动发卡；选定或补充意见后，负责人立即被唤醒继续推进。")],
    [t("Decide from your phone", "手机上随时拍板"), t("On Android, the org chart collapses into a compact avatar strip so alerts and the first decision card sit right on the first screen.", "手机端自动把组织图收起为头像条，告警与首张决策卡直接呈现在首屏，出门也能顺手拍板。")],
  ]);
  const meetingPoints = points([
    [t("Read-only visibility, masked and logged", "只读掌握全局，自动脱敏留痕"), t("The coordinator reads recent terminal output, Room tasks, Monitor summaries and Todos for groups in scope. Likely secrets are automatically masked, and every read leaves an audit note.", "协调组只读访问范围内各组的最近终端输出、Room 任务与动态、Monitor 摘要和 Todos；疑似密钥自动遮蔽，每次读取均留存记录。")],
    [t("Quietly bring leads back online", "开会自动恢复离线负责人"), t("Opening a meeting refreshes every machine and silently resumes exited, recoverable lead sessions without typing a single command or interrupting running work.", "开会时自动刷新各台机器，静默恢复已退出且可续接的负责人会话——绝不发送指令、不打断运行中任务；无法恢复的直接给出原因与一键处理。")],
    [t("Every cross-group action needs your card", "四类动作，逐张决策卡确认"), t("Assign tasks, open an autonomous Room, dissolve an idle group (keeping a read-only archive) or propose a new Tied group—each arrives as its own decision card.", "向下派任务、让负责人开 Room、请求解散闲置组（保留只读归档）或提议新增 Tied 组，每一条都以独立决策卡交给你确认，高风险操作需显式勾选护栏。")],
    [t("Clear receipts and offline queuing", "落点清晰，离线自动排队"), t("Confirmed actions write live receipts right under the meeting task: jump straight to the target Room task, retry a failed delivery, or copy the instruction.", "确认后的执行状态直接记录在会议任务下：已送达一键跳转目标房间任务，离线自动排队等待上线，失败支持单条重试或复制指令。")],
  ]);
  const roomPhone = ["dark", "light"]
    .map((theme) => `<img class="corner shot-${theme}" src="assets/room-phone-${lang}-${theme}.webp" width="780" height="1560" alt="${t("The same Room on a phone, with the first decision card on screen", "手机上的同一个 Room，首屏就是第一张决策卡")}" loading="lazy">`)
    .join("");

  const spaceDemo = `<div class="live-frame"><iframe data-src="demo/index.html?language=${lang}" title="${t("Live Happiest workbench with four demo Spaces", "带有四个演示空间的 Happiest 工作台")}" tabindex="-1"></iframe></div>`;

  const plugins = [
    ["dia", t("Dia browser", "Dia 浏览器"), t("Agents read signed-in pages through Dia; cookies stay in the browser. Design mode sends the elements you click to a session.", "Agent 通过 Dia 读取已登录网页，Cookie 留在浏览器。设计模式把你点选的元素发给会话。"), '<div class="viz v-dia"><i></i><i></i><i></i><b></b><svg class="cursor" viewBox="0 0 24 24"><path d="M5 3l14 8-6 1.5L10 19z"/></svg></div>'],
    ["overleaf", "Agentic Overleaf", t("An agent revises your online LaTeX project. Accept or reject each change and the PDF refreshes beside it.", "Agent 修改在线 LaTeX 项目。你逐块接受或拒绝，旁边的 PDF 随之更新。"), '<div class="viz v-tex"><i class="del"></i><i class="add"></i><i></i><span class="pdf"></span></div>'],
    ["todos", "Todos", t("An agent keeps your plan. The top island shows what is next and jumps to its session.", "交给一个 Agent 维护计划。顶部浮岛显示下一项，一键跳到对应会话。"), '<div class="viz v-todo"><i></i><i></i><i></i></div>'],
    ["exp", t("Experiments", "实验"), t("Agents register runs from their sessions. Follow metrics and unread results on one board.", "Agent 在会话里登记实验。在一个面板里查看指标和未读结果。"), '<div class="viz v-exp"><svg viewBox="0 0 120 40"><polyline pathLength="100" points="0,34 15,30 30,31 45,22 60,24 75,15 90,12 105,8 120,6"/></svg></div>'],
    ["skills", "Skills", t("Import Skills once and sync them to chosen machines and agents, with conflicts shown for review.", "导入一次 Skills，同步到选定的机器和 Agent，冲突交给你处理。"), '<div class="viz v-sync"><i></i><i></i><i></i><b></b></div>'],
    ["vh", "Very Happy", t("Sign in to connect machines already running a Very Happy daemon. Open Web terminals, browse files and forward ports straight from Happiest, or start Tied agents on those machines.", "登录账号即可接入已有 daemon 的机器，直接在 Happiest 里打开 Web 终端、浏览文件和做端口转发，也能在这些机器上创建 Agent 并加入 Tied 协作。"), `<div class="viz v-vh"><b></b><span>${t("Terminal", "终端")}</span><span>${t("Files", "文件")}</span><span>${t("Ports", "端口")}</span></div>`],
  ];
  const pluginGrid = `<div class="plugin-grid">${plugins
    .map(([k, name, text, viz]) => `<article class="plug reveal" data-p="${k}">${viz}<div class="plug-head"><h3>${name}</h3><span class="switch" aria-hidden="true"></span></div><p>${text}</p></article>`)
    .join("")}<a class="plug build reveal" href="${repo}/blob/main/src/plugin-settings.tsx"><span class="plus" aria-hidden="true">+</span><h3>${t("Build yours in", "欢迎 build in")}</h3><p>${t("Turn your own workflow into a plugin. Start from the Dia, Overleaf and Todos implementations.", "把你的工作流做成插件内置进来，可以参考 Dia、Overleaf 和 Todos 的实现。")} ↗</p></a></div>`;

  writeFileSync(
    file,
    `<!doctype html>
<html lang="${t("en", "zh-CN")}" id="top"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${desc}">
<link rel="canonical" href="${new URL(zh ? file : ".", base)}">
<link rel="alternate" hreflang="en" href="${base}"><link rel="alternate" hreflang="zh-CN" href="${new URL("zh.html", base)}">
<meta property="og:type" content="website"><meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:image" content="${share}"><meta property="og:url" content="${new URL(zh ? file : ".", base)}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${share}"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${desc}">
<link rel="icon" href="assets/happiest.svg">
<link rel="preload" as="font" crossorigin href="assets/space-grotesk.woff2" type="font/woff2">
<link rel="stylesheet" href="style.css"><script>document.documentElement.classList.add('js');document.documentElement.dataset.theme='dark';try{if(localStorage.happiestTheme==='light'){document.documentElement.classList.add('light');document.documentElement.dataset.theme='light'}}catch{}</script>
<script defer src="clouds.js"></script><script defer src="main.js"></script></head>
<body><a href="#main" class="skip">${t("Skip to content", "跳到正文")}</a>
<header>${brand}<nav id="links">${nav}</nav><div class="tools">
<a id="language" lang="${t("zh-CN", "en")}" href="${other}">${t("中文", "EN")}</a>
<button id="theme" aria-label="${t("Light theme", "浅色主题")}"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></svg></button>
${dl(t("Download", "下载"))}<button id="menu" aria-label="${t("Menu", "菜单")}" aria-controls="links" aria-expanded="false"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 8h18M3 16h18"/></svg></button></div></header>
<main id="main">
<section class="hero">${clouds}<div class="wrap split">
<div><h1>${t("Your agents. <br>One team.<br>Every decision, <br>your call.", "让 Agent<br>组队协作，<br>关键决定<br>由你拍板。")}</h1><p>${lead}</p>
<div class="actions">${dl(t("Download Happiest", "下载 Happiest"))}<a class="btn secondary" href="${repo}">GitHub ↗</a></div></div>
<div class="scene">${chips}${img("workspace", t("Claude Code reviewing a checkout patch in the Payments workspace", "Claude Code 在 Payments 工作区审查支付代码"), 2160, 1290, true)}${liveFeed}</div></div></section>
<section id="tied" class="block feature"><div class="wrap split">
<div class="reveal"><span class="kicker">01 · Tied</span><h2>${t("One team across projects and machines", "跨项目、跨机器，组成一个团队")}</h2>
<p>${t("Give Claude Code, Codex and Antigravity roles inside a group. Connect groups in other projects or on other machines through a liaison. Your Mac relays each task, and every task stops in your inbox first.", "在小组里给 Claude Code、Codex 和 Antigravity 分配角色，再通过对接人连接其他项目、其他机器上的小组。Mac 负责转交任务，每个任务都先进你的收件箱。")}</p>
<ol class="steps">${steps.map(([h, d], i) => `<li${i ? "" : ' class="on"'}><b>${h}</b><span>${d}</span></li>`).join("")}</ol>
<p class="next">${t("When a project spans multiple steps, open a Room to let the group run on its own.", "如果一个目标需要多步连续推进，可以为小组开启下方的 Room 自主协作。")}</p></div>
<div class="map reveal">${tiedSvg("wide", t)}${tiedSvg("tall", t)}</div></div></section>
<section id="handoff"><div class="wrap block">
<h2>${t("Every handoff, your call.", "每次交接由你决定。")}</h2>
<p>${t("Review, edit or reject a proposal in your inbox. Approval fills the destination terminal. Only you can press Enter to send it.", "Agent 提议的任务先进收件箱，你可以编辑、批准或拒绝。批准只会填入目标终端，等你按回车才执行。")}</p>
<div class="demo" data-state="review">
<div class="row"><strong>${t("Try a handoff", "模拟一次交接")}</strong><button id="reset">${t("Start over", "重新体验")} ↺</button></div>
<div class="pair"><div class="panel"><label for="task">${t("Inbox", "收件箱")} · Payments → Perf Lab</label>
<textarea id="task" maxlength="180" rows="4" spellcheck="false">${t("Load-test checkout retries. Check for duplicate charges and send the results to Payments.", "对结账重试进行压力测试，检查是否重复扣款，把结果交给 Payments。")}</textarea>
<div class="actions"><button id="reject" class="btn secondary">${t("Reject", "拒绝")}</button><button id="approve" class="btn">${t("Approve", "批准")}</button></div></div>
<div class="panel terminal"><strong>Perf Lab / ${t("Terminal", "终端")}</strong><pre id="line"></pre><button class="btn" id="enter" disabled>${t("Press Enter", "按回车")} ↵</button></div></div>
<p role="status" data-review="${t("Edit the proposal or choose an action. This demo runs locally.", "可以直接修改提议，再选择操作。演示仅在本页运行。")}" data-ready="${t("Approved. The terminal is waiting for Enter.", "已批准。终端正在等待你按回车。")}" data-rejected="${t("Rejected. Nothing reached the terminal.", "已拒绝。任务没有进入终端。")}" data-done="${t("Demo complete. No real task was sent.", "演示完成，未发送真实任务。")}"></p></div></div></section>
<section id="room" class="block feature"><div class="wrap split media-left">
<div class="duo reveal">${img("room", t("The Payments Room beside its terminal: goal, org chart and a decision card", "Payments 的 Room 停靠在终端旁：目标、组织图和决策卡"), 2160, 1880)}${roomPhone}</div>
<div class="reveal"><span class="kicker">02 · Room</span><h2>${t("Give a team one goal. Step in only when it counts.", "给小组一个目标，只在需要拍板时出现")}</h2>
<p>${t("Open a Room for any Tied group to turn ad-hoc chat into structured execution. Members split the goal into tasks along their routes and work autonomously inside a wake and time budget—surfacing a decision card only when your call is needed.", "为任意 Tied 小组开启 Room，把零散对话变成围绕目标的任务协作。成员按既定分工和预算自主拆分并推进任务，只在遇到关键取舍时弹出决策卡请你拍板。")}</p>
${roomPoints}</div></div></section>
<section id="overview" class="block feature"><div class="wrap split">
<div class="reveal"><span class="kicker">03 · ${t("Overview & Lead Meeting", "总览与负责人会议")}</span><h2>${t("See every group at once. Hold a meeting without waiting for leads.", "一眼看清全部小组，开会不必等负责人在场")}</h2>
<p>${t("Overview’s Rooms view brings every Tied group across your Mac and remote machines into one list and org chart. Click Start lead meeting to open your global coordinator’s Room right inside Overview—talk through priorities directly, and confirm each action before anything crosses a group.", "在工作概览的 Rooms 页面里，用列表和组织架构俯瞰本机与远程主机上的全部 Tied 小组。点击「开启负责人会议」，直接在总览旁打开全局协调组的 Room，与协调主持对话定策，再逐条确认要下派的动作。")}</p>
${meetingPoints}</div>
<div class="reveal">${img("overview-meeting", t("Overview Rooms with the lead meeting open beside it: lead states and decision cards", "总览 Rooms 旁原地打开的负责人会议：各组负责人状态与决策卡"), 2160, 1640)}</div></div></section>
<section id="spaces" class="block feature"><div class="wrap live">
${spaceDemo}
<div class="live-copy reveal"><span class="kicker">04 · Spaces</span><h2>${t("Slide between projects", "左右滑动，切换项目")}</h2>
<p>${t("Give payments, research and writing their own Space with a name and color. Swipe with two fingers, use a shortcut or click a dot to switch. Each Space keeps its sessions, Tied groups and layout, and shows the last terminal snapshot while live output reconnects.", "支付、研究、写作各用一个 Space，各有名字和颜色。双指滑动、快捷键或点击圆点即可切换。每个 Space 保留自己的会话、Tied 小组和布局，重连期间先显示上次的终端画面。")}</p>
<p class="try">${t("Shown here is the Happiest workbench with demo data, swiping through its Spaces on the session list the way two fingers do on a Mac trackpad.", "左侧是载入演示数据的 Happiest 工作台，正像在 Mac 触控板上双指滑动那样，在会话列表上依次切换空间。")}</p></div></div></section>
<section id="plugins" class="block feature"><div class="wrap">
<div class="plugin-intro reveal"><span class="kicker">05 · ${t("Plugins", "插件")}</span><h2>${t("Plug in the rest of your workflow", "把其余工作流也接进来")}</h2>
<p>${t("Turn plugins on in Settings → Plugins. Each one asks for the access its workflow needs, and agent changes still wait for your review.", "在「设置 → 插件」中按需开启。每个插件只申请所需的权限，Agent 的改动仍然等你审核。")}</p></div>
${pluginGrid}</div></section>
<section class="wrap extras block">
<article class="mobile reveal"><div><h2>${t("Continue on your phone", "手机上接着用")}</h2><p>${t("Pair your phone with a QR code—or sign in via Very Happy—to rejoin live sessions, answer Room decision cards and hold lead meetings from Android.", "扫码配对手机（或通过 Very Happy 登录），随时在 Android 上接回会话、直接回复 Room 决策卡，或在总览里开启负责人会议。")}</p></div>${img("phone", t("Session list on a phone", "手机上的会话列表"), 780, 1560)}</article>
<article class="reveal"><h2>${t("Local first", "本地优先")}</h2><p>${t("Sessions live in tmux and survive a closed window. Remote machines need no resident Happiest service. Tied handoffs never forward SSH keys, and coordinator reads mask likely secrets and log every access.", "会话跑在 tmux 里，关掉窗口后 Agent 继续工作。远程主机无需常驻 Happiest 服务。Tied 交接不保存也不转发 SSH 密钥，协调组只读访问自动遮蔽疑似密钥并留存记录。")}</p></article></section>
<section id="setup" class="wrap block pair"><div><h2>${t("Get Happiest", "下载 Happiest")}</h2>
<p>${t("Choose your installer on GitHub Releases.", "前往 GitHub Releases 选择安装包。")}</p><div class="actions">${dl("macOS · Apple Silicon")}${dl("Android")}</div>
<p>${t("The Mac build is ad hoc signed. After the first launch attempt, go to System Settings → Privacy & Security and choose Open Anyway.", "Mac 版采用 ad-hoc 签名。首次尝试打开后，前往「系统设置 → 隐私与安全性」，选择「仍要打开」。")}</p>
<p>${t("Install tmux, Python 3 and at least one supported agent CLI on each machine that runs sessions.", "在运行会话的机器上安装 tmux、Python 3 和至少一个受支持的 Agent CLI。")}</p>
<a href="${doc}#${t("build-from-source", "从源码构建")}">${t("Build from source", "从源码构建")} ↗</a></div>
<div id="updates"><h2>${t("Changelog", "更新日志")}</h2>${notes.some(([, , , line]) => chinese(line) !== zh) ? `<p>${t("These summaries come from the Chinese release notes.", "以下摘要摘自英文发布记录。")}</p>` : ""}
${notes.map(([, v, date, line]) => `<div class="note"><strong>v${v}</strong> <time>${date}</time><p lang="${chinese(line) ? "zh-CN" : "en"}">${escape(firstSentence(line))}</p></div>`).join("")}
<a href="${releases}">${t("All releases", "全部版本")} ↗</a></div></section></main>
<footer class="wrap">${brand}<a href="${repo}">GitHub</a><a href="${doc}">README</a><a href="${repo}/blob/main/DESIGN.md">DESIGN.md</a><a href="${repo}/blob/main/DEVELOPMENT.md">DEVELOPMENT.md</a><span>${t("Project license unspecified", "项目未声明许可证")}</span></footer></body></html>`,
  );
}
