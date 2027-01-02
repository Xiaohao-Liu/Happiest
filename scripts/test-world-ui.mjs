import { setTimeout as sleep } from "node:timers/promises";
export async function worldUI({ cdp, read, wait, click, check, warmUrl, screenshot }) {
  const key = (key, o = {}) =>
    read(
      `document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:${JSON.stringify(
        key
      )},bubbles:true,cancelable:true,...${JSON.stringify(o)}}))`
    );
  const measure = async (level) => {
    const result = await read(`(()=>{
      const pills=[...document.querySelectorAll(".mm-pill")],roots=pills.filter(e=>e.matches(".mm-root"));
      const rects=pills.map(e=>e.getBoundingClientRect());
      const scale=e=>e.getBoundingClientRect().height/e.offsetHeight;
      const minSize=selector=>Math.min(...[...document.querySelectorAll(selector)].map(e=>parseFloat(getComputedStyle(e).fontSize)*scale(e.closest(".mm-pill"))));
      return {roots:roots.length,rootFont:minSize(".mm-root>span"),leafFont:minSize(".mm-node>span"),badgeFont:minSize(".mm-root>b"),
        overlap:rects.some((a,i)=>rects.slice(i+1).some(b=>a.left<b.right&&b.left<a.right&&a.top<b.bottom&&b.top<a.bottom)),
        truncated:pills.filter(e=>e.querySelector("span").scrollWidth>e.querySelector("span").clientWidth).map(e=>e.innerText),
        badges:roots.map(e=>e.querySelector("b")?.textContent),
        weights:[...new Set(pills.filter(e=>e.matches(".mm-node")).map(e=>getComputedStyle(e.querySelector("span")).fontWeight))]};
    })()`);
    console.log(level, JSON.stringify(result));
    if (
      result.overlap ||
      (level === "far" &&
        (result.rootFont < 12 || result.badgeFont < 10 || result.badges.some((t) => !t || /^\d+$/.test(t)))) ||
      (level === "mid" && result.leafFont < 10) ||
      (level === "near" && result.weights.some((w) => +w < 500 || +w > 550))
    )
      throw Error("LOD " + level);
  };
  const ready = async (lang, theme, width, height, layout = "", stress = false) => {
    const url =
      warmUrl + "&overview&room&project&dashboard&resources&meters&language=" + lang + "&theme=" + theme + layout;
    await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: !!layout });
    await cdp("Page.navigate", { url });
    await wait(() =>
      read("location.href===" + JSON.stringify(url) + "&&!!document.querySelector('.session-row[data-session-key]')")
    );
    await read(`for(let i=0;i<${stress ? 50 : 2};i++){
    const id='project:demo'+i;
    localStorage.setItem("happiest.projects.v1."+id,JSON.stringify({v:1,id,title:['Studio','Bench'][i]||'Studio '+i,goal:'',primary:'',lead:'',groups:[],sessions:[],files:[],
    notes:Array.from({length:${
      stress ? 15 : 2
    }},(_,j)=>({id:'n'+j,text:'Evidence '+i+' · '+j,at:1769000000,done:false})),layout:{frames:{},links:[],hidden:[],locked:[]},starred:${stress},archived:false,visited:0,lastSeen:0}));
  }`);
    await click(".overview-button");
    await sleep(450);
    await screenshot("start-" + width);
    await wait(() => read("!!document.querySelector('.mm-root')"));
  };
  for (const lang of ["zh", "en"])
    for (const theme of ["dark", "light"]) {
      const id = lang + "-" + theme;
      await ready(lang, theme, 1512, 930);
      await click(".mm-controls button:nth-child(2)");
      await sleep(250);
      await screenshot(id);
      await measure("near");
      await check(
        `["Bench","Studio"].every(name=>document.querySelector('.mm-outline button[title="'+name+'"] small').textContent==='2')`,
        "outline uses visible nodes"
      );
      await check("document.querySelector('.mm-map').clientWidth>=150", "minimap width");
      if (id === "zh-dark") {
        const drag = async (from, to, shift = false) => {
          for (const [type, k] of [
            ["mousePressed", 0],
            ["mouseMoved", 0.33],
            ["mouseMoved", 1],
            ["mouseReleased", 1],
          ]) {
            await cdp("Input.dispatchMouseEvent", {
              type,
              x: from.x + k * (to.x - from.x),
              y: from.y + k * (to.y - from.y),
              button: "left",
              buttons: k === 1 && type === "mouseReleased" ? 0 : 1,
              clickCount: 1,
              modifiers: shift ? 8 : 0,
            });
            await sleep(45);
          }
          await sleep(180);
        };
        const rect = (sel) =>
          read(
            "((r)=>({x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height}))(document.querySelector(" +
              JSON.stringify(sel) +
              ").getBoundingClientRect())"
          );
        const todo = await rect(".mm-node[data-kind=todo]");
        const storage = "JSON.parse(localStorage.getItem('happiest.projects.world.v1'))";
        await drag(todo, { x: todo.x + 60, y: todo.y });
        await check("Object.keys(" + storage + ".nodeOffsets).length===1", "offset");
        await key("z", { metaKey: true });
        await sleep(150);
        await check("Object.keys(" + storage + ".nodeOffsets).length===0", "undo");
        await drag(
          { x: todo.x - todo.w / 2 - 9, y: todo.y - 17 },
          { x: todo.x + todo.w / 2 + 10, y: todo.y + 18 },
          true
        );
        await check("!!document.querySelector('.pc-selection')", "box select");
        await screenshot("selection");
        await drag(todo, await rect(".mm-node[data-kind=agent]"));
        await screenshot("handoff");
        await check(
          "!!document.querySelector('.pc-inspector[data-pane=draft] .pc-reference')&&!spaceFixture.calls.some(c=>c.cmd==='terminal_stage_tied')",
          "handoff never sends on drop"
        );
        await read(
          "(()=>{const select=document.querySelector('.pc-target select');select.selectedIndex=1;select.dispatchEvent(new Event('change',{bubbles:true}))})()"
        );
        await sleep(150);
        await check(
          "document.querySelectorAll('.pc-target select')[1].value===''&&!document.querySelector('.pc-stage')",
          "switch destination clears recipient"
        );
        await key("Escape");
        await sleep(80);
        await key("Escape");
        await sleep(80);
        await key("Escape");
        await sleep(80);
        await click('.mm-toolbar button[title="写便签"]');
        await cdp("Input.insertText", { text: "本地输入不应丢失" });
        await read("window.dispatchEvent(new StorageEvent('storage',{key:'happiest.projects.world.v1'}))");
        await sleep(100);
        await check("document.querySelector('.pc-inspector textarea').value==='本地输入不应丢失'", "keep note draft");
        await click(".pc-inspector .pc-close");
      }

      await click(".mm-node[data-kind=agent]");
      await wait(() => read("!!document.querySelector('.pc-inspector')"));
      await screenshot(id + "-inspector");
      await click(".pc-inspector .pc-close");
      await key("f", { metaKey: true });
      await check("document.activeElement.matches('.mm-toolbar input')", "⌘F");
      await cdp("Input.insertText", { text: "Evidence 0" });
      await sleep(300);
      await check("document.querySelectorAll('.mm-pill[data-hit=true]').length===2", "find collapsed");
      await screenshot(id + "-search");
      await check(
        `[...document.querySelectorAll('.mm-node[data-hit=true] > span')].every((e,i)=>e.textContent==='Evidence 0 · '+i&&e.scrollWidth<=e.clientWidth)&&getComputedStyle(document.querySelector('.mm-root[data-context=true]')).opacity==='1'`,
        "readable match and project"
      );
      const initial = await read("document.querySelector('.mm-pill[aria-pressed=true]').dataset.key");
      await key("Enter", { isComposing: true });
      await sleep(70);
      await check(
        "document.querySelector('.mm-pill[aria-pressed=true]').dataset.key===" + JSON.stringify(initial),
        "IME"
      );
      await key("Enter");
      await sleep(80);
      await check(
        "document.querySelector('.mm-pill[aria-pressed=true]').dataset.key!==" + JSON.stringify(initial),
        "next"
      );
      await key("Escape");
      await sleep(250);
      await check("!document.querySelector('.mm-node[data-kind=note]')", "restore folded");
      await key("0");
      await sleep(300);
      for (const [level, delta] of [
        ["mid", -1],
        ["far", 1],
      ]) {
        await read(
          `(()=>{const e=document.querySelector('.mm-host'),r=e.getBoundingClientRect(),z=Number(document.querySelector('.mm-controls button:nth-child(2)').textContent.replace('%',''))/100;e.dispatchEvent(new WheelEvent('wheel',{ctrlKey:true,deltaY:Math.log(z/${
            delta < 0 ? 0.72 : 0.41
          })/.009,clientX:r.left+r.width/2,clientY:r.top+r.height/2,cancelable:true}))})()`
        );
        await sleep(300);
        await check("document.querySelector('.mm-host').dataset.lod==='" + level + "'", level);
        await screenshot(id + "-" + level);
        await measure(level);
      }
      await check("!document.querySelector('.mm-node')", "far");
      if (id === "en-light") {
        await key("1");
        await sleep(350);
        await read(
          "document.querySelector('.mm-node[data-kind=agent]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))"
        );
        await wait(() => read("!!document.querySelector('.terminal-tip button.text-button')"));
        await click(".terminal-tip button.text-button");
        await wait(() => read("!!document.querySelector('.mm-world')"));
      }
      console.log(id, "passed");
    }
  await ready("zh", "dark", 390, 844, "&pairedOverview&layout=phone&studio");
  await check(
    "document.querySelector('.mm-host').dataset.list==='true'&&[...document.querySelectorAll('.mm-node')].every(n=>n.offsetHeight>=44)",
    "narrow"
  );
  await screenshot("phone");
  await click(".mm-node");
  await screenshot("phone-detail");
  await ready("en", "light", 1280, 800, "&pairedOverview&layout=hd&studio");
  await screenshot("hd");
  await ready("en", "dark", 1440, 900, "", true);
  await check(
    "Object.keys(JSON.parse(localStorage.getItem('happiest.projects.world.v1')).anchors).length>=50",
    "stress data"
  );
  await sleep(500);
  await read(`(()=>{
   window.long=[];window.durations=[];window.finished=false;
   const observer=new PerformanceObserver(l=>long.push(...l.getEntries().map(e=>e.duration)));observer.observe({type:"longtask"});
   const el=document.querySelector('.mm-host'),r=el.getBoundingClientRect();
   let i=0;
   function frame(){
    const s=performance.now();
    el.dispatchEvent(new WheelEvent('wheel',{deltaX:i<60?24:0,deltaY:i<60?16:i<90?2:-2,ctrlKey:i>=60,clientX:r.left+400,clientY:r.top+300,cancelable:true}));
    durations.push(performance.now()-s);
    if(++i<120)requestAnimationFrame(frame);else setTimeout(()=>{observer.disconnect();finished=true},350);
   }requestAnimationFrame(frame);
 })()`);
  await wait(() => read("window.finished"));
  await screenshot("stress");
  console.log(
    await read(
      "({frames:durations.length,maxWheelMs:Math.max(...durations),long,visible:document.querySelectorAll('.mm-pill').length})"
    )
  );
  await check("long.every(d=>d<=50)", "long tasks");
}
