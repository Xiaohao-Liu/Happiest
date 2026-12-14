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
const download =
  '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg>';
const brand =
  '<a class="brand" href="#top"><img src="assets/happiest.svg" alt="" width="36" height="36">Happiest</a>';
const threads =
  '<svg class="threads" aria-hidden="true" viewBox="0 0 1500 800" preserveAspectRatio="none">' +
  Array.from(
    { length: 52 },
    (_, i) =>
      `<path d="M-10 ${535 + i * 5} C620 ${1040 - i * 6} 840 ${60 + i * 13} 1510 ${115 - i * 5}"/>`,
  ).join("") +
  "</svg>";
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
    "Bring Claude Code, Codex and Antigravity into one workspace. Review each task before it reaches another terminal.",
    "在同一个工作台里组织 Claude Code、Codex 和 Antigravity。任务交给下一个终端前，先由你审核。",
  );
  const img = (k, alt, w, h, hero = false) =>
    `<a class="zoom ${k}" aria-label="${t("Enlarge", "放大查看")} · ${alt}" href="assets/${k}-${lang}.webp"><img src="assets/${k}-${lang}.webp" ${w === 2160 ? `srcset="assets/${k}-${lang}-small.webp 1080w, assets/${k}-${lang}.webp 2160w" sizes="${hero ? "(min-width: 950px) 60vw, " : ""}100vw"` : ""} width="${w}" height="${h}" alt="${alt}" ${hero ? 'fetchpriority="high"' : 'loading="lazy"'}></a>`;
  const dl = (s) => `<a class="btn" href="${releases}">${download}${s}</a>`;
  const nav = `<a href="#features">${t("Features", "功能")}</a><a href="#handoff">${t("Handoffs", "任务交接")}</a><a href="#setup">${t("Install", "安装")}</a><a href="#updates">${t("Changelog", "更新日志")}</a><a href="${repo}">GitHub ↗</a>`;
  const share = new URL("assets/share-" + lang + ".jpg", base);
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
<link rel="stylesheet" href="style.css"><script>try{if(localStorage.happiestTheme==='light')document.documentElement.className='light'}catch{}</script>
<script defer src="main.js"></script></head>
<body><a href="#main" class="skip">${t("Skip to content", "跳到正文")}</a>
<header>${brand}<nav id="links">${nav}</nav><div class="tools">
<a id="language" lang="${t("zh-CN", "en")}" href="${other}">${t("中文", "EN")}</a>
<button id="theme" aria-label="${t("Light theme", "浅色主题")}"><svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></svg></button>
${dl(t("Download", "下载"))}<button id="menu" aria-label="${t("Menu", "菜单")}" aria-controls="links" aria-expanded="false"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 8h18M3 16h18"/></svg></button></div></header>
<main id="main">
<section class="hero">${threads}<div class="wrap split">
<div><h1>${t("Your agents. <br>One team.<br>Every handoff, <br>your call.", "让 Agent<br>组队协作，<br>每次交接<br>由你决定。")}</h1><p>${desc}</p>
<div class="actions">${dl(t("Download Happiest", "下载 Happiest"))}<a class="btn secondary" href="${repo}">GitHub ↗</a></div></div>
<div class="scene">${img("workspace", t("Claude Code reviewing a checkout patch in the Payments workspace", "Claude Code 在 Payments 工作区审查支付代码"), 2160, 1290, true)}${img("approval", t("A proposed task in the Tied inbox", "Tied 收件箱里的待审任务"), 900, 470, true)}</div></div></section>
<section id="features" class="wrap split block"><div>
<h2>${t("Give each agent a role with Tied", "Tied 团队分工")}</h2>
<p>${t("Let Claude Code review a patch and Codex implement it. Each agent keeps its native CLI. You choose who can hand work to whom.", "让 Claude Code 审查改动，交给 Codex 实现。每个 Agent 都用自己的原生 CLI，组内谁可以把任务交给谁，由你设置。")}</p>
<p>${t("For work across projects or machines, name a liaison in each group. Your Mac relays the task between groups while online.", "跨项目、跨机器协作时，给各组指定对接人。Mac 在线时，Happiest 负责在组间转交任务。")}</p>
<div class="agents">${["Claude Code", "Codex", "Antigravity"].map((s, i) => `<span><img width="22" height="22" src="assets/${["claude", "codex", "antigravity"][i]}.svg" alt="">${s}</span>`).join("")}</div></div>
<div class="plate">${img("tied", t("Reviewer and Builder connected to the Perf Lab liaison", "Reviewer 和 Builder 与 Perf Lab 对接人协作"), 900, 969)}</div></section>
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
<section class="wrap block paper"><div class="pair"><h2>Agentic Overleaf</h2><p>${t("Let an agent revise your online LaTeX project. Accept or reject each change in the editor and watch the PDF update on the right.", "让 Agent 修改在线 LaTeX 项目。你在编辑器里逐块接受或拒绝改动，右侧的 PDF 实时更新。")}</p></div>
${img("overleaf", t("LaTeX edits and the compiled paper side by side", "在线 LaTeX 修改与编译后的论文并排显示"), 2160, 1290)}</section>
<section class="wrap extras block">
<article><h2>${t("Plugins for your workflow", "工作流插件")}</h2><p>${t("Give agents access to signed-in sites through Dia. Cookies stay in the browser. Jump from the floating Todos bar to a session and sync Skills across machines and agents.", "通过 Dia 授权 Agent 访问已登录的网页，Cookie 留在浏览器里。从顶部 Todos 浮岛一键跳到会话，还能在机器和 Agent 间同步 Skills。")}</p>${img("plugins", t("Plugins in Happiest settings", "插件设置"), 900, 410)}</article>
<article><h2>${t("Spaces by project", "按项目划分空间")}</h2><p>${t("Keep each project in its own Space. Use one pane, split it top to bottom or open multiple windows on Mac.", "每个项目用一个 Space。单窗专注工作，上下分屏对照，也可以在 Mac 上打开多个窗口。")}</p>${img("spaces", t("Space name and color controls", "空间名称和颜色选项"), 690, 669)}</article>
<article class="mobile"><div><h2>${t("Continue on Android", "手机上接着用")}</h2><p>${t("Scan a QR code to pair your phone. Rejoin the same sessions over an encrypted connection while your Mac is online.", "扫码配对 Android 手机。Mac 在线时，随时通过加密连接接回原来的会话。")}</p></div>${img("phone", t("Android session list", "Android 会话列表"), 824, 1640)}</article>
<article><h2>${t("Local first", "本地优先")}</h2><p>${t("Sessions run in tmux and survive a closed window. Remote machines need no resident Happiest service. Tied handoffs neither store nor forward your SSH passwords or keys.", "会话跑在 tmux 里，关掉窗口后 Agent 继续工作。远程机器无需常驻 Happiest 服务。Tied 交接不保存、不转发 SSH 密码或密钥。")}</p></article></section>
<section id="setup" class="wrap block pair"><div><h2>${t("Get Happiest", "下载 Happiest")}</h2>
<p>${t("Choose your installer on GitHub Releases.", "前往 GitHub Releases 选择安装包。")}</p><div class="actions">${dl("macOS · Apple Silicon")}${dl("Android")}</div>
<p>${t("The Mac build is ad hoc signed. After the first launch attempt, go to System Settings → Privacy & Security and choose Open Anyway.", "Mac 版采用 ad-hoc 签名。首次尝试打开后，前往「系统设置 → 隐私与安全性」，选择「仍要打开」。")}</p>
<p>${t("Install tmux, Python 3 and at least one supported agent CLI on each machine that runs sessions.", "在运行会话的机器上安装 tmux、Python 3 和至少一个受支持的 Agent CLI。")}</p>
<a href="${doc}#${t("build-from-source", "从源码构建")}">${t("Build from source", "从源码构建")} ↗</a></div>
<div id="updates"><h2>${t("Changelog", "更新日志")}</h2>${zh ? "<p>以下摘要摘自英文发布记录。</p>" : ""}
${notes.map(([, v, date, line]) => `<div class="note"><strong>v${v}</strong> <time>${date}</time><p lang="en">${escape(line.split(/(?<=\.)\s+/)[0])}</p></div>`).join("")}
<a href="${releases}">${t("All releases", "全部版本")} ↗</a></div></section></main>
<footer class="wrap">${brand}<a href="${repo}">GitHub</a><a href="${doc}">README</a><a href="${repo}/blob/main/DESIGN.md">DESIGN.md</a><a href="${repo}/blob/main/DEVELOPMENT.md">DEVELOPMENT.md</a><span>${t("Project license unspecified", "项目未声明许可证")}</span></footer></body></html>`,
  );
}
