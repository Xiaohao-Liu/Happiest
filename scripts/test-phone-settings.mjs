// node scripts/test-space-workspaces.mjs --phone-settings
// Exercise the same touch, popover, IME and Android Back paths as the WebView, with synthetic data.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

export async function phoneSettings({ cdp, read, wait, check, warmUrl, screenshot }) {
  await cdp("Network.setUserAgentOverride", { platform: "Linux armv8l", userAgent: "Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile Safari/537.36" });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true });
  const resize = async (width, height) => {
    await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
    await sleep(60);
  };
  const visit = async (width, height, layout, language, theme) => {
    await resize(width, height);
    const url = warmUrl + "&overview&pairedOverview&studio&meters&rounded&" + new URLSearchParams({ language, theme, layout });
    await cdp("Page.navigate", { url });
    await wait(() => read("location.href===" + JSON.stringify(url) + " && !!document.querySelector('.tied-session-members .session-item')"));
  };
  const visible = selector => "[...document.querySelectorAll(" + JSON.stringify(selector) + ")].find(e=>e.getClientRects().length)";
  const shown = selector => wait(() => read("!!" + visible(selector))).catch(async () => {
    await screenshot("missing-control");
    throw Error("Not visible: " + selector);
  });
  const tap = async selector => {
    await shown(selector);
    const pos = await read("((e)=>{e.scrollIntoView({block:'nearest', behavior:'instant'}); const r=e.getBoundingClientRect();" +
      "const x=r.x+r.width/2,y=r.y+r.height/2; return e.contains(document.elementFromPoint(x,y)) && {x,y}})(" + visible(selector) + ")");
    assert.ok(pos, "Control covered or outside viewport: " + selector);
    await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [pos] });
    await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await sleep(65);
  };
  const type = text => cdp("Input.insertText", { text });
  const key = async (key, code) => {
    for (const type of ["keyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: code });
    await sleep(40);
  };
  const back = async () => {
    await read("spaceFixture.calls.find(c=>c.cmd==='plugin:app|register_listener' && c.args.event==='back-button').args.handler.onmessage({canGoBack:false})");
    await sleep(60);
  };
  const index = ".mobile-settings-index";
  const search = ".mobile-settings-search input";
  const close = ".settings-dialog > .dialog-header .dialog-header-actions button";
  const category = page => "[data-settings-page=" + page + "]";
  const detail = page => ".settings-body[data-page=" + page + "]";
  const open = async () => {
    await tap(".toolbar-more");
    await tap(".tools-panel .settings-toggle");
    await shown(index);
    await check("document.querySelectorAll('.mobile-settings-index [data-settings-page]').length===8", "Every available category is listed");
    await check("!document.querySelector('.settings-nav') && document.activeElement.matches('.dialog-header h2')", "Open without focusing an input or a tab strip");
  };
  const inspect = async name => {
    const issues = await read("(" + inspectSettings + ")()");
    assert.deepEqual(issues, [], name);
    await screenshot(name);
  };

  await visit(818, 388, "phone", "en", "light");
  await tap(".toolbar-more");
  await check("(()=>{const b=document.querySelector('.tools-panel .settings-toggle'),r=b.getBoundingClientRect();return r.bottom<=innerHeight && b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()", "Settings is visible on opening a short menu");
  await screenshot("landscape-menu");
  await tap(".tools-panel .settings-toggle");
  await tap(search);
  await type("font");
  for (const width of [818, 904]) {
    await resize(width, 165);
    await inspect("landscape-keyboard-" + width);
    await check("(()=>{const b=document.querySelector('[data-field=font]'),r=b.getBoundingClientRect();return r.bottom<=innerHeight+1 && b.contains(document.elementFromPoint(r.x+20,r.bottom-4))})()", "A complete search result fits above the landscape keyboard");
  }
  await tap("[data-field=font]");
  await resize(904, 388);
  await check("document.activeElement.matches('[data-preference=font] .select-trigger')", "Landscape touch activates the field");
  console.log("PASS  Landscape entry and search above the keyboard");

  for (const [layout, width, height, language, theme] of [
    ["phone", 390, 844, "zh", "light"], ["phone", 320, 700, "en", "dark"], ["hd", 970, 686, "en", "light"],
  ]) {
    await visit(width, height, layout, language, theme);
    await open();
    const wide = width >= 840;
    await check("!!document.querySelector('.settings-body')===" + wide, "Only wide windows show details beside the index");
    await inspect("index-" + width);
    if (wide) {
      const contrast = await read("(" + measurePhoneContrast + ")()");
      for (const [name, value] of Object.entries(contrast)) {
        assert.ok(value >= (name.includes("switch") ? 3 : 4.5), name + " contrast " + value);
      }
      console.log("PASS  Settings text and switch contrast across 12 Space colors in light and dark modes");
    }
    for (const page of ["general", "workspace", "sessions", "machines", "sync", "plugins", "shortcuts", "about"]) {
      const row = category(page);
      await tap(row);
      await shown(detail(page));
      await inspect(page + "-" + width);
      if (page === "sessions") {
        await check("!document.querySelector('.managed-sessions').matches(':empty') && document.querySelector('.managed-sessions').scrollHeight<=document.querySelector('.managed-sessions').clientHeight+1", "Sessions share the page scroll");
      }
      if (page === "machines") {
        await check("[...document.querySelectorAll('.settings-body .machine-item > button')].every(e=>{" +
          "const {x,y,width,height}=e.getBoundingClientRect();return [x+2,x+width/2,x+width-2].every(px=>e.contains(document.elementFromPoint(px,y+height/2)))})", "Machine actions own their entire touch targets");
        await tap(".machine-item .machine-more");
        await shown(".phone-machine-options :is(input[role=switch])");
        await check("document.querySelectorAll('.phone-machine-options input[role=switch]').length===2", "A saved SSH machine can configure mute and startup separately");
        await inspect("machine-options-" + width);
        const toggles = "[...document.querySelectorAll('.phone-machine-options input')].map(i=>i.checked)";
        const values = await read(toggles);
        await tap(".phone-machine-options label:first-of-type");
        assert.deepEqual(await read(toggles), [!values[0], values[1]]);
        await back();
        await check("document.activeElement.matches('.machine-more') && !!document.querySelector('.settings-body[data-page=machines]')", "System back dismisses the current sheet only");
        await tap(".machine-item .machine-more");
        assert.deepEqual(await read(toggles), [!values[0], values[1]]);
        await tap(".phone-machine-options label:first-of-type");
        await tap(".phone-machine-options label:last-of-type");
        assert.deepEqual(await read(toggles), [values[0], !values[1]]);
        await tap(".phone-machine-options label:last-of-type");
        await tap(".phone-machine-options .dialog-header button");
        await tap(".machine-item .details-button");
        await shown(".detail-dialog .dialog-header-back");
        await shown(".detail-dialog .remote-details");
        await screenshot("machine-details-" + width);
        await check("[...document.querySelectorAll('.detail-dialog > .dialog-header button, .detail-dialog .detail-tabs button, .machine-detail-actions button')].every(el=>el.getBoundingClientRect().height>=47.9)", "Machine detail navigation is still touch sized");
        await check("document.querySelector('.detail-dialog').scrollWidth<=document.querySelector('.detail-dialog').clientWidth+1", "Machine details fit");
        await tap(".phone-machine-group > summary");
        await shown(".phone-machine-group .settings-row input");
        await screenshot("group-" + width);
        await tap(".phone-machine-group > summary");
        await back();
        await check("document.activeElement.matches('.details-button')", "Return to the same machine");
      }
      if (page === "plugins") {
        await tap('.plugin-entry-info[aria-label="Very Happy"]');
        await shown(".plugin-card input[name=username]");
        await inspect("plugin-" + width);
        await back();
        await check("document.activeElement.matches('.plugin-entry-info') && document.activeElement.ariaLabel==='Very Happy'", "Back from a plugin restores its list entry");
      }
      if (page === "sync") {
        const forgets = "spaceFixture.calls.filter(c=>c.cmd==='lan_phone_forget').length";
        await tap(".sync-actions button:has(.lucide-unplug)");
        await check(forgets + "===0", "Unpair must not disconnect on the first tap");
        await shown(".phone-unpair .danger-button");
        await inspect("unpair-" + width);
        await back();
        await check(forgets + "===0 && !document.querySelector('.phone-unpair') && !!document.querySelector('.sync-status')", "Back cancels unpair");
        await tap(".phone-sync .sync-actions button:first-child");
        await shown(".phone-edit-connection form");
        await inspect("edit-sync-" + width);
        await tap(".phone-edit-connection input");
        await type("Discard");
        await back();
        await check("!document.querySelector('.phone-edit-connection') && document.activeElement.matches('.phone-sync .sync-actions button:first-child') && !spaceFixture.calls.some(c=>c.cmd==='lan_phone_edit')", "Back from editing returns to the trigger without submitting");
      }
      if (wide) {
        await check("document.querySelectorAll('.mobile-settings-index [aria-current=page]').length===1", "One active category in split view");
      } else {
        await tap(".settings-dialog .dialog-header-back");
        await shown(index);
        await check("document.activeElement.dataset.settingsPage==='" + page + "'", "Return to the same category");
      }
    }
    await tap(close);
    await check("!document.querySelector('dialog[open]')", "Close exits settings in one step");
    console.log("PASS  All settings pages, navigation and hit targets at " + width);
  }

  await visit(390, 844, "phone", "zh", "light");
  await open();
  await tap(search);
  await resize(390, 411);
  await type("ＣＬＩＰＢＯＡＲＤ");
  await shown("[data-field=clipboard]");
  await read("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,isComposing:true}))");
  await check("!document.querySelector('.settings-body')", "Composing Enter keeps the search open");
  await inspect("search-ime");
  await key("Enter", 13);
  await resize(390, 844);
  await shown("[data-found]");
  await check("document.activeElement.matches('[data-preference=clipboard] input:checked')", "Search reveals and focuses the setting without toggling it");
  await inspect("clipboard");
  await tap("[data-preference=clipboard] > span");
  await check("!document.querySelector('[data-preference=clipboard] input').checked", "The switch label toggles the control");
  await back();
  await check("document.activeElement.dataset.field==='clipboard' && document.querySelector('.mobile-settings-search input').value==='ＣＬＩＰＢＯＡＲＤ'", "Back retains query and result focus");
  await back();
  await check("document.querySelector('.mobile-settings-search input').value===''", "Back clears the filter before leaving settings");
  await tap(search);
  await type("unknown-setting");
  await shown(".mobile-settings-empty");
  await tap(".mobile-settings-empty button");
  await type("veryhappy");
  await check("!!document.querySelector('[data-field=veryHappy]') && !document.querySelector('.plugin-card')", "Account search does not start a plugin");
  await tap("[data-field=veryHappy]");
  await shown(".plugin-card input[name=username]");
  await back();
  await check("document.activeElement.dataset.field==='veryHappy'", "Back from a direct plugin match returns to search");
  await tap(".mobile-settings-search button");
  await type("后台同步");
  await tap("[data-field=background]");
  await check("document.activeElement.matches('.phone-sync [role=switch]:checked')", "Background sync result focuses the existing switch");
  await tap("[data-preference=background] span");
  await back();
  await back();
  await check("!document.querySelector('[data-settings-page=sync]').innerText.includes('后台同步已开启')", "The sync summary reflects the current state");
  await tap(search);
  await type("圆角");
  await inspect("search-corners");
  await tap("[data-field=corners]");
  await tap("[data-preference=corners] label:nth-child(2)");
  await shown(".corner-adjustment input");
  await tap(".corner-adjustment input");
  await inspect("corner-setting");
  await check("JSON.parse(localStorage.getItem('happiest.android.terminalCorners')).custom && !!document.querySelector('[data-preference=corners] input:checked')", "Search target uses existing corner preferences");
  await tap("[data-preference=font] .select-trigger");
  await shown(".select-menu:popover-open");
  await inspect("font-size");
  await back();
  await check("!document.querySelector(':popover-open') && document.activeElement.matches('[data-preference=font] button')", "A popover consumes Back first");
  await tap("[data-preference=font] .select-trigger");
  await tap('[data-preference=font] [role=option][aria-selected=true] + li');
  await tap("[data-preference=theme] label:nth-child(2)");
  await key("Escape", 27);
  await shown(index);
  await tap(".mobile-settings-search button");
  await check("document.querySelector('[data-settings-page=general]').innerText.includes('深色') && document.querySelector('[data-settings-page=general]').innerText.includes('13 px')", "Current appearance values in index");
  await tap(close);
  await open();
  await tap(category("general"));
  await check("document.querySelector('.corner-adjustment') && !document.querySelector('[data-preference=clipboard] input').checked && document.documentElement.dataset.theme==='dark'", "Changes persist after reopening settings");
  await resize(932, 430);
  await shown(".mobile-settings[data-split=true]");
  await check("!!document.querySelector('.corner-adjustment')", "Rotation preserves the selected page");
  await inspect("landscape");
  await resize(390, 844);
  await back();
  await shown(index);
  await back();
  await check("!document.querySelector('dialog[open]')", "Second Back returns to workbench");
  console.log("PASS  Search, composing input, IME, switch, font, corners, rotation, theme and back stack");

  await tap(".session-row[data-session-key]");
  await shown(".terminal-more");
  await wait(() => read("!!Object.keys(spaceFixture.attachments).length"));
  const traffic = "JSON.stringify(spaceFixture.calls.filter(c=>['attach','detach','terminal_input','terminal_stage_tied','terminal_auto_tied'].includes(c.cmd)).map(c=>c.cmd))";
  const before = await read(traffic);
  await tap(".terminal-more");
  await tap(".terminal-menu:popover-open button:has(.lucide-settings)");
  await shown(index);
  await tap(search);
  await type("机器");
  await key("Enter", 13);
  await shown(detail("machines"));
  await tap(close);
  await shown(".show-terminal .terminal-more");
  assert.equal(await read(traffic), before, "Settings must preserve the terminal and keep shortcut input out of the CLI");
  console.log("PASS  Terminal menu returns to the attached session without input or reconnect");

  await visit(400, 820, "phone", "en", "dark");
  await open();
  const edit = ".phone-edit-connection";
  await read("spaceFixture.nearbyMacs=[{host:'192.0.2.24',name:'Nearby'}]; window.dispatchEvent(new Event('online'))");
  await tap(category("machines"));
  await tap(".machine-scroll > .machine-row");
  await shown(edit + " input[placeholder]");
  await check("document.querySelector('.phone-edit-connection input[placeholder]').value==='192.0.2.24'", "A nearby device prefills only this edit");
  await back();
  await back();
  await tap(category("sync"));
  await check("!document.querySelector('.phone-edit-connection') && document.querySelector('.sync-status code').innerText==='127.0.0.1'", "A dismissed nearby address must not reappear on the next visit");
  await tap(".phone-sync .sync-actions button:first-child");
  await tap(edit + " input");
  await type("  Desk  ");
  await key("Enter", 13);
  await check("document.activeElement.matches('.phone-edit-connection input[placeholder]') && !spaceFixture.calls.some(c=>c.cmd==='lan_phone_edit')", "Next goes to the address without saving the display name");
  await read("document.activeElement.select()");
  await type("127.0.0.1:47728");
  await read("void (spaceFixture.nextPhoneEdit=new Promise((_,reject)=>{spaceFixture.refuseEdit=reject}))");
  await tap(edit + " button[type=submit]");
  await back();
  await check("document.querySelector('.phone-edit-connection button[type=submit]').disabled", "Back cannot dismiss a pending connection edit");
  await read("spaceFixture.refuseEdit('Cannot verify this address')");
  await shown(edit + " [role=alert]");
  await check("document.querySelector('.phone-edit-connection input').value==='  Desk  ' && document.querySelector('.phone-edit-connection [role=alert]').textContent==='Cannot verify this address'", "Rejected address preserves the form and announces the error");
  await inspect("edit-refused");
  await tap(edit + " button[type=submit]");
  await wait(() => read("!document.querySelector('.phone-edit-connection') && document.querySelector('.sync-status code')?.innerText==='127.0.0.1:47728'"));
  assert.deepEqual(await read("spaceFixture.calls.filter(c=>c.cmd==='lan_phone_edit').map(c=>c.args)"),
    Array(2).fill({address: "127.0.0.1:47728", displayName: "Desk"}));
  await tap(".phone-sync .sync-actions button:first-child");
  await check("document.querySelector('.phone-edit-connection input').value==='Desk'", "Reopen with the accepted display name");
  await key("Escape", 27);
  await check("document.activeElement.matches('.phone-sync .sync-actions button:first-child')", "Escape closes one sheet");
  await tap(".sync-actions button:has(.lucide-unplug)");
  await check("document.querySelector('.phone-unpair p').innerText==='Desk'", "Confirm the correct Mac");
  await tap(".phone-unpair .danger-button");
  await shown(".phone-sync .sync-address-fields");
  await check("spaceFixture.calls.filter(c=>c.cmd==='lan_phone_forget').length===1", "A confirmed unpair reaches the native action once");
  await back();
  await tap(search);
  await type("background");
  await check("!document.querySelector('[data-field=background]')", "Unpaired devices have no background sync control");
  console.log("PASS  Mac connection draft, pending edit, refusal, retry and confirmed unpair");

  await visit(970, 686, "hd", "zh", "dark");
  await open();
  await tap(search);
  await type("Very Happy");
  await tap("[data-field=veryHappy]");
  await shown(".plugin-card input[name=username]");
  await back();
  await tap('.plugin-entry-info[aria-label=Todos]');
  await shown(".plugin-detail");
  await back();
  await check("!!document.querySelector('.plugin-list')", "A search shortcut does not intercept Back in a later plugin");
  await tap(".mobile-settings-search button");
  await tap(search);
  await type("缩放");
  await tap("[data-field=scale]");
  await tap(".mobile-settings-search button");
  await check("document.querySelector('[data-settings-page=general]').ariaCurrent==='page'", "Clearing search restores the category highlight");
  for (const [scale, nth] of [[70, 1], [120, 6]]) {
    await tap("[data-preference=scale] .select-trigger");
    await tap("[data-preference=scale] [role=option]:nth-child(" + nth + ")");
    await wait(() => read("localStorage.getItem('happiest.hdInterfaceScale')==='" + scale + "'"));
    await inspect("scale-" + scale);
    await tap(category("machines"));
    await inspect("scale-" + scale + "-machines");
    await tap(category("general"));
  }
  await visit(360, 740, "phone", "en", "light");
  await open();
  await read("document.documentElement.style.fontSize='28px'");
  await inspect("large-text-index");
  await tap(category("general"));
  await inspect("large-text-general");
  await back();
  await tap(category("workspace"));
  await inspect("large-text-pairing");
  await back();
  await tap(category("machines"));
  await inspect("large-text-machines");
  console.log("PASS  HD scale at 70% and 120%, narrow screens with text at 200%");
}

// Serialized into the seeded workbench by the CDP harness.
function inspectSettings() {
  const dialog = document.querySelector(".settings-dialog[open]");
  const issues = [];
  const rect = el => el.getBoundingClientRect();
  const shell = rect(dialog);
  if (shell.left < -1 || shell.right > innerWidth + 1 || shell.top < -1 || shell.bottom > innerHeight + 1) issues.push("outside viewport");
  for (const el of dialog.querySelectorAll(".mobile-settings, .mobile-settings-index nav, .settings-body, .settings-content, .settings-row, .settings-choices, .machine-scroll, .machine-item, .management-filters, .select-menu:popover-open")) {
    if (el.clientWidth && el.scrollWidth > el.clientWidth + 1) issues.push([el.className, "overflow", el.scrollWidth - el.clientWidth]);
  }
  const controls = dialog.querySelectorAll("button, input:not([type=checkbox],[type=radio]), label:has(input[type=radio],input[role=switch]), summary, [role=option]");
  for (const toggle of dialog.querySelectorAll("input[role=switch]")) {
    if (toggle.offsetWidth && toggle.offsetWidth > 2 * toggle.offsetHeight) issues.push(["Distorted switch", toggle.offsetWidth]);
  }
  for (const el of controls) {
    const r = rect(el);
    if (!r.width || !r.height) continue;
    if (Math.min(r.height, r.width) < 47.9) issues.push([el.title || el.className || el.innerText, "touch", r.width, r.height]);
  }
  return issues;
}

// Sample the rendered colors including alpha, Space tint and the selected control surface.
function measurePhoneContrast(){
  const root=document.documentElement, source=document.querySelector("main.app"), app=source.cloneNode(false), theme=root.dataset.theme;
  app.style.cssText="position:fixed;visibility:hidden;transition:none";
  app.append(source.querySelector(".settings-dialog").cloneNode(true));
  for(const el of app.querySelectorAll("*"))el.style.transition="none";
  document.body.append(app);
  const canvas=document.createElement("canvas"), ctx=canvas.getContext("2d",{willReadFrequently:true});
  canvas.width=canvas.height=1;
  const lum=(colors)=>{
    ctx.clearRect(0,0,1,1);
    for(const value of colors){ctx.fillStyle=value;ctx.fillRect(0,0,1,1);}
    const [r,g,b,a]=ctx.getImageData(0,0,1,1).data;
    if(a!==255)throw Error("Nonopaque "+colors);
    return [r,g,b].map(c=>c/255).map(c=>c<=0.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((v,c,i)=>v+c*[.2126,.7152,.0722][i],.05);
  };
  const minima={};
  try{
    for(const variant of ["light","dark"]){
      root.dataset.theme=variant;
      for(const space of "default indigo blue cyan teal green lime amber orange red rose slate".split(" ")){
        app.dataset.spaceColor=space;
        const selectors={
          "group":".mobile-settings-index h3", "caption":".mobile-settings-index small",
          "title":".mobile-settings-index strong","choiceOn":".settings-choices input:checked+span",
          "choiceOff":".settings-choices input:not(:checked)+span","heading":".settings-content h3",
          "switchOff":".settings-row input[role=switch]:not(:checked)","switchOn":".settings-row input[role=switch]:checked",
          "field":".settings-row .select-value","search":".mobile-settings-search input"
        };
        for(const [k,selector] of Object.entries(selectors)){
          const el=app.querySelector('.mobile-settings '+selector);
          if(!el)throw Error("Missing contrast sample: "+k);
          const bg=[];
          for(let e=el;e&&e!==app;e=e.parentElement)bg.unshift(getComputedStyle(e).backgroundColor);
          const fg=k.startsWith("switch")?getComputedStyle(el,"::before").backgroundColor:k==="search"?getComputedStyle(el,"::placeholder").color:getComputedStyle(el).color;
          const x=lum(bg),y=lum([...bg,fg]),ratio=Math.floor(100*Math.max(x/y,y/x))/100;
          const name=variant+"."+k;
          minima[name]=Math.min(minima[name]??20,ratio);
        }
      }
    }
  }finally{root.dataset.theme=theme;app.remove();}
  return minima;
}
