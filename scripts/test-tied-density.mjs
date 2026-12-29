import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';

export async function tiedDensity({cdp,read,click,wait,screenshot,warmUrl,artifacts}){
  const results=[];
  for(const [layout,width,height,sidebar] of [['desktop',1280,900,252],['narrow',1040,720,180],['rail',1040,720,108],['phone',390,844],['hd',1024,768]]){
    const mobile=!sidebar;
    if(mobile) await cdp('Network.setUserAgentOverride',{platform:'Linux armv8l',userAgent:'Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile Safari/537.36'});
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
    const url=warmUrl+'&overview&room&language=zh&theme='+(layout==='desktop'||layout==='phone'?'dark':'light')+(mobile?'&studio&pairedOverview&layout='+layout:'')+'&capture='+layout;
    await cdp('Page.navigate',{url});
    await wait(()=>read('location.href==='+JSON.stringify(url)+'&&!!document.querySelector(".tied-session-members .session-row")'));
    await click('.tied-session-members .session-row');
    if(layout==='phone'){
      await wait(()=>read('!!document.querySelector(".terminal-title .back")?.offsetWidth'));
      await click('.terminal-title .back');
    }
    if(sidebar<252){
      const delta=sidebar-252;
      await read(`(()=>{const g=document.querySelector('.workspace .panel-resize-left');const r=g.getBoundingClientRect();window.start=[r.x+4,r.y+90]})()`);
      const [x,y]=await read('start');
      for(const [type,pos,buttons] of [['mousePressed',x,1],['mouseMoved',x+delta,1],['mouseReleased',x+delta,0]])
        await cdp('Input.dispatchMouseEvent',{type,x:pos,y,button:'left',buttons,clickCount:1});
    }
    await sleep(300);
    const selector='.tied-session-block[data-active-tie] .tied-member-strip';
    const rows=await read(`[...document.querySelectorAll('${selector}')].filter(e=>e.offsetHeight).map(e=>{
      const r=e.getBoundingClientRect(), item=e.closest('.session-item'), first=item.querySelector('.session-row').getBoundingClientRect();
      const label=e.querySelector('.tied-state-label');
      return {h:e.offsetHeight, font:getComputedStyle(e).fontSize,badgeFont:getComputedStyle(label).fontSize,badge:label?.offsetHeight,first:first.height,
        iconGap:item.querySelector('.session-agent').getBoundingClientRect().left-item.querySelector('.session-row').firstElementChild.getBoundingClientRect().right,
        indent:label.getBoundingClientRect().x-item.querySelector('.session-title').getBoundingClientRect().x,
        selected:item.querySelector('.session-row').ariaCurrent==='true',cover:getComputedStyle(item,'::before').gridRowEnd,
        dx:r.x-first.x,dw:r.width-first.width,overlap:first.bottom-r.top,overflow:e.scrollWidth-e.clientWidth}
    })`);
    const size=await read("document.querySelector('.sidebar').offsetWidth");
    console.log(layout,size,rows);
    await screenshot('tied-'+layout);
    results.push({layout,size,rows});
    if(layout==='phone'){assert.equal(rows.length,0);continue;}
    if(layout==='rail'){
      assert.equal(size,108);
      assert.equal(rows.length,0);
      continue;
    }
    assert.equal(rows.length,1,layout);
    assert.ok(rows[0].selected,layout);
    for(const row of rows){
      assert.ok(Math.abs(row.dx)<1 && Math.abs(row.dw)<1 && row.overlap<=0 && row.overflow<=1,JSON.stringify(row));
      assert.ok(Math.abs(row.indent)<1,layout);
      assert.ok(row.iconGap>=1,JSON.stringify(row));
      assert.equal(row.font,'11px');
      assert.equal(row.badge,14); assert.equal(row.badgeFont,'10px');
      if(row.selected)assert.equal(row.cover,'3');
      if(mobile)assert.ok(row.h>=24 && row.first>=40);
      else assert.deepEqual([row.h,row.first],[17,26]);
    }
    await click(selector);
    await wait(()=>read("!!document.querySelector('.tied-board-popover:popover-open')"));
  }
  await writeFile(artifacts+'/density.json',JSON.stringify(results,null,2));
}
