import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';

export async function listFit({cdp,read,click,wait,screenshot,warmUrl,artifacts,settings,open}){
  const result=[];
  const visit=async query=>{
    const url=warmUrl+query;
    await cdp('Page.navigate',{url});
    await wait(()=>read('location.href==='+JSON.stringify(url)+'&&!!document.querySelector(".session-row[data-session-key]")'));
  };
  async function measure(kind,count,height){
    const selector=kind==='machines'?'.machine-scroll':'.file-explorer .file-entries';
    await wait(()=>read(`document.querySelector('${selector}')?.children.length===${count}`));
    const info=await read(`(()=>{
      const list=document.querySelector('${selector}'),outer=list.closest('.settings-body,.detail-dialog');

      list.scrollTop=0;
      const free=outer.getBoundingClientRect().bottom-list.getBoundingClientRect().bottom;
      const overflow=list.scrollHeight-list.clientHeight;
      list.scrollTop=100000;
      const end=list.lastElementChild.getBoundingClientRect().bottom-list.getBoundingClientRect().bottom;
      list.scrollTop=0;
      return {width:innerWidth,height:${height},kind:'${kind}',tabIndex:list.tabIndex,count:list.children.length,h:list.clientHeight,free,overflow,end,outer:outer.scrollHeight-outer.clientHeight};
    })()`);
    console.log(info);
    result.push(info);
    await screenshot(kind+'-'+info.count+'-'+info.width+'x'+height);
  }
  for(const [width,height,layout] of [[1280,900],[1280,500],[1180,820,'hd'],[400,820,'phone']]){
    const mobile=!!layout;
    if(mobile)await cdp('Network.setUserAgentOverride',{platform:'Linux armv8l',userAgent:'Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile Safari/537.36'});
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
    const mode=mobile?'&studio&layout='+layout:'';
    for(const count of mobile?[3,9,30]:height===900?[3,7,30]:[30]){
      await visit('&machines='+(count-1)+'&h='+height+mode);
      await settings();
      if(mobile)await click('[data-settings-page=machines]');
      else await read("[...document.querySelectorAll('.settings-nav button')].find(e=>e.textContent.trim()==='Machines').click()");
      await sleep(120);
      await measure('machines',count,height);
    }
    for(const count of mobile?[12,60]:height===900?[14,60]:[60]){
      await visit('&files='+count+'&h='+height+mode);
      await open();
      if(mobile){
        await click('.terminal-more');
        await click('.terminal-menu:popover-open button');
      }else await click('button[aria-label="Open current session details"]');
      await wait(()=>read("!!document.querySelector('.remote-details .detail-tabs')"));
      await read("[...document.querySelectorAll('.remote-details .detail-tabs button')].find(e=>e.textContent.trim()==='Files').click()");
      await measure('files',count,height);
    }
  }
  await writeFile(artifacts+'/fit.json',JSON.stringify(result,null,2));
  for(const row of result){
    assert.ok(row.outer<=1 && row.end<=1,JSON.stringify(row));
    if(row.kind==='machines')assert.equal(row.tabIndex,row.overflow>0?0:-1);
    if(row.count<=14)assert.equal(row.overflow,0,JSON.stringify(row));
    else assert.ok(row.overflow>0 && row.free<80,JSON.stringify(row));
  }
}
