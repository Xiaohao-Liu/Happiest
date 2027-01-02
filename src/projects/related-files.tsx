import { ArrowUpRight, BookOpen, File, Folder, Pin } from "lucide-react";
import { experimentSession } from "../experiments-controller";
import type { OverviewSession } from "../overview-data";
import { useSessionOutputs, type SessionOutput } from "../session-outputs";
import { uiText as t } from "../ui-language";
import { fileKey, fileName, sessionIdentity, within, type ProjectFile } from "./model";
import { when, type Context } from "./types";

export type Location = { key: string; instance: string; path: string };
type Reference = { session: OverviewSession; path: string; dir: boolean; at: number; labels: Set<string> };

/** Recently viewed paths and experiment paths are hints. Always resolve within
 * the actual session on selection. A remote experiment may watch another host. */
export function references(ctx: Context, outputs: SessionOutput[]) {
  const result = new Map<string, Reference>();
  const members = new Map(ctx.project.members.map(m => [m.session.key, m.session]));
  const add = (s: OverviewSession | undefined, path: string, at: number, label: string, dir = false) => {
    if (!s?.cwd || !within(path, s.cwd) || at && s.createdAt && at < s.createdAt) return;
    const id = JSON.stringify([s.key, path, dir]);
    const prev = result.get(id);
    if (prev) { prev.at = Math.max(prev.at, at); prev.labels.add(label); }
    else result.set(id, { session: s, path, dir, at, labels: new Set([label]) });
  };
  for (const o of outputs) if (o.kind !== "web") {
    add(members.get(o.session), o.target, Math.floor(o.openedAt / 1000), t("最近打开", "Recent"), o.kind === "directory");
  }
  const experiments = ctx.source.experiments;
  if (experiments.enabled) for (const run of experiments.entries) {
    if (run.mark || run.sample?.remoteContext) continue;
    const s = members.get(experimentSession(run, experiments.macId));
    if (!s?.cwd || !within(run.meta.cwd, s.cwd)) continue;
    const resolve = (path: string) => path.startsWith("/") ? path : run.meta.cwd.replace(/\/$/, "") + "/" + path.replace(/^\.\//, "");
    if (run.meta.log) add(s, resolve(run.meta.log), Math.floor(run.updated / 1000), run.meta.name + " · " + t("日志", "Log"));
    for (const event of run.events) for (const path of event.artifacts ?? [])
      add(s, resolve(path), event.at > 1e11 ? Math.floor(event.at / 1000) : event.at, run.meta.name);
  }
  return [...result.values()].sort((a,b) => b.at - a.at);
}

export function RelatedFiles({ ctx, locate, inspect, pinned }: {
  ctx: Context; locate: (r: Location) => void; inspect: (f: ProjectFile) => void; pinned: (id: string) => void;
}) {
  const outputs = useSessionOutputs();
  const rows = references(ctx, outputs);
  const { project, source } = ctx;
  const handovers = project.groups.flatMap(g => {
    const room = source.inboxes[g.id]?.room;
    if (!room) return [];
    const labels = room.deliverables.map(d => typeof d === "string" ? d : d.title);
    for (const task of room.tasks) if (task.artifacts?.length) labels.push(task.title + " · " + task.artifacts.length);
    return labels.map(label => ({ group: g.id, name: g.name, label }));
  });
  const documents = project.members.filter(m => m.session.overleaf);
  const files = project.doc.files;
  return <>
    {!!files.length && <details className="pc-file-section pc-pins"><summary>{t("已固定", "Pinned")} · {files.length}</summary>
      {[...files].reverse().map(f => <button className="pc-choice" key={fileKey(f)} title={f.path} onClick={() => pinned(fileKey(f))}>
        <Pin /><span>{fileName(f.path)}</span><small>{project.members.find(m => sessionIdentity(m.session) === f.instance)?.session.machine ||
          t("来源失联", "Disconnected")}</small></button>)}
    </details>}
    {!!rows.length && <details className="pc-file-section pc-recent"><summary>{t("最近打开与实验产物", "Recent files and experiments")} · {rows.length}</summary>
      {rows.map(({ path, session: s, dir, labels, at }) =>
        <button key={JSON.stringify([s.key,path,dir])} className="pc-choice" title={s.machine + " · " + path + " · " + when(at)}
          disabled={s.offline || s.exited || !source.writable || (s.paired && !source.resources.pairedReady)} onClick={() => {
            const instance = sessionIdentity(s);
            if (dir) locate({ key: s.key, instance, path });
            else inspect({ owner: s.key, instance, path, root: s.cwd!, size: null, modifiedAt: null });
          }}>
          {dir ? <Folder /> : <File />}<span>{fileName(path)}</span><small>{s.machine} · {[...labels].join(" · ")}</small></button>)}
    </details>}
    {!!handovers.length && <details className="pc-file-section pc-deliveries"><summary>{t("Room 交付物", "Room deliverables")} · {handovers.length}</summary>
      {handovers.map((row, i) => <button className="pc-choice" key={i} title={row.label} onClick={() => ctx.actions.room(row.group)}>
        <ArrowUpRight /><span>{row.label}</span><small>{row.name} · Room</small></button>)}
    </details>}
    {!!documents.length && <details className="pc-file-section"><summary>Overleaf · {documents.length}</summary>
      {documents.map(({session:s})=><button key={s.key} className="pc-choice" onClick={() => ctx.actions.open(s.key)}>
        <BookOpen /><span>{s.overleaf}</span><small>{t("关联会话", "Linked session")} · {s.title}</small></button>)}
    </details>}
  </>;
}
