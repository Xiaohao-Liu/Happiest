// Captures the product screenshots in site/assets from the real app with the demo data in spaces-fixture.js.
// Run from the repository root: node site/capture/shots.mjs [scene ...]
// Headless Chrome only; nothing opens on the desktop and no real session or account is read.
// Scenes: workspace (A), room (B), room-phone (C), overview-meeting (D), phone (E), in Chinese and English, dark and light.
// Each PNG is encoded to WebP with cwebp; wide images also get a 1080-pixel -small copy.
import { build } from "esbuild";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const out = resolve(process.env.HAPPIEST_SHOTS || "site/assets");
const keepPng = process.env.HAPPIEST_SHOTS_PNG;
const only = process.argv.slice(2);
const root = await mkdtemp(join(tmpdir(), "happiest-shots-"));
await cp("site/capture/spaces-fixture.js", root + "/fixture.js");
await cp("public/agents", root + "/agents", { recursive: true });
await cp("public/happiest.svg", root + "/happiest.svg");
const inert = /^(mermaid|pdfjs-dist|rehype-katex|remark-math)$|^pdfjs-dist\/|^katex\//;
await build({
  bundle: true, outfile: root + "/app.js", jsx: "automatic", format: "iife", minify: true, logLevel: "error",
  stdin: { contents: "import './src/main'; import { publishCoordinator } from './src/coordinator'; window.publishCoordinator = publishCoordinator;", resolveDir: ".", loader: "tsx" },
  loader: { ".woff2": "file", ".woff": "file", ".ttf": "file", ".svg": "dataurl", ".png": "dataurl" },
  define: { "process.env.NODE_ENV": '"production"', "import.meta.env.VITE_HAPPIEST_MOBILE_LAYOUT": '"phone"' },
  plugins: [{ name: "inert", setup(b) {
    b.onResolve({ filter: /.*/ }, (args) => inert.test(args.path) ? { path: args.path, namespace: "inert" } : undefined);
    b.onLoad({ filter: /\.css$/, namespace: "inert" }, () => ({ contents: "", loader: "css" }));
    b.onLoad({ filter: /.*/, namespace: "inert" }, () => ({
      contents: "const noop = function () { return noop; }; module.exports = new Proxy(noop, { get: (t, k) => k === '__esModule' ? undefined : noop });",
      loader: "js",
    }));
  } }],
});
const bundle = await readFile(root + "/app.js", "utf8");
await writeFile(root + "/app.js", bundle.replaceAll("`/agents/", "`agents/").replaceAll('"/happiest.svg"', '"happiest.svg"'));
await writeFile(root + "/index.html", '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">'
  + '<link rel="stylesheet" href="app.css"><div id="root"></div><script src="fixture.js"></script><script src="app.js"></script>');

const server = createServer(async (req, res) => {
  try {
    const path = resolve(root, "." + decodeURIComponent(new URL(req.url, "http://localhost").pathname));
    if (!path.startsWith(root + "/")) throw Error("outside");
    const type = { html: "text/html", css: "text/css", js: "text/javascript", svg: "image/svg+xml", png: "image/png", woff2: "font/woff2" }[path.split(".").pop()];
    res.setHeader("Content-Type", type || "application/octet-stream");
    res.end(await readFile(path));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/index.html`;
const binary = process.env.HAPPIEST_TEST_CHROME || join(homedir(), "Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell");
const chrome = spawn(binary, ["--no-sandbox", "--hide-scrollbars", "--force-color-profile=srgb", "--font-render-hinting=none",
  "--remote-debugging-port=0", "--user-data-dir=" + root + "/profile", "about:blank"], { stdio: "ignore" });

const wait = async (fn, label = String(fn)) => {
  for (let i = 0; i < 250; i++) { try { const v = await fn(); if (v) return v; } catch {} await sleep(40); }
  throw Error("Timeout: " + label);
};
let ws;
try {
  const port = (await wait(() => readFile(root + "/profile/DevToolsActivePort", "utf8"))).split("\n")[0];
  const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  ws = new WebSocket(pages.find((p) => p.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let seq = 0;
  const pending = new Map(), errors = [];
  ws.addEventListener("message", (event) => {
    const m = JSON.parse(event.data);
    if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  });
  const cdp = (method, params = {}) => new Promise((ok, fail) => {
    const id = ++seq;
    pending.set(id, (m) => m.error ? fail(Error(method + ": " + m.error.message)) : ok(m.result));
    ws.send(JSON.stringify({ id, method, params }));
  });
  const read = async (expression) => {
    const r = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || expression);
    return r.result.value;
  };
  const visible = (selector) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find(e => e.getClientRects().length)`;
  const click = async (selector) => {
    await wait(() => read("!!" + visible(selector)), selector);
    await read(visible(selector) + ".click()");
    await sleep(150);
  };
  await cdp("Runtime.enable");
  await cdp("Page.enable");

  // Session keys follow the fixture rows: 0 Reviewer, 1 Builder, 2 Lead in Payments.
  const key = (row) => read(`Object.keys(JSON.parse(localStorage.getItem('happiest.spaces')).assignments)[${row}]`);
  const openSession = async (row) => {
    const k = await key(row);
    await click(`.session-row[data-session-key=${JSON.stringify(k)}]`);
    await wait(() => read("!!document.querySelector('.xterm-rows')?.textContent.trim()"), "terminal text");
  };
  const settle = async () => {
    await read("document.activeElement?.blur()");
    await read("document.fonts.ready.then(() => true)");
    await sleep(700);
  };
  const leadStates = (lang) => read(`(() => {
    const zh = ${lang === "zh"}, t = (en, cn) => zh ? cn : en;
    const ties = JSON.parse(localStorage.getItem('happiest.spaces')).ties;
    const lead = (id) => JSON.parse(ties.find(g => g.id === id).members[0].key)[1];
    const now = Math.floor(Date.now() / 1000);
    const at = (id, state, extra = {}) => ({ state, lead: lead(id), syncedAt: now - 60, space: 'Payments', machine: 'MacBook', ...extra });
    window.publishCoordinator({
      'tie-payments': at('tie-payments', 'idle'),
      'tie-perf': at('tie-perf', 'running', { machine: 'gpu-01' }),
      'tie-research': at('tie-research', 'recovering', { space: t('Research', '研究') }),
      'tie-paper': at('tie-paper', 'idle', { space: t('Paper', '论文'), machine: 'studio-mac' }),
      'tie-site': at('tie-site', 'offline', { space: t('Site', '官网'), machine: 'studio-mac', syncedAt: now - 2400, reason: t('Machine offline', '机器离线') }),
    });
    return true;
  })()`);

  const desktop = { width: 1080, height: 645, mobile: false, query: "&sidebar=280" };
  const tall = { ...desktop, height: 820 };
  const phone = { width: 390, height: 780, mobile: true };
  const scenes = {
    // A · Payments workspace: Reviewer's terminal, the group with its Room pill.
    workspace: { size: desktop, wide: true, async run() { await openSession(0); } },
    // B · The Payments Room docked beside the terminal, first decision card in view.
    room: { size: { ...desktop, height: 940 }, wide: true, async run() {
      await openSession(0);
      await click(".room-header-button, .room-pill");
      await wait(() => read("!!" + visible(".room-panel .room-option")), "decision card");
    } },
    // C · The same Room on a phone: avatar strip, first decision card and the composer.
    "room-phone": { size: phone, query: "&layout=phone", async run() {
      await click(".room-pill");
      await wait(() => read("!!" + visible("dialog[open] .room-option")), "phone decision card");
    } },
    // D · Overview Rooms with the lead meeting opened in place.
    "overview-meeting": { size: tall, wide: true, query: "&meeting", async run(lang) {
      await click(".overview-button");
      await click(".ov-index [data-view=rooms]");
      await click(".rooms-mode button:nth-child(2)");
      await wait(() => read("!!" + visible(".rooms[data-mode=org]")), "org chart");
      await click(".rooms-launch, .rooms-host-start");
      await wait(() => read("!!" + visible(".room-panel .room-meeting-badge")), "meeting panel");
      await sleep(1500);
      await leadStates(lang);
    } },
    // E · Phone session list.
    phone: { size: phone, query: "&layout=phone", async run() {} },
  };

  const made = [];
  for (const [name, scene] of Object.entries(scenes)) {
    if (only.length && !only.includes(name)) continue;
    for (const lang of ["en", "zh"]) for (const theme of ["dark", "light"]) {
      const { width, height, mobile } = scene.size;
      await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile });
      // The app picks its phone layout from an Android user agent.
      await cdp("Emulation.setUserAgentOverride", { userAgent: mobile
        ? "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36"
        : "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36" });
      await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }, { name: "prefers-reduced-motion", value: "reduce" }] });
      await cdp("Page.navigate", { url: `${base}?language=${lang}&theme=${theme}${scene.size.query ?? ""}${scene.query ?? ""}` });
      try {
        await wait(() => read("!!document.querySelector('.session-row[data-session-key]')"), "session list");
        await sleep(400);
        await scene.run(lang);
      } catch (error) {
        if (keepPng) await writeFile(join(keepPng, `failed-${name}-${lang}-${theme}.png`), Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).data, "base64"));
        throw error;
      }
      await settle();
      const overflow = await read("document.documentElement.scrollWidth > innerWidth");
      if (overflow) throw Error(`${name}-${lang}-${theme}: horizontal overflow`);
      const { data } = await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      const stem = `${name}-${lang}-${theme}`;
      const png = join(root, stem + ".png");
      await writeFile(png, Buffer.from(data, "base64"));
      if (keepPng) await cp(png, join(keepPng, stem + ".png"));
      const quality = process.env.HAPPIEST_SHOTS_Q || "60";
      execFileSync("cwebp", ["-quiet", "-q", quality, "-m", "6", "-sharp_yuv", png, "-o", join(out, stem + ".webp")]);
      if (scene.wide) execFileSync("cwebp", ["-quiet", "-q", quality, "-m", "6", "-sharp_yuv", "-resize", "1080", "0", png, "-o", join(out, stem + "-small.webp")]);
      made.push(stem);
    }
  }
  if (errors.length) throw Error("Page errors:\n" + errors.join("\n"));
  console.log("wrote", made.length, "screenshots to", out);
} finally {
  ws?.close();
  chrome.kill();
  server.close();
  await rm(root, { recursive: true, force: true });
}
