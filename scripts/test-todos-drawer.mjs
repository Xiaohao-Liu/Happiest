import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';

// T-6: Todos lives in a sidebar drawer above session activity (direction B). Checks the collapsed bar, the expanded
// drawer (only the timeline scrolls, the session list does not move), the one-at-a-time rule with session activity,
// the narrow sidebar and hidden sidebar popovers, HD and the phone sheet, ⌘T, the plugin switch and that the old
// floating island is gone.
export async function todosDrawer({cdp,read,wait,click,warmUrl,screenshot,artifacts}){
  // A fixed 10:30 keeps "the current item" and the screenshots stable.
  await cdp('Page.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:`(()=>{const R=Date,f=new R();f.setHours(10,30,0,0);const o=f.getTime()-R.now();
    class D extends R{constructor(...a){super(...(a.length?a:[R.now()+o]))}static now(){return R.now()+o}};window.Date=D;})()`});
  const results=[];
  const desktopUA={platform:'MacIntel',userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36'};
  const androidUA={platform:'Linux armv8l',userAgent:'Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile Safari/537.36'};
  const shown="e=>e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden'";
  const rowHeights={};
  // T-10: the card's frame, where it sits in the sidebar and whether it is the topmost element over its own area.
  const card=`(d=>{const c=d.querySelector('.sidebar-todos-card'),sb=document.querySelector('.sidebar').getBoundingClientRect(),x=c.getBoundingClientRect(),y=d.getBoundingClientRect(),cs=getComputedStyle(c);
    const a=document.querySelector('.sidebar .running-sessions-toggle');const pts=[[x.left+12,x.top+8],[x.right-12,x.top+8],[(x.left+x.right)/2,(x.top+x.bottom)/2]];
    return {card:{left:Math.round(x.left-y.left),right:Math.round(y.right-x.right),edge:Math.round(sb.right-y.right),top:Math.round(x.top),bottom:Math.round(x.bottom),section:Math.round(y.top),
      radius:cs.borderTopLeftRadius,token:cs.getPropertyValue('--control-radius').trim(),border:cs.borderTopWidth+' '+cs.borderTopStyle,shadow:cs.boxShadow!=='none',hit:pts.every(([px,py])=>c.contains(document.elementFromPoint(px,py)))},
      activityTop:a&&a.getClientRects().length?Math.round(a.getBoundingClientRect().top):null}})`;
  const geometry=`(()=>{const v=${shown};const d=document.querySelector('.sidebar .sidebar-todos');if(!v(d))return null;
    const t=d.querySelector('.sidebar-todos-toggle'),b=d.querySelector('.sidebar-todos-body'),s=d.querySelector('.todos-panel-scroll');
    const list=document.querySelector('.sidebar .sidebar-body, .sidebar .space-session-list');const a=document.querySelector('.sidebar .running-sessions-toggle');
    const r=e=>e&&v(e)?e.getBoundingClientRect():null,box=r(b);
    const inside=e=>{const x=r(e);return !!(x&&box&&x.top>=box.top-0.5&&x.bottom<=box.bottom+0.5)};
    return {toggle:Math.round(r(t).height),expanded:t.getAttribute('aria-expanded'),body:box&&Math.round(box.height),
      bodyMax:getComputedStyle(b).maxHeight,scroll:s?{client:s.clientHeight,height:s.scrollHeight,overflow:getComputedStyle(s).overflowY}:null,
      bodyScrolls:b.scrollHeight-b.clientHeight,rows:[...d.querySelectorAll('.todos-item-toggle')].map(e=>Math.round(e.getBoundingClientRect().height)),lines:[...d.querySelectorAll('.todos-item-toggle strong, .todos-item-time')].filter(v).map(e=>Math.round(e.getBoundingClientRect().height/parseFloat(getComputedStyle(e).lineHeight||'16'))),startOnly:[...d.querySelectorAll('.todos-item-end')].map(e=>e.getBoundingClientRect().width<=1),views:inside(d.querySelector('.todos-views')),composer:inside(d.querySelector('.todos-composer')),
      listTop:list?Math.round(list.getBoundingClientRect().top):null,activity:a?a.getAttribute('aria-expanded'):null,
      progress:d.querySelector('.sidebar-todos-progress')?.textContent,title:d.querySelector('.sidebar-todos-title')?.textContent,
      dvh:innerHeight,fixed:getComputedStyle(b).position,...(${card})(d)}})()`;
  for(const [layout,width,height] of [['desktop',1280,800],['narrow',1040,720],['hd',1180,820],['phone',400,820]]){
    const mobile=layout==='hd'||layout==='phone';
    await cdp('Network.setUserAgentOverride',mobile?androidUA:desktopUA);
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
    for(const lang of ['zh','en'])for(const theme of ['dark','light']){
      const name=[layout,lang,theme].join('-');
      const url=warmUrl+'&overview&language='+lang+'&theme='+theme+(mobile?'&studio&pairedOverview&layout='+layout:'')+'&capture=todos-'+name;
      await cdp('Page.navigate',{url});
      await wait(()=>read('location.href==='+JSON.stringify(url)+'&&!!document.querySelector(".sidebar .sidebar-todos-toggle")&&!!document.querySelector(".sidebar-todos-progress")'));
      if(layout==='narrow'){
        const [x,y]=await read("(()=>{const r=document.querySelector('.panel-resize-left').getBoundingClientRect();return [r.x+4,r.y+90]})()");
        for(const [type,pos,buttons] of [['mousePressed',x,1],['mouseMoved',x-72,1],['mouseReleased',x-72,0]])
          await cdp('Input.dispatchMouseEvent',{type,x:pos,y,button:'left',buttons,clickCount:1});
      // Leave the handle so its hover highlight does not show in the shots.
      await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:640,y:360});
      await wait(()=>read("(()=>{const e=document.querySelector('.panel-resize-left');return getComputedStyle(e,'::after').opacity==='0'&&getComputedStyle(e).outlineStyle==='none'})()"));
        // The arrow keys still show the keyboard highlight; Left then Right restores the width.
        for(const key of ['ArrowLeft','ArrowRight']) for(const type of ['keyDown','keyUp']) await cdp('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode:key==='ArrowLeft'?37:39});
        assert.equal(await read("getComputedStyle(document.querySelector('.panel-resize-left'),'::after').opacity"),'1',name+': keyboard focus on the handle stays visible');
        await read("document.activeElement.blur()");
      }
      await sleep(300);
      assert.equal(await read("new Date().getHours()*60+new Date().getMinutes()"),630,name+': the page clock reads 10:30');
      assert.equal(await read("!!document.querySelector('.todos-island')"),false,name+': the floating island is gone');
      const collapsed=await read(geometry);
      await screenshot('todos-'+name+'-collapsed');
      await click('.sidebar .sidebar-todos-toggle');
      await sleep(250);
      const expanded=await read(geometry);
      await screenshot('todos-'+name+'-expanded');
      console.log(name,JSON.stringify({collapsed,expanded}));
      results.push({name,collapsed,expanded});
      const head=layout==='phone'?44:layout==='hd'?40:28;
      assert.ok(collapsed.toggle>=head&&collapsed.toggle<=head+1,name+': collapsed bar height '+collapsed.toggle);
      assert.equal(collapsed.expanded,'false');
      assert.equal(collapsed.progress,'1/4',name+': today\'s progress');
      assert.equal(expanded.expanded,'true');
      assert.ok(expanded.views&&expanded.composer,name+': day views and the instruction box stay inside the drawer');
      assert.ok(expanded.bodyScrolls<=0,name+': the drawer itself does not scroll');
      // T-7: every row is one line, as tall as in the wide sidebar; a narrow drawer keeps only the start time.
      assert.ok(expanded.rows.length===4&&expanded.rows.every(h=>h===expanded.rows[0]),name+': timeline rows are the same height '+expanded.rows);
      assert.ok(expanded.lines.every(n=>n<=1),name+': times and titles each take one line '+expanded.lines);
      rowHeights[layout]??=expanded.rows[0];
      if(layout==='narrow') assert.equal(expanded.rows[0],rowHeights.desktop,name+': narrow rows match the wide sidebar');
      assert.ok(expanded.startOnly.every(x=>x===(layout==='narrow')),name+': only the narrow drawer hides the end time '+expanded.startOnly);
      assert.ok(expanded.scroll&&expanded.scroll.overflow==='auto',name+': the timeline is the scroller');
      // T-10: a rounded, framed card 6px from the sidebar's edges; expanded it floats upwards over the session list.
      assert.ok(parseFloat(collapsed.card.radius)>=8&&collapsed.card.radius===collapsed.card.token,name+': rounded card on --control-radius '+collapsed.card.radius);
      assert.equal(collapsed.card.border,'1px solid',name+': framed card');
      assert.ok(collapsed.card.left===6&&collapsed.card.right===6,name+': 6px from the sidebar edges '+JSON.stringify(collapsed.card));
      assert.ok(collapsed.card.hit,name+': the collapsed card takes its own clicks');
      if(layout==='phone'){
        assert.equal(expanded.fixed,'fixed',name+': the phone opens a sheet');
        assert.ok(expanded.body<=Math.ceil(height*0.56)+1,name+': half-screen sheet '+expanded.body);
      }else{
        assert.ok(expanded.body<=Math.min(240,Math.floor(height*0.34))+0.5,name+': drawer height '+expanded.body);
        assert.equal(expanded.listTop,collapsed.listTop,name+': the session list does not move');
        // Opening Todos folds session activity, so the slot itself may move down; the card stays anchored to it.
        assert.equal(expanded.card.bottom-expanded.card.section,collapsed.card.bottom-collapsed.card.section,name+': the card grows upwards from its slot');
        assert.ok(expanded.card.top<expanded.card.section-100,name+': the expanded card floats over the session list '+JSON.stringify(expanded.card));
        assert.ok(expanded.card.left===6&&expanded.card.right===6&&expanded.card.radius===collapsed.card.radius,name+': same frame when expanded');
        assert.ok(expanded.card.shadow&&!collapsed.card.shadow,name+': only the floating card casts a shadow');
        assert.ok(expanded.card.hit,name+': the floating card is on top of the session list');
        assert.ok(expanded.activityTop>=expanded.card.bottom,name+': session activity stays below the card');
      }
      // One drawer at a time: opening session activity closes Todos and back.
      if(await read(`(${shown})(document.querySelector('.sidebar .running-sessions-toggle'))`)){
        if(layout==='phone') await click('.sidebar-todos-scrim');
        await click('.sidebar .running-sessions-toggle');
        await sleep(150);
        const after=await read(geometry);
        assert.equal(after.activity,'true',name+': activity opens');
        assert.equal(after.expanded,'false',name+': Todos closes when activity opens');
        await click('.sidebar .sidebar-todos-toggle');
        await sleep(150);
        const back=await read(geometry);
        assert.equal(back.activity,'false',name+': activity closes when Todos opens');
        assert.equal(back.expanded,'true');
      }else throw Error(name+': the fixture shows no session activity to test against');
      if(layout!=='phone'){
        // T-10: Esc folds the card back to its head; so does a real click outside it.
        const folded="document.querySelector('.sidebar .sidebar-todos-toggle').getAttribute('aria-expanded')==='false'&&document.querySelector('.sidebar .sidebar-todos-body').hidden";
        await read("document.querySelector('.sidebar .sidebar-todos-card .todos-views button').focus()");
        for(const type of ['keyDown','keyUp']) await cdp('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        await wait(()=>read(folded));
        assert.ok(await read("document.activeElement===document.querySelector('.sidebar .sidebar-todos-toggle')"),name+': Esc returns focus to the card head');
        await click('.sidebar .sidebar-todos-toggle');
        await wait(()=>read("document.querySelector('.sidebar .sidebar-todos-card').dataset.state==='open'"));
        for(const type of ['mousePressed','mouseReleased']) await cdp('Input.dispatchMouseEvent',{type,x:width-160,y:Math.round(height/2),button:'left',buttons:type==='mousePressed'?1:0,clickCount:1});
        await wait(()=>read(folded));
      }
    }
  }
  // T-10: with a web page docked on the right the floating card stays on top and takes clicks, and the native page
  // yields wherever the card would overlap it.
  await cdp('Network.setUserAgentOverride',desktopUA);
  await cdp('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});
  for(const [lang,theme] of [['zh','dark'],['en','light']]){
    const url=warmUrl+'&overview&language='+lang+'&theme='+theme+'&capture=webpreview-'+lang+'-'+theme;
    await cdp('Page.navigate',{url});
    await wait(()=>read('location.href==='+JSON.stringify(url)+'&&!!document.querySelector(".sidebar .sidebar-todos-toggle")'));
    await click('.session-row[data-session-key]');
    await read("spaceFixture.emit('web-preview-docked',{url:'http://127.0.0.1:5173/',source:{machineId:'local',machineName:'This Mac'}})");
    await wait(()=>read("!!document.querySelector('.web-preview-docked:not([hidden])')&&spaceFixture.calls.some(c=>c.cmd==='web_preview_layout'&&c.args.bounds)"));
    await click('.sidebar .sidebar-todos-toggle');
    await sleep(300);
    const g=await read(geometry);
    assert.ok(g.card.hit&&g.card.top<g.card.section-100,lang+'-'+theme+': the card floats on top with a web page open');
    const bounds=await read("spaceFixture.calls.filter(c=>c.cmd==='web_preview_layout').at(-1).args.bounds");
    const c=await read("JSON.parse(JSON.stringify(document.querySelector('.sidebar-todos-card').getBoundingClientRect()))");
    assert.ok(!bounds||bounds.x>=c.right||bounds.x+bounds.width<=c.left||bounds.y>=c.bottom||bounds.y+bounds.height<=c.top,lang+'-'+theme+': the native page never covers the card '+JSON.stringify({bounds,c}));
    await screenshot('todos-webpreview-'+lang+'-'+theme+'-expanded');
    // A real click on the card's "Tomorrow" tab works while the page is open.
    const [tx,ty]=await read("(()=>{const r=document.querySelectorAll('.sidebar-todos-card .todos-views button')[1].getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
    for(const type of ['mousePressed','mouseReleased']) await cdp('Input.dispatchMouseEvent',{type,x:tx,y:ty,button:'left',buttons:type==='mousePressed'?1:0,clickCount:1});
    await wait(()=>read("document.querySelectorAll('.sidebar-todos-card .todos-views button')[1].getAttribute('aria-pressed')==='true'||document.querySelectorAll('.sidebar-todos-card .todos-views button')[1].getAttribute('aria-selected')==='true'"));
    assert.equal(await read("document.querySelector('.sidebar .sidebar-todos-toggle').getAttribute('aria-expanded')"),'true',lang+'-'+theme+': clicking inside keeps the card open');
    // Where the card would reach over the page (forced here), the native page hides instead of covering it.
    const before=await read("spaceFixture.calls.length");
    await read("document.querySelector('.sidebar-todos-card').style.right='-900px'");
    await wait(()=>read("spaceFixture.calls.slice("+before+").some(c=>c.cmd==='web_preview_layout'&&c.args.bounds===null)"));
    const later=await read("spaceFixture.calls.length");
    await read("document.querySelector('.sidebar-todos-card').style.right=''");
    await wait(()=>read("spaceFixture.calls.slice("+later+").some(c=>c.cmd==='web_preview_layout'&&c.args.bounds)"));
  }
  // The narrow (108px) sidebar: a capsule in the footer opens the plan beside it.
  await cdp('Network.setUserAgentOverride',desktopUA);
  await cdp('Emulation.setDeviceMetricsOverride',{width:1040,height:720,deviceScaleFactor:1,mobile:false});
  for(const theme of ['dark','light']){
    const url=warmUrl+'&overview&language=zh&theme='+theme+'&capture=rail-'+theme;
    await cdp('Page.navigate',{url});
    await wait(()=>read('location.href==='+JSON.stringify(url)+'&&!!document.querySelector(".sidebar-todos-progress")'));
    const [x,y]=await read("(()=>{const r=document.querySelector('.panel-resize-left').getBoundingClientRect();return [r.x+4,r.y+90]})()");
    for(const [type,pos,buttons] of [['mousePressed',x,1],['mouseMoved',x-180,1],['mouseReleased',x-180,0]])
      await cdp('Input.dispatchMouseEvent',{type,x:pos,y,button:'left',buttons,clickCount:1});
    // Leave the handle so its hover highlight does not show in the shots.
    await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:640,y:360});
    await wait(()=>read("getComputedStyle(document.querySelector('.panel-resize-left'),'::after').opacity==='0'"));
    await wait(()=>read("!!document.querySelector('.sidebar.is-rail .rail-footer .todos-popover-button')?.getClientRects().length"));
    await click('.rail-footer .todos-popover-button');
    await wait(()=>read("!!document.querySelector('.todos-panel:popover-open .todos-composer')"));
    const rail=await read("(()=>{const p=document.querySelector('.todos-panel:popover-open').getBoundingClientRect(),s=document.querySelector('.sidebar').getBoundingClientRect();return {left:p.left,right:p.right,top:p.top,bottom:p.bottom,sidebar:s.right,w:innerWidth,h:innerHeight}})()");
    await screenshot('todos-rail-'+theme);
    console.log('rail',theme,JSON.stringify(rail));
    assert.ok(rail.left>=rail.sidebar&&rail.right<=rail.w&&rail.top>=0&&rail.bottom<=rail.h,'rail popover sits beside the rail inside the window');
    results.push({name:'rail-'+theme,rail});
  }
  // Hidden sidebar: an icon in the title bar; ⌘T Todos opens that popover.
  const url=warmUrl+'&overview&language=en&theme=dark&capture=hidden';
  await cdp('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:1,mobile:false});
  await cdp('Page.navigate',{url});
  await wait(()=>read('location.href==='+JSON.stringify(url)+'&&!!document.querySelector(".sidebar-todos-progress")'));
  const jump=async()=>{
    await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'t',code:'KeyT',modifiers:4,windowsVirtualKeyCode:84});
    await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'t',code:'KeyT',modifiers:4,windowsVirtualKeyCode:84});
    await wait(()=>read("document.activeElement?.matches('.session-search input')"));
    await cdp('Input.insertText',{text:'Todos'});
    await wait(()=>read("[...document.querySelectorAll('.session-search [role=option]')].some(e=>e.textContent.trim().startsWith('Todos'))"));
    await read("[...document.querySelectorAll('.session-search [role=option]')].find(e=>e.textContent.trim().startsWith('Todos')).click()");
  };
  await jump();
  await wait(()=>read("document.querySelector('.sidebar .sidebar-todos-toggle')?.getAttribute('aria-expanded')==='true'"));
  assert.ok(await read("document.activeElement?.closest('.sidebar-todos')!==null"),'⌘T focuses the opened drawer');
  await screenshot('todos-jump-drawer');
  await click('button[aria-label="Hide sidebar"]');
  await wait(()=>read("document.querySelector('.app').classList.contains('sidebar-hidden')&&!!document.querySelector('.collapsed-title-controls .todos-popover-button')"));
  await screenshot('todos-hidden-sidebar');
  await jump();
  await wait(()=>read("!!document.querySelector('.todos-panel:popover-open .todos-composer')"));
  const hidden=await read("(()=>{const p=document.querySelector('.todos-panel:popover-open').getBoundingClientRect(),b=document.querySelector('.collapsed-title-controls .todos-popover-button').getBoundingClientRect();return {top:p.top,left:p.left,buttonBottom:b.bottom,right:p.right,w:innerWidth}})()");
  await screenshot('todos-hidden-popover');
  assert.ok(hidden.top>=hidden.buttonBottom&&hidden.right<=hidden.w,'title bar popover opens below its icon '+JSON.stringify(hidden));
  results.push({name:'hidden',hidden});
  // Typing in the popover keeps the draft and Enter sends it to the Todos Agent.
  await read("document.querySelector('.todos-panel:popover-open .todos-composer input').focus()");
  await cdp('Input.insertText',{text:'把论文审阅挪到明天'});
  await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await wait(()=>read("spaceFixture.calls.some(c=>c.cmd==='todos_action'&&JSON.stringify(c.args).includes('把论文审阅挪到明天'))"));
  // With the plugin off no entry appears anywhere.
  for(const mobile of [false,true]){
    await cdp('Network.setUserAgentOverride',mobile?androidUA:desktopUA);
    await cdp('Emulation.setDeviceMetricsOverride',{width:mobile?1180:1280,height:820,deviceScaleFactor:1,mobile});
    const off=warmUrl+'&overview&todosOff&language=en'+(mobile?'&studio&layout=hd':'');
    await cdp('Page.navigate',{url:off});
    await wait(()=>read('location.href==='+JSON.stringify(off)+'&&!!document.querySelector(".session-row[data-session-key]")'));
    await sleep(400);
    assert.equal(await read("document.querySelectorAll('.sidebar-todos, .todos-popover-button, .todos-island').length"),0,'Todos off hides every entry');
  }
  await writeFile(artifacts+'/todos-drawer.json',JSON.stringify(results,null,2));
}
