// Exercise the real Council hook, decisions, version selector and isolated Todos helper. Only the meeting IPC is seeded.
import { build } from "esbuild";
import { spawn, execFileSync } from "node:child_process";
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";

const root = await mkdtemp(join(tmpdir(), "happiest-room-ui-"));
const artifacts = resolve(process.env.HAPPIEST_TEST_ARTIFACTS || root);
await mkdir(artifacts, { recursive: true });
await cp("node_modules/pdfjs-dist/build/pdf.worker.min.mjs", root + "/pdf.worker.min.mjs");
await build({
  bundle: true,
  outfile: root + "/app.js",
  format: "iife",
  jsx: "automatic",
  logLevel: "silent",
  loader: { ".woff2": "empty", ".woff": "empty", ".ttf": "empty", ".svg": "dataurl", ".png": "dataurl" },
  define: { "process.env.NODE_ENV": '"production"', "import.meta.env.VITE_HAPPIEST_MOBILE_LAYOUT": '"phone"' },
  plugins: [
    {
      name: "worker",
      setup(builder) {
        builder.onResolve({ filter: /\?url$/ }, () => ({ path: "worker", namespace: "worker" }));
        builder.onLoad({ filter: /.*/, namespace: "worker" }, () => ({
          contents: "export default new URL('pdf.worker.min.mjs',location.href).href;",
        }));
      },
    },
  ],
  entryPoints: ["scripts/fixtures/council-ui.tsx"],
});
const env = { ...process.env, HOME: root, HAPPIEST_TMUX: root + "/tmux" };
await writeFile(
  env.HAPPIEST_TMUX,
  '#!/bin/sh\ncase "$*" in\n*display-message*) echo "%2|2|0|0|0|codex";;\n*capture-pane*) echo "› ";;\n*) exit 4;;\nesac\n',
  { mode: 0o700 }
);
function tool(args, data) {
  return JSON.parse(
    execFileSync("python3", ["src-tauri/src/ssh/happiest-todos.py", ...args], { env, input: JSON.stringify(data), encoding: "utf8" })
  );
}
const item = (id, title, time) => ({ id, title, time, actions: [] });
const before = tool(["write", "--json"], {
  version: 2,
  date: "2027-01-04",
  items: [item("keep", "组会", "09:00-10:00"), item("review", "核对引文", "10:00-11:00"), item("remove", "旧版汇报", "16:00-17:00")],
  plans: [{ date: "2027-01-05", items: [item("tomorrow", "整理评审意见", "09:00-10:00")] }],
}).result;
tool(["done", "keep", "--json"]);
await writeFile(
  root + "/fixture.js",
  `window.plan=${JSON.stringify(
    before
  )};window.__TAURI_INTERNALS__ = { metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } }, invoke: async () => null, transformCallback: () => 0 };`
);
await writeFile(
  root + "/index.html",
  '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="app.css"><body style="margin:0;background:var(--canvas);color:var(--fg)"><div id="root"></div><script src="fixture.js"></script><script src="app.js"></script>'
);
const binary =
  process.env.HAPPIEST_TEST_BROWSER ||
  join(homedir(), "Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell");
const chrome = spawn(
  binary,
  [
    "--no-sandbox",
    "--disable-gpu",
    "--allow-file-access-from-files",
    "--remote-debugging-port=0",
    "--user-data-dir=" + root + "/profile",
    "about:blank",
  ],
  { stdio: "ignore" }
);
let ws;
try {
  let port;
  for (let i = 0; i < 200 && !port; i++) {
    try {
      port = (await readFile(root + "/profile/DevToolsActivePort", "utf8")).split("\n")[0];
    } catch {
      await sleep(50);
    }
  }
  ws = new WebSocket(
    (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((p) => p.type === "page").webSocketDebuggerUrl
  );
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let seq = 0;
  const waiting = new Map(),
    errors = [];
  ws.addEventListener("message", (event) => {
    const m = JSON.parse(event.data);
    waiting.get(m.id)?.(m);
    waiting.delete(m.id);
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description);
  });
  const cdp = (method, params = {}) =>
    new Promise((ok, fail) => {
      const id = ++seq;
      waiting.set(id, (m) => (m.error ? fail(Error(m.error.message)) : ok(m.result)));
      ws.send(JSON.stringify({ id, method, params }));
    });
  const read = async (expression) => {
    const r = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description);
    return r.result.value;
  };
  const wait = async (expression, label) => {
    for (let i = 0; i < 150; i++) {
      if (await read(expression).catch(() => false)) return;
      await sleep(40);
    }
    throw Error("Timeout: " + label + " " + JSON.stringify(errors) + " " + (await read("document.body.innerText")));
  };
  const click = (selector) => read(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const clickText = (selector, text) =>
    read(
      `[...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.textContent.includes(${JSON.stringify(text)})).click()`
    );
  const shoot = async (name, width, height) =>
    writeFile(
      join(artifacts, name + ".png"),
      Buffer.from(
        (
          await cdp("Page.captureScreenshot", {
            format: "png",
            captureBeyondViewport: true,
            clip: { x: 0, y: 0, width, height, scale: 1 },
          })
        ).data,
        "base64"
      )
    );
  await cdp("Runtime.enable");
  await cdp("Runtime.addBinding", { name: "todoRPC" });
  ws.addEventListener("message", async (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method !== "Runtime.bindingCalled" || msg.params.name !== "todoRPC") return;
    try {
      const data = tool(["_draft", "codex-00000000-0000-4000-8000-000000000000"], JSON.parse(msg.params.payload));
      await read("reply(" + JSON.stringify(data) + ")");
    } catch (e) {
      await read("reply(null," + JSON.stringify(String(e)) + ")");
    }
  });
  let width, height;
  async function boot(layout = "desktop", language = "zh", theme = "dark", w = 1100, h = 990) {
    width = w;
    height = h;
    const phone = layout !== "desktop";
    await cdp("Network.setUserAgentOverride", {
      platform: phone ? "Linux armv8l" : "MacIntel",
      userAgent: phone
        ? "Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile Safari/537.36"
        : "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36",
    });
    await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: phone });
    await cdp("Page.navigate", { url: "file://" + root + "/index.html?" + new URLSearchParams({ language, theme, layout }) });
    await wait("!!document.querySelector('#need') && document.readyState==='complete'", "Needs me " + errors);
  }
  const visible = (selector) => wait(`!!document.querySelector(` + JSON.stringify(selector) + `)`, selector);
  const setInput = (selector, value) =>
    read(
      `(()=>{const field=document.querySelector(` +
        JSON.stringify(selector) +
        `);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field),'value').set.call(field,` +
        JSON.stringify(value) +
        `);
    field.dispatchEvent(new Event('input',{bubbles:true}))})()`
    );
  const disabled = () => read("document.querySelector('.cm-foot .primary').disabled");
  const snap = async (name) => {
    await sleep(100);
    await shoot(name, width, height);
    const result =
      await read(`(()=>{const box=document.querySelector('dialog'), body=box.querySelector('.cm-body'), f=box.querySelector('.cm-foot');
      const inside=[...box.querySelectorAll('.cm-grid,.cm-row,.cm-foot,.cm-edit-time,header,nav,.cm-body,.cm-shell,.cm-top')];
      return {wide:inside.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.className,e.scrollWidth,e.clientWidth]),fits:box.getBoundingClientRect().bottom<=innerHeight+1&&(!f||f.getBoundingClientRect().bottom<=innerHeight+1)&&body.clientHeight>30,
        animations:document.getAnimations().filter(a=>a.effect?.getTiming().iterations===Infinity).length}})()`);
    assert.deepEqual(result, { wide: [], fits: true, animations: 0 }, name + " " + JSON.stringify(result));
  };
  const heading = () => read("document.querySelector('.cm-shell').innerText");
  const primary = () => click(".cm-foot .primary");
  const invite = async () => {
    await click("#launch");
    await visible(".cm-body textarea");
    await setInput(".cm-body textarea", "下周如何分配写作与实验时间？周五前完成论文初稿，复核时段不可压缩。");
    await primary();
    await visible(".cm-topic");
    assert.equal(await read("calls.filter(c=>c.op==='invite').length"), 0);
  };
  await boot();
  await invite();
  await snap("01-preview-zh-dark");
  await clickText(".cm-foot button", "取消邀请");
  await visible(".cm-open");
  assert.equal(await read("calls.filter(c=>c.op==='invite').length"), 0);
  await click(".cm-top .icon-button:last-child");
  await invite();
  await primary();
  await visible(".cm-list details");
  assert.equal(await read("calls.filter(c=>c.op==='invite'&&c.reviewed).length"), 1);
  await boot();
  await click("#need");
  await visible(".cm-total");
  assert.equal(await read("document.querySelectorAll('.cm-steps > *').length"),5);
  assert.equal(await read("document.querySelector('.cm-steps [aria-current=step]')?.dataset.step"),"3");
  await snap("02-decision-zh-dark");
  assert.match(await heading(), /40 h[^]*26 h[^]*10 h[^]*30 \/ 30 h/);
  await click('.cm-steps button[data-step="2"]');
  await visible(".cm-limits");
  for (const word of ["缺席", "离线", "已拒绝", "已提交"]) assert.ok((await heading()).includes(word));
  await snap("03-discussion-zh-dark");
  await clickText(".cm-top nav button", "决策");
  await click('[aria-label="KBL 增加一小时"]');
  assert.ok(await disabled());
  assert.match(await heading(), /超额 1 h/);
  await snap("04-excess-zh-dark");
  await clickText(".cm-top nav button", "意见");
  await clickText(".cm-top nav button", "决策");
  assert.match(await heading(), /超额 1 h/);
  await click('[aria-label="KBL 减少一小时"]');
  assert.equal(await disabled(), false);
  await setInput('input[aria-label="FusionA 分配小时"]', "12");
  assert.ok(await disabled());
  await click(".cm-options button");
  assert.equal(await disabled(), false);
  await clickText(".cm-foot button", "放弃修改");
  await click('[aria-label="FusionA 减少一小时"]');
  await primary();
  await wait("record.version===2", "V2");
  await visible(".cm-top .select-trigger");
  assert.equal(await read('calls.filter(c=>c.op==="accept").length'), 0);
  await click(".cm-top .select-trigger");
  await clickText(".select-options li", "V1");
  await wait("document.querySelector('.cm-state').textContent.includes('只读')", "old version");
  assert.equal(await read("document.querySelectorAll('.cm-foot,.cm-spinner').length"), 0);
  await click(".cm-top .select-trigger");
  await clickText(".select-options li", "V2");
  await visible(".cm-foot .primary");
  await primary();
  await visible(".cm-badges");
  await snap("05-receipts-zh-dark");
  await read("Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copyOnly=text}}})");
  await clickText(".cm-badges button", "复制指令");
  await wait("window.copyOnly?.includes('完成方法章节')", "copied one instruction");
  assert.equal(await read("calls.filter(c=>c.op==='retry_action').length"),0);
  await clickText(".cm-badges button", "重试");
  assert.deepEqual(await read("calls.filter(c=>c.op==='retry_action').map(c=>[c.action,c.group])"), [
    ["a1", await read("record.projects.FusionA.group")],
  ]);
  await primary();
  await visible(".cm-edit-time");
  await setInput(".cm-slot input:not([type=date])", "13:00-14:00");
  await click(".cm-edit-time button");
  await clickText(".cm-slot summary", "核对引文");
  await setInput('[aria-label="核对引文 时间"]', "11:00-12:00");
  await click("details[open] .cm-edit-time button");
  await clickText(".cm-slot summary", "旧版汇报");
  await click("details[open] .danger-text");
  await primary();
  await visible(".cm-list");
  await snap("06-plan-zh-dark");
  for (const word of ["新增", "改期", "移除"]) assert.ok((await heading()).includes(word));
  const changed = structuredClone(before.content);
  changed.items[1].time = "12:00-13:00";
  changed.plans[0].items[0].time = "15:00-16:00";
  tool(["write", "--base", before.revision, "--json"], changed);
  await primary();
  await wait("document.body.innerText.includes('未保存')", "stale save");
  await primary();
  await visible(".cm-body input[type=radio]");
  await snap("07-conflict-zh-dark");
  assert.ok(await disabled());
  await clickText(".cm-check", "11:00-12:00");
  await primary();
  await visible(".cm-slot");
  await primary();
  await visible(".cm-list");
  await primary();
  await wait("document.body.innerText.includes('日程已保存')", "saved");
  const stored = tool(["show", "--json"]).result;
  assert.deepEqual(stored.content.items.map((i) => i.id).slice(0, 2), ["keep", "review"]);
  assert.equal(stored.content.items[1].time, "11:00-12:00");
  assert.equal(stored.content.plans[0].items[0].time, "15:00-16:00");
  assert.deepEqual(stored.done, ["keep"]);
  assert.equal(stored.content.items.length, 3);
  const ref = stored.content.items[2].source;
  assert.equal(ref.version, 2);
  await click(".cm-top .icon-button:last-child");
  await read("control.source(" + JSON.stringify(ref) + ")");
  await visible(".cm-badges");
  await clickText(".cm-row .text-button", "打开 FusionA 房间 T-3");
  assert.deepEqual(await read("link"), [ref.group, ref.roomId]);
  for (const [layout, language, theme, w, h, shot] of [
    ["desktop", "en", "light", 1120, 980, "08-decision-en-light"],
    ["phone", "zh", "light", 390, 844, "09-decision-phone-zh-light"],
    ["phone", "en", "dark", 360, 480, "10-decision-short-en-dark"],
    ["hd", "en", "light", 900, 620, "11-decision-hd-en-light"],
  ]) {
    await boot(layout, language, theme, w, h);
    await click("#need");
    await visible(".cm-total");
    // S-02: rounds read like the Rooms list (#21aa), never as 8-character hashes.
    assert.doesNotMatch(await read("document.querySelector('dialog[open]').innerText"), /\b[0-9a-f]{8}\b/, "no 8-character round hash in " + shot);
    await snap(shot);
  }
  await boot("phone", "zh", "dark", 390, 844);
  await invite();
  await snap("12-preview-phone-zh-dark");
  await boot("desktop", "en", "light");
  await invite();
  await snap("13-preview-en-light");
  await boot();
  await click("#need");
  await visible(".cm-total");
  await clickText(".cm-foot button", "退回补充");
  await wait("record.state==='returned'", "returned");
  await clickText(".cm-foot button", "拒绝");
  await clickText(".cm-foot button", "确认拒绝");
  await wait("record.state==='rejected'", "rejected");
  assert.equal(await read("calls.filter(c=>c.op==='accept').length"), 0);
  await boot();
  await read('record.hours=25;record.topic=record.topic.replace("30","25")');
  await click("#need");
  await visible(".cm-total");
  await setInput('input[aria-label="FusionA 分配小时"]', "13");
  await setInput('input[aria-label="KBL 分配小时"]', "4");
  await click(".cm-options button");
  await primary();
  await visible(".cm-check.warn input");
  assert.ok(await disabled());
  assert.match(await heading(), /最低需求超出预算/);
  await snap("14-below-minimum-zh-dark");
  await click(".cm-check.warn input");
  assert.equal(await disabled(), false);
  await primary();
  await wait("record.state==='accepted'", "accepted tradeoff");
  assert.equal(await read("calls.filter(c=>c.op==='accept'&&c.confirmBelow).length"), 1);
  await boot("desktop", "zh", "dark", 1390, 930);
  await read("mountOverview()");
  await visible(".ov-alert > button");
  await click(".ov-alert > button");
  await visible(".cm-total");
  await click(".cm-top .icon-button:last-child");
  await click('[data-view="rooms"]');
  await visible(".rooms-row-main");
  await click('[aria-label="选择 FusionA"]');
  await click('[aria-label="选择 KBL"]');
  await clickText(".rooms-selection button", "发起负责人会议");
  await visible(".cm-body textarea");
  assert.equal(await read("document.querySelectorAll('.cm-body input:checked').length"), 2);
  await snap("15-selected-rounds-zh-dark");
  await setInput(".cm-body textarea", "如何协调 /private/example 下的项目？");
  await primary();
  await visible(".cm-topic");
  assert.ok(await disabled());
  await click(".cm-note input");
  assert.equal(await disabled(), false);
  await read("record.rev++");
  await primary();
  await wait("document.body.innerText.includes('Stale')", "stale invitation");
  assert.equal(await read("record.state"), "preview");
  await boot();
  await click("#need");
  await visible(".cm-total");
  await read("record.rev++; record.projects.FusionA.changed=true; control.refresh()");
  await wait("!!document.querySelector('.cm-top [role=alert]')", "reload before changing version");
  assert.ok(await disabled());
  await click(".cm-top [role=alert] button");
  await wait("document.querySelector('.cm-foot .primary').textContent.includes('V2')", "new decision after date change");
  assert.equal(await read("calls.filter(c=>c.op==='accept').length"), 0);
  await boot("desktop","zh","light",1550,1050);
  await read("mountOverview(true)");
  await visible(".ov-alert > button");
  await click('[data-view="rooms"]');
  await visible(".rooms-row-main");
  await click('[aria-label="选择 FusionA"]');
  await click('[aria-label="选择 KBL"]');
  assert.equal(await read("document.querySelector('[aria-label=\"选择 Archive\"]').disabled"),true);
  assert.match(await read("document.querySelector('.rooms-list').innerText"),/设置对接人后可参会/);
  assert.equal(await read("document.querySelectorAll('.rooms-row input:checked').length"),2);
  assert.match(await read("document.querySelector('.rooms-list').innerText"),/空闲 · 未开任务/);
  await sleep(150);
  await shoot("16-idle-selected", width, height);
  await clickText(".rooms-mode button","组织架构");
  await visible(".org-group[data-selected] .org-seat");
  await sleep(350);
  assert.equal(await read("document.querySelectorAll('.org-group[data-selected]').length"),2);
  assert.ok(await read("[...document.querySelectorAll('.org-group[data-selected]')].some(e=>e.innerText.includes('KBL')&&e.innerText.includes('空闲')&&!!e.querySelector('.org-seat'))"));
  await shoot("17-idle-chart",width,height);
  await clickText(".rooms-selection button","发起负责人会议");
  await visible(".cm-body textarea");
  assert.equal(await read("document.querySelectorAll('.cm-body input:checked').length"),2);
  await setInput(".cm-body textarea","下周写作和实验各留多少时间？");
  assert.equal(await disabled(), false);
  await snap("18-idle-compose");
  await primary();
  await visible(".cm-topic");
  assert.equal(await disabled(), false);
  assert.equal(await read("record.projects.KBL.roomId"),"");
  await snap("19-idle-preview");
  await clickText(".cm-foot button","取消邀请");
  await visible(".cm-open");
  await click(".cm-top .icon-button:last-child");
  await clickText(".rooms-mode button","列表");
  await clickText(".rooms-selection button","清空");
  await clickText(".rooms-chips button","已结束");
  await visible('[aria-label="选择 Review"]');
  await click('[aria-label="选择 Review"]');
  await clickText(".rooms-selection button","发起负责人会议");
  await visible(".cm-body textarea");
  await setInput(".cm-body textarea","如何复核？");
  assert.equal(await disabled(),false);
  await primary();
  await visible(".cm-topic");
  assert.equal(await disabled(),false);
  assert.equal(await read("record.projects.Review.roomId"),"");
  await snap("20-closed-preview");

  async function contactView(phone=false, noHost=false) {
    await boot(phone?"phone":"desktop","zh",phone?"light":"dark",phone?412:1420,phone?890:940);
    await read("mountOverview(true,"+noHost+")");
    await visible('[data-view="rooms"]');
    await click('[data-view="rooms"]');
    await visible(".rooms-row .rooms-appoint");
    await sleep(150);
  }
  const focused = "document.activeElement?.matches('.tied-liaison .select-trigger')";
  await contactView();
  await click(".rooms-row .rooms-appoint");
  await wait(focused,"direct focus on the group's liaison control");
  await shoot("21-project-settings",width,height);
  await click(".tied-liaison .select-trigger");
  await visible(".tied-liaison .select-menu:popover-open li");
  await clickText(".tied-liaison .select-menu li","Alpha");
  await click(".tied-settings-footer button[type=submit]");
  await wait("!!window.savedContact","save a liaison without a public name");
  assert.equal(await read("savedContact.external.name"),"");
  assert.equal(await read("savedContact.external.liaison===savedContact.members[0].key"),true);
  await wait("!document.querySelector('[aria-label=\"选择 Archive\"]').disabled","newly appointed group selectable");
  await wait("document.querySelector('[aria-label=\"选择 Archive\"]').checked","saved from list selects the group");
  assert.match(await read("document.querySelector('.rooms-launch').textContent"),/（1）/);
  await contactView(false,true);
  await visible(".rooms-coordinator .rooms-appoint");
  assert.equal(await read("document.querySelectorAll('.rooms-row input:enabled').length"),0);
  await shoot("22-coordinator-missing",width,height);
  await click(".rooms-coordinator .rooms-appoint");
  await wait(focused,"coordinator liaison focused");
  await visible(".council-appoint");
  await shoot("23-coordinator-settings",width,height);
  await click(".council-appoint");
  assert.ok(await read(focused));
  await contactView(false,true);
  await click('[aria-label="负责人会议"]');
  await visible(".cm-top .warn button");
  assert.equal(await disabled(),true);
  await shoot("28-coordinator-blocked",width,height);
  await click(".cm-top .warn button");
  await wait(focused,"meeting dialog opens coordinator liaison settings");
  await contactView(true);
  await read("document.querySelector('.rooms-row .rooms-appoint').scrollIntoView({block:'center'})");
  await sleep(180);
  await shoot("27-phone-list",width,height);
  await clickText(".rooms-mode button","组织架构");
  await visible(".org-outline-info .rooms-appoint");
  await wait(`(() => {
    const button = document.querySelector('.org-outline-info .rooms-appoint');
    button.scrollIntoView({block:'center',behavior:'instant'});
    const r = button.getBoundingClientRect();
    return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2) === button;
  })()`,"phone outline setup action reachable");
  await sleep(180);
  const point = await read(`(() => {
    const r = document.querySelector('.org-outline-info .rooms-appoint').getBoundingClientRect();
    return {x:r.x+r.width/2,y:r.y+r.height/2};
  })()`);
  assert.ok(point.y > 0 && point.y < height, JSON.stringify(point));
  // Capture the scrolled viewport. A document clip at (0, 0) can move the
  // mobile viewport back to its origin before the pointer reaches its target.
  await writeFile(join(artifacts,"24-phone-contact.png"), Buffer.from(
    (await cdp("Page.captureScreenshot",{format:"png",captureBeyondViewport:false})).data,"base64"));
  assert.ok(await read(`document.elementFromPoint(${point.x},${point.y}).matches('.org-outline-info .rooms-appoint')`));
  for (const type of ["mousePressed","mouseReleased"])
    await cdp("Input.dispatchMouseEvent",{...point,type,button:"left",clickCount:1});
  await wait(focused,"phone liaison focused");
  await shoot("25-phone-settings",width,height);
  await contactView();
  await clickText(".rooms-mode button","组织架构");
  await visible(".org-group .rooms-appoint");
  await click(".org-group .rooms-appoint");
  await wait(focused,"graph liaison focused");
  await click(".tied-settings-footer button[type=button]");
  await clickText(".rooms-mode button","列表");
  await clickText(".rooms-meeting button","打开会议");
  await wait("document.querySelector('.cm-top')?.innerText.includes('需要设置对接人')","legacy invitation warning");
  await shoot("26-legacy-review",width,height);
  const entry = async (mode, layout="desktop",language="zh",theme="light") => {
    await boot(layout,language,theme,layout==="phone"?390:1440,layout==="phone"?844:1030);
    await read("mountOverview(true,false,"+JSON.stringify(mode)+")");
    await visible('[data-view="rooms"]');
    await click('[data-view="rooms"]');
    await visible(".rooms-launch");
    await sleep(130);
  };
  const viewport = async name => {
    await sleep(100);
    await writeFile(join(artifacts,name+".png"), Buffer.from(
      (await cdp("Page.captureScreenshot",{format:"png",captureBeyondViewport:false})).data,"base64"));
  };
  await entry("none");
  await visible(".rooms-guide");
  await viewport("29-guide");
  await click(".rooms-guide button");
  await click(".cm-setup .select-trigger");
  await clickText(".cm-setup .select-options li","Council");
  await click(".dialog-actions .primary");
  await wait("!document.querySelector('.rooms-guide') && !!document.querySelector('.rooms-host-start')","coordinator selected");
  await click(".rooms-host-start");
  await visible(".cm-body textarea");
  assert.equal(await read("document.querySelectorAll('.cm-invitees input:checked').length"),0);
  await entry("few","desktop","zh","dark");
  assert.match(await read("document.querySelector('.rooms-list').innerText"),/未开 Room · 已设对接人 Research，可直接参加负责人会议/);
  // S-06: the idle card names its liaison once.
  assert.equal(await read("[...document.querySelectorAll('.rooms-row')].filter(e=>e.innerText.includes('已设对接人 Research')).map(e=>e.querySelector('.rooms-meta').innerText.includes('对接人')).join()"), "false");
  await viewport("30-launcher");
  await click(".rooms-bar .rooms-launch");
  await visible(".cm-body textarea");
  await setInput(".cm-body textarea","下一轮论文如何安排？");
  assert.match(await heading(),/未在协调范围/);
  assert.match(await heading(),/Mac 6 离线 · 缓存 .*将跳过/);
  assert.match(await heading(),/未开 Room · 由对接人 Research/);
  // S-02: invitees with distinct names need no round tag.
  assert.equal(await read("document.querySelectorAll('.cm-invitees .cm-round').length"), 0);
  await snap("31-invite-issues");
  await clickText(".cm-invitee button","一键去设置");
  await visible(".cm-setup .cm-pick-contact");
  await click(".cm-setup .select-trigger");
  await clickText(".cm-setup .select-options li","Alpha");
  await wait("document.querySelector('.cm-invitee [aria-label=Archive]').checked","repaired contact selected");
  await clickText(".cm-invitee button","加入范围");
  await visible(".cm-setup");
  await click("dialog:has(.cm-setup) .dialog-actions .primary");
  await wait("document.querySelector('.cm-invitee [aria-label=Relay]').checked","scope repaired");
  assert.equal(await read("document.querySelector('.cm-body textarea').value"),"下一轮论文如何安排？");
  assert.equal(await read("document.querySelectorAll('.cm-invitees input:checked').length"),2);
  await snap("32-repaired");
  await entry("few");
  await click(".rooms-check");
  await visible(".cm-contact-item");
  // S-05: the liaison picker looks like a field and the footer is set off from the list, clear of the dialog's edge.
  assert.equal(await read(`(()=>{const d=document.querySelector('dialog:has(.cm-setup)'),f=d.querySelector('.cm-setup-footer'),b=f.querySelector('button').getBoundingClientRect(),
    tr=getComputedStyle(d.querySelector('.cm-pick-contact .select-trigger'));return [d.getBoundingClientRect().bottom-b.bottom>=8,getComputedStyle(f).borderTopWidth!=='0px',tr.borderTopColor!==getComputedStyle(d).backgroundColor,getComputedStyle(f.querySelector('button')).borderTopStyle!=='none'].join()})()`), "true,true,true,true");
  await viewport("33-batch");
  await click("dialog:has(.cm-setup) .dialog-actions button");
  await clickText(".rooms-actions button","协调设置");
  await visible(".cm-group-setup");
  assert.match(await read("document.querySelector('.cm-group-setup').innerText"),/FusionA · Papers · Mac 1/);
  await viewport("34-scope-settings");
  await clickText(".cm-group-setup button","去设置");
  await click(".cm-group-setup .cm-pick-contact .select-trigger");
  await clickText(".cm-group-setup .select-options li","Alpha");
  await wait("window.savedContact?.tags[0]==='Archive'","batch update peer");
  await entry("few","phone");
  const dockVisible = "(()=>{const e=document.querySelector('.rooms-dock');if(!e)return false;const r=e.getBoundingClientRect();return r.bottom<=innerHeight+1&&r.top>=innerHeight-115&&e.scrollWidth<=e.clientWidth+1})()";
  await wait(dockVisible,"phone default dock");
  await viewport("35-phone-default");
  await clickText(".rooms-chips button","已结束");
  await wait(dockVisible, "short phone list keeps the dock near the bottom");
  await viewport("42-phone-short-list");
  await clickText(".rooms-chips button","当前");
  await cdp("Emulation.setDeviceMetricsOverride", {width:844,height:390,deviceScaleFactor:1,mobile:true});
  await sleep(120);
  await wait(dockVisible, "phone in landscape retains the dock");
  await viewport("43-phone-landscape");
  await cdp("Emulation.setDeviceMetricsOverride", {width:390,height:844,deviceScaleFactor:1,mobile:true});
  await wait(dockVisible, "phone back in portrait");
  await click('[aria-label="选择 FusionA"]');
  await clickText(".rooms-mode button","组织架构");
  await visible(".org-outline-info .rooms-appoint");
  await read("document.querySelector('.org-outline-info .rooms-appoint').scrollIntoView({block:'center',behavior:'instant'})");
  await wait(dockVisible,"phone dock retained after selection");
  await viewport("36-phone-selected");
  await click(".rooms-dock .rooms-launch");
  await visible(".cm-body textarea");
  assert.equal(await read("document.querySelectorAll('.cm-invitees input:checked').length"),1);
  await snap("37-phone-invite");
  await entry("few","desktop","en","light");
  await viewport("38-launcher-en");
  await click(".rooms-launch");
  await visible(".cm-body textarea");
  await snap("39-invite-en");
  await entry("few");
  await read("withReceipts()");
  await clickText(".rooms-meeting button","打开会议");
  await visible(".cm-badges");
  assert.match(await heading(),/打开 KBL 收件箱/);
  await snap("40-destinations");
  await clickText(".cm-row button","打开 KBL 收件箱");
  await visible(".cm-group-receipt");
  assert.match(await read("document.querySelector('.cm-group-receipt').innerText"),/导出指标对照表/);
  assert.equal(await read("window.link"),undefined);
  await viewport("41-group-inbox");
  // S-03: a decision without a room is a group inbox decision.
  assert.doesNotMatch(await read("document.body.innerText"), /(^|[^各])组行动/);
  console.log("PASS: coordinator, launcher, batch checks, scope and liaison changes keep draft and auto-select, sticky phone controls and group receipt.");
  assert.deepEqual(errors, []);
  console.log(
    "PASS: review/cancel, invitations, participant states, allocation limits, edits, old versions, receipts, targeted retry, real Todos merge and trace, reject, desktop/phone/HD."
  );
} catch (e) {
  const state = await fetch(
    "http://127.0.0.1:" + (await readFile(root + "/profile/DevToolsActivePort", "utf8")).split("\n")[0] + "/json"
  )
    .then((r) => r.json())
    .catch(() => []);
  console.error(state[0]?.title);
  throw e;
} finally {
  ws?.close();
  chrome.kill();
  await sleep(200);
  await rm(root, { recursive: true, force: true });
}
