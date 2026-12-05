const { chromium } = require("playwright-core");
const { readFileSync } = require("node:fs");
const assert = require("node:assert/strict");

const rootBefore = process.argv[2];
const browserPath = process.env.PERF_CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const variants = [
  { name: "before", port: 1497, style: rootBefore + "/style.css" },
  { name: "after", port: 1498, style: "src/style.css" },
];

(async () => {
  const browser = await chromium.launch({ executablePath: browserPath, args: ["--enable-unsafe-swiftshader"] });
  try {
    const result = [];
    for (const variant of variants) {
      const page = await browser.newPage({ viewport: {width: 1000,height: 640}, reducedMotion: "no-preference" });
      await page.route("**/fixture", (route) => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Happiest performance fixture</title>" }));
      await page.goto("http://127.0.0.1:" + variant.port + "/fixture");
      await page.addStyleTag({content:readFileSync(variant.style,"utf8")});
      const lists = await page.evaluate(() => {
        const rows = Array.from({length: 80}, (_, i) => '<div><button class="nav-row session-row" aria-current="' + (i===0) + '"><span class="session-status ' + (i%2 ? 'waiting' : 'running') + '"></span>Agent session</button></div>').join("");
        document.body.innerHTML = '<aside class="sidebar" style="width:250px;height:330px"><div class="sidebar-scroll"><div class="space-session-list"><div class="session-group-rows">' + rows + '</div></div></div></aside>';
        const running = () => [...document.querySelectorAll(".session-status")].reduce((count,node) => {
          const styles = [getComputedStyle(node),getComputedStyle(node,"::after")];
          return count + styles.filter(style => style.animationName !== "none" && style.animationPlayState === "running").length;
        },0);
        const foreground = running();
        document.documentElement.setAttribute("data-idle","");
        const background = running();
        const list = document.querySelector(".sidebar-scroll");
        list.scrollTop = list.scrollHeight;
        const scrolls = list.scrollTop > 0;
        document.documentElement.removeAttribute("data-idle");
        return { foreground, background, scrolls };
      });
      const clouds = await page.evaluate(async () => {
        document.body.innerHTML = '<div id="fixture-cloud" style="width:380px;height:240px;position:relative"><canvas style="width:100%;height:100%;display:block"></canvas></div>';
        const { createCloudSea } = await import("/src/clouds.ts");
        let draws = 0;
        const draw = WebGL2RenderingContext.prototype.drawArrays;
        WebGL2RenderingContext.prototype.drawArrays = function (...args) { draws++; return draw.apply(this,args); };
        const root = document.getElementById("fixture-cloud");
        const cloud = createCloudSea(root,root.querySelector("canvas"));
        if (!cloud) throw new Error("WebGL fixture unavailable");
        const wait = (ms) => new Promise(resolve => setTimeout(resolve,ms));
        try {
          await wait(7500);
          const before = draws;
          await wait(1000);
          const idleDrawCalls = draws - before;
          const pointerStart = draws;
          window.dispatchEvent(new PointerEvent("pointermove",{clientX:100,clientY:100,isPrimary:true}));
          await wait(500);
          const pointerDrawCalls = draws - pointerStart;
          return { idleDrawCalls, pointerDrawCalls };
        } finally { cloud.destroy(); WebGL2RenderingContext.prototype.drawArrays = draw; }
      });
      assert(lists.scrolls);
      if (variant.name === "after") {
        assert.equal(lists.foreground,1);
        assert.equal(lists.background,0);
        assert.equal(clouds.idleDrawCalls,0);
        assert(clouds.pointerDrawCalls>0);
      }
      result.push({ ...variant, lists, clouds });
      await page.close();
    }
    const page = await browser.newPage();
    await page.route("**/fixture", (route) => route.fulfill({ contentType:"text/html", body:"<!doctype html>" }));
    await page.goto("http://127.0.0.1:1498/fixture");
    const schedule = await page.evaluate(async () => {
      let focused = true, hidden = false, count = 0;
      const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
      document.hasFocus = () => focused;
      Object.defineProperty(document,"hidden",{get:()=>hidden, configurable:true});
      const { pollWhileVisible } = await import("/src/activity-state.ts");
      const stop = pollWhileVisible(()=>count++,40);
      await wait(200);
      const foreground = count;
      focused = false;
      window.dispatchEvent(new Event("blur"));
      const backgroundStart = count;
      await wait(200);
      const background = count-backgroundStart;
      hidden = true;
      document.dispatchEvent(new Event("visibilitychange"));
      const hiddenStart = count;
      await wait(290);
      const whileHidden = count-hiddenStart;
      hidden = false;
      focused = true;
      document.dispatchEvent(new Event("visibilitychange"));
      const resume = count-hiddenStart;
      stop();
      return { foreground, background, whileHidden, resume };
    });
    assert(schedule.foreground >= 3);
    assert.equal(schedule.background,0);
    assert.equal(schedule.whileHidden,0);
    assert.equal(schedule.resume,1);
    console.log(JSON.stringify({ result, schedule },null,2));
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
