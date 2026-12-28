// Renders the 1200×630 social preview cards (site/assets/share-en.jpg, share-zh.jpg) from the
// screenshots made by shots.mjs. Run from the repository root after shots.mjs: node site/capture/share.mjs
// Headless Chrome only; nothing opens on the desktop.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const assets = pathToFileURL(resolve("site/assets")).href + "/";
const binary = process.env.HAPPIEST_TEST_CHROME || join(homedir(), "Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell");
const out = resolve(process.env.HAPPIEST_SHARE || "site/assets");
const root = mkdtempSync(join(tmpdir(), "happiest-share-"));

const copy = {
  en: {
    title: "Your agents. One team.<br><em>Every decision, your call.</em>",
    lead: "Hand off tasks across machines, run autonomous Rooms, and steer every group from one coordinator.",
    chips: ["Claude Code · Codex · Antigravity", "Rooms & decision cards", "Lead meetings", "macOS + Android"],
  },
  zh: {
    title: "让 Agent 组队协作，<br><em>关键决定由你拍板。</em>",
    lead: "跨机器交接任务、开启 Room 自主协作，并通过全局协调组统筹所有小组。",
    chips: ["Claude Code · Codex · Antigravity", "Room 与决策卡", "负责人会议", "macOS + Android"],
  },
};

try {
  for (const [lang, c] of Object.entries(copy)) {
    const page = join(root, lang + ".html");
    writeFileSync(page, `<!doctype html><html lang="${lang === "zh" ? "zh-CN" : "en"}"><meta charset="utf-8"><style>
@font-face { font-family: Space; src: url(${assets}space-grotesk.woff2); font-weight: 300 700; }
@font-face { font-family: DM; src: url(${assets}dm-sans.woff2); font-weight: 100 900; }
* { box-sizing: border-box; margin: 0; }
body { width: 1200px; height: 630px; overflow: hidden; position: relative; color: #f6f6f4; font: 18px/1.5 DM, "PingFang SC", sans-serif;
  background: radial-gradient(ellipse 70% 80% at 10% 0%, #5b47c9aa, transparent 65%), radial-gradient(ellipse 60% 70% at 95% 100%, #2a7f8a66, transparent 70%), #101113; }
.copy { position: absolute; left: 64px; top: 70px; width: 500px; }
.brand { display: flex; align-items: center; gap: 14px; font: 600 26px Space, sans-serif; }
.brand img { width: 50px; height: 50px; }
h1 { margin-top: 44px; font: 700 ${lang === "zh" ? 46 : 50}px/1.1 Space, "PingFang SC", sans-serif; letter-spacing: -0.03em; }
h1 em { font-style: normal; background: linear-gradient(90deg, #a99bff, #7fd6e0); -webkit-background-clip: text; color: transparent; }
p { margin-top: 24px; color: #c9cbd0; font-size: 19px; max-width: 470px; }
ul { list-style: none; padding: 0; margin-top: 30px; display: flex; flex-wrap: wrap; gap: 10px; }
li { padding: 6px 14px; border-radius: 99px; border: 1px solid #ffffff30; background: #ffffff0d; font-size: 15px; }
.desk { position: absolute; left: 600px; top: 70px; width: 720px; border-radius: 14px; box-shadow: 0 0 0 1px #ffffff30, 0 30px 70px #000a; }
.phone { position: absolute; left: 990px; top: 250px; width: 175px; border-radius: 18px; box-shadow: 0 0 0 1px #ffffff40, 0 24px 60px #000c; }
</style><div class="copy"><div class="brand"><img src="${assets}happiest.svg" alt="">Happiest</div>
<h1>${c.title}</h1><p>${c.lead}</p><ul>${c.chips.map((chip) => `<li>${chip}</li>`).join("")}</ul></div>
<img class="desk" src="${assets}room-${lang}-dark-small.webp" alt=""><img class="phone" src="${assets}room-phone-${lang}-dark.webp" alt="">`);
    const png = join(root, lang + ".png");
    execFileSync(binary, ["--headless", "--no-sandbox", "--hide-scrollbars", "--force-color-profile=srgb", "--allow-file-access-from-files",
      "--user-data-dir=" + join(root, "profile"), "--window-size=1200,630", "--virtual-time-budget=3000", "--screenshot=" + png,
      pathToFileURL(page).href], { stdio: "ignore" });
    execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "82", png, "--out", join(out, `share-${lang}.jpg`)], { stdio: "ignore" });
  }
  console.log("wrote share-en.jpg and share-zh.jpg to " + out);
} finally {
  rmSync(root, { recursive: true, force: true });
}
