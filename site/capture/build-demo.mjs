// Builds the live Happiest workbench embedded in the Spaces section of the product site.
// Run from the repository root: node site/capture/build-demo.mjs
// Writes site/demo/: the real app (src/main.tsx) with demo data from spaces-fixture.js,
// and site/clouds.js: the app's flowing new-session background (src/clouds.ts) for the hero.
import { build } from "esbuild";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";

const out = "site/demo";
await rm(out, { recursive: true, force: true });
await mkdir(out);
await cp("site/capture/spaces-fixture.js", out + "/fixture.js");
await cp("public/agents", out + "/agents", { recursive: true });
await cp("public/happiest.svg", out + "/happiest.svg");

// Diagrams, PDFs and math are not part of the demo; replace them with inert modules to keep the bundle small.
const inert = /^(mermaid|pdfjs-dist|rehype-katex|remark-math)$|^pdfjs-dist\/|^katex\//;
await build({
  bundle: true, entryPoints: ["src/main.tsx"], outfile: out + "/app.js", jsx: "automatic", format: "iife", minify: true,
  loader: { ".woff2": "file", ".woff": "file", ".ttf": "file", ".svg": "dataurl", ".png": "dataurl" },
  define: { "process.env.NODE_ENV": '"production"', "import.meta.env.VITE_HAPPIEST_MOBILE_LAYOUT": '"phone"' },
  logLevel: "error",
  plugins: [{ name: "inert", setup(b) {
    b.onResolve({ filter: /.*/ }, (args) => inert.test(args.path) ? { path: args.path, namespace: "inert" } : undefined);
    b.onLoad({ filter: /\.css$/, namespace: "inert" }, () => ({ contents: "", loader: "css" }));
    b.onLoad({ filter: /.*/, namespace: "inert" }, () => ({
      contents: "const noop = function () { return noop; }; module.exports = new Proxy(noop, { get: (t, k) => k === '__esModule' ? undefined : noop });",
      loader: "js",
    }));
  } }],
});

await build({
  bundle: true, stdin: { contents: "import { createCloudSea } from './src/clouds'; window.happiestClouds = createCloudSea;", resolveDir: ".", loader: "ts" },
  outfile: "site/clouds.js", format: "iife", minify: true, logLevel: "error",
});

// The app loads its logos from the site root; the demo lives under demo/, so make those paths relative.
const bundle = await readFile(out + "/app.js", "utf8");
const relative = bundle.replaceAll("`/agents/", "`agents/").replaceAll('"/happiest.svg"', '"happiest.svg"');
if (relative.includes("`/agents/") || !relative.includes("`agents/") || relative.includes('"/happiest.svg"')) throw Error("Logo paths changed in the bundle");
await writeFile(out + "/app.js", relative);

// The page opens one session in every Space, tells the site it is ready, then swipes through the Spaces
// with the same wheel events a trackpad sends while the site says the demo is on screen. Visitors only watch.
await writeFile(out + "/index.html", `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Happiest demo</title><link rel="stylesheet" href="app.css">
<style>
  .demo-lights { position: fixed; left: 16px; top: 18px; z-index: 99999; display: flex; gap: 8px; pointer-events: none; }
  .demo-lights i { width: 12px; height: 12px; border-radius: 50%; box-shadow: inset 0 0 0 .5px #0004; }
  .demo-fingers { position: fixed; z-index: 99999; display: flex; gap: 9px; pointer-events: none; opacity: 0; transition: opacity .15s; }
  .demo-fingers i { width: 20px; height: 20px; border-radius: 50%; background: #fff9; box-shadow: 0 0 0 3px #fff3, 0 3px 12px #0007; }
</style></head>
<body><div id="root"></div><div class="demo-lights" aria-hidden="true"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i></div><div class="demo-fingers" aria-hidden="true"><i></i><i></i></div>
<script src="fixture.js"></script><script src="app.js"></script>
<script>
  // Vertical scrolling belongs to the site; horizontal swipes stay with the workbench.
  addEventListener("wheel", (e) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || e.ctrlKey) return;
    e.preventDefault();
    e.stopPropagation();
    parent.scrollBy(0, e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1));
  }, { capture: true, passive: false });
  const realSpaceItems = ".space-switcher button.space-item:not(:has(.overview-icon))";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (fn) => { for (let i = 0; i < 200; i++) { const v = fn(); if (v) return v; await sleep(40); } };
  (async () => {
    await until(() => document.querySelector(".session-row[data-session-key]"));
    // The switcher also lists Overview first; the demo only visits real Spaces.
    const spaces = () => [...document.querySelectorAll(realSpaceItems)];
    for (let i = spaces().length - 1; i >= 0; i--) {
      spaces()[i].click();
      const row = await until(() => [...document.querySelectorAll(".session-row[data-session-key]")]
        .find((e) => e.getClientRects().length && e.dataset.sessionKey === demoOpen[i]));
      row?.click();
      await sleep(300);
    }
    document.activeElement?.blur();
    await sleep(200);
    parent.postMessage("happiest-demo-ready", location.origin);
    await autoplay();
  })();
  let playing = false;
  addEventListener("message", (e) => {
    if (e.origin === location.origin && (e.data === "happiest-demo-play" || e.data === "happiest-demo-pause")) playing = e.data === "happiest-demo-play";
  });
  async function autoplay() {
    const fingers = document.querySelector(".demo-fingers");
    const swipe = async (direction) => {
      const list = [...document.querySelectorAll(".sidebar .session-section")].find((e) => e.getClientRects().length);
      if (!list) return;
      const box = list.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + Math.min(box.height / 2, 160);
      // Moving to the next Space means fingers travel left (positive deltaX).
      const from = x + 36 * direction;
      const place = (left, opacity) => Object.assign(fingers.style, { left: left - 24 + "px", top: y - 10 + "px", opacity });
      place(from, 1);
      await sleep(120);
      for (let i = 1; i <= 10; i++) {
        list.dispatchEvent(new WheelEvent("wheel", { deltaX: 13 * direction, deltaY: 0, bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y }));
        place(from - 7.2 * i * direction, 1);
        await sleep(16);
      }
      place(from - 72 * direction, 0);
      await sleep(320);
    };
    let step = 0;
    for (;;) {
      await sleep(1400);
      if (!playing || document.hidden) continue;
      const count = document.querySelectorAll(realSpaceItems).length;
      // Forward through every Space, then back to the first.
      await swipe(step % (2 * (count - 1)) < count - 1 ? 1 : -1);
      step++;
    }
  }
</script></body></html>
`);
console.log("wrote", out);
