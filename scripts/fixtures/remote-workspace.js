(() => {
  const direct = window.__TAURI_INTERNALS__.invoke;
  const f = window.spaceFixture;
  if (query.has("live")) {
    const requests = new Map();
    const events = new Map();
    f.remote = [];
    f.direct = [];
    f.output = "";
    f.handle = frame => {
      if (frame.event) {
        const channel = events.get(frame.event);
        if (frame.data?.kind === "data") f.output += atob(frame.data.data);
        if (frame.data?.kind === "closed") events.delete(frame.event);
        channel?.onmessage(frame.data);
        return;
      }
      const pending = requests.get(frame.id);
      if (!pending) return;
      requests.delete(frame.id);
      if (frame.error) pending.reject(frame.error);
      else if (pending.command === "remote_preview" || pending.command === "room_artifact_preview")
        pending.resolve(Uint8Array.from(atob(frame.value), ch => ch.charCodeAt(0)).buffer);
      else pending.resolve(frame.value);
    };
    window.__TAURI_INTERNALS__.invoke = async (name,args={}) => {
      if (name === "workspace_config" && args.action === "status") return window.liveConfig;
      if (name === "workspace_migration" && args.action === "status") return null;
      if (name !== "workspace_call") {
        if (!name.startsWith("plugin:")) f.direct.push(name);
        return direct(name,args);
      }
      const {command,params}=args;
      const id = crypto.randomUUID();
      if (args.events) events.set(id,args.events);
      f.remote.push({command,params});
      return new Promise((resolve,reject) => {
        requests.set(id,{resolve,reject,command});
        window.workspaceRPC(JSON.stringify({command,id,params}));
      });
    };
    return;
  }
  const layoutSeed = query.has("layoutSeed") && sessionStorage.getItem("fixture.seed");
  if (layoutSeed) {
    sessionStorage.removeItem("fixture.seed");
    for (const [key,value] of Object.entries(JSON.parse(layoutSeed))) localStorage.setItem(key,value);
  }
  const visit = query.has("restoreVisit") && JSON.parse(sessionStorage.getItem("fixture.visit") || "null");
  sessionStorage.removeItem("fixture.visit");
  const active = visit ? visit.active : !!layoutSeed || !query.has("standalone");
  const host = { name:"Research Studio", role:query.get("role") || "owner", active,
    id:"34ada558-cc4a-4cdd-acf4-fe2b31075703", address:"research-wsl.tailnet.test:46987", fingerprint:"ab1e 32a9 67aa 54c4" };
  let link = query.has("unpaired") ? null : host;
  const config = () => ({epoch:"fixture-v1", link});
  const profile = JSON.parse(localStorage.getItem("happiest.spaces"));
  delete profile.active;
  profile.items[0].name = "Linux papers";
  let revision = 15;
  const values = { "happiest.spaces":JSON.stringify(profile), "happiest.profiles":"[]" };
  let scheduler = { running:true, paused:false, pending:false, local:false };
  let savedSource = visit?.source;
  const attempt = "6c91f140-cc6e-4a36-ad2e-bbb853e07c52";
  const snapshot = since => ({timeZone:"Asia/Singapore",version:"0.4.66",revision,values:since===revision?undefined:{...values},
    receipt:backup?.verified ? {digest:info.digest} : undefined,scheduler,vh:{connected:false,machines:[],error:"",pending:false}});
  const info = {digest:"f".repeat(64), spaces:4, sessions:13, groups:3, machines:4, localSessions:2, forwards:3, available:true};
  let backup = active ? { ...info, verified:true, receipt:{credentials:2,attempt} } : null;
  if (visit) {
    localStorage.clear();
    for (const [key,value] of Object.entries(visit.storage)) localStorage.setItem(key,value);
    backup = visit.backup;
  }
  localStorage.setItem("happiest.preview.draft","local unsent draft");
  const local = localStorage.getItem("happiest.spaces");
  Object.assign(f, {offline:!!visit?.offline || query.has("offline"),remote:[],direct:[],migrations:[],local,accept:!!visit,values,visit:visit?.active,
    changeRemote(){profile.items[0].name = "Remote edit";values["happiest.spaces"]=JSON.stringify(profile);revision++;window.dispatchEvent(new Event("focus"));}});
  if (f.offline) for (const [k,v] of Object.entries(values)) localStorage.setItem("happiest.remote."+host.id+"."+k,v);
  window.__TAURI_INTERNALS__.invoke = async (cmd,args={}) => {
    if (cmd==="workspace_config") {
      if (args.action!=="status" && args.input.epoch!=="fixture-v1") throw Error("stale host");
      if (args.action==="remote" && query.has("layoutSeed")) {
        sessionStorage.setItem("fixture.seed", JSON.stringify(Object.fromEntries(Object.entries(localStorage)
          .filter(([k])=>k.startsWith("happiest.remote.")))));
      }
      if (query.has("restoreVisit") && ["remote","local","recover"].includes(args.action)) {
        if (args.action==="recover" && (!backup?.cleared || args.input.digest!==backup.digest)) throw Error("only a cleared copy may be restored");
        link={...host,active:args.action!=="local"};
        sessionStorage.setItem("fixture.visit", JSON.stringify({active:link.active,offline:args.action==="recover",backup,source:savedSource,storage:{...localStorage}}));
      }
      if (args.action==="inspect") return host;
      if (args.action==="pair") link=host;
      if (args.action==="test") return snapshot();
      return config();
    }
    if (cmd==="workspace_migration") {
      if (args.input.epoch!=="fixture-v1") throw Error("stale migration host");
      f.migrations.push(args.action);
      if (args.action==="preview") return info;
      if (args.action==="copy") {
        backup={...info,verified:true,receipt:{credentials:args.input.credentials?2:0,attempt}};
        if (f.copyReplyLost) {
          f.copyReplyLost=false;
          backup.verified=false;
          throw Error("未收到复制回执");
        }
      }
      if (args.action==="verify" && backup) backup.verified=true;
      if (args.action==="confirm") {
        if (!args.input.clear) f.restoreInput=args.input;
        return f.accept ? {nonce:"fixture"} : null;
      }
      if (args.action==="apply") {
        if (args.input.nonce!=="fixture" || !f.accept) throw Error("missing confirmation");
        if (!backup.cleared) savedSource = args.input;
        backup = {...backup,cleared:!backup.cleared};
        return {...savedSource,clear:backup.cleared};
      }
      return backup;
    }
    if (cmd==="workspace_call") {
      const {command,params,events,epoch}=args;
      if(epoch!=="fixture-v1") throw Error("wrong epoch");
      f.remote.push({command,params});
      if(f.offline) throw {kind:"syncUnavailable",message:"The host is offline."};
      if(command==="workspace_snapshot")return snapshot(params.since);
      if(command==="workspace_patch"){ values[params.key]=params.value; return {revision:++revision,value:params.value}; }
      if(command==="workspace_schedule"){
        if(params.digest!==info.digest || params.source!==attempt) throw Error("unverified migration");
        if(params.local && scheduler.running) throw Error("pause first");
        scheduler = { running:params.enabled, paused:!params.enabled, local:params.local, pending:false };
        return scheduler;
      }
      if(command==="add_session_file" && params.multiple) return { paths:["/project/one file.txt","/project/two.py"], errors:[] };
      if(command==="workspace_forwards")return [];
      if(command==="workspace_review")return;
      if(command==="local_machine")return {...await direct(command,params),host:"ubuntu",username:"tester"};
      const result = await direct(command,{...params,events,challenges:events});
      if (command==="terminal_stage_tied" && f.loseReply) { f.loseReply=false; throw Error("No acknowledgement"); }
      return result;
    }
    if(!cmd.startsWith("plugin:")) f.direct.push(cmd);
    return direct(cmd,args);
  };
})();
