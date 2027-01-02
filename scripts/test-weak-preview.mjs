import assert from "node:assert/strict";
import {setTimeout as sleep} from "node:timers/promises";

// T-10: file previews and listings on a weak network. A slow preview shows its progress and a "slow network" hint,
// switching files cancels the old read, a failure keeps a Retry button that works, a slow listing says so and can be
// retried, background polls wait while the user waits, and none of it blocks the main thread for more than 200 ms.
export async function weakPreview({cdp,read,wait,click,warmUrl,screenshot}){
  if (process.env.HAPPIEST_WEAK_MEASURE === "1") return measure({cdp,read,wait,click,warmUrl});
  const exists = selector => wait(()=>read(`!!document.querySelector('${selector}')?.getClientRects().length`));
  const tab = label => read(`[...document.querySelectorAll('.remote-details .detail-tabs button')].find(b=>b.textContent==='${label}').click()`);
  const row = path => `.remote-details .file-row[title="${path}"]`;
  for (const [lang,theme] of [["zh","dark"],["en","light"]]) {
    const prefix=lang+"-"+theme;
    await cdp("Page.navigate",{url:warmUrl+"&slowPreview&slowDirectory&language="+lang+"&theme="+theme});
    await exists(".session-row[data-session-key]");
    await read(`window.longTasks=[];new PerformanceObserver(l=>window.longTasks.push(...l.getEntries().map(e=>Math.round(e.duration)))).observe({type:'longtask',buffered:false})`);
    await click(".session-row[data-session-key]");
    const details='button[aria-label="'+(lang==="zh"?"打开当前会话详情":"Open current session details")+'"]';
    await exists(details);
    await click(details);
    await exists(".remote-details .detail-tabs");
    await tab(lang==="zh"?"文件":"Files");
    // The listing waits on the network: after three seconds it says so; a dropped link leaves a Retry button.
    await wait(()=>read("spaceFixture.directories?.length>0"));
    await sleep(3300);
    assert.match(await read("document.querySelector('.file-entries .preview-loading small')?.textContent||''"), lang==="zh"?/网络较慢/:/network is slow/);
    await screenshot(prefix+"-slow-listing");
    await read("spaceFixture.directories.at(-1).reject({kind:'syncUnavailable',message:'"+(lang==="zh"?"等待 Mac 响应超时。":"Timed out waiting for the Mac.")+"'})");
    await exists(".file-explorer .preview-failure button");
    await screenshot(prefix+"-listing-failed");
    await read("spaceFixture.directoryReleased=true");
    await click(".file-explorer .preview-failure button");
    await exists(row("/fixture/photo.png"));
    // Control: with nothing open, session polling runs within six seconds.
    const idle = await read("spaceFixture.calls.length");
    await sleep(6000);
    assert.ok(await read(`spaceFixture.calls.slice(${idle}).filter(c=>c.cmd==='list_sessions').length`) > 0, "polling runs while nothing waits");
    // A large image: progress, then the slow hint; background polls defer while it is open.
    const before = await read("spaceFixture.calls.length");
    await click(row("/fixture/photo.png"));
    await wait(()=>read("spaceFixture.previews?.some(p=>p.path==='/fixture/photo.png')"));
    const first = await read("spaceFixture.previews.at(-1).id");
    assert.ok(await read("spaceFixture.previews.at(-1).progress && typeof spaceFixture.previews.at(-1).progress.onmessage==='function'"), "preview asks for progress");
    await read("spaceFixture.previews.at(-1).progress.onmessage({bytes:1258291,total:4000000})");
    await exists(".file-preview .preview-loading span");
    assert.equal(await read("document.querySelector('.file-preview .preview-loading span').textContent"), "1.2 MB / 3.8 MB");
    await sleep(6000);
    assert.match(await read("document.querySelector('.file-preview .preview-loading small')?.textContent||''"), lang==="zh"?/网络较慢/:/network is slow/);
    await screenshot(prefix+"-slow-preview");
    const polled = await read(`spaceFixture.calls.slice(${before}).filter(c=>c.cmd==='list_sessions').length`);
    assert.equal(polled, 0, "session polling waits while the user waits on a preview");
    // Switching files cancels the old read on the machine.
    await click(row("/fixture/notes.md"));
    await wait(()=>read(`(spaceFixture.cancelled||[]).includes(${JSON.stringify(first)})`));
    // A dropped link: the error stays with a Retry button, and Retry reads again.
    await wait(()=>read("spaceFixture.previews.at(-1).path==='/fixture/notes.md'"));
    await read("spaceFixture.previews.at(-1).reject({kind:'message',message:'"+(lang==="zh"?"网络中断：25 秒没有收到数据，已重试 2 次。":"The network stalled for 25 s; tried 3 times.")+"'})");
    await exists(".file-preview .preview-failure button");
    await screenshot(prefix+"-preview-failed");
    const attempts = await read("spaceFixture.previews.length");
    await click(".file-preview .preview-failure button");
    await wait(()=>read(`spaceFixture.previews.length===${attempts+1}`));
    await read("spaceFixture.previews.at(-1).resolve([...new TextEncoder().encode('# Notes\\n\\nweak network fixture\\n')])");
    await wait(()=>read("document.querySelector('.file-preview')?.textContent.includes('weak network fixture')"));
    // A 4 MB image arriving at once must not block the main thread for more than 200 ms.
    await click(row("/fixture/photo.png"));
    await wait(()=>read("spaceFixture.previews.at(-1).path==='/fixture/photo.png'"));
    await read(`(()=>{const c=document.createElement('canvas');c.width=1400;c.height=900;const g=c.getContext('2d');for(let i=0;i<400;i++){g.fillStyle='hsl('+i+',60%,50%)';g.fillRect(i*3,i*2,200,120)}
      c.toBlob(b=>b.arrayBuffer().then(a=>{const out=new Uint8Array(4000000);out.set(new Uint8Array(a));spaceFixture.previews.at(-1).resolve(out.buffer)}),'image/png')})()`);
    await wait(()=>read("!!document.querySelector('.file-preview img.preview-image')?.complete"));
    await sleep(500);
    await screenshot(prefix+"-image");
    const tasks = await read("window.longTasks");
    console.log(prefix, "long tasks", JSON.stringify(tasks));
    assert.ok(tasks.every(ms=>ms<=200), prefix+": a main-thread task took "+Math.max(...tasks)+" ms");
  }
  console.log("PASS: weak-network previews show progress and a slow hint, cancel on switch, retry after failures, defer polling and keep the main thread free.");
}

/** Same steps on an older tree: long main-thread tasks while listings and 4 MB images arrive (T-10 before/after). */
async function measure({cdp,read,wait,click,warmUrl}){
  const exists = selector => wait(()=>read(`!!document.querySelector('${selector}')?.getClientRects().length`));
  const row = path => `.remote-details .file-row[title="${path}"]`;
  await cdp("Page.navigate",{url:warmUrl+"&slowPreview&language=en&theme=dark"});
  await exists(".session-row[data-session-key]");
  await read(`window.longTasks=[];new PerformanceObserver(l=>window.longTasks.push(...l.getEntries().map(e=>Math.round(e.duration)))).observe({type:'longtask',buffered:false})`);
  await click(".session-row[data-session-key]");
  await exists('button[aria-label="Open current session details"]');
  await click('button[aria-label="Open current session details"]');
  await exists(".remote-details .detail-tabs");
  await read(`[...document.querySelectorAll('.remote-details .detail-tabs button')].find(b=>b.textContent==='Files').click()`);
  await exists(row("/fixture/photo.png"));
  const delays=[];
  for (let round=0; round<5; round++) {
    await click(row("/fixture/photo.png"));
    await wait(()=>read(`spaceFixture.previews?.length===${round*2+1}`));
    await read(`(()=>{const c=document.createElement('canvas');c.width=1400;c.height=900;const g=c.getContext('2d');for(let i=0;i<400;i++){g.fillStyle='hsl('+(i+${round}*7)+',60%,50%)';g.fillRect(i*3,i*2,200,120)}
      c.toBlob(b=>b.arrayBuffer().then(a=>{const out=new Uint8Array(4000000);out.set(new Uint8Array(a));spaceFixture.previews.at(-1).resolve(out.buffer)}),'image/png')})()`);
    // Input delay: how long a click waits for the main thread while the image is decoded and laid out.
    await read(`window.frameDelay=null;(()=>{const t=performance.now();requestAnimationFrame(()=>setTimeout(()=>{window.frameDelay=Math.round(performance.now()-t)},0))})()`);
    await wait(()=>read("window.frameDelay!==null"));
    delays.push(await read("window.frameDelay"));
    await wait(()=>read("!!document.querySelector('.file-preview img.preview-image')?.complete"));
    await click(row("/fixture/notes.md"));
    await wait(()=>read(`spaceFixture.previews?.length===${round*2+2}`));
    await read("spaceFixture.previews.at(-1).resolve([...new TextEncoder().encode('# Notes\\n')])");
    await wait(()=>read("document.querySelector('.file-preview')?.textContent.includes('Notes')"));
  }
  const tasks=await read("window.longTasks");
  console.log("MEASURE "+JSON.stringify({longTasks:tasks.length,over200:tasks.filter(t=>t>200).length,max:Math.max(0,...tasks),frameDelays:delays}));
}
