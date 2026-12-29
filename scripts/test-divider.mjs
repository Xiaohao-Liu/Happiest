import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';

export async function testDivider({cdp,read,wait,click,open,warmUrl,screenshot,artifacts}) {
  const traces=[];
  for (const trial of [false,true]) {
    const url=warmUrl+(trial?'&nativeSidebar':'');
    await cdp('Page.navigate',{url});
    await wait(()=>read('location.href==='+JSON.stringify(url)+'&&!!document.querySelector(".workspace .panel-resize-left")'));
    await sleep(550);
    await open();
    await wait(()=>read('Object.keys(spaceFixture.attachments).length===1'));
    const attachment=await read('Object.keys(spaceFixture.attachments)[0]');
    await read(`window.grip=[...document.querySelectorAll('.workspace .panel-resize-left')].find(g=>g.offsetWidth);
      grip.addEventListener('pointerdown',e=>window.pid=e.pointerId);
      window.measure=()=>{const r=grip.getBoundingClientRect();
        return {x:r.x+r.width/2,y:r.y+r.height/2,w:document.querySelector('.sidebar').offsetWidth,
          now:+grip.ariaValueNow,min:+grip.ariaValueMin,max:+grip.ariaValueMax,drag:!!grip.dataset.dragging}};
      void 0`);
    assert.equal(await read("spaceFixture.calls.some(c=>/^(mac_sidebar($|_)|mac_titlebar_|mac_session_menu$)/.test(c.cmd))"),false,'legacy preference must not mount AppKit controls');
    assert.equal(await read("!!document.querySelector('[data-native-list],[data-native-scroll],[data-appkit]')"),false);
    assert.deepEqual(await read("JSON.parse(localStorage.getItem('happiest.desktop.appearance'))"),
      {density:'comfortable',terminal:trial?'light':'inherit'},'persist only supported appearance settings');
    const initial=await read('measure()');
    console.log({trial,initial});
    const {x,y,w}=initial;
    assert.equal(initial.min,108);
    assert.equal(initial.max,430);
    const trace=[];
    const mouse=(type,x,buttons,clickCount=1)=>cdp('Input.dispatchMouseEvent',{type,x,y,button:'left',buttons,clickCount});
    async function check(label,expected,drag=false){
      await sleep(70);
      const actual=await read('measure()');
      trace.push({label,...actual});
      assert.deepEqual([actual.w,actual.now,actual.drag],[expected,expected,drag],label+' '+JSON.stringify(actual));
    }
    await mouse('mousePressed',x,1);
    for(const [raw,width] of [[355,355],[900,430],[112,148],[111,108],[117,108],[118,148],[3,108],[330,330]]){
      await mouse('mouseMoved',x+raw-w,1);
      await check(raw,width,true);
    }
    await read('grip.releasePointerCapture(pid)');
    await mouse('mouseMoved',500,1);
    await mouse('mouseReleased',500,0);
    await check('cancel',330);
    const key=async(key,windowsVirtualKeyCode,expected)=>{
      for(const type of ['keyDown','keyUp']) await cdp('Input.dispatchKeyEvent',{type,key,code:key,windowsVirtualKeyCode});
      await check(key,expected);
    };
    await key('ArrowLeft',37,314);
    await key('ArrowRight',39,330);
    await key('Home',36,w);
    await mouse('mousePressed',x,1);
    await mouse('mouseMoved',x+120-w,1);
    await mouse('mouseReleased',x+120-w,0);
    await check('minimum',148);
    await key('ArrowLeft',37,108);
    await key('ArrowRight',39,148);
    await key('ArrowLeft',37,108);
    if(trial)await screenshot('divider-rail');
    const rail=await read('measure()');
    for(const n of [1,2]){
      await mouse('mousePressed',rail.x,1,n);
      await mouse('mouseReleased',rail.x,0,n);
    }
    await check('double',w);
    if(trial)await screenshot('divider-reset');
    await click('button[aria-label="Open current session details"]');
    await wait(()=>read('!!document.querySelector(".panel-resize-right")?.offsetWidth'));
    await read(`window.grip=document.querySelector(".panel-resize-right");void 0`);
    const right=await read('measure()');
    const third=(1280-right.w)/3;
    assert.deepEqual([right.min,right.max],[Math.round(third),Math.round(2*third)]);
    await mouse('mousePressed',right.x,1);
    for(const [pos,expected] of [[10,right.max],[1260,right.min]]){
      await mouse('mouseMoved',pos,1);
      await sleep(120);
      const m=await read('measure()');
      assert.equal(m.now,expected);
      const track=await read("parseFloat(getComputedStyle(document.querySelector('.app')).gridTemplateColumns.split(' ')[2])");
      assert.ok(Math.abs(track-expected)<=1,JSON.stringify({track,m}));
      trace.push({label:'right'+pos,...m});
    }
    await mouse('mouseReleased',1260,0);
    assert.deepEqual(await read('Object.keys(spaceFixture.attachments)'),[attachment]);
    traces.push(trace);
  }
  assert.deepEqual(traces[0],traces[1]);
  await writeFile(artifacts+'/divider.json',JSON.stringify(traces,null,2));
  console.log('Divider PASS',traces[0].length,'steps per mode');
}
