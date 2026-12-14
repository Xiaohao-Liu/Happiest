import { build } from 'esbuild';
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir, homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

// Render the real shortcut hooks and switcher; no tmux or user state is touched.
const root = await mkdtemp(join(tmpdir(), 'happiest-space-shortcuts-'));
const cache = join(homedir(), 'Library/Caches/ms-playwright');
const shell = process.env.HAPPIEST_TEST_BROWSER ? '' : (await readdir(cache)).filter(name => name.startsWith('chromium_headless_shell-')).sort().at(-1);
const binary = process.env.HAPPIEST_TEST_BROWSER || join(cache, shell, 'chrome-headless-shell-mac-arm64/chrome-headless-shell');
let browser, socket;
try {
  await build({ stdin: { contents: `
    import React,{useState} from 'react';import{createRoot}from'react-dom/client';
    import{SpaceSwitcher}from'./src/space-switcher';
    import{useShortcuts,useNavigationShortcuts}from'./src/workbench-shortcuts';
    function Test(){const[active,setActive]=useState('a');const[preview,setPreview]=useState(null);
      const spaces=[{id:'a',name:'Alpha'},{id:'b',name:'Beta'},{id:'c',name:'Gamma'}];
      useShortcuts(useNavigationShortcuts({spaceIds:spaces.map(s=>s.id),space:active,sessionKeys:[],selectSpace:setActive,selectSession:()=>false}));
      return <><output id="active">{active}</output><output id="preview">{preview}</output>
        <SpaceSwitcher spaces={spaces} active={active} preview={preview} select={setActive} onPreview={setPreview}
          forwardKey="Alt+Tab" reverseKey="Alt+Shift+Tab" activity={{running:new Set(),waiting:new Set(),unseen:new Set()}}/>
        <div className="terminal"><div className="xterm"><textarea id="terminal"/></div></div>
        <div id="editor" contentEditable suppressContentEditableWarning/>
        <dialog><input id="modal"/></dialog></>;}createRoot(document.getElementById('root')).render(<Test/>);`,
    loader: 'tsx', resolveDir: process.cwd() }, bundle: true, outfile: join(root, 'app.js'), jsx: 'automatic', format: 'iife' });
  await writeFile(join(root, 'index.html'), '<div id="root"></div><script>localStorage.clear();localStorage.setItem("happiest.language","en")</script><script src="app.js"></script>');
  browser = spawn(binary, ['--no-sandbox', '--disable-gpu', '--allow-file-access-from-files', '--remote-debugging-port=0', '--user-data-dir='+join(root,'profile'), 'about:blank'], {stdio:'ignore'});
  const wait = async fn => { for(let i=0;i<150;i++){try{const result=await fn();if(result)return result;}catch{}await sleep(40);}throw Error('Timed out'); };
  const port = (await wait(()=>readFile(join(root,'profile/DevToolsActivePort'),'utf8'))).split('\n')[0];
  const pages = await (await fetch('http://127.0.0.1:'+port+'/json')).json();
  socket = new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
  await new Promise(r=>socket.addEventListener('open',r,{once:true}));
  let id=0;const requests=new Map();socket.addEventListener('message',event=>{const m=JSON.parse(event.data);if(requests.has(m.id)){requests.get(m.id)(m);requests.delete(m.id);}});
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;requests.set(n,m=>m.error?reject(Error(m.error.message)):resolve(m.result));socket.send(JSON.stringify({id:n,method,params}));});
  const run=async expression=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);return r.result.value;};
  await cdp('Network.setUserAgentOverride',{platform:'MacIntel',userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/149 Safari/537.36'});
  await cdp('Page.navigate',{url:'file://'+root+'/index.html'});
  await wait(()=>run("!!document.getElementById('terminal')"));
  const check=async(expression,label)=>{if(!await run(expression))throw Error(label);};
  const key=async(code,key,mods={})=>{await run(`(()=>{const e=new KeyboardEvent('keydown',{code:${JSON.stringify(code)},key:${JSON.stringify(key)},bubbles:true,cancelable:true,...${JSON.stringify(mods)}});document.activeElement.dispatchEvent(e)})()`);await sleep(30);};
  for(const target of ['terminal','editor']){
    await run(`document.getElementById('${target}').focus()`);
    await key('Digit1','1',{ctrlKey:true});
    await key('Tab','Tab',{altKey:true});
    await check("document.getElementById('preview').textContent==='b'&&document.getElementById('active').textContent==='a'",target+': preview before commit');
    await run("document.activeElement.dispatchEvent(new KeyboardEvent('keyup',{key:'Alt',code:'AltLeft',bubbles:true}))");await sleep(30);
    await check("document.getElementById('active').textContent==='b'&&!document.getElementById('preview').textContent",target+': release commits');
    await key('Tab','Tab',{altKey:true,shiftKey:true});
    await check("document.getElementById('preview').textContent==='a'",target+': reverse preview');
    await key('Escape','Escape');
    await check("document.getElementById('active').textContent==='b'&&!document.getElementById('preview').textContent",target+': Escape cancels');
    await key('Digit3','3',{ctrlKey:true});
    await check("document.getElementById('active').textContent==='c'",target+': numbered shortcut');
    await key('ArrowLeft','ArrowLeft',{metaKey:true,altKey:true});
    await check("document.getElementById('active').textContent==='b'",target+': previous shortcut');
  }
  await key('Tab','Tab',{altKey:true});await run("window.dispatchEvent(new Event('blur'))");await sleep(30);
  await check("!document.getElementById('preview').textContent&&document.getElementById('active').textContent==='b'",'blur cancels');
  await key('Digit1','1',{ctrlKey:true,isComposing:true});
  await check("document.getElementById('active').textContent==='b'",'IME not intercepted');
  await run("document.querySelector('dialog').showModal();document.getElementById('modal').focus()");await key('Digit1','1',{ctrlKey:true});
  await check("document.getElementById('active').textContent==='b'",'modal blocks navigation');
  await run("document.querySelector('dialog').close();document.getElementById('terminal').focus()");
  await check("(()=>{const e=new KeyboardEvent('keydown',{key:'Tab',code:'Tab',bubbles:true,cancelable:true});document.activeElement.dispatchEvent(e);return !e.defaultPrevented})()",'plain terminal Tab preserved');
  console.log('PASS: terminal/editor preview, release, reverse/cancel, numbered and previous-space shortcuts; blur, IME, modal, and plain terminal Tab.');
} finally {socket?.close();if(browser){browser.kill();await new Promise(r=>browser.once('exit',r));}await rm(root,{recursive:true,force:true});}
