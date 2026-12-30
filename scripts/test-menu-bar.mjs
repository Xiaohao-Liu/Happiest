import assert from "node:assert/strict";
import {writeFile} from "node:fs/promises";
import {join} from "node:path";

export async function menuBar({cdp,read,wait,click,warmUrl,screenshot,artifacts}) {
  const jump = async (target, condition) => {
    console.log('select', target);
    await read(`spaceFixture.menu.onmessage(${JSON.stringify(target)})`);
    await wait(()=>read(condition));
  };
  const load = async (language,theme)=>{
    await cdp("Page.navigate",{url:warmUrl+"&overview&room&approval&relay&language="+language+"&theme="+theme});
    await wait(()=>read("spaceFixture.snapshot?.rooms.length && spaceFixture.snapshot.todo"));
    const snapshot=await read("spaceFixture.snapshot");
    await writeFile(join(artifacts,language+".json"),JSON.stringify(snapshot,null,2));

    return snapshot;
  };
  const zh=await load("zh","dark");
  assert.ok(zh.zh);
  const row=kind=>zh.attention.find(r=>r.target[0]===kind).target;
  await jump(row("session"),"!!document.querySelector('.terminal-pane[data-link=live] .xterm')");
  await jump(zh.rooms[0].target,"[...document.querySelectorAll('.room-panel')].some(el=>el.getClientRects().length)");
  await jump(row("room"),"document.activeElement.hasAttribute('data-menu-card')");
  assert.deepEqual(JSON.parse(await read("document.activeElement.dataset.menuCard")),row("room").slice(1));
  await screenshot("room-jump");
  await jump(row("inbox"),"document.activeElement.hasAttribute('data-menu-request')");
  assert.equal(await read("document.activeElement.dataset.menuRequest"),row("inbox")[2]);
  assert.ok(await read("!spaceFixture.calls.some(c=>['ack','room_answer','reject'].includes(c.args.operation))"));
  const en=await load("en","light");
  assert.ok(!en.zh);
  await jump(["attention"],"!!document.querySelector('.ov-index [data-view=attention][aria-pressed=true]')");
  await jump(en.todo.target,"!!document.querySelector('.sidebar-todos[data-expanded] .todos-timeline')?.getClientRects().length");
  await screenshot("todos-jump");
  await click(".sidebar-todos-toggle");
  await jump(["search"],"!!document.querySelector('.session-search input')");
  await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await wait(()=>read("!document.querySelector('.session-search input')"));
  await jump(["attention"],"!!document.querySelector('.ov-index [data-view=attention][aria-pressed=true]')");
  await jump(["new"],"!!document.querySelector('dialog[open] form fieldset')");
  await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await wait(()=>read("!document.querySelector('dialog[open]')"));
  await jump(["settings"],"!!document.querySelector('dialog[open] section[aria-label=\"Menu bar\"]')");
  await screenshot("settings");
  await click('section[aria-label="Menu bar"] label:nth-of-type(2)');
  await wait(()=>read("spaceFixture.snapshot.numbers===false"));
  await click('section[aria-label="Menu bar"] label:first-of-type');
  await wait(()=>read("spaceFixture.snapshot.enabled===false"));
  console.log("PASS: workbench, card, inbox, attention, Todos and settings");
}
