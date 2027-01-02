// Run with node scripts/audit-ui-interactions.mjs --shared. Synthetic machines, no real writes.
import { setTimeout as sleep } from "node:timers/promises";

export async function auditSharedControls({ page, click, read, record, visible, waitFor, cdp, enter }) {
  const inspect = fn => read("(" + fn + ")()");
  const settings = async (query, width=1120, height=840, mobile=false) => {
    await page("settings", "warm&"+query, width, height, mobile);
    await click(".toolbar-more");
    await click(".tools-panel .settings-toggle");
    await visible(mobile ? ".mobile-settings-index" : ".settings-nav");
  };
  const tab = index => click(".settings-nav button:nth-child("+index+")");
  const key = async (code, n) => {
    for (const type of ["keyDown","keyUp"]) await cdp("Input.dispatchKeyEvent",{type,key:code,code,windowsVirtualKeyCode:n});
    await sleep(80);
  };
  // The option list scrolls independently of the settings page.
  await settings("language=en&theme=dark",1030,535);
  await click("dialog[open] .select-trigger");
  const triggerLabel=await read('document.querySelector("dialog[open] .select-trigger").ariaLabel');
  await inspect(()=>{document.querySelector(".select-menu:popover-open .select-options").scrollTop=100;});
  await sleep(160);
  const menu=await inspect(()=>{
    const list=document.querySelector(".select-menu:popover-open .select-options");
    return {scrolled:list?.scrollTop,open:!!list};
  });
  await record("select-internal",menu.open && menu.scrolled>0,menu);
  await key("Escape",27);
  const restored=await inspect(()=>({label:document.activeElement.ariaLabel,trigger:document.activeElement.matches(".select-trigger")}));
  await record("select-cancel",restored.trigger && restored.label===triggerLabel,restored);
  await click(".settings-nav button:first-child");
  await read('document.querySelector(".settings-nav button:first-child").focus()');
  await key("End",35);
  await key("ArrowLeft",37);
  const nav=await inspect(()=>({
    active:document.activeElement.textContent,stops:document.querySelectorAll('.settings-nav button[tabindex="0"]').length,
    selected:document.activeElement.getAttribute("aria-pressed"),
  }));
  await record("settings-keys",nav.active==="Shortcuts" && nav.stops===1 && nav.selected==="true",nav);
  await tab(1);
  await cdp("Emulation.setDeviceMetricsOverride",{width:980,height:360,deviceScaleFactor:1,mobile:false});
  await inspect(()=>document.querySelector(".settings-body .select-trigger").scrollIntoView({block:"center"}));
  await click(".settings-body .select-trigger");
  await visible(".select-menu:popover-open");
  await inspect(()=>{document.querySelector(".settings-body").scrollTop=0;});
  await sleep(240);
  const detached=await inspect(()=>{
    const trigger=document.querySelector(".settings-body .select-trigger");
    return {open:!!document.querySelector(".select-menu:popover-open"),label:trigger.ariaLabel,
      hidden:trigger.getBoundingClientRect().top>=document.querySelector(".settings-body").getBoundingClientRect().bottom};
  });
  await record("select-offscreen",detached.hidden && !detached.open && detached.label===triggerLabel,detached);
  await page("components","language=zh&theme=light",520,620);
  await click(".design-target-button");
  await cdp("Input.insertText",{text:"review"});
  await sleep(100);
  const before=await enter(true,13),after=await enter(false,13);
  await record("target-after-composition",before.searching && !before.changes.length && after.changes.join()==="review"
    && after.active==="design-target-button" && !after.open,{before,after});
  for (const remove of [false,true]) {
    await page("components","language=en&remove="+remove,520,620);
    await click(".design-target-button");
    await key("ArrowDown",40);
    await read(remove ? "updateTargets(['source'])" : "updateTargets(['review','source'])");
    await sleep(60);
    const r=await enter(false,13);
    await record(remove?"target-removed":"target-reordered",remove ? r.open && !r.changes.length :
      !r.open && r.active==="design-target-button" && r.changes.join()==="review",r);
  }
  for (const language of ["en","zh"]) {
    await page("settings","warm&language="+language+"&cov=history-ok",1120,840);
    await click(".toolbar-create");
    await visible(".history-row > small");
    const dates=await inspect(()=>[...document.querySelectorAll(".history-row > small")].map(e=>e.textContent));
    await record("history-"+language,dates.length===3 && dates.every(d=>language==="en" ? /[A-Z][a-z]{2} /.test(d) : /年.+月/.test(d)),dates);
  }
  await settings("studio&cov=group&language=en&theme=light");
  const geometry=()=>inspect(()=>{
    const d=document.querySelector(".settings-nav").closest("dialog");
    return [d.offsetWidth,d.offsetHeight,d.querySelector(".settings-nav").getBoundingClientRect().top,d.scrollHeight-d.clientHeight];
  });
  const positions=[await geometry()];
  for(const i of [4,7,8]){await tab(i); positions.push(await geometry());}
  await record("settings-stable",positions.every(x=>x[0]===720 && x[1]===816 && x[2]===positions[0][2] && x[3]===0),positions);
  await tab(3);
  const systemText=await inspect(()=>[...document.querySelectorAll(".session-management [data-space-order-id] :is(small,button[aria-label])")]
    .map(e=>e.getAttribute("aria-label")||e.textContent));
  await record("settings-session-en",systemText.some(s=>/\d+ sessions?$/.test(s)) && systemText.some(s=>s.startsWith("Rename "))
    && !systemText.some(s=>/个会话|重命名 |删除空间 /.test(s)),systemText);
  const contrast=await inspect(measureSpaceContrast);
  await record("space-contrast",contrast.count===24 && Object.values(contrast.min).every(v=>v>=4.5),contrast);
  await tab(4);
  const info=".machine-item .details-button";
  await read(`window.originButton=[...document.querySelectorAll('${info}')].find(e=>e.getAttribute("aria-label").includes("Studio"));originButton.focus();originButton.click()`);
  await sleep(550);
  const detail=await inspect(()=>{
    const d=[...document.querySelectorAll("dialog[open]")].at(-1);
    return {member:d.innerText.includes("Lab GPU 1"),back:!!d.querySelector(".dialog-header-back"),label:originButton.getAttribute("aria-label"),
      gpu:d.innerText.includes("no available GPUs.")};
  });
  await record("settings-machine-detail",detail.member && detail.back && !detail.label.includes("机器") && detail.gpu,detail);
  if(detail.back){
    await key("Escape",27);
    const result=await inspect(()=>({returned:document.activeElement===window.originButton && !!originButton.getClientRects().length,
      active:document.activeElement.className,open:!!document.querySelector("dialog[open]")}));
    await record("settings-machine-return",result.returned,result);
  }
  for(const state of ["slow","overleaf-fail","overleaf-ok","overleaf-none"]){
    await settings("language=en&cov="+state+"&theme=dark");
    await tab(6);
    await visible(".plugin-entry-info");
    await inspect(()=>[...document.querySelectorAll(".plugin-entry-info")].find(e=>e.innerText.includes("Overleaf")).click());
    await sleep(380);
    const r=await inspect(()=>{
      const el=document.querySelector("section[aria-label=Overleaf]");
      const account=el.querySelector("strong"),server=el.querySelector("small");
      return {loading:!!el.querySelector('[role=status]'),retry:[...el.querySelectorAll('button')].some(b=>b.innerText.includes("Retry")),
        error:el.querySelector('[role=alert]')?.innerText, empty:el.innerText.includes("No accounts"), account:account?.innerText,
        separate:!!account && !!server && account.getBoundingClientRect().bottom<=server.getBoundingClientRect().top};
    });
    await record("settings-"+state,state==="slow" ? r.loading && !r.empty :
      state==="overleaf-fail" ? r.retry && !!r.error && !r.empty : state==="overleaf-none" ? r.empty && !r.loading :
      r.account==="Lab account" && r.separate,r);
    if(state==="overleaf-ok"){
      await inspect(()=>{
        const original=window.__TAURI_INTERNALS__.invoke;
        window.refreshAttempts=[];
        window.__TAURI_INTERNALS__.invoke=async(cmd,args)=>{
          if(cmd==="overleaf_ui"){
            refreshAttempts.push(args.operation.kind);
            if(refreshAttempts.length===1) throw Error("Test server unavailable");
          }
          return original(cmd,args);
        };
      });
      await click('button[aria-label="Refresh accounts"]');
      const failed=await inspect(()=>{
        const section=document.querySelector('section[aria-label="Overleaf"]');
        return {account:section.querySelector("strong")?.textContent,failed:!!section.querySelector('[role="alert"]'),
          locked:section.querySelector(".overleaf-account-row button")?.disabled};
      });
      await record("settings-overleaf-refresh-fail",failed.account==="Lab account" && failed.failed && failed.locked,failed);
      await click('section[aria-label="Overleaf"] [role="alert"] button');
      const retried=await inspect(()=>({attempts:refreshAttempts,alert:!!document.querySelector('section[aria-label="Overleaf"] [role="alert"]')}));
      await record("settings-overleaf-recovered",retried.attempts.join()==="accounts,accounts" && !retried.alert,retried);
    }
  }
  await page("settings","warm&overview&approval&language=zh&theme=light",1160,850);
  await click('[aria-label="Tied 设置"]');
  const tied=()=>inspect(()=>{
    const el=[...document.querySelectorAll(".tied-settings-form label")].find(e=>e.textContent.includes("自动准入"));
    if(!el) return {};
    el.scrollIntoView({block:"center"});
    const label=el.querySelector("span"), control=el.querySelector("input");
    return {checked:control.checked,role:control.getAttribute("role"),height:label.offsetHeight,width:control.offsetWidth};
  });
  await sleep(150);
  const start=await tied();
  await record("tied-auto",start.height<=24 && start.width>20 && start.width<60 && start.role==="switch",start);
  await inspect(()=>[...document.querySelectorAll(".tied-settings-form label")].find(e=>e.textContent.includes("自动准入")).click());
  await tab(5);await tab(1);
  const draft=await tied();
  await key("Escape",27);
  const confirm=await inspect(()=>document.querySelectorAll("dialog[open]").length);
  if(confirm===2) await click(".tied-discard button:first-child");
  const kept=await tied();
  await record("tied-confirm",confirm===2 && kept.checked===draft.checked && kept.checked!==start.checked,{confirm,kept});
  await click(".tied-settings-footer button");
  await click('[aria-label="Tied 设置"]');
  const reopened=await tied();
  await record("tied-cancel",draft.checked!==start.checked && reopened.checked===start.checked,{start,draft,reopened});
  const saved=()=>inspect(()=>JSON.parse(localStorage.getItem("happiest.spaces")).ties.filter(g=>g.autoMode!==false).length);
  const prior=await saved();
  await click(".tied-auto-mode input");
  await tab(3);
  const hostHasSave=await inspect(()=>!!document.querySelector(".tied-settings-footer [type=submit]"));
  await tab(5);
  const inboxHasSave=await inspect(()=>!!document.querySelector(".tied-settings-footer [type=submit]"));
  await tab(1);
  const beforeSave=await saved();
  const submit=".tied-settings-footer button[type=submit]";
  const pos=await inspect(()=>{
    const b=document.querySelector(".tied-settings-footer button[type=submit]");
    b.focus();
    const rect=b.getBoundingClientRect();
    return {x:rect.left+rect.width/2,y:rect.top+rect.height/2};
  });
  await cdp("Input.dispatchMouseEvent",{type:"mouseMoved",...pos});
  await sleep(230);
  const hover=await inspect(()=>{
    const b=document.querySelector(".tied-settings-footer button[type=submit]");
    const probe=document.createElement("span");
    b.append(probe);
    probe.style.background="var(--accent-hover)";
    const bg=getComputedStyle(probe).backgroundColor;
    probe.remove();
    return {hover:b.matches(":hover"),focus:document.activeElement===b,primary:getComputedStyle(b).backgroundColor===bg};
  });
  await record("tied-submit-focus",hover.hover && hover.focus && hover.primary,hover);
  await click(submit);
  await sleep(300);
  const persisted=await saved();
  await record("tied-save",!hostHasSave && !inboxHasSave && beforeSave===prior && persisted===prior+1,
    {hostHasSave,inboxHasSave,prior,beforeSave,persisted});
  for(const [layout,width,height] of [["phone",390,580],["hd",800,640]]){
    await settings("theme=dark&language=en&layout="+layout,width,height,true);
    const r=await inspect(()=>{
      const n=document.querySelector(".mobile-settings-index nav"), about=n.querySelector("[data-settings-page=about]");
      about.scrollIntoView({block:"nearest"});
      const a=about.getBoundingClientRect(),v=n.getBoundingClientRect();
      return {left:a.left-v.left,right:v.right-a.right,height:a.height,bottom:v.bottom-a.bottom,rows:n.querySelectorAll("[data-settings-page]").length};
    });
    await record("settings-"+layout,r.left>=0 && r.right>=0 && r.bottom>=-1 && r.height>=48 && r.rows===8,r);
  }
  for(const scale of [70,120]){
    await click("[data-settings-page=general]");
    await click('button[aria-label^="Interface scale"]');
    await read(`[...document.querySelectorAll(".select-menu:popover-open li")].find(li=>li.innerText==="${scale}%").click()`);
    await sleep(200);
    await click(".dialog-header-back");
    const r=await inspect(()=>{
      const d=document.querySelector("dialog.settings-dialog[open]"), n=d.querySelector(".mobile-settings-index nav");
      const a=n.querySelector("[data-settings-page=general]").getBoundingClientRect(),v=n.getBoundingClientRect();
      return {scale:Number(document.documentElement.style.getPropertyValue("--interface-scale")),left:a.left-v.left,right:v.right-a.right,
        height:a.height,bottom:d.getBoundingClientRect().bottom,scroll:d.scrollHeight-d.clientHeight};
    });
    await record("settings-hd-"+scale,r.scale===scale/100 && r.left>=-1 && r.right>=-1 && r.height>=47.9 && r.bottom<=641 && r.scroll<=1,r);
  }
}

// Resolve the app's actual cascade (including color-mix and the active Space),
// then sample sRGB pixels. No dependency on one particular CSS serialization.
function measureSpaceContrast() {
  const root=document.documentElement, initial=root.dataset.theme;
  const app=document.querySelector(".app[data-space-color]").cloneNode(false);
  app.style.cssText="position:fixed;visibility:hidden;transition:none";
  const sample=document.createElement("span"), canvas=document.createElement("canvas");
  const ctx=canvas.getContext("2d",{willReadFrequently:true});
  const lum=color=>{
    ctx.clearRect(0,0,1,1);
    for(const layer of [color].flat()) {
      ctx.fillStyle=layer;
      ctx.fillRect(0,0,1,1);
    }
    const [r,g,b,a]=ctx.getImageData(0,0,1,1).data;
    if(a!==255) throw Error("Expected opaque color, got "+color);
    return [r,g,b].map(c=>c/255).map(c=>c<=0.04045 ? c/12.92 : ((c+0.055)/1.055)**2.4)
      .reduce((s,c,i)=>s+c*[0.2126,0.7152,0.0722][i],0.05);
  };
  const stats={count:0,min:{}};
  const check=(name,color,background)=>{
    const x=lum(color), y=lum(background);
    stats.min[name]=Math.min(stats.min[name]??Infinity, Math.floor(Math.max(x/y,y/x)*100)/100);
  };
  app.innerHTML='<ul class="select-options"><li aria-selected="true" data-active><span class="select-option-copy"><small>~/paper</small></span></li></ul>';
  const li=app.querySelector("li"), small=li.querySelector("small");
  const pending=document.createElement("button");
  pending.disabled=true;
  pending.className="primary pending-button";
  pending.setAttribute("aria-busy","true");
  const group=document.createElement("div");
  group.className="tied-session-block";
  group.dataset.activeTie="";
  group.innerHTML='<button class="tied-group-meta"><span class="tied-group-machine">Studio</span></button>'+
    '<div class="tied-session-members"><div class="session-item machine-item"><button class="session-row" aria-current="true">'+
    '<span class="tied-member-role">Audit</span></button></div></div>';
  const meta=group.querySelector(".tied-group-machine"), role=group.querySelector(".tied-member-role");
  const item=group.querySelector(".session-item");
  app.append(sample,pending,group);
  document.body.append(app);
  try {
    for(const theme of ["light","dark"]) {
      root.dataset.theme=theme;
      for(const space of "default indigo blue cyan teal green lime amber orange red rose slate".split(" ")) {
        app.dataset.spaceColor=space;
        stats.count++;
        const token=name=>{sample.style.color="var(--"+name+")";return getComputedStyle(sample).color;};
        for(const bg of ["surface","surface-hover","sidebar","selected-bg"]) check(bg,token("muted"),token(bg));
        for(const bg of ["accent","accent-hover"]) check(bg,token("accent-ink"),token(bg));
        check("option",getComputedStyle(li).color,getComputedStyle(li).backgroundColor);
        check("description",getComputedStyle(small).color,getComputedStyle(li).backgroundColor);
        const p=getComputedStyle(pending);
        if(p.opacity!=="1") throw Error("Pending text is dimmed");
        check("pending",p.color,p.backgroundColor);
        for(const mobile of [true,false]){
          app.classList.toggle("mobile-workbench",mobile);
          const bg=[token("sidebar"),getComputedStyle(group).backgroundColor];
          check("group",getComputedStyle(meta).color,bg);
          check("role",getComputedStyle(role).color,[...bg,getComputedStyle(item).backgroundColor,getComputedStyle(item,"::before").backgroundColor]);
        }
      }
    }
  } finally { app.remove();root.dataset.theme=initial; }
  return stats;
}
