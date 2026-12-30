import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';

// T-16: inside an active Tied group card, the selected/hovered member highlight and the
// Room capsule keep at least 4px from the card's inner edge (the card border is a 1px inset shadow).
export async function tiedInset({cdp,read,wait,click,warmUrl,screenshot,artifacts}){
  const results=[], min=4, failures=[];
  const expect=(ok,message)=>{if(!ok)failures.push(message);};
  // A close-up of the card (or the group on the phone list) beside the full screenshot.
  const cardShot=async file=>{
    const r=await read(`(()=>{const e=document.querySelector('.tied-session-block[data-active-tie]')||document.querySelector('.tied-session-block');
      if(!e)return null;const r=e.getBoundingClientRect();return {x:Math.max(0,r.x-12),y:Math.max(0,r.y-12),width:r.width+24,height:r.height+24,scale:1}})()`);
    if(!r)return;
    const shot=await cdp('Page.captureScreenshot',{format:'png',clip:r});
    await writeFile(artifacts+'/'+file+'.png',Buffer.from(shot.data,'base64'));
  };
  for(const [layout,width,height] of [['desktop',1280,800],['narrow',1040,720],['hd',1180,820],['phone',400,820]]){
    const mobile=['hd','phone'].includes(layout);
    await cdp('Network.setUserAgentOverride',mobile
      ?{platform:'Linux armv8l',userAgent:'Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile Safari/537.36'}
      :{platform:'MacIntel',userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36'});
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:2,mobile});
    for(const lang of ['zh','en'])for(const theme of ['dark','light']){
      const name=[layout,lang,theme].join('-');
      const url=warmUrl+'&overview&room&tiedFive&language='+lang+'&theme='+theme+(mobile?'&studio&pairedOverview&layout='+layout:'')+'&capture='+name;
      await cdp('Page.navigate',{url});
      await wait(()=>read('location.href==='+JSON.stringify(url)+'&&document.querySelectorAll(".tied-session-block .tied-session-members .session-row").length>=5'));
      await read(`[...document.querySelectorAll('.tied-session-block .tied-session-members .session-row')].filter(e=>e.getClientRects().length)[4].click()`);
      await sleep(150);
      if(layout==='phone'){
        await wait(()=>read('!!document.querySelector(".terminal-title .back")?.offsetWidth'));
        await click('.terminal-title .back');
      }
      if(layout==='narrow'){
        const [x,y]=await read("(()=>{const r=document.querySelector('.panel-resize-left').getBoundingClientRect();return [r.x+4,r.y+90]})()");
        for(const [type,pos,buttons] of [['mousePressed',x,1],['mouseMoved',x-72,1],['mouseReleased',x-72,0]])
          await cdp('Input.dispatchMouseEvent',{type,x:pos,y,button:'left',buttons,clickCount:1});
      }
      await sleep(300);
      const measure=()=>read(`(()=>{
        const block=document.querySelector('.tied-session-block[data-active-tie]:not([data-folded])');
        if(!block||!block.getClientRects().length)return null;
        const b=block.getBoundingClientRect(), inner={left:b.left+1,top:b.top+1,right:b.right-1,bottom:b.bottom-1};
        const px=v=>parseFloat(v)||0;
        const gap=r=>({top:+(r.top-inner.top).toFixed(2),right:+(inner.right-r.right).toFixed(2),bottom:+(inner.bottom-r.bottom).toFixed(2),left:+(r.left-inner.left).toFixed(2)});
        const items=[...block.querySelectorAll('.tied-session-members .session-item')];
        const highlight=item=>{
          const r=item.getBoundingClientRect(), s=getComputedStyle(item), p=getComputedStyle(item,'::before');
          const rows=p.gridRowEnd==='3';
          const first=item.querySelector(':scope > .session-row').getBoundingClientRect();
          return {left:r.left+px(s.paddingLeft)+px(p.marginLeft),right:r.right-px(s.paddingRight)-px(p.marginRight),
            top:r.top+px(s.paddingTop)+px(p.marginTop),bottom:(rows?r.bottom-px(s.paddingBottom):first.bottom)-px(p.marginBottom)};
        };
        const selected=items.findIndex(i=>i.querySelector(':scope > .session-row[aria-current="true"]'));
        const last=items.at(-1), strip=last.querySelector('.tied-member-strip');
        const pill=block.querySelector('.tied-group-footer button.room-pill');
        const badge=pill?.querySelector('.room-button-count');
        const head=block.querySelector('.tied-group-footer');
        const rowGeometry=items.map(i=>Math.round(i.querySelector(':scope > .session-row').getBoundingClientRect().height));
        return {selected,count:items.length,strip:!!strip?.offsetHeight,
          last:gap(highlight(last)),highlights:items.map(i=>gap(highlight(i))),
          pill:pill?.getClientRects().length?gap(pill.getBoundingClientRect()):null,
          head:head?gap(head.getBoundingClientRect()):null,
          badge:badge?.getClientRects().length?gap(badge.getBoundingClientRect()):null,
          headClip:head?head.scrollWidth-head.clientWidth:0,
          rows:rowGeometry,font:getComputedStyle(items[0].querySelector('.session-title')).fontSize,
          card:{w:Math.round(b.width),h:Math.round(b.height)}};
      })()`);
      const m=await measure();
      await screenshot('tied-inset-'+name);
      await cardShot('tied-inset-card-'+name);
      console.log(name,JSON.stringify(m));
      results.push({name,...m});
      if(layout==='phone'){
        // The phone list shows the group without the active card frame; nothing to inset.
        if(!m)continue;
      }
      if(!m){failures.push(name+': active group card');continue;}
      expect(m.count===5,name+': five members');
      expect(m.selected===4,name+': last member selected');
      if(layout!=='phone')expect(m.strip,name+': selected last member shows its status line');
      for(const [i,g] of m.highlights.entries())
        for(const side of ['top','right','bottom'])expect(g[side]>=min-0.01,`${name}: member ${i} highlight ${side} gap ${g[side]}px < ${min}px`);
      if(!m.pill){failures.push(name+': Room capsule visible');continue;}
      for(const side of ['top','right'])expect(m.pill[side]>=min-0.01,`${name}: Room capsule ${side} gap ${m.pill[side]}px < ${min}px`);
      for(const side of ['top','right','bottom','left'])expect(m.pill[side]>=0,`${name}: Room capsule outside the card (${side})`);
      expect(m.headClip<=0,name+': group head clipped');
      if(m.badge)for(const side of ['top','right'])expect(m.badge[side]>=min-0.01,`${name}: Room count ${side} gap ${m.badge[side]}px < ${min}px`);
    }
  }
  // Hover: the highlight of a hovered member keeps the same inset (desktop, last member not selected).
  await cdp('Network.setUserAgentOverride',{platform:'MacIntel',userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36'});
  await cdp('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:2,mobile:false});
  const url=warmUrl+'&overview&room&tiedFive&language=zh&theme=dark&capture=hover';
  await cdp('Page.navigate',{url});
  await wait(()=>read('location.href==='+JSON.stringify(url)+'&&document.querySelectorAll(".tied-session-block .tied-session-members .session-row").length>=5'));
  await read(`document.querySelectorAll('.tied-session-block .tied-session-members .session-row')[0].click()`);
  await sleep(200);
  const [hx,hy]=await read(`(()=>{const r=document.querySelectorAll('.tied-session-block[data-active-tie] .tied-session-members .session-row')[4].getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
  await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:hx,y:hy});
  await sleep(150);
  const hover=await read(`(()=>{
    const block=document.querySelector('.tied-session-block[data-active-tie]'),b=block.getBoundingClientRect();
    const item=[...block.querySelectorAll('.tied-session-members .session-item')].at(-1),r=item.getBoundingClientRect();
    const s=getComputedStyle(item),p=getComputedStyle(item,'::before'),px=v=>parseFloat(v)||0;
    return {bg:p.backgroundColor,right:+((b.right-1)-(r.right-px(s.paddingRight)-px(p.marginRight))).toFixed(2),
      bottom:+((b.bottom-1)-(r.bottom-px(s.paddingBottom)-px(p.marginBottom))).toFixed(2)};
  })()`);
  await screenshot('tied-inset-hover');
  await cardShot('tied-inset-card-hover');
  console.log('hover',JSON.stringify(hover));
  expect(hover.bg!=='rgba(0, 0, 0, 0)','hovered member shows a highlight');
  expect(hover.right>=min-0.01&&hover.bottom>=min-0.01,'hover highlight inset '+JSON.stringify(hover));
  results.push({name:'hover',...hover});
  await writeFile(artifacts+'/tied-inset.json',JSON.stringify(results,null,2));
  assert.deepEqual(failures,[]);
}
