// node scripts/audit-ui-interactions.mjs --artifacts. Real App and document renderers, isolated transport.
export function seedArtifacts() {
  if (!query.has('artifacts')) return;
  const room=overviewData['tied-1'].room;
  const paths=['/workspace/'+'非常长的输出路径/'.repeat(38)+'review.md','/reports/paper.pdf','/output/image.png',
    'https://example.invalid/review','/stale/missing.md','javascript:alert(1)','/bad\npath','/output/demo.html'];
  const done={...room.tasks.pop(),title:'审阅报告和附件',status:'done',artifacts:paths};
  if(layout)paths[3]='http://localhost:5173/remote';
  room.taskCount=2;
  room.asks=[];
  room.notesBefore=72;
  room.state="closed";
  room.closedAt=Date.now()/1000;
  const invoke=window.__TAURI_INTERNALS__.invoke;
  window.artLog=[];
  window.__TAURI_INTERNALS__.invoke=async(cmd,args={})=>{
    const msg=cmd==='lan_phone_call'?args.request?.args:args;
    if(['attach','detach','connect','resume_exited_session','terminal_input'].includes(cmd))artLog.push({cmd});
    if(query.has('pairedOverview') && cmd==='connect')throw Error('SSH offline');
    if(cmd==='lan_phone_call' && args.request.op==='tied_settings' && msg.operation==='read')
      return {initialized:true,version:20,path:'/fixture/exchange.py',...overviewData[msg.group],messages:[]};
    if(msg?.operation==='room_view'){
      const p=msg.payload;
      artLog.push(p);
      if(p.task==='T-2'&&window.holdTask) {
        window.holdTask=false;
        await new Promise(resolve=>window.releaseOldTask=resolve);
      }
      if(p.task==='T-2'&&p.roomId==='new-round')return {thread:[],task:{...done,artifacts:['/current/round.md']}};
      if(p.taskIndex) return {tasks:[...room.tasks,{...done,artifacts:paths.slice(-3)}]};
      if(window.failTask){window.failTask=false;throw Error('Read interrupted');}
      if(p.notes) return {notes:[{text:'审阅前的记录',by:done.assignee,t:done.updatedAt,artifact:paths[1]}],before:0};
      return {thread:[],task:p.task===done.id?done:room.tasks[0]};
    }
    if(['room_artifact_action','room_artifact_preview','open_web_link','terminal_clipboard_write','remote_preview','lan_mac_file_preview'].includes(cmd)) artLog.push({cmd,...args});
    if(cmd==='terminal_clipboard_write'||cmd==='open_web_link')return;
    if(cmd==='room_artifact_action') {
      if(window.artActionPending)return new Promise(resolve=>{window.finishArtAction=resolve;});
      if(window.artActionError)throw Error('Download refused');
      return window.artActionResult!==false;
    }
    if(cmd==='room_artifact_preview') {
      const path=args.request.path;
      if(window.deferRead)await new Promise(resolve=>window.resolveRead=resolve);
      if(path.includes('missing')&&!window.recovered)throw Error('Machine offline');
      if(path.endsWith('.pdf'))return Uint8Array.from(atob(pdf),c=>c.charCodeAt(0)).buffer;
      if(path.endsWith('.png'))return Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/VscvDQAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0)).buffer;
      return new TextEncoder().encode(path.endsWith('.html')?'<script>window.leak=1</script>':
        '# 审阅记录\n\n本轮已完成 **文档复核**。\n\n![local](/etc/passwd)\n\n![external](https://example.invalid/leak.png)').buffer;
    }
    return invoke(cmd,args);
  };
}

export async function auditArtifacts({page,click,read,record,visible,waitFor,cdp}) {
  const open=async(theme,language,width,height,layout='')=>{
    const extra=layout?'&studio&layout='+layout+(layout==='phone'?'&pairedOverview':''):'';
    await page('settings',`warm&overview&room&cov=two-rooms&artifacts&theme=${theme}&language=${language}${extra}`,width,height,!!layout);
    if(!layout) await click('.session-row[data-session-key]');
    await visible('.tied-session-block .room-button');
    await read("window.beforeRoom=artLog.filter(c=>c.cmd).length");
    await click('.tied-session-block .room-button');
    await visible('.room-panel .room-task-row');
  };
  const preview='.room-artifact-preview';
  const dismiss=()=>read("(document.querySelector('dialog:has(.room-artifact-preview) [data-file-preview-close]')||document.querySelector('dialog:has(.room-artifact-preview) .dialog-header-actions button:last-child')).click()");
  const item=async n=>{
    await click(`.room-artifact-row:nth-of-type(${n}) .room-artifact-open`);
    await visible(preview);
  };
  const log=cmd=>read(`artLog.filter(c=>c.cmd===${JSON.stringify(cmd)})`);
  for(const [layout,theme,language,width,height] of [
    ['','dark','zh',1350,860],['','light','en',1210,810],['hd','dark','en',1230,750],['phone','light','zh',390,780]
  ]) {
    await open(theme,language,width,height,layout);
    const key=(layout||'mac')+'-'+language+'-'+theme;
    const count=await read("document.querySelectorAll('.room-task-row').length");
    await record(key+'-complete-task-index',count===2,{count});
    if(count!==2)continue;
    await click('.room-task-row[data-status="done"]');
    const state=await read(`(()=>{const e=document.querySelector('.room-artifacts');e?.scrollIntoView({block:'start'});
      const rows=[...document.querySelectorAll('.room-artifact-open')];
      return {items:rows.length,fullPath:rows[0]?.title.length,overflow:Math.max(...[...document.querySelectorAll('.room-panel-scroll,.room-thread,.room-artifact-row')].map(e=>e.scrollWidth-e.clientWidth)),
        roomId:artLog.find(x=>x.task==='T-2')?.roomId};})()`);
    await record(key+'-task',state.items===8&&state.fullPath>300&&!state.overflow&&!!state.roomId,state);
    if(state.items!==8)continue;
    await read("document.querySelector('.room-artifact-open').focus()");
    for(const type of ['keyDown','keyUp'])await cdp('Input.dispatchKeyEvent',{type,key:'Enter',code:'Enter',text:type==='keyDown'?'\r':'',windowsVirtualKeyCode:13});
    await visible('.preview-markdown h1');
    const logged=(await log('room_artifact_preview')).at(-1);
    const rendered=await read(`({body:document.querySelector('.preview-markdown h1')?.textContent,imgs:document.querySelectorAll('.preview-markdown img').length,
      locality:document.querySelector('.room-artifact-preview summary').textContent,otherReads:artLog.filter(x=>x.cmd==='remote_preview'||x.cmd==='lan_mac_file_preview').length})`);
    const bound=logged.request.roomId===state.roomId && logged.request.task==='T-2' &&
      logged.request.machineId===await read('overviewMachine') && logged.relay===(layout==='phone');
    await record(key+'-markdown',bound&&rendered.body==='审阅记录'&&!rendered.imgs&&!rendered.otherReads,{...rendered,relay:logged.relay,machine:logged.request.machineId});
    if(process.argv.includes('--toolbar')) {
      const download='.room-artifact-preview .file-preview-actions button[title="'+(language==='zh'?'下载':'Download')+'"]';
      const external='.room-artifact-preview .file-preview-actions button[title="'+(language==='zh'?'外部打开':'Open externally')+'"]';
      const toolbar=await read("!!document.querySelector('.room-artifact-preview .file-preview-window .file-preview-actions [data-preview-refresh]')&&!!document.querySelector("+JSON.stringify(download)+")");
      await record(key+'-shared-file-toolbar',toolbar,{});
      if(!toolbar){await dismiss();continue;}
      await click(download);
      await visible('.room-artifact-preview [data-file-action-notice]');
      let action=(await log('room_artifact_action')).at(-1);
      await record(key+'-download',action.action==='download'&&action.request.roomId===state.roomId&&action.request.task==='T-2'&&action.request.path===logged.request.path&&action.relay===logged.relay,action);
      await click(external);
      action=(await log('room_artifact_action')).at(-1);
      await record(key+'-open-externally',action.action==='openExternal'&&action.request.machineId===logged.request.machineId,action);
      await read("window.artActionResult=false");await click(download);
      await waitFor(()=>read("!document.querySelector('.room-artifact-preview [data-file-action-notice]')"),'cancel shows no success');
      await record(key+'-download-cancel',await read("!document.querySelector('.room-artifact-preview [data-file-action-notice]')"),{});
      await read("window.artActionResult=true;window.artActionError=true");await click(download);
      await visible('.room-artifact-preview [data-file-action-notice][role=alert]');
      await record(key+'-download-failure',await read("document.querySelector('.room-artifact-preview [data-file-action-notice]').textContent.includes('refused')"),{});
      await waitFor(()=>read("!document.querySelector("+JSON.stringify(download)+").disabled"),'file actions ready after failure');
      await read("window.artActionError=false;window.artActionPending=true;delete window.finishArtAction");
      const actionsBefore=(await log('room_artifact_action')).length;
      await read(`(()=>{const b=document.querySelector(${JSON.stringify(download)});b.click();b.click();})()`);
      await waitFor(()=>read("typeof finishArtAction==='function'&&document.querySelector("+JSON.stringify(download)+").disabled"),'pending file action');
      await read("window.dialogTrace=[];document.addEventListener('cancel',e=>dialogTrace.push({type:e.type,target:e.target.getAttribute('aria-label'),prevented:e.defaultPrevented}),true)");
      for(const type of ['keyDown','keyUp'])await cdp('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
      const flight=await read("({open:!!document.querySelector('dialog[open] .room-artifact-preview'),trace:dialogTrace,focus:document.activeElement?.outerHTML.slice(0,200)})");
      flight.count=(await log('room_artifact_action')).length-actionsBefore;
      await record(key+'-single-flight',flight.count===1&&flight.open,flight);
      if(!flight.open){await read("window.artActionPending=false;window.finishArtAction(true)");continue;}
      await read("window.artActionPending=false;window.finishArtAction(true)");
      await visible('.room-artifact-preview [data-file-action-notice][role=status]');
      const reads=(await log('room_artifact_preview')).length;
      await click('.room-artifact-preview [data-preview-refresh]');
      await waitFor(async()=> (await log('room_artifact_preview')).length===reads+1,'shared refresh reads again');
      await record(key+'-refresh',true,{});
    }
    for(const type of ['keyDown','keyUp'])await cdp('Input.dispatchKeyEvent',{type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await waitFor(()=>read("!document.querySelector('.room-artifact-preview')"),'Escape closes only the preview');
    await visible('.room-thread');
    await item(2);
    await visible('.pdf-preview canvas:not([hidden])');
    const pdfState=await read(`(()=>{const c=document.querySelector('.pdf-preview canvas');return {width:c.width,height:c.height,overflow:c.closest('dialog').scrollWidth-c.closest('dialog').clientWidth};})()`);
    await record(key+'-pdf',pdfState.width>200&&pdfState.height>200&&!pdfState.overflow,pdfState);
    await dismiss();
    const sideEffects=await read("artLog.filter(c=>c.cmd).slice(beforeRoom).map(c=>c.cmd).filter(c=>c!=='room_artifact_preview')");
    await record(key+'-no-terminal-side-effects',!sideEffects.filter(c=>!process.argv.includes('--toolbar')||c!=='room_artifact_action').length,sideEffects);
    if(layout){
      await item(4);
      await record(key+'-remote-loopback',await read("!!document.querySelector('.room-artifact-preview .detail-empty')&&!document.querySelector('.room-artifact-preview button')"),{});
      await dismiss();
    }
    if(layout==='hd'){
      await click('.space-dots button:nth-child(2)');
      await waitFor(()=>read("!document.querySelector('dialog[open] .room-panel')"),'leave detached Room');
      await click('.space-dots button:first-child');
      await waitFor(()=>read("document.querySelector('.space-dots button:first-child').getAttribute('aria-current')==='true'"),'return to original Space');
      await record('detached-scope',await read("!document.querySelector('dialog[open] .room-panel')"),{});
    }
    if(layout||theme==='light')continue;
    await item(3);
    await waitFor(()=>read("document.querySelector('.preview-image')?.naturalWidth>0"),'image rendered');
    await record('image',await read("document.querySelector('.preview-image').src.startsWith('blob:')"),{});
    await dismiss();
    await item(4);
    await record('explicit-link',!(await log('open_web_link')).length,{});
    await click('.room-artifact-preview > button');
    await record('requested-link',(await log('open_web_link'))[0]?.url==='https://example.invalid/review',{});
    await dismiss();
    await item(5);
    await visible('.room-artifact-preview .room-read-error');
    await click('dialog .room-copy-address');
    await record('offline-copy',(await log('terminal_clipboard_write')).at(-1)?.text==='/stale/missing.md',{});
    await read('window.recovered=true');
    await click('.room-artifact-preview .room-read-error button');
    await visible('.preview-markdown h1');
    await record('reconnect',true,{});
    await dismiss();
    const reads=(await log('room_artifact_preview')).length;
    for(const n of [6,7]) {
      await item(n);
      const refused=await read("!document.querySelector('.room-artifact-preview button')&&!!document.querySelector('.room-artifact-preview .detail-empty')");
      await record('blocked-'+n,refused&&(await log('room_artifact_preview')).length===reads&&(await log('open_web_link')).length===1,{});
      await dismiss();
    }
    await item(8);
    await record('static-html',await read("!window.leak&&document.querySelector('.room-artifact-preview pre')?.textContent.includes('<script>')"),{});
    await dismiss();
    await click('.room-thread header button');
    await click('.room-tabs button:nth-child(3)');
    await click('.room-older');
    await item(1);
    await visible('.pdf-preview canvas:not([hidden])');
    await record('earlier-whiteboard',(await log('room_artifact_preview')).at(-1).request.task===null,{});
    await dismiss();
    await read('window.deferRead=true');
    await item(1);
    await record('pending',await read("!!document.querySelector('.room-artifact-preview [role=status]')"),{});
    await read("document.querySelectorAll('.tied-session-block .session-row')[2].click()");
    await waitFor(()=>read("!document.querySelector('.room-artifact-preview')"),'leaving this group removes preview');
    await read("window.resolveRead()");
    await click('.tied-session-block[data-active-tie] .room-button');
    await visible('.room-panel:not([hidden]) .room-task-row');
    const stale=await read("({group:document.querySelector('.room-panel:not([hidden])')?.dataset.roomGroup,leak:!!document.querySelector('.room-artifact-preview'),writes:spaceFixture.writes.length})");
    await record('changed-group',!stale.leak&&stale.group!=='tied-0'&&!stale.writes,stale);
    await read("document.querySelectorAll('.tied-session-block .session-row')[0].click()");
    await visible('.room-panel:not([hidden]) .room-notes .room-artifact-open');
    await record('return-group',await read("!document.querySelector('.room-artifact-preview')&&document.querySelector('.room-panel:not([hidden])').dataset.roomGroup==='tied-0'"),{});
    await click('.room-panel:not([hidden]) .room-tabs button:first-child');
    await read('window.failTask=true');
    await click('.room-panel:not([hidden]) .room-task-row[data-status="done"]');
    await visible('.room-thread .room-read-error');
    await record('task-load-error',await read("!!document.querySelector('.room-thread .room-artifact-open')"),{});
    await click('.room-thread .room-read-error button');
    await record('task-retry',await read("document.querySelectorAll('.room-thread .room-artifact-open').length===8"),{});
  }
  if(process.argv.includes('--round')) {
    await open('light','zh',1280,860);
    await read('window.holdTask=true');
    await click('.room-task-row[data-status="done"]');
    await waitFor(()=>read("!!window.releaseOldTask"),'first round task pending');
    // Resume the real UI poll after changing the fixture's current round, keeping the same task ID.
    await read(`(()=>{
      const group=overviewData['tied-0'];
      group.room={...group.room,id:'new-round',goal:'对照新一轮'};
      for(const value of [true,false]){
        Object.defineProperty(document,'hidden',{value,configurable:true});
        document.dispatchEvent(new Event('visibilitychange'));
      }
      delete document.hidden;
    })()`);
    await waitFor(()=>read("document.querySelector('.room-goal')?.textContent==='对照新一轮'"),'new round loaded');
    await click('.room-task-row[data-status="done"]');
    await visible('.room-artifact-open[title="/current/round.md"]');
    await read("window.releaseOldTask()");
    await item(1);
    await visible('.preview-markdown h1');
    const last=(await log('room_artifact_preview')).at(-1).request;
    await record('same-id-new-round',last.roomId==='new-round'&&last.task==='T-2'&&last.path==='/current/round.md'
      &&await read("document.querySelectorAll('.room-artifact-open').length===1"),last);
  }
}
