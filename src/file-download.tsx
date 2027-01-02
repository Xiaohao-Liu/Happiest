import { Channel } from "@tauri-apps/api/core";
import { invoke } from "./native";
import { hosted } from "./workspace-client";
import { Check, Download, FolderOpen, RotateCcw, X } from "lucide-react";
import { useId, useSyncExternalStore } from "react";
import { androidClient } from "./native";
import { uiText as t } from "./ui-language";
import "./file-download.css";

type Source = { machineId:string; path:string; root?:string | null; macSessionId?:string };
type Progress = { bytes:number; total:number | null; complete:boolean };
type Job = { id:string; state:"choosing" | "receiving" | "cancel" | "saved" | "failed"; data?:Progress; saved?:string; error?:string };
const jobs = new Map<string, Job>();
const listeners = new Map<string, Set<() => void>>();

function subscribe(key:string, notify:()=>void) {
  const group = listeners.get(key) ?? new Set();
  listeners.set(key,group);
  group.add(notify);
  return () => {
    group.delete(notify);
    if (!group.size) listeners.delete(key);
  };
}

function update(key:string, job?:Job) {
  if (job) jobs.set(key,job);
  else jobs.delete(key);
  listeners.get(key)?.forEach(notify=>notify());
}

const reason = (e:unknown) => typeof e === "object" && e && "message" in e ? String(e.message) : String(e);

async function start(key:string, source:Source) {
  const previous = jobs.get(key);
  if (previous && previous.state !== "failed") return;
  const id = crypto.randomUUID();
  update(key,{id,state:"choosing"});
  const progress = new Channel<Progress>();
  progress.onmessage = data => {
    const current = jobs.get(key);
    if (current?.id === id && (current.state === "choosing" || current.state === "receiving"))
      update(key,{id,state:"receiving",data});
  };
  try {
    // A hosted workspace relays the file through the server (no progress or cancel) and answers true or false.
    const result = hosted() && !source.macSessionId
      ? await invoke<boolean>("remote_download",{machineId:source.machineId,path:source.path,root:source.root})
      : await invoke<string|null>("remote_download",{...source,id,progress});
    if (result === null || result === false) return update(key);
    const saved = typeof result === "string" ? result : undefined;
    update(key,{id,state:"saved",saved});
    setTimeout(()=>{ if (jobs.get(key)?.id === id) update(key); },6500);
  } catch (error) {
    update(key,{id,state:"failed",error:reason(error)});
    setTimeout(()=>{ if (jobs.get(key)?.id === id && !listeners.has(key)) update(key); },60000);
  }
}

async function cancel(key:string, job:Job) {
  if (jobs.get(key) !== job || job.state !== "receiving") return;
  update(key,{...job,state:"cancel"});
  try {
    if (await invoke<boolean>("cancel_download",{id:job.id})) return;
  } catch { /* The original transfer still owns the result. */ }
  if (jobs.get(key)?.id === job.id && jobs.get(key)?.state === "cancel") update(key,job);
}

function bytes(n:number) {
  if (n < 1024) return n+" B";
  return n < 1048576 ? Math.floor(n/1024)+" KiB" : (n/1048576).toFixed(1)+" MiB";
}

export function FileDownload({ preview, disabled, ...source }:Source & { preview?:boolean; disabled?:boolean }) {
  const reasonId = useId();
  const key = JSON.stringify([source.machineId,source.path]);
  const job = useSyncExternalStore(fn=>subscribe(key,fn),()=>jobs.get(key));
  const name = source.path.split("/").at(-1);
  const saved = job?.state === "saved", failed = job?.state === "failed";
  const data = job?.data;
  const percent = data?.total ? Math.min(99, Math.floor(100*data.bytes/data.total)) : undefined;
  const status = failed ? t("失败","Failed") : saved ? t("已完成","Done") : !data ? "…" :
    percent !== undefined ? percent+"%" : bytes(data.bytes);
  const reveal = saved && job.saved && !androidClient;
  const label = !job ? t("下载","Download") : failed ? t("重试","Retry") : reveal ? t("在 Finder 中显示","Show in Finder")
    : saved ? status : job.state === "choosing" ? t("选择保存位置","Choose location") : t("取消下载","Cancel download");
  const Icon = !job || job.state === "choosing" ? Download : failed ? RotateCcw : reveal ? FolderOpen : saved ? Check : X;
  const action = () => {
    if (!job || failed) return void start(key,source);
    if (reveal) void invoke("reveal_download",{path:job.saved}).catch(error=>{
      if (jobs.get(key) === job) update(key,{...job,error:reason(error)});
    });
    else void cancel(key,job);
  };
  return <span className="file-transfer" data-preview={preview || undefined} data-state={job?.state}>
    {job?.error ? <>
      <button type="button" className="file-transfer-state download-reason" title={job.error} popoverTarget={reasonId}
        aria-label={job.error}>{job.error}</button>
      <span id={reasonId} className="download-reason-text" popover="auto">{job.error}</span>
    </> : job && <span role="status" className="file-transfer-state">{status}</span>}
    <button type="button" className="icon-button" title={[job?.error,label].filter(Boolean).join(" · ")}
      aria-label={label+" · "+name} onClick={action}
      disabled={job?.state === "choosing" || job?.state === "cancel" || (saved && !reveal) || ((!job || failed) && disabled)}>
      <Icon aria-hidden="true" />
    </button>
    {percent !== undefined && <span className="file-transfer-track" role="progressbar" aria-label={name}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><i style={{width:percent+"%"}} /></span>}
  </span>;
}
