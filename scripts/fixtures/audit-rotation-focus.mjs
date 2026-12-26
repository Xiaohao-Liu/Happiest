// Run with node scripts/audit-ui-interactions.mjs --rotation. Real workbench, Dialog and xterm.
function holdAcknowledgement() {
  const api = window.__TAURI_INTERNALS__;
  const invoke = api.invoke.bind(api);
  api.invoke = async (cmd, args) => {
    const result = await invoke(cmd, args);
    if (cmd === 'terminal_auto_tied' && result === true) {
      await new Promise(resolve => { window.ack = resolve; });
    }
    return result;
  };
}

function releaseAcknowledgement(earlyFrame) {
  const rotation = document.querySelector('.session-rotation');
  const focus = HTMLElement.prototype.focus;
  window.attempts = [];
  HTMLElement.prototype.focus = function (...args) {
    if (this.matches('.xterm textarea')) attempts.push({
      space: this.closest('[data-retained-space]')?.dataset.retainedSpace,
      rotationOpen: rotation.isConnected, modal: !!document.querySelector('dialog:modal'),
    });
    return focus.apply(this, args);
  };
  const frame = window.requestAnimationFrame;
  if (earlyFrame) {
    // Give the first frame queued by the acknowledgement priority over React's next commit.
    // Never stub focus, the modal, or React. The browser really refuses focus behind a modal.
    window.requestAnimationFrame = callback => {
      window.requestAnimationFrame = frame;
      queueMicrotask(() => callback(performance.now()));
      return 0;
    };
  }
  window.ack();
  frame(() => {
    window.requestAnimationFrame = frame;
    frame(() => { window.checkedFrames = true; });
  });
}

export async function auditRotationFocus({page, click, read, record, visible, waitFor, cdp}) {
  const until = (expr, label) => waitFor(() => read(expr), label);
  const current = "document.querySelector('.space-switcher [aria-current=true]')?.textContent.trim()";
  async function space(name) {
    if (await read("!!document.querySelector('.space-picker')")) await click('.space-picker');
    await read(`[...document.querySelectorAll('.space-switcher button')]
      .find(e=>e.getClientRects().length && e.textContent.trim()===${JSON.stringify(name)}).click()`);
    await until(`${current}===${JSON.stringify(name)}`, name);
  }
  for (const scenario of ['early-frame', 'normal', 'switch', 'disconnect', 'input', 'modal']) {
    await page('settings','rotate&case='+scenario,1280,900);
    await visible('.session-row[data-session-key]');
    await space('Paper');
    await until("document.querySelector('.session-row[data-session-key]')?.dataset.sessionKey===spaceFixture.keys[1]", 'Paper CLI');
    await click('.session-more');
    await read("[...document.querySelectorAll('.session-action-menu:popover-open button')].find(e=>e.textContent==='Switch agent').click()");
    await visible('.session-rotation textarea');
    await read(`(${holdAcknowledgement})();document.querySelector('.session-rotation textarea').focus()`);
    await cdp('Input.insertText',{text:'Check spacing.'});
    const retry = scenario==='early-frame';
    if (retry) {
      await click('.session-rotation .primary');
      await until("document.querySelector('.session-rotation .form-error')?.textContent.includes('Fixture prompt unavailable')", 'failure');
      if (!await read("document.querySelector('.session-rotation textarea').value==='Check spacing.'")) throw Error('Draft lost');
    }
    await read("spaceFixture.readyToPaste=true");
    if (scenario==='normal') {
      // A real pointer click focuses the submit button before submission.
      const point = await read(`(() => {
        const r = document.querySelector('.session-rotation .primary').getBoundingClientRect();
        return {x:r.x+r.width/2, y:r.y+r.height/2};
      })()`);
      for (const type of ['mousePressed','mouseReleased']) {
        await cdp('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
      }
    } else await click('.session-rotation .primary');
    await until("!!window.ack && !!document.querySelector('dialog:modal .session-rotation .primary:disabled')", 'pending handoff');
    if (scenario==='switch') await space('Gamma');
    if (scenario==='disconnect') await read("Object.values(spaceFixture.attachments).find(a=>a.sessionId===spaceFixture.staged.sessionId).events.onmessage({kind:'closed'})");
    if (scenario==='input') await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'x',code:'KeyX',text:'x'});
    if (scenario==='modal') await read(`(() => {
      const dialog = document.body.appendChild(document.createElement('dialog'));
      dialog.appendChild(document.createElement('input')).id='other-input';
      dialog.showModal();
    })()`);
    await read(`(${releaseAcknowledgement})(${retry})`);
    await until("!!window.checkedFrames && !document.querySelector('.session-rotation')", 'committed close');
    const observed = await read(`(() => {
      const {calls,staged,ids,attachments}=spaceFixture;
      const attemptsToWrite=calls.filter(c=>c.cmd==='terminal_auto_tied');
      return {
        attempts, space:${current}, active:document.activeElement.id || document.activeElement.tagName,
        targetSelected:document.querySelector('.session-row[aria-current=true]')?.dataset.sessionKey===
          JSON.stringify([staged.machineId,staged.sessionId]) &&
          Object.values(attachments).some(a=>a.sessionId===staged.sessionId && !a.readOnly && !a.parked),
        focused:document.activeElement.matches('[data-retained-space=paper] .xterm textarea'),
        created:calls.filter(c=>c.cmd==='create_session').length, writes:attemptsToWrite.length,
        sameDraft:attemptsToWrite.every(c=>c.args.sessionId===staged.sessionId && c.args.text===staged.text)
          && staged.text.includes('Check spacing.') && staged.text.includes(ids[1]) && staged.sessionId.startsWith('claude-'),
        sent:calls.some(c=>c.cmd==='terminal_write'),
      };
    })()`);
    const expectFocus = retry || scenario==='normal';
    const pass = observed.created===1 && observed.writes===(retry?2:1) && observed.sameDraft && !observed.sent &&
      observed.space===(scenario==='switch'?'Gamma':'Paper') && (scenario!=='modal' || observed.active==='other-input') &&
      (!expectFocus || observed.targetSelected) && observed.focused===expectFocus &&
      observed.attempts.length===Number(expectFocus) &&
      observed.attempts.every(a=>a.space==='paper' && !a.rotationOpen && !a.modal);
    await record('rotation-'+scenario,pass,observed);
  }
}
