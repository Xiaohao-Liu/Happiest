// node scripts/audit-ui-interactions.mjs --spawn
// Loaded after the isolated workbench seed. Hook, dialog, Space, terminal and delivery logic are real.
export function seedSpawn() {
  const scenario = query.get('spawnCase');
  if (!scenario) return;
  const f = spaceFixture;
  const call = window.__TAURI_INTERNALS__.invoke;
  const sender = ids[2];
  const job = {id:'f1e20001-0000-4000-8000-000000000001',kind:'spawn',sender,role:'Reviewer',
    agent:scenario==='agy'?'agy':'codex',worktree:scenario.startsWith('worktree')?'new':'current',
    name:null,text:scenario==='length'?'中'.repeat(2400):'Review original',createdAt:1};
  const proof = f.proof = {calls:[], creates:0, worktrees:0, writes:0, accepted:0, bad:[], attempts:0};
  const expect = (ok,why) => { if (!ok) proof.bad.push(why); };
  const log = entry => proof.calls.push(entry);
  const payload = '[Tied from 主笔 '+sender+' · 任务，无需回复]\nEdited task 中文 /fixture/图.png';
  let claim, done = false, child;
  window.__TAURI_INTERNALS__.invoke = async (cmd,args={}) => {
    const op=args.operation, p=args.payload;
    if (cmd==='tied_exchange' && args.group==='tied-1') {
      if (op==='read') {
        return {...await call(cmd,args), memberRequests:done?[]:[{...job}],
          spawned:child?{[child.id]:sender}:{}};
      }
      if (op.startsWith('request_')) {
        log(op);
        expect(p.id===job.id,'wrong request');
        if (op==='request_claim') {
          const replace = job.memberMissing && job.createdMember===p.member && f.retry;
          expect((replace || (!claim && !child)) && p.sender===sender && p.text===payload.split('\n')[1],'duplicate or altered claim');
          if (replace) { delete job.memberMissing; delete job.createdMember; }
          claim=p.receipt;
          Object.assign(job,{text:p.text,role:p.role,claimUntil:Math.floor(Date.now()/1000)+120});
          return {claimed:true,prepared:job.prepared};
        }
        if (op==='request_stage') {
          expect(!job.receipt && !!child && p.member===child.id && p.text===job.text,'invalid reservation');
          Object.assign(job,{receipt:p.receipt,delivery:payload});
          return {receipt:p.receipt,delivery:payload};
        }
        if (op==='request_worktree') {
          expect(claim===p.receipt && !!p.prepared?.path,'wrong worktree claim');
          job.prepared=p.prepared;
          return {saved:true};
        }
        if (op==='request_release') {
          if (!p.member && p.receipt===claim) {
            if (child) throw Error('member already bound');
            delete job.claimUntil;
            claim=null;
            return {released:true};
          }
          expect(job.receipt===p.receipt && p.member===child?.id && !proof.accepted,'released ambiguous attempt');
          delete job.receipt; delete job.delivery;
          return {released:true};
        }
        if (op==='request_finish') {
          expect(proof.accepted===1 && job.receipt===p.receipt && p.member===child?.id,'early finish');
          if (scenario==='cleanup-lost') throw Error('cleanup unavailable');
          done = true;
          return {finished:true};
        }
      }
    }
    if (cmd==='git_tools' && op==='create') {
      proof.worktrees++; log('worktree');
      expect(claim && p.cwd==='/fixture','unreserved worktree');
      if (scenario==='worktree-lost') throw Error('unknown worktree result');
      return {repo:'/fixture',path:'/fixture.worktrees/reviewer',branch:'happiest/reviewer',startRef:'HEAD',startCommit:'123abc'};
    }
    if (cmd==='create_session') {
      proof.creates++; log('create');
      expect(claim && args.tied?.spawn?.receipt===claim && args.tied?.peerId===sender && args.tied.joinExisting,'wrong create');
      expect(args.cwd===(scenario.startsWith('worktree')?'/fixture.worktrees/reviewer':'/fixture'),'wrong directory');
      if (scenario==='claim-cancel' && !f.retry) throw Error('transport failed before join');
      const id=await call(cmd,args);
      child=sessions.find(item=>item.id===id);
      Object.assign(child,{activitySource:'cli', activity:scenario==='waiting'?'waiting':scenario==='agy'?'running':'idle'});
      f.child=child;
      delete job.claimUntil;
      job.createdMember=id;
      if (scenario==='create-lost') throw Error('create reply lost');
      if (scenario==='worktree-launch-fail' && !f.retry) {
        job.memberMissing=true;
        sessions.pop();
        throw Error('launch failed after join');
      }
      return id;
    }
    if(cmd==='session_terminal_state' && scenario==='readonly') return {attached:true,windowCols:90};
    if(cmd==='attach' && child){
      log(args.readOnly?'attach-ro':'attach-rw');
      expect(args.sessionId===child.id,'wrong attach');
      if(scenario==='attach-fail') throw Error('synthetic attach failed');
      if(scenario==='became-busy') child.activity='running';
    }
    if(cmd==='terminal_write') proof.writes++;
    if(cmd==='terminal_stage_tied') {
      proof.attempts++;
      const attachment=f.attachments[args.attachmentId];
      expect(job.receipt && attachment && !attachment.readOnly && attachment.sessionId===child?.id &&
        child.id===args.sessionId && args.text===payload,'wrong delivery');
      if(scenario==='lost') {log('lost');throw Error('lost acknowledgement');}
      if(scenario==='disconnect') {log('disconnect');attachment.events.onmessage({kind:'closed'});return false;}
      if(scenario==='refused' && !f.retry || scenario==='transient' && proof.attempts===1){log('false');return false;}
      log('true');proof.accepted++;
      return true;
    }
    return call(cmd,args);
  };
}

export async function auditSpawn({page,click,read,record,visible,waitFor}) {
  const card='.tied-member-request', primary=card+' .primary';
  const scenarios=['refused','lost','double','waiting','create-lost','transient','readonly','attach-fail',
    'disconnect','cleanup-lost','worktree','worktree-lost','agy','length','became-busy','claim-cancel','worktree-launch-fail'];
  for(const scenario of scenarios){
    await page('settings','overview&spawnCase='+scenario+'&theme='+(scenario==='lost'?'light':'dark'),1280,900);
    await click('.tied-approval-entry');
    await visible(card+' textarea');
    if(scenario!=='length') await read(`(() => {
      const field=document.querySelector('.tied-member-request textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,'Edited task 中文 /fixture/图.png');
      field.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
    if(scenario==='double') await read(`(()=>{const button=document.querySelector('.tied-member-request .primary');button.click();button.click()})()`);
    else await click(primary);
    const inspect=()=>read(`(()=> {
      const card=document.querySelector('.tied-member-request');
      const field=card?.querySelector('textarea');
      return {...spaceFixture.proof,card:!!card,retained:!!field?.value.includes('Edited task 中文 /fixture/图.png'),
        retry:!!card?.querySelector('.primary:enabled'),error:card?.querySelector('[role=alert]')?.textContent||'',
        pending:!!card?.querySelector('[role=status]'),dialog:!!document.querySelector('dialog:modal'),
        members:JSON.parse(localStorage['happiest.spaces']).ties.find(t=>t.id==='tied-1').members.length};
    })()`);
    const settle=async()=> {
      try { return await waitFor(async()=>{const state=await inspect();return !state.pending && (state.error || !state.dialog) && state;},scenario); }
      catch { return inspect(); }
    };
    const state=await settle();
    const success=['transient','double','worktree','agy'].includes(scenario);
    const noCreate=['worktree-lost','length'].includes(scenario);
    const blocked=['waiting','readonly','attach-fail','create-lost','became-busy','claim-cancel','worktree-launch-fail'].includes(scenario);
    const uncertain=['lost','cleanup-lost'].includes(scenario);
    const safe=(r,creates)=>!r.bad.length && r.writes===0 && r.creates===creates;
    const delivered=r=>safe(r,['worktree-launch-fail','claim-cancel'].includes(scenario)?2:1) &&
      r.worktrees===Number(scenario.startsWith('worktree')) && r.accepted===1 && !r.dialog && r.members===3 && r.calls.at(-1)==='request_finish';
    const pass=safe(state,noCreate?0:1) && (success ? delivered(state) && (scenario!=='transient'||state.attempts===2) :
      state.card && !!state.error && (scenario==='length'||state.retained) &&
      (!blocked||!state.attempts) && (!uncertain||state.attempts===1 && !state.retry) &&
      (scenario!=='disconnect'||state.attempts===1) && (scenario!=='worktree-lost'||state.worktrees===1&&!state.retry));
    await record('spawn-'+scenario,pass,state);
    if (scenario==='lost' || scenario==='worktree-lost') {
      await click(card+' .tied-message-actions button:last-child');
      await waitFor(()=>read("!!spaceFixture.clipboard"),'copy approved task');
      const copy=await read(`(() => {
        const row=document.querySelector('.tied-member-request');
        return {feedback:row?.querySelector('[role=status]')?.textContent,exact:spaceFixture.clipboard===row?.querySelector('textarea')?.value};
      })()`);
      const after=await inspect();
      await record('spawn-copy-'+scenario,copy.exact && ['已复制','Copied'].includes(copy.feedback) && safe(after,state.creates) &&
        after.card && !after.retry && !after.accepted && after.attempts===state.attempts,{...after,...copy});
    }
    if(['refused','waiting','create-lost','claim-cancel','worktree-launch-fail'].includes(scenario)) {
      if (!state.retry) { await record('spawn-retry-'+scenario,false,state); continue; }
      await read("spaceFixture.retry=true;if(spaceFixture.child)spaceFixture.child.activity='idle'");
      await click(primary);
      const retried=await settle();
      await record('spawn-retry-'+scenario,delivered(retried),retried);
    }
  }
}
