import { build } from 'esbuild';
import { mkdtemp, readFile, writeFile, readdir, mkdir, rm } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

// Use the production editor, search panel, commands and theme styles in a headless browser.
const root = await mkdtemp(join(tmpdir(), 'happiest-overleaf-search-'));
const artifacts = resolve(process.env.HAPPIEST_TEST_ARTIFACTS || join(root, 'screenshots'));
const language = process.env.HAPPIEST_TEST_LANGUAGE === 'en' ? 'en' : 'zh';
await mkdir(artifacts, { recursive: true });
let browser, socket, completed = false;
try {
  const doc = String.raw`\documentclass{article}
\usepackage{amsmath}

\title{Collaborative Writing}
\author{Research Team}

\begin{document}
\maketitle

\section{Revision}
Revision makes the argument clearer.
A revision keeps the structure intact.
Revisionary approaches need a closer review.

\section{Results}
Our method preserves the original intent while improving clarity.
\begin{equation}
  \mathcal{L} = \sum_{i=1}^{N} \lVert y_i - \hat{y}_i \rVert^2
\end{equation}

\end{document}`;
  await build({ stdin: { contents: `
    import React,{useState}from'react';import{createRoot}from'react-dom/client';
    import{EditorView}from'@codemirror/view';import{TexEditor}from'./src/overleaf-tex';
    import{openSearchPanel}from'@codemirror/search';
    import{undo}from'@codemirror/commands';
    function Test(){const[draft,setDraft]=useState({text:${JSON.stringify(doc)},clean:${JSON.stringify(doc)},version:'1'});
      const[readOnly,setReadOnly]=useState(false);const[dark,setDark]=useState(false);
      window.fixture={setReadOnly,setDark,view:()=>EditorView.findFromDOM(document.querySelector('.cm-editor')),
        undo:()=>undo(EditorView.findFromDOM(document.querySelector('.cm-editor'))),
        open:()=>openSearchPanel(EditorView.findFromDOM(document.querySelector('.cm-editor')))};
      return <div className="overleaf-source" style={{width:760,height:490,margin:24,border:'1px solid var(--edge)'}}>
        <div className="overleaf-toolbar"><strong>main.tex</strong><span>LaTeX</span></div>
        <TexEditor draft={draft} onDraft={setDraft} dark={dark} readOnly={readOnly} paths={[]} indexes={new Map()} label="LaTeX source"/>
      </div>;}createRoot(document.getElementById('root')).render(<Test/>);`,
    loader: 'tsx', resolveDir: process.cwd() }, bundle: true, outfile: join(root, 'app.js'), jsx: 'automatic', format: 'iife' });
  await writeFile(join(root, 'style.css'), await readFile('src/style.css', 'utf8') + '\n' + await readFile('src/overleaf.css', 'utf8'));
  await writeFile(join(root, 'index.html'), `<html data-theme="light"><link rel="stylesheet" href="style.css"><div id="root"></div><script>localStorage.setItem("happiest.language",${JSON.stringify(language)})</script><script src="app.js"></script></html>`);
  const cache = join(homedir(), 'Library/Caches/ms-playwright');
  const shell = (await readdir(cache)).filter(name => name.startsWith('chromium_headless_shell-')).sort().at(-1);
  const binary = process.env.HAPPIEST_TEST_BROWSER || join(cache, shell, 'chrome-headless-shell-mac-arm64/chrome-headless-shell');
  browser = spawn(binary, ['--no-sandbox', '--disable-gpu', '--allow-file-access-from-files', '--remote-debugging-port=0', '--user-data-dir='+join(root,'profile'), 'about:blank'], {stdio:'ignore'});
  const wait = async fn => { for(let i=0;i<150;i++){try{const result=await fn();if(result)return result;}catch{}await sleep(40);}throw Error('Timed out'); };
  const port = (await wait(()=>readFile(join(root,'profile/DevToolsActivePort'),'utf8'))).split('\n')[0];
  const pages = await (await fetch('http://127.0.0.1:'+port+'/json')).json();
  socket = new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
  await new Promise(r=>socket.addEventListener('open',r,{once:true}));
  let id=0;const requests=new Map();socket.addEventListener('message',event=>{const m=JSON.parse(event.data);if(requests.has(m.id)){requests.get(m.id)(m);requests.delete(m.id);}});
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;requests.set(n,m=>m.error?reject(Error(m.error.message)):resolve(m.result));socket.send(JSON.stringify({id:n,method,params}));});
  const run=async expression=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);return r.result.value;};
  const check=async(expression,label)=>{if(!await run(expression))throw Error(label);};
  const click=async selector=>{await run(`document.querySelector(${JSON.stringify(selector)}).click()`);await sleep(40);};
  const input=async(name,value)=>{await run(`(()=>{const input=document.querySelector('input[name="${name}"]');input.value=${JSON.stringify(value)};input.dispatchEvent(new InputEvent('input',{bubbles:true}));})()`);await sleep(40);};
  const key=async(key,shift=false)=>{await cdp('Input.dispatchKeyEvent',{type:'keyDown',key,code:key,windowsVirtualKeyCode:key==='Enter'?13:27,modifiers:shift?8:0});await cdp('Input.dispatchKeyEvent',{type:'keyUp',key,code:key,windowsVirtualKeyCode:key==='Enter'?13:27});await sleep(40);};
  const screenshot=async name=>{const clip=await run("(()=>{const r=document.querySelector('.overleaf-source').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,scale:1}})()");const r=await cdp('Page.captureScreenshot',{format:'png',clip});await writeFile(join(artifacts,name+'.png'),Buffer.from(r.data,'base64'));};
  await cdp('Emulation.setDeviceMetricsOverride',{width:960,height:640,deviceScaleFactor:1,mobile:false});
  await cdp('Network.setUserAgentOverride',{platform:'MacIntel',userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36'});
  await cdp('Page.navigate',{url:'file://'+root+'/index.html'});
  await wait(()=>run("!!window.fixture?.view()"));
  await run('fixture.view().focus()');
  await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'f',code:'KeyF',windowsVirtualKeyCode:70,modifiers:4});
  await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'f',code:'KeyF',windowsVirtualKeyCode:70});await sleep(60);
  await check("document.activeElement.name==='search'",'search opens focused');
  await check("document.querySelector('.overleaf-search-replace').hidden",'replace starts collapsed');
  await input('search','Revision');
  await check(`document.querySelector('.overleaf-search-status').textContent===${JSON.stringify(language==='en'?'4 matches':'4 处')}`,'four case-insensitive matches');
  await key('Enter');
  await check("document.querySelector('.overleaf-search-status').textContent==='1 / 4'",'Enter selects first match');
  await key('Enter',true);
  await check("document.querySelector('.overleaf-search-status').textContent==='4 / 4'",'Shift+Enter wraps backwards');
  await click('[data-option="caseSensitive"]');
  await check("document.querySelector('.overleaf-search-status').textContent==='3 / 3'",'case option filters matches');
  await click('[data-option="wholeWord"]');
  await check(`document.querySelector('.overleaf-search-status').textContent===${JSON.stringify(language==='en'?'2 matches':'2 处')}`,'whole-word option excludes suffix');
  await click('.overleaf-search-toggle');await input('replace','Review');
  await screenshot('light');
  await run("document.documentElement.dataset.theme='dark';fixture.setDark(true)");await sleep(60);await screenshot('dark');
  await run("document.querySelector('.overleaf-source').style.width='260px'");await sleep(80);
  await check("(()=>{const p=document.querySelector('.overleaf-search');return p.scrollWidth<=p.clientWidth+1&&[...p.querySelectorAll('button,input')].filter(e=>e.getClientRects().length).every(e=>{const r=e.getBoundingClientRect(),b=p.getBoundingClientRect();return r.left>=b.left&&r.right<=b.right+1})})()",'narrow panel controls remain inside bounds');
  await screenshot('narrow');
  await run("document.querySelector('.overleaf-source').style.width='760px'");
  await run("document.querySelector('input[name=search]').focus()");await key('Enter');
  await run("document.querySelector('input[name=replace]').focus()");await key('Enter');
  await check("fixture.view().state.doc.toString().includes('\\\\section{Review}')&&fixture.view().state.doc.toString().includes('Revision makes')",'Enter replaces only current match');
  await run('fixture.undo()');await sleep(40);
  await check(`fixture.view().state.doc.toString()===${JSON.stringify(doc)}`,'replacement can be undone');
  await click('.overleaf-search-replace button:last-child');
  await check("fixture.view().state.doc.toString().includes('\\\\section{Review}')&&fixture.view().state.doc.toString().includes('A revision')&&fixture.view().state.doc.toString().includes('Revisionary')",'replace all respects options');
  await click('[data-option="regexp"]');await input('search','[');
  await check("document.querySelector('input[name=search]').getAttribute('aria-invalid')==='true'&&[...document.querySelectorAll('.overleaf-search-replace button')].every(b=>b.disabled)",'invalid regex is indicated and replacement disabled');
  await input('search','not-in-this-document');
  await check(`document.querySelector('.overleaf-search-status').textContent===${JSON.stringify(language==='en'?'No matches':'无匹配')}`,'zero matches are indicated');
  await input('search','Review');await run('fixture.setReadOnly(true)');await sleep(60);
  await check("document.querySelector('.overleaf-search-toggle').disabled&&document.querySelector('.overleaf-search-replace').hidden",'read-only state hides replacement');
  await run("document.querySelector('input[name=search]').focus()");await key('Escape');
  await check("!document.querySelector('.overleaf-search')&&fixture.view().hasFocus",'Escape closes and restores editor focus');
  console.log('PASS: real editor search, Enter/reverse navigation, counts, case/word options, replacement, invalid regex, read-only, Escape, and narrow/light/dark layouts.');
  console.log('Screenshots: '+artifacts);
  completed = true;
} finally {
  socket?.close();
  if(browser){browser.kill();await new Promise(r=>browser.once('exit',r));}
  // Retain the fixture and screenshots on failure for inspection.
  if(completed && process.env.HAPPIEST_TEST_ARTIFACTS) await rm(root,{recursive:true,force:true});
  else console.log('Fixture retained: '+root);
}
