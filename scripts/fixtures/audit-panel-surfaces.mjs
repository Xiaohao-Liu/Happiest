// node scripts/audit-ui-interactions.mjs --surfaces
// Seed persisted preferences before the real App loads. No test stylesheet or theme overrides.
export function seedSurfaces() {
  if (!query.has('surface')) return;
  const saved = JSON.parse(localStorage.getItem('happiest.spaces'));
  for (const space of saved.items) space.color = query.get('surface');
  localStorage.setItem('happiest.spaces', JSON.stringify(saved));
  localStorage.setItem('happiest.desktop.appearance', JSON.stringify({terminal:query.get('terminal') || 'inherit'}));
  const invoke = window.__TAURI_INTERNALS__.invoke;
  window.__TAURI_INTERNALS__.invoke = (cmd,args) => cmd === 'plugin:window|is_fullscreen'
    ? Promise.resolve(query.has('fullscreen')) : invoke(cmd,args);
}

// Resolve both color(srgb ...) from color-mix and legacy rgb(...) to the painted sRGB bytes.
function sample() {
  const context = document.createElement('canvas').getContext('2d', {willReadFrequently:true});
  const rgb = css => {
    context.clearRect(0,0,1,1);
    context.fillStyle = css;
    context.fillRect(0,0,1,1);
    const bytes = context.getImageData(0,0,1,1).data;
    return bytes[3] ? '#' + Array.from(bytes.slice(0,3), v=>v.toString(16).padStart(2,'0')).join('') : null;
  };
  const visible = sel => [...document.querySelectorAll(sel)].find(e => e.getClientRects().length);
  const color = (sel, token) => {
    for (let el=visible(sel); el; el=el.parentElement) {
      const style = getComputedStyle(el);
      if (token) return rgb(style.getPropertyValue(token));
      const result = rgb(style.backgroundColor);
      if (result) return result;
    }
  };
  const root = document.documentElement.dataset;
  const screen = visible('.xterm-screen');
  const rect = screen.getBoundingClientRect();
  return {
    theme:root.theme, terminal:root.terminal, space:visible('.app').dataset.spaceColor,
    point:{x:Math.floor(rect.x+rect.width/2),y:Math.floor(rect.y+rect.height/2)},
    renderedCanvas:!!screen.querySelector('canvas'),
    canvas:color('.app','--canvas'), dialog:color('.app','--dialog'), accent:color('.app','--accent'), frame:color('.app'), sidebar:color('.sidebar'),
    workspace:color('.workspace'), header:color('.terminal-header'), pane:color('.terminal-pane-title'),
    area:color('.terminal-area.has-session'), screen:color('.xterm-screen'), keys:color('.terminal-keys'),
    details:color('.detail-docked'), web:color('.web-preview-controls'), room:color('.room-panel','--room-bg'),
    tree:color('.overleaf-files'), tabs:color('.overleaf-tabs'), editor:color('.overleaf-editor .cm-editor'),
    gutter:color('.overleaf-editor .cm-gutters'), paper:color('.overleaf-pdf-paper'),
  };
}

export async function auditSurfaces({page,click,read,record,visible,waitFor,cdp}) {
  const colors = ['red','teal','default','indigo','blue','cyan','green','lime','amber','orange','rose','slate'];
  const open = async (theme, color, terminal='inherit', flags='', layout='') => {
    const [width,height] = layout === 'phone' ? [412,890] : [1380,860];
    await page('settings',`theme=${theme}&surface=${color}&terminal=${terminal}&${flags}${layout?'&warm&studio&layout='+layout:''}`,width,height,!!layout);
    await click('.session-row[data-session-key]');
    await visible('.terminal-area.has-session .xterm-screen');
  };
  const inspect = async () => {
    await waitFor(()=>read("!document.querySelector('.app').getAnimations().some(a=>a.transitionProperty==='--space-sidebar')"),'Space appearance');
    const state=await read('('+sample+')()');
    // The Android WebGL layer can cover the viewport's CSS background. Verify the final pixel too.
    const {data}=await cdp('Page.captureScreenshot',{format:'png',clip:{...state.point,width:1,height:1,scale:1}});
    const {result}=await cdp('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`(async () => {
      const image=new Image();
      image.src="data:image/png;base64,${data}";
      await image.decode();
      const ctx=document.createElement("canvas").getContext("2d");
      ctx.drawImage(image,0,0);
      return '#'+Array.from(ctx.getImageData(0,0,1,1).data.slice(0,3),v=>v.toString(16).padStart(2,'0')).join('');
    })()`});
    return {...state,pixel:result.value};
  };
  const key = async (code,key,modifiers=0) => {
    for (const type of ['keyDown','keyUp']) await cdp('Input.dispatchKeyEvent',{type,code,key,modifiers});
  };
  for (const theme of ['dark','light']) {
    const opposite = theme==='dark'?'light':'dark';
    const frames = new Set(), accents = new Set();
    const check = async (name, extra=[], terminal=theme) => {
      const state=await inspect();
      const canvas=theme==='dark'?'#1a1a1a':'#fafafa';
      const palette=terminal==='light'?'#fafaf9':'#19191b';
      const paper=theme===terminal ? canvas : palette;
      const expected={theme,terminal,canvas,area:paper,screen:paper,workspace:name==='focus'?paper:canvas};
      if (!state.renderedCanvas) expected.pixel=paper;
      if (name!=='focus') expected.header=state.canvas;
      for (const field of extra) expected[field]=state.canvas;
      if (name==='web') expected.web=state.dialog;
      if (name==='overleaf') expected.paper='#ffffff';
      const diffs=Object.keys(expected).filter(k=>state[k]!==expected[k]);
      if (state.renderedCanvas && ![paper,palette].includes(state.pixel)) diffs.push('rendered terminal');
      if (state.sidebar && state.sidebar!==state.frame) diffs.push('sidebar');
      if (state.frame===state.canvas) diffs.push('frame');
      await record('surface-'+theme+'-'+name,!diffs.length,{...state,diffs});
      return state;
    };
    for (const color of colors) for (const mode of ['inherit',opposite]) {
      await open(theme,color,mode);
      await click('button[aria-label="Two stacked sessions"]');
      await click('button[aria-label="Open current session details"]');
      await visible('.detail-docked .remote-details');
      const state=await check(mode==='inherit'?color:color+'-opposite',['pane','details'],mode==='inherit'?theme:mode);
      if(state.space!==color || !state.sidebar) throw Error('Space seed not active: '+JSON.stringify(state));
      frames.add(state.sidebar);
      accents.add(state.accent);
    }
    await record('palette-'+theme,frames.size===colors.length && accents.size===colors.length,
      {frames:[...frames],accents:[...accents]});
    await open(theme,'red',opposite);
    await check('independent',[],opposite);
    await click('button[aria-label="Hide sidebar"]');
    await visible('.app.sidebar-hidden');
    await check('hidden',[],opposite);
    await key('KeyK','k',4);
    await visible('.desktop-palette input');
    await cdp('Input.insertText',{text:'Focus mode'});
    await key('Enter','Enter');
    await visible('.app.focus-mode');
    await check('focus',[],opposite);
    await open(theme,'teal',theme,'fullscreen');
    await visible('.app.is-fullscreen');
    await check('fullscreen');
    await read("spaceFixture.emit('web-preview-docked',{url:'http://127.0.0.1:5173/',source:{machineId:'local',machineName:'This Mac'}})");
    await visible('.web-preview-docked .web-preview-controls');
    await check('web',['details','web']);
    await open(theme,'red','inherit','warm&overview&room&cov=two-rooms');
    await click('.tied-session-block .room-button');
    await visible('.room-panel .room-node');
    await check('room',['details','room']);
    await open(theme,'teal');
    await click('.space-picker');
    await read("[...document.querySelectorAll('.space-switcher button')].find(e=>e.getClientRects().length&&e.textContent.trim()==='Paper').click()");
    await click('.session-row[data-session-key]');
    await visible('.overleaf-editor .cm-editor');
    await visible('.overleaf-pdf-paper canvas');
    await check('overleaf',['tree','tabs','editor','gutter','details']);
    for (const layout of ['phone','hd']) {
      await open(theme,'red','inherit','',layout);
      await visible('.mobile-workbench.layout-'+layout+' .terminal-keys');
      await check(layout,['keys']);
    }
  }
}
