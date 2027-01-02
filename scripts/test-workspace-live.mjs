// End-to-end workbench against a disposable VM. The page gets the desktop
// event bridge only. The one-time invitation and the token stay in Node.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { invite, Peer } from "./workspace-test-client.mjs";

export async function liveWorkspaceUI({ws,cdp,read,wait,click,settings,open,warmUrl,screenshot}) {
  assert.equal(process.env.HAPPIEST_DISPOSABLE_HOST,"yes","Only run on the isolated linux-test host");
  const code = invite(await readFile(process.env.HAPPIEST_TEST_INVITATION,"utf8"));
  const id = process.env.HAPPIEST_TEST_SESSION;
  assert.match(code.address,/^127\.0\.0\.1:\d+$/);
  assert.equal(code.name,"linux-test");
  assert.match(id,/^claude-[0-9a-f-]{36}$/);
  const auth = await Peer.pair(code,"WorkBench UI fixture");
  const p = await Peer.open(code,auth);
  const messages = [];
  const spaceKey = "happiest.spaces";
  const key = JSON.stringify(["local",id]);
  const matchesFixture = text => {
    const project = JSON.parse(text);
    return project.items?.length === 1 && project.items[0].id === "default"
      && ["Live on Linux","Linux workbench","Fixture baseline"].includes(project.items[0].name)
      && !project.ties?.length && Object.keys(project.assignments || {}).length === 1
      && project.assignments[key]?.session?.id === id;
  };
  let original;
  const errors = [];
  const deliver = frame => { void read("window.spaceFixture?.handle?.("+JSON.stringify(frame)+")").catch(()=>{}); };
  const receive = event => {
    const m=JSON.parse(event.data);
    if (m.method !== "Runtime.bindingCalled" || m.params.name!=="workspaceRPC") return;
    const {id,command,params} = JSON.parse(m.params.payload);
    messages.push(command);
    p.call(command,params,id).then(value=>deliver({id,value})).catch(e=>{
      errors.push([command,e.message]);
      deliver({id,error:e.detail ?? {kind:"message",message:e.message}});
    });
  };
  try {
    const local=await p.call("local_machine");
    assert.equal(local.listing.sessions.length,1);
    const session=local.listing.sessions[0];
    assert.equal(session.id,id);
    assert.equal(session.exited,false);
    const before = await p.call("workspace_snapshot");
    assert.equal(before.receipt,undefined);
    assert.equal(before.version,JSON.parse(await readFile("package.json","utf8")).version);
    assert.ok(!before.values[spaceKey] || matchesFixture(before.values[spaceKey]),"refusing to replace unrelated spaces");
    const project = {items:[{id:"default",name:"Linux workbench"}],views:{},ties:[],updatedAt:1,
      assignments:{[key]:{space:"default",session:{...session,machineId:"local"}}}};
    original=before.values[spaceKey] ?? JSON.stringify({...project,items:[{id:"default",name:"Fixture baseline"}]});
    await p.call("workspace_patch",{ key:spaceKey,before:before.values[spaceKey]??null,value:JSON.stringify(project)});
    const config={epoch:randomUUID(),link:{id:code.id,name:code.name,role:"owner",address:code.address,device:auth.device,
      fingerprint:"fixture", active:true}};
    ws.addEventListener("message",receive);
    await cdp("Runtime.addBinding",{name:"workspaceRPC"});
    await cdp("Page.enable");
    await cdp("Page.addScriptToEvaluateOnNewDocument",{source:"window.liveConfig="+JSON.stringify(config)});
    p.events.push = deliver;
    await cdp("Page.navigate",{url:warmUrl+"&live&theme=light&language=zh"});
    await wait(()=>read("document.body.innerText.includes('Linux workbench')&&!!document.querySelector('.session-row[data-session-key]')"));
    await open();
    await wait(()=>read("!!spaceFixture.output"));
    assert.equal(await read("spaceFixture.remote.find(c=>c.command==='attach').params.readOnly"),false);
    const mark = "happiest-live-" + randomUUID().slice(0,8);
    await read("document.querySelector('.xterm-helper-textarea').focus()");
    await cdp("Input.insertText",{text:mark});
    await wait(()=>read("spaceFixture.output.includes("+JSON.stringify(mark)+")"));
    await screenshot("linux-workbench");
    const other = await Peer.open(code,auth);
    try {
      const attachmentId = randomUUID();
      await other.call("attach", { machineId:"local", sessionId:id, createdAt:session.createdAt,
        attachmentId, cols:185, rows:58, slot:0, readOnly:false, takeControl:true });
      await wait(()=>read("!!document.querySelector('.terminal[data-host-mirror][data-mirror-scale]') && !!document.querySelector('button[aria-label=接管终端]')"));
      const marker = "peer" + randomUUID().slice(0,5);
      await other.call("terminal_input",{ attachmentId, data:marker });
      await wait(()=>read("spaceFixture.output.includes("+JSON.stringify(marker)+")"));
      await screenshot("linux-viewer");
      await other.call("terminal_resize",{ attachmentId, cols:81, rows:28 });
      await wait(()=>read("!!document.querySelector('.terminal[data-host-mirror]:not([data-mirror-scale])')"));
      const pass = await read("spaceFixture.remote.filter(c=>c.command==='attach').map(c=>c.params.readOnly)");
      assert.deepEqual(pass,[false,true]);
      await click('button[aria-label="接管终端"]');
      await wait(()=>read("spaceFixture.remote.filter(c=>c.command==='attach').at(-1).params.takeControl===true && !document.querySelector('.terminal[data-host-mirror]')"));
      await wait(()=>other.events.some(e=>e.data?.kind==="closed"));
      await assert.rejects(other.call("terminal_input",{ attachmentId, data:"stale" }));
      const inputs = await read("spaceFixture.remote.filter(c=>c.command==='terminal_input').map(c=>c.params)");
      const mirror = await read("spaceFixture.remote.filter(c=>c.command==='attach')[1].params.attachmentId");
      assert.ok(inputs.every(c=>c.attachmentId!==mirror));
      // Each writing xterm answers tmux device attributes and color queries.
      // Exclude just these negotiation replies. No user keystroke may repeat.
      assert.equal(inputs.map(c=>c.data).join("").replace(/\x1b(?:\[[?>][0-9;]+c|\]1[01];rgb:[0-9a-f/]+\x1b\\)/gi,""),mark);
      console.log("PASS desktop takeover, observer output, follow resize, reclaim without replay and stale key rejection");
      const current=(await other.call("workspace_snapshot")).values[spaceKey];
      const state = JSON.parse(current);
      state.items[0].name="Live on Linux";
      state.updatedAt=Date.now();
      await other.call("workspace_patch",{key:spaceKey,before:current,value:JSON.stringify(state)});
    } finally { other.close(); }
    await wait(()=>read("document.body.innerText.includes('Live on Linux')"));
    await click('.terminal-actions button[aria-label="打开当前会话详情"]');
    await wait(()=>read("!!document.querySelector('.detail-tabs button')"));
    await read("[...document.querySelectorAll('.detail-tabs button')].find(e=>e.innerText.trim()==='文件').click()");
    const file = '.remote-details .file-row[title$="/remote-fixture.py"]';
    await wait(()=>read("!!document.querySelector('"+file+"')"));
    await click(file);
    await wait(()=>read("document.querySelector('.preview-code')?.textContent.includes('test-host-content')"));
    assert.ok(messages.includes("remote_directory") && messages.includes("remote_preview"));
    assert.equal(await read("spaceFixture.direct.some(c=>c==='open_local_directory'||c==='remote_open_external')"),false);
    await screenshot("linux-file-preview");
    await settings();
    await read("[...document.querySelectorAll('button')].find(b=>b.getClientRects().length&&b.innerText.trim()==='工作区').click()");
    await wait(()=>read("!!document.querySelector('.workspace-settings')"));
    await delay(150);
    await screenshot("linux-workspace-settings");
    assert.equal(await read("document.querySelector('.workspace-settings').innerText.includes('linux-test')"),true);
    assert.deepEqual(await read("spaceFixture.direct.filter(n=>/^(lan_|vh_|terminal_input|attach$|local_machine|machine_store|remote_|connect$|todos_|overleaf_ui|list_sessions)/.test(n))"),[]);
    for (const name of ["session_terminal_state","local_machine","attach","terminal_input","workspace_snapshot"]) assert.ok(messages.includes(name),name);
    assert.deepEqual(errors,[]);
    console.log("PASS real Linux host, desktop rendering, keyboard input and echo, other-device edits, host settings,",messages.length,"live RPCs");
  } catch(e) {
    await screenshot("linux-workspace-error");
    console.log("Last commands",messages.slice(-14),"errors",errors.slice(0,5),await read("document.body.innerText.slice(-210)"));
    throw e;
  } finally {
    ws.removeEventListener("message",receive);
    try {
      if (original) {
        const current=(await p.call("workspace_snapshot")).values[spaceKey];
        assert.ok(matchesFixture(current),"refusing to reset unrelated spaces");
        if (current!==original) await p.call("workspace_patch",{key:spaceKey,before:current,value:original});
      }
    } finally { p.close(); }
  }
}
