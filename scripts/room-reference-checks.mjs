// Loaded by test-tied-room-ui.mjs --references. All projects, figures and metrics are synthetic.
import assert from 'node:assert/strict';

function seedReferences() {
  const original = window.seed;
  const figures = {};
  const figure = (line) => {
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 464;
    const ctx = canvas.getContext('2d');
    const series = [[12, 26, 28, 35, 48, 50, 63, 67], [18, 31, 46, 51, 58, 71, 74, 84]];
    const colors = ['#849aa8', '#4d5598'];
    ctx.fillStyle = '#f9fafc';
    ctx.fillRect(0, 0, 800, 464);
    ctx.fillStyle = '#1c2b38';
    ctx.font = '600 27px sans-serif';
    ctx.fillText('Validation accuracy', 40, 54);
    ctx.font = '19px sans-serif';
    for (let i = 0; i <= 4; i++) {
      ctx.fillStyle = '#556574';
      ctx.fillText((i * 25) + '%', 34, 380 - i * 71);
      ctx.fillStyle = '#d2d8e1';
      ctx.fillRect(102, 374 - i * 71, 650, 1);
    }
    for (const [index, values] of series.entries()) {
      ctx.fillStyle = ctx.strokeStyle = colors[index];
      ctx.fillRect(484 + index * 146, 37, 18, 16);
      ctx.fillText(index ? 'Model B' : 'Model A', 514 + index * 146, 51);
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (const [n, value] of values.entries()) {
        const x = 143 + n * 81, y = 374 - value * 2.84;
        if (line) {
          ctx.lineTo(x, y);
          ctx.moveTo(x + 6, y);
          ctx.arc(x, y, 6, 0, Math.PI * 2);
          ctx.moveTo(x, y);
        } else ctx.fillRect(x - 25 + index * 26, y, 23, 374 - y);
        if (!index) ctx.fillText('E' + (n + 1), x - 12, 413);
      }
      if (line) ctx.stroke();
    }
    return Uint8Array.from(atob(canvas.toDataURL().split(',')[1]), c => c.charCodeAt(0)).buffer;
  };
  figures['/paper/accuracy-trend.png'] = figure(true);
  figures['/paper/accuracy-bars.png'] = figure(false);
  window.fileCalls = [];
  window.__TAURI_INTERNALS__.invoke = async (op, args) => {
    if (op === 'room_artifact_preview') {
      window.fileCalls.push(args);
      const path = args.request.path;
      if (window.offline) throw {message:'Machine offline'};
      if (window.hold) return new Promise(resolve => { window.release = () => resolve(new TextEncoder().encode('late response').buffer); });
      if (figures[path]) return figures[path];
      return new TextEncoder().encode('# Results\n\n**Final**\n\n![blocked](https://example.invalid/no.png) ![private](../private.png)').buffer;
    }
    if (['remote_preview','open_web_link','room_artifact_action'].includes(op)) window.fileCalls.push(op);
    return null;
  };
  const cn = new URLSearchParams(location.search).get('language') === 'zh';
  const t = (zh, en) => cn ? zh : en;
  const data = original();
  const [choice, questions, verdicts] = data.asks;
  Object.assign(choice, {
    title: t('论文里的主结果图用哪一版？','Which figure goes in the main paper?'),
    why: t('折线图更容易看出两个模型的收敛速度。','The lines make it easier to compare convergence.'),
    options: [t('折线图，突出变化趋势','Lines, to highlight trends'), t('分组柱状图，比较各轮结果','Bars, to compare each epoch')],
    references: [
      {label:t('验证集结果 · 示例数据','Validation results · sample data'),text:'| Model | E1 | E4 | E8 |\n|---|---:|---:|---:|\n| A | 12% | 35% | 67% |\n| B | 18% | 51% | **84%** |\n\n'},
      {item:0,path:'/paper/accuracy-trend.png'}, {item:1,path:'/paper/accuracy-bars.png'},
    ],
    canRequestReferences:true,
  });
  const confirm = { ...choice, id:'A-4', kind:'confirm', title:t('确认提交最新稿？','Submit the revised paper?'),
    options:[], recommend:null, why:'', file:{path:'/paper/results.md',sha256:'a'.repeat(64)},
    references:[
      {label:t('原论文','Original paper'),path:'https://example.org/research'},
      {label:'Alternative',path:'/paper/'+'extended-results-'.repeat(19)+'.md'},
      {label:'Unsafe',path:'javascript:alert(1)'},
      {label:'Sample',text:'![remote](https://example.invalid/tracker) ![local](../other.jpg) <script>window.unwanted=true</script>'},
    ],referenceVersion:1,recentReferences:1 };
  const compare = { ...choice, id:'A-5', kind:'compare', title:'Which PDF?', options:[], recommend:null, why:'',
    compare:{left:'/paper/submission.pdf',right:'/paper/camera-ready.pdf'},
    references:[{label:'Summary',text:'A shorter abstract'},{path:'/paper/report.txt',label:'Full report'}] };
  data.asks = [choice, questions, verdicts, confirm, compare];
  data.needs = [];
  data.goal = t('完成论文初稿与图表校对', 'Revise the paper and figures');
  window.sample = data;
  window.seed = () => structuredClone(window.sample);
  window.interceptRoom = (_g, op, payload) => {
    if (op === 'room_view' && payload.ask && window.detail) return {card:window.detail};
    if (op === 'room_answer' && window.delayAnswer) return new Promise(resolve=>{window.releaseAnswer=resolve;});
  };
  window.mount('g1');
}

export async function checkReferences({ cdp, read, wait, click, clickText, root, shoot }) {
  const escape = async () => {
    for (const type of ['keyDown','keyUp']) await cdp('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  };
  const choose = '.room-decisions [data-kind=choose]';
  const confirm = '.room-decisions [data-kind=confirm]';
  const entered = async (selector,text) => {
    await read('document.querySelector('+JSON.stringify(selector)+').focus()');
    await cdp('Input.insertText',{text});
  };
  const scroll = selector => read("document.querySelector("+JSON.stringify(selector)+").scrollIntoView({block:'start',behavior:'instant'})");
  const clickNth = (selector,i) => read('document.querySelectorAll('+JSON.stringify(selector)+')['+i+'].click()');
  for (const [layout,width,height,language,theme] of [
    ['phone',390,844,'zh','light'], ['desktop',1280,940,'zh','dark'], ['tablet',1024,768,'en','dark'], ['narrow',340,740,'en','light'],
  ]) {
    const mobile = !['desktop'].includes(layout);
    await cdp('Network.setUserAgentOverride',{platform:mobile?'Linux armv8l':'MacIntel',userAgent:mobile?'Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile Safari/537.36':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36'});
    await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
    await cdp('Emulation.setTouchEmulationEnabled',{enabled:mobile});
    await cdp('Page.navigate',{url:'file://'+root+'/index.html?'+new URLSearchParams({language,theme})});
    await wait('typeof mount === "function"','room reference fixture');
    await read('('+seedReferences.toString()+')()');
    await wait("!!document.querySelector('.room-pair-open')",'preview actions');
    const fits = async () => {
      const overflow = await read("Array.from(document.querySelectorAll('.room-panel-scroll,.room-card,.room-ref-pair,.room-ref-nav,.room-artifact-preview,.room-ref-excerpt,.room-refs,.room-choice,dialog[open]')).filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.className,e.scrollWidth,e.clientWidth])");
      assert.deepEqual(overflow,[],layout+' fits');
    };
    assert.deepEqual(await read('fileCalls'),[], 'no speculative file reads');
    assert.equal(await read("!!document.querySelector('[data-kind=compare] .room-diff-toggle')"),false,'PDF versions have no text diff');
    assert.equal(await read("document.querySelector('[data-kind=compare] .room-refs:not([data-item]) button').textContent"),'Summary','preserve the order of mixed references');
    await click('.room-ref-excerpt button');
    await wait("!!document.querySelector('.room-ref-excerpt table')",'table rendered');
    await fits();
    await scroll(choose);
    await read("Promise.all(document.querySelector('.room-ref-excerpt').getAnimations({subtree:true}).map(a=>a.finished))");
    await shoot('references-'+layout,width,height);
    await entered(choose+' .room-note-input','Keep E8');
    await click('.room-pair-open');
    await wait("document.querySelectorAll('.room-ref-pair img').length===2 && Array.from(document.querySelectorAll('.room-ref-pair img')).every(e=>e.naturalWidth===800)",'both images decoded');
    assert.equal(await read('fileCalls.length'),2);
    await fits();
    await shoot('pair-'+layout,width,height);
    await click('.room-ref-pair figure button');
    await wait("!!document.querySelector('.room-artifact-preview img')?.naturalWidth",'single image view');
    await click('.room-ref-nav button:last-child');
    await wait("document.querySelector('.room-artifact-preview img')?.alt==='accuracy-bars.png'",'next image');
    assert.equal(await read("document.querySelector('.room-ref-nav button:last-child').disabled"),true);
    await fits();
    await shoot('image-'+layout,width,height);
    await escape();
    await wait("!document.querySelector('.room-artifact-preview')",'close preview first');
    if (mobile) assert.ok(await read("!!document.querySelector('dialog[open] .room-sheet')"),'first Escape should keep the Room open');
    assert.equal(await read("document.querySelector('.room-note-input').value"),'Keep E8');
    assert.equal(await read("document.querySelector('.room-option input').checked"),true);
    assert.equal(await read('calls.filter(c=>c.operation==="room_answer"||c.close).length'),0);
    await click(confirm+' .room-ref-more');
    await click(confirm+' .room-ref-excerpt button');
    assert.equal(await read("!!document.querySelector('.room-ref-excerpt img') || !!window.unwanted"),false);
    await fits();
    await read('window.offline=true');
    await click(confirm+' .room-ref-open');
    await wait("document.querySelector('.room-read-error')?.textContent.includes('Machine offline')",'offline notice');
    await read('window.offline=false');
    await click('.room-read-error button');
    await wait("document.querySelector('.room-artifact-preview .preview-markdown')?.innerText.includes('Final')",'reconnected');
    assert.equal(await read("!!document.querySelector('.room-artifact-preview .preview-markdown img')"),false);
    assert.equal(await read("document.querySelector('.room-ref-nav code').textContent.includes('aaaaaaaaaaaa')"),true);
    await click('.room-ref-nav button:last-child');
    await wait("document.querySelector('.room-artifact-preview code')?.textContent==='https://example.org/research'",'review URL before navigating');
    await fits();
    await escape();
    await wait("!document.querySelector('.room-artifact-preview')",'link closed');
    if (mobile) assert.ok(await read("!!document.querySelector('dialog[open] .room-sheet')"),'second Escape should keep the Room open');
    await clickNth(confirm+' .room-ref-open',3);
    await wait("document.querySelector('.room-artifact-preview code')?.textContent==='javascript:alert(1)'",'invalid reference inert');
    assert.equal(await read("!!document.querySelector('.room-artifact-preview button:not(.room-ref-nav button)')"),false);
    await escape();
    await wait("!document.querySelector('.room-artifact-preview')",'invalid link closed');
    assert.equal(await read("fileCalls.every(c=>c.request?.group==='g1'&&c.request.roomId==='r1'&&c.request.task.id==='T-2')"),true);
    if (mobile) assert.ok(await read("!!document.querySelector('dialog[open] .room-sheet')"),'third Escape should keep the Room open');
    await entered('.room-field textarea','ICLR');
    await click('.room-progress button');
    await wait("document.activeElement===document.querySelectorAll('.room-field textarea')[1]",'focus unanswered question');
    await click('[data-verdict=accept]');
    await clickNth('.room-progress button',1);
    await wait("document.activeElement===document.querySelectorAll('[data-verdict=accept]')[1]",'focus first unresolved verdict');
    await click(choose+' .room-custom-reply');
    assert.equal(await read("!!document.querySelector('.room-option input:checked')"),false);
    assert.equal(await read("document.activeElement===document.querySelector('.room-note-input')"),true);
    await clickNth(choose+' .room-option input',1);
    await click(choose+' .room-primary');
    await wait("calls.some(c=>c.operation==='room_answer')",'decision posted');
    assert.deepEqual(await read("calls.find(c=>c.operation==='room_answer').payload"),{roomId:'r1',ask:'A-1',choice:1,text:'',action:'answer',note:'Keep E8'});
    await clickText('.room-tabs button',language==='zh'?'设置':'Settings');
    await click('.room-disclosure summary');
    await wait("document.querySelectorAll('.room-disclosure .room-option input')[1]?.checked",'history retains actual choice, not recommendation');
    assert.equal(await read("document.querySelector('.room-disclosure .room-option input').checked"),false);
    await scroll('.room-disclosure');
    await shoot('recorded-'+layout,width,height);
    await read('window.hold=true');
    await click(confirm+' .room-ref-open');
    await wait("!!window.release",'pending read');
    await read("window.sample.id='r2';window.sample.asks[3].file.path='/new/round.md';mount('g1',false)");
    await wait("!document.querySelector('.room-artifact-preview')&&!!document.querySelector('.room-ref-open[title=\"/new/round.md\"]')",'new round');
    await read('window.release();window.hold=false');
    assert.equal(await read("document.body.innerText.includes('late response')"),false);
    await read("window.delayAnswer=true;const send=document.querySelector('[data-kind=choose] .room-primary');send.click();send.click()");
    assert.equal(await read("calls.filter(c=>c.operation==='room_answer' && c.payload.roomId==='r2').length"),1);
    console.log('PASS',layout,'decision previews, pair, safe links, retry, focus, draft, receipt and stale round');
  }
}
