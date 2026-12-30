import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';

// T-5: the overview's O1 layout. "Needs me" as small cards (at most six, "Show all" past that, hidden at zero), one
// "Active now" grid of busy Tied groups and single sessions, and idle work folded into a remembered shelf at the
// bottom; desktop, narrow window, HD and phone in both languages and themes. HAPPIEST_O1_CAPTURE=1 only takes the
// screenshots, for a before/after comparison against an older tree.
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
    if(!await read("!!document.querySelector('.ov-feed')")) await click('.overview-button');
    await wait(()=>read("!!document.querySelector('.ov-feed .ov-stats, .ov-feed section')"));
    await sleep(400);
  };
  const geometry=`(()=>{const r=e=>e.getBoundingClientRect();const feed=document.querySelector('.ov-feed');
    const needs=[...document.querySelectorAll('.ov-need')];const tops=[...new Set(needs.map(e=>Math.round(r(e).top)))];
    const lines=needs.map(e=>{const s=e.querySelector('.ov-need-title strong');return Math.round(r(s).height/parseFloat(getComputedStyle(s).lineHeight))});
    const active=[...document.querySelectorAll('.ov-active-grid > *')];const atops=[...new Set(active.map(e=>Math.round(r(e).top)))];
    const toggle=document.querySelector('.ov-idle-toggle');
    return {needs:needs.length,needRows:tops.length,needCols:document.querySelector('.ov-need-grid')?getComputedStyle(document.querySelector('.ov-need-grid')).gridTemplateColumns.split(' ').length:0,
      needMin:needs.length?Math.min(...needs.map(e=>Math.round(r(e).height))):0,lines,
      showAll:!!document.querySelector('.ov-needs h3 .text-button'),
      active:active.map(e=>e.querySelector('.ov-chip')?.dataset.kind+':'+(e.querySelector('.ov-title strong, .ov-card-head strong')?.textContent||'')),
      activeCols:atops.length?active.filter(e=>Math.round(r(e).top)===atops[0]).length:0,
      empty:!!document.querySelector('.ov-active-empty'),
      idle:toggle?{expanded:toggle.getAttribute('aria-expanded'),summary:toggle.querySelector('small').textContent,rows:document.querySelectorAll('.ov-idle-row').length,
        rowHeight:document.querySelector('.ov-idle-row')?Math.round(r(document.querySelector('.ov-idle-row')).height):null,top:Math.round(r(toggle).top)}:null,
      finishedTop:document.querySelector('.ov-finished')?Math.round(r(document.querySelector('.ov-finished')).top):null,
      overflow:feed.scrollWidth-feed.clientWidth,nested:[...document.querySelectorAll('.ov-idle *')].some(e=>{const s=getComputedStyle(e).overflowY;return (s==='auto'||s==='scroll')&&e.scrollHeight>e.clientHeight+1})}})()`;
  for(const [layout,width,height] of [['desktop',1280,800],['narrow',1040,720],['hd',1180,820],['phone',400,820]]){
    for(const lang of ['zh','en']) for(const theme of ['dark','light']){
      const name=[layout,lang,theme].join('-');
      await load(layout,width,height,lang,theme,'idleSome');
      await read("localStorage.removeItem('happiest.overview.idle.open')");
      await screenshot('o1-'+name);
      // The whole feed in one picture: grow the viewport by what the feed scrolls, then restore it.
      const extra=await read("(()=>{const f=[...document.querySelectorAll('.ov-layout,.ov-feed')].find(e=>e.scrollHeight>e.clientHeight+1);return f?Math.min(2600,f.scrollHeight-f.clientHeight):0})()");
      if(extra){await cdp('Emulation.setDeviceMetricsOverride',{width,height:height+extra,deviceScaleFactor:1,mobile:layout==='phone'});await sleep(250);
        await screenshot('o1-'+name+'-full');await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:layout==='phone'});await sleep(250);}
      // The whole feed, for reviewing the layout below the first screen.
      await read("document.querySelector('.ov-layout').scrollTop=0");
      const g=await read(geometry);
      results.push({name,g});
      console.log(name,JSON.stringify(g));
      if(captureOnly) continue;
      assert.ok(g.needs>=1&&g.needs<=6,name+': needs-me cards '+g.needs);
      assert.ok(g.lines.every(n=>n<=2),name+': titles take at most two lines '+g.lines);
      assert.ok(g.needMin>=100,name+': card height '+g.needMin);
      assert.ok(layout==='phone'?g.needCols===1:g.needCols>=2,name+': needs-me columns '+g.needCols);
      // Busy groups 地图搜索 (waiting) and 论文修订 (running) plus the running single session; 移动工作台 and 数据处理 are idle.
      assert.deepEqual(g.active.map(a=>a.split(':')[0]).sort(),['session','tied','tied'],name+': active items '+g.active);
      assert.ok(g.active.every(a=>!/移动工作台|数据处理/.test(a)),name+': idle groups stay out of Active now');
      assert.ok(layout==='phone'?g.activeCols===1:g.activeCols===2,name+': active columns '+g.activeCols);
      assert.equal(g.idle?.expanded,'false',name+': the idle shelf starts folded');
      assert.match(g.idle.summary,lang==='zh'?/2 个 Tied 组/:/2 Tied groups/,name+': idle summary');
      assert.equal(g.idle.rows,0,name+': folded shelf lists nothing');
      assert.ok(g.finishedTop===null||g.finishedTop<g.idle.top,name+': recent completions sit above the idle shelf');
      assert.ok(g.overflow<=1,name+': no horizontal overflow '+g.overflow);
      assert.ok(await read("[...document.querySelectorAll('.ov-need, .ov-active-grid > *')].every(e=>e.scrollWidth<=e.clientWidth+1)"),name+': card content stays inside its card');
      assert.ok(await read("[...document.querySelectorAll('.ov-active-grid time, .ov-card-head time')].every(e=>e.scrollWidth<=e.clientWidth+1)"),name+': card times are not cut off');
      // Opening the shelf lists the idle groups as single rows in the page's own scroll.
      await click('.ov-idle-toggle');
      const open=await read(geometry);
      assert.equal(open.idle.expanded,'true');
      assert.equal(open.idle.rows,2,name+': two idle groups');
      assert.equal(open.idle.rowHeight,layout==='desktop'||layout==='narrow'?32:44,name+': idle row height '+open.idle.rowHeight);
      assert.ok(!open.nested,name+': no nested scroller in the shelf');
      await read("document.querySelector('.ov-idle-toggle').scrollIntoView({block:'center'})");await sleep(150);
      await screenshot('o1-'+name+'-idle');
    }
  }
  if(!captureOnly){
    // The shelf remembers its state on this device.
    // keepSettings keeps this key across the fixture's reset, as a real reload would.
    await load('desktop',1280,800,'zh','dark','idleSome');
    assert.equal((await read(geometry)).idle.expanded,'false','folded by default');
    await click('.ov-idle-toggle');
    await load('desktop',1280,800,'zh','dark','idleSome&keepSettings');
    assert.equal((await read(geometry)).idle.expanded,'true','an opened shelf stays open after a reload');
    await click('.ov-idle-toggle');
    await load('desktop',1280,800,'zh','dark','idleSome&keepSettings');
    assert.equal((await read(geometry)).idle.expanded,'false','a folded shelf stays folded after a reload');
    // A reply widens its card to the full row; a group card expands in place; a session card opens its terminal.
    const grid=await read("Math.round(document.querySelector('.ov-need-grid').getBoundingClientRect().width)");
    await read("[...document.querySelectorAll('.ov-need .co-row > button:first-child')].find(b=>/回复|审批/.test(b.textContent)).click()");
    await sleep(150);
    assert.equal(await read("Math.round(document.querySelector('.ov-need:has(.co-row > button[aria-expanded=true])').getBoundingClientRect().width)"),grid,'an open reply spans the row');
    await screenshot('o1-reply');
    await click('.ov-active-grid .ov-project .ov-summary');
    await wait(()=>read("!!document.querySelector('.ov-active-grid .ov-project[data-expanded=true] footer')"));
    await screenshot('o1-group-expanded');
    await click('.ov-session-card');
    await wait(()=>read("!document.querySelector('.ov-feed')||!!document.querySelector('.terminal-pane')"));
    // More than six items: six cards and "Show all N", which opens the full Needs me view.
    await load('desktop',1280,800,'zh','dark','manyNeeds');
    const many=await read(geometry);
    assert.equal(many.needs,6,'at most six cards');
    assert.ok(many.showAll,'"Show all" appears past six');
    await screenshot('o1-many-needs');
    await click('.ov-needs h3 .text-button');
    await wait(()=>read("document.querySelector('.ov-index [data-view=attention]')?.getAttribute('aria-pressed')==='true'&&document.querySelectorAll('.ov-attention .ov-alert').length>6"));
    // Nothing active: no Needs me section, one quiet line, and the first four idle rows without opening the shelf.
    for(const [lang,theme] of [['zh','dark'],['en','light']]){
      await load('desktop',1280,800,lang,theme,'allIdle');
      const idle=await read(geometry);
      assert.equal(idle.needs,0,'no Needs me cards');
      assert.ok(!await read("!!document.querySelector('.ov-needs')"),'Needs me is hidden at zero');
      assert.ok(idle.empty&&!idle.active.length,'a quiet line instead of an empty grid');
      assert.equal(idle.idle.expanded,'false','the remembered shelf state is untouched');
      assert.equal(idle.idle.rows,4,'the first four idle rows show');
      assert.ok(await read("!!document.querySelector('.ov-idle-list > .text-button')"),'"Show all" reaches the rest');
      await screenshot('o1-all-idle-'+lang+'-'+theme);
    }
  }
  await writeFile(artifacts+'/overview-o1.json',JSON.stringify(results,null,2));
  console.log(captureOnly?'Captured the overview layouts.':'PASS: O1 needs-me cards, active grid, idle shelf, six-card cap, empty state and remembered shelf on desktop, narrow, HD and phone.');
}
