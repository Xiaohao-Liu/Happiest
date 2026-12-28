// Old lead meetings are read-only records: the real records hook and dialog, the isolated Todos helper and the Rooms entry.
// Only the meeting IPC is seeded; it rejects every write except a single retry.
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
    await wait("document.querySelector('#records')?.dataset.count==='2' && document.readyState==='complete'", "records loaded " + errors);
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
  const snap = async (name) => {
    await sleep(100);
    await shoot(name, width, height);
    const result = await read(`(()=>{const box=document.querySelector('dialog'), body=box.querySelector('.cm-body'), f=box.querySelector('.cm-foot');
      const inside=[...box.querySelectorAll('.cm-row,.cm-foot,.cm-edit-time,header,nav,.cm-body,.cm-shell,.cm-top')];
      return {wide:inside.filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.className,e.scrollWidth,e.clientWidth]),fits:box.getBoundingClientRect().bottom<=innerHeight+1&&(!f||f.getBoundingClientRect().bottom<=innerHeight+1)&&body.clientHeight>30,
        animations:document.getAnimations().filter(a=>a.effect?.getTiming().iterations===Infinity).length}})()`);
    assert.deepEqual(result, { wide: [], fits: true, animations: 0 }, name + " " + JSON.stringify(result));
  };
  const dialog = () => read("document.querySelector('dialog[open]').innerText");
  const primary = () => click(".cm-foot .primary");
  // Nothing in a record can invite, collect input, edit or decide.
  const readOnly = async (label) => {
    assert.deepEqual(await read(`(()=>{const box=document.querySelector('dialog[open]');
      return {fields:box.querySelectorAll('.cm-body textarea,.cm-body input[type=number],.cm-top .select-trigger').length,
        buttons:[...box.querySelectorAll('button')].map(b=>b.textContent.trim()).filter(t=>/邀请|接受|拒绝|退回|修改方案|保存为|Invite|Accept|Reject|Return|Edit proposal|Save as/.test(t))}})()`),
      { fields: 0, buttons: [] }, label);
  };
  await boot();
  await click("#records");
  await visible(".cm-open");
  assert.match(await dialog(), /旧会议记录/);
  assert.match(await dialog(), /旧流程 · 只读/);
  assert.match(await dialog(), /邀请流程已停用/);
  assert.match(await read("document.querySelectorAll('.cm-open')[1].innerText"), /未完成 · 已停用/);
  await snap("01-records-zh-dark");
  // An accepted meeting opens on its receipts.
  await clickText(".cm-open", "30");
  await visible(".cm-badges");
  await readOnly("receipts");
  await snap("02-receipts-zh-dark");
  await read("Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.copyOnly=text}}})");
  await clickText(".cm-badges button", "复制指令");
  await wait("window.copyOnly?.includes('完成方法章节')", "copied one instruction");
  assert.equal(await read("calls.filter(c=>c.op==='retry_action').length"), 0);
  await clickText(".cm-badges button", "重试");
  await wait("calls.some(c=>c.op==='retry_action')", "retry sent");
  assert.deepEqual(await read("calls.filter(c=>c.op==='retry_action').map(c=>[c.action,c.group])"), [["a1", await read("record.projects.FusionA.group")]]);
  await wait("![...document.querySelectorAll('.cm-badges button')].some(b=>b.textContent.includes('重试'))", "retry cleared");
  // The decision as it was accepted, without controls.
  await clickText(".cm-top nav button", "决策卡");
  await wait("document.querySelector('.cm-body').innerText.includes('优先完成论文初稿')", "decision shown");
  assert.match(await dialog(), /留出两小时统一图表/);
  assert.match(await dialog(), /完成方法章节/);
  await readOnly("decision");
  await snap("03-decision-zh-dark");
  // The Todos draft from the meeting still merges through the real helper.
  await clickText(".cm-top nav button", "行动回执");
  await visible(".cm-badges");
  await primary();
  await visible(".cm-edit-time");
  await setInput(".cm-slot input:not([type=date])", "13:00-14:00");
  await click(".cm-edit-time button");
  await snap("04-plan-zh-dark");
  for (let i = 0; i < 4 && !(await read("document.body.innerText.includes('日程已保存')")); i++) {
    await primary();
    await sleep(250);
  }
  await wait("document.body.innerText.includes('日程已保存')", "saved");
  const stored = tool(["show", "--json"]).result;
  assert.deepEqual(stored.content.items.map((i) => i.id).slice(0, 2), ["keep", "review"]);
  assert.ok(stored.content.items.some((i) => i.id === "remove"), "unrelated items stay");
  assert.deepEqual(stored.done, ["keep"]);
  const ref = stored.content.items.find((i) => i.source)?.source;
  assert.ok(ref, "the scheduled item keeps its source");
  // Back from the Todos item to the action it came from.
  await click(".cm-top header .icon-button:last-child");
  await read("control.source(" + JSON.stringify(ref) + ")");
  await visible(".cm-badges");
  assert.match(await dialog(), /日程来源/);
  await read("window.link = undefined");
  await clickText(".cm-row .text-button", "打开 FusionA 房间 T-3");
  assert.deepEqual(await read("link"), [ref.group, ref.roomId]);
  // An unfinished meeting says it will not continue and offers nothing to do.
  await click("#records");
  await visible(".cm-open");
  await clickText(".cm-open", "评审周期");
  await wait("document.querySelector('.cm-body')?.innerText.includes('不会再继续')", "unfinished note");
  await readOnly("unfinished");
  assert.deepEqual(await read("forbidden"), []);
  assert.equal(await read("calls.filter(c=>['start','invite','accept','edit','return','reject','cancel'].includes(c.op)).length"), 0);
  for (const [layout, language, theme, w, h, shot] of [
    ["desktop", "en", "light", 1120, 980, "05-receipts-en-light"],
    ["phone", "zh", "light", 390, 844, "06-receipts-phone-zh-light"],
    ["phone", "en", "dark", 360, 640, "07-receipts-phone-en-dark"],
  ]) {
    await boot(layout, language, theme, w, h);
    await click("#records");
    await visible(".cm-open");
    await read("document.querySelector('.cm-open').click()");
    await visible(".cm-badges");
    assert.doesNotMatch(await dialog(), /\b[0-9a-f]{8}\b/, "no 8-character round hash in " + shot);
    await snap(shot);
  }
  console.log("PASS: old meetings are read-only records: receipts with a single retry and copy, the accepted decision, the real Todos merge and trace, unfinished meetings stopped; zh/en, dark/light, phone.");
  // Rooms: the entry is the coordinator's room; the records sit on the coordinator card. No selection or invitation.
  const entry = async (mode, layout = "desktop", language = "zh", theme = "light") => {
    await boot(layout, language, theme, layout === "phone" ? 390 : 1440, layout === "phone" ? 844 : 1030);
    await read("mountOverview(" + JSON.stringify(mode) + ")");
    await visible('[data-view="rooms"]');
    await click('[data-view="rooms"]');
    await visible(".rooms-launch");
    await sleep(130);
  };
  const viewport = async (name) => {
    await sleep(100);
    await writeFile(join(artifacts, name + ".png"), Buffer.from((await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: false })).data, "base64"));
  };
  const gone = async (label) => {
    const text = await read("document.body.innerText");
    for (const word of ["邀请所选组", "批量检查对接人", "设置对接人后可参会", "设置对接人后可主持", "第 1 步", "可直接参加负责人会议", "Invite selected", "Check liaisons"])
      assert.ok(!text.includes(word), label + ": " + word);
    assert.equal(await read("document.querySelectorAll('.rooms input[type=checkbox], .rooms-selection, .org-meeting, .org-outline-meeting, .rooms-meeting').length"), 0, label);
  };
  await entry("none");
  await visible(".rooms-guide");
  await gone("guide");
  await click(".rooms-guide button");
  await click(".cm-setup .select-trigger");
  await clickText(".cm-setup .select-options li", "Council");
  await click(".dialog-actions .primary");
  await wait("!document.querySelector('.rooms-guide') && !!document.querySelector('.rooms-host-start')", "coordinator selected");
  await entry("");
  await gone("list");
  await visible(".rooms-records");
  assert.match(await read("document.querySelector('.rooms-records').innerText"), /旧会议记录（2）/);
  await viewport("08-rooms-zh-light");
  await read("window.link = undefined");
  await click(".rooms-host-start");
  await wait("Array.isArray(window.link)", "coordinator room opened");
  assert.equal(await read("!!document.querySelector('dialog[open] .cm-shell')"), false, "the meeting button opens no dialog");
  await click(".rooms-records");
  await visible(".cm-open");
  await viewport("09-rooms-records-zh-light");
  await click(".cm-top header .icon-button:last-child");
  await click('.rooms-mode button:last-child');
  await visible(".org-chart");
  await gone("org chart");
  assert.equal(await read("document.querySelectorAll('.org-legend [data-kind=meeting]').length"), 0);
  await viewport("10-org-zh-light");
  await entry("", "phone", "en", "dark");
  await gone("phone");
  await visible(".rooms-dock .rooms-launch");
  await viewport("11-rooms-phone-en-dark");
  // Coordination settings: no liaison gate and no batch check.
  await read("document.querySelector('.rooms-coordinator .rooms-actions button:last-child').click()");
  await wait("document.body.innerText.includes('负责人会议就是这个组的 Room') || document.body.innerText.includes(\"The lead meeting is this group's Room\")", "settings note");
  await gone("settings");
  await viewport("12-settings-en-dark");
  assert.deepEqual(errors, []);
  console.log("PASS: Rooms has no selection, invitation, liaison gate or meeting banner; the coordinator card opens the room and the past records; settings drop the liaison gate.");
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
