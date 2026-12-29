import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';

export async function adaptiveStrips({cdp,read,wait,click,warmUrl,screenshot,artifacts}){
  const results=[];
  for(const [layout,width,height] of [['desktop',1280,800],['narrow',1040,720],['hd',1180,820],['phone',400,820]]){
    const mobile=['hd','phone'].includes(layout);
    if(mobile) await cdp('Network.setUserAgentOverride',{platform:'Linux armv8l',userAgent:'Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile Safari/537.36'});
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
    for(const lang of ['zh','en'])for(const theme of ['dark','light']){
      const name=[layout,lang,theme].join('-');
      const url=warmUrl+'&overview&room&language='+lang+'&theme='+theme+(mobile?'&studio&pairedOverview&layout='+layout:'')+'&capture='+name;
      await cdp('Page.navigate',{url});
      await wait(()=>read('location.href==='+JSON.stringify(url)+'&&!!document.querySelector(".tied-session-members .session-row")'));
      await click('.tied-session-members .session-row');
      if(layout==='phone'){
        await wait(()=>read('!!document.querySelector(".terminal-title .back")?.offsetWidth'));
        await click('.terminal-title .back');
        await sleep(200);
        await screenshot(name);
        assert.equal(await read("!!document.querySelector('.tied-session-block[data-active-tie] .tied-member-strip')?.offsetHeight"),false);
        continue;
      }
      if(layout==='narrow'){
        const [x,y]=await read("(()=>{const r=document.querySelector('.panel-resize-left').getBoundingClientRect();return [r.x+4,r.y+90]})()");
        for(const [type,pos,buttons] of [['mousePressed',x,1],['mouseMoved',x-72,1],['mouseReleased',x-72,0]])
          await cdp('Input.dispatchMouseEvent',{type,x:pos,y,button:'left',buttons,clickCount:1});
      }
      await sleep(250);
      await read(`(()=>{
        const api=window.__TAURI_INTERNALS__,invoke=api.invoke.bind(api);
        api.invoke=async(cmd,args)=>{
          const result=await invoke(cmd,args);
          if(cmd!=='list_sessions'||!window.phase) return result;
          return {...result,sessions:result.sessions.map(s=>s.id===spaceFixture.ids[1]?{...s,activity:window.phase}:s)};
        };
        window.block=document.querySelector('.tied-session-block[data-active-tie]');
        window.originalRows=[...block.querySelectorAll('.session-row')];
        return true;
      })()`);
      const refresh=async phase=>{
        await read('window.phase='+JSON.stringify(phase));
        await click('.toolbar-more');
        await wait(()=>read("!!document.querySelector('.tools-panel:popover-open .toolbar-item')"));
        await read("[...document.querySelectorAll('.tools-panel .toolbar-item')].find(b=>/刷新会话|Refresh sessions/.test(b.textContent)).click()");
        await wait(()=>read(phase==='waiting'?"!!originalRows[1].querySelector('.session-wait-glyph')":"!!originalRows[1].querySelector('.session-status."+phase+"')"));
      };
      for(const [index,phase] of ['idle','running','waiting','idle','background'].entries()){
        if(index)await refresh(phase);
        await sleep(120);
        const data=await read(`(()=>{
          const branches=[...block.querySelectorAll('.tied-branches line')].slice(1);
          return [...block.querySelectorAll('.session-row')].map((button,i)=>{
            const rect=button.getBoundingClientRect();
            return {same:button===originalRows[i],strip:!!button.parentElement.querySelector('.tied-member-strip')?.offsetHeight,
              error:Math.abs(branches[i].getBoundingClientRect().top-rect.top-rect.height/2)};
          });
        })()`);
        results.push({name,phase,data});
        console.log(name,phase,data);
        await screenshot(name+'-'+index+'-'+phase);
      }
      if(name==='desktop-en-light'){
        await refresh('idle');
        await read('originalRows[1].click()');
        await wait(()=>read("originalRows[1].ariaCurrent==='true' && !!originalRows[1].parentElement.querySelector('.tied-member-strip')?.offsetHeight"));
        assert.ok(await read("!!originalRows[1].querySelector('.session-status.idle')"));
        await screenshot(name+'-selected-idle');
      }
      if(name==='desktop-zh-dark'){
        // Simulate a short scroller with browser scroll anchoring disabled as in older WebKit.
        const anchor=await read(`(()=>{
          const list=block.closest('.space-carousel');
          list.style.cssText+=';max-height:40px;overflow-anchor:none';
          window.anchorRow=[...document.querySelectorAll('.tied-session-members .session-row')][2];
          list.scrollTop+=anchorRow.getBoundingClientRect().top-list.getBoundingClientRect().top+3;
          return anchorRow.getBoundingClientRect().top-list.getBoundingClientRect().top;
        })()`);
        assert.ok(Math.abs(anchor+3)<1,String(anchor));
        for(const state of ['running','idle']){
          await refresh(state);
          await sleep(180);
          const offset=await read("anchorRow.getBoundingClientRect().top-block.closest('.space-carousel').getBoundingClientRect().top");
          console.log('anchor',state,anchor,offset);
          assert.ok(Math.abs(offset-anchor)<1);
        }
      }
    }
  }
  await writeFile(artifacts+'/states.json',JSON.stringify(results,null,2));
  for(const {name,phase,data} of results){
    assert.deepEqual(data.map(r=>r.strip),[true,phase==='running'||phase==='waiting'],name+'/'+phase);
    assert.ok(data.every(r=>r.same && r.error<1),name+'/'+phase);
  }
}
