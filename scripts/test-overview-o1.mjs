import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';

// Keep the original --overview-o1 entry point and viewport matrix for regressions.
// Projects, Rooms and global decisions replace the old shelves and card cap.
export async function overviewO1({cdp,read,wait,click,warmUrl,screenshot,artifacts}){
  const captureOnly=process.env.HAPPIEST_O1_CAPTURE==='1';
  const desktopUA={platform:'MacIntel',userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36'};
  const androidUA={platform:'Linux armv8l',userAgent:'Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile Safari/537.36'};
  const results=[];
  const load=async(layout,width,height,lang,theme,state)=>{
    const mobile=layout==='hd'||layout==='phone';
    await cdp('Network.setUserAgentOverride',mobile?androidUA:desktopUA);
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:layout==='phone'});
    const url=warmUrl+'&overview&dashboard&'+state+'&language='+lang+'&theme='+theme+(mobile?'&studio&pairedOverview&layout='+layout:'')+'&capture=o1-'+[layout,lang,theme,state].join('-');
    await cdp('Page.navigate',{url});
    await wait(()=>read('location.href==='+JSON.stringify(url)+"&&!!document.querySelector('.session-row[data-session-key]')"));
    if(!await read("!!document.querySelector('.pc-shell')")) await click('.overview-button');
    if (await read("!!document.querySelector('.mm-toolbar')")) await click('.mm-toolbar button');
    await wait(()=>read("!!document.querySelector('.ov-feed .ov-stats, .ov-feed section')"));
    await sleep(400);
  };
  const metrics="Array.from(document.querySelectorAll('.ov-kpis strong'),e=>Number(e.textContent))";
  const geometry = async selectors => read("(()=>{const out={};for(const s of "+JSON.stringify(selectors)+"){const els=Array.from(document.querySelectorAll(s)).filter(e=>e.getClientRects().length);out[s]=els.length?Math.max(...els.map(e=>e.scrollWidth-e.clientWidth)):null}return out})()");
  const noOverflow = async (name, selectors) => {
    const dims = await geometry(selectors);
    results.push({name,dims});
    for(const [selector, diff] of Object.entries(dims)) {
      assert.ok(diff!==null && diff<=1,name+' overflow or missing '+selector+' ('+diff+')');
    }
  };
  const filter = async id => {
    await read("((e)=>{e.value='"+id+"';e.dispatchEvent(new Event('change',{bubbles:true}))})(document.querySelector('.pc-list-head select'))");
    await sleep(45);
  };
  for(const [layout,width,height] of [['desktop',1280,800],['narrow',1040,720],['hd',1180,820],['phone',400,820]]){
    for(const lang of ['zh','en']) for(const theme of ['dark','light']){
      const name=[layout,lang,theme].join('-');
      await load(layout,width,height,lang,theme,'idleSome');
      await screenshot('o1-'+name);
      if(captureOnly) continue;
      assert.equal(await read("document.querySelectorAll('.pc-project').length"),4,name);
      await noOverflow(name,['.pc-shell','.ov-head','.ov-feed','.pc-list-head','.pc-project','.ov-stats']);
      const global=await read(metrics);
      assert.equal(global.length,4);
      await filter('active');
      // The preview provided by paired Android may be offline.
      if(layout==='desktop'||layout==='narrow'){
        const active=await read("Array.from(document.querySelectorAll('.pc-project'),n=>n.dataset.project).sort()");
        assert.deepEqual(active,['group:tied-0','group:tied-1'],name+' active');
        assert.equal(await read("document.querySelectorAll('.pc-solos > div').length"),1,name+' solo session');
        await filter('idle');
        assert.deepEqual(await read("Array.from(document.querySelectorAll('.pc-project'),n=>n.dataset.project).sort()"),['group:tied-2','group:tied-3'],name+' idle');
      }
      assert.deepEqual(await read(metrics),global,'filters keep global dashboard totals');
      await filter('all');
      await click('.pc-open');
      await wait(()=>read("!!document.querySelector('.pc-node')"));
      await sleep(270);
      await noOverflow(name+'-canvas',['.ov-head','.pc-toolbar','.pc-desk','.pc-node','.pc-caption','.pc-node footer']);
      await screenshot('o1-'+name+'-canvas');
      if(layout==='phone'){
        assert.equal(await read("document.querySelector('.pc-canvas').dataset.list"),'true',name+' list first');
        assert.ok(await read("Array.from(document.querySelectorAll('.pc-stream .pc-node'),n=>n.getBoundingClientRect()).every((r,i,a)=>!i||r.top>=a[i-1].bottom+8)"),name+' phone cards and actions must not overlap vertically');
      }
      await click('.pc-node[data-kind=agent] .pc-caption');
      await wait(()=>read("!!document.querySelector('.pc-inspector')"));
      await noOverflow(name+'-inspector',['.pc-inspector','.pc-info','.pc-inspector > footer']);
      await screenshot('o1-'+name+'-detail');
      await click('.pc-inspector .pc-close');
      await click('.pc-write');
      await noOverflow(name+'-note',['.pc-inspector','.pc-form']);
      await click('.pc-inspector .pc-close');
      await click('.pc-back');
      await click('.pc-inbox');
      await noOverflow(name+'-inbox',['.pc-drawer','.pc-drawer .ov-feed']);
      await screenshot('o1-'+name+'-inbox');
      await click('.pc-drawer .pc-close');
      await click('[data-view=rooms]');
      await wait(()=>read("!!document.querySelector('.ov-layout[data-view=rooms]')"));
      await noOverflow(name+'-rooms',['.ov-feed','.ov-layout']);
      console.log('PASS',name);
    }
  }
  if(!captureOnly){
    await load('desktop',1280,800,'zh','dark','manyNeeds');
    await click('.pc-inbox');
    await wait(()=>read("document.querySelectorAll('.ov-attention .ov-alert').length>6"));
    await screenshot('o1-many-needs');
    await click('.pc-drawer .pc-close');
    await click('.pc-open');
    await click('.pc-back');
    await click('.pc-solos summary');
    await click('.pc-solos div button');
    await wait(()=>read("!document.querySelector('.pc-shell')&&!!document.querySelector('.terminal-pane')"));
    for(const [lang,theme] of [['zh','dark'],['en','light']]){
      await load('desktop',1280,800,lang,theme,'allIdle');
      assert.equal(await read("document.querySelector('.pc-inbox').dataset.empty"),'true');
      await filter('active');
      assert.ok(await read("!!document.querySelector('.pc-blank')&&!document.querySelector('.pc-project')"));
      await filter('idle');
      assert.equal(await read("document.querySelectorAll('.pc-project').length"),4);
      await screenshot('o1-all-idle-'+lang+'-'+theme);
    }
  }
  await writeFile(artifacts+'/overview-o1.json',JSON.stringify(results,null,2));
  console.log('PASS: project dashboard, filters, decisions, responsive canvas and inspector');
}
