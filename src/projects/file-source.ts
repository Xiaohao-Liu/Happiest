import type { RemoteEntry } from "../file-preview-panel";
import { readPreviewBytes } from "../markdown-preview";
import { invoke } from "../native";
import type { OverviewSession } from "../overview-data";
import { uiText as t } from "../ui-language";
import { viewOnlyWorkspace, workspaceState } from "../workspace-client";
import { fileVersion, sessionIdentity, validPath, within, type ProjectFile } from "./model";
import type { ProjectSource } from "./types";

type Directory = { path: string; root?: string | null; entries: RemoteEntry[]; partial: boolean; next?: string };
type Browse = { kind: "directory"; value: Directory } | { kind: "file"; value: RemoteEntry };
export const limit = 24 * 1024 * 1024;
export const sizeLabel = (n: number | null) => n == null ? "—" : n < 1024 ? n + " B" : n < 1048576 ?
  (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(1) + " MB";
export const fileChanged = () => Error(t("文件或来源已变化，请刷新后重新核对。", "The file or its source changed. Refresh and review it again."));
export function checkAccess(source: ProjectSource, s: OverviewSession, path: string) {
  if (!source.active || !source.writable || viewOnlyWorkspace() || !workspaceState().online || s.offline || s.exited ||
      !s.machineId || !s.cwd || !within(path, s.cwd) || (s.paired && !source.resources.pairedReady))
    throw Error(t("无法访问。请检查会话、工作区权限和目录范围。", "Check session, workspace permissions and directory scope."));
  const fresh = source.sessions().find(item => item.key === s.key);
  if (!fresh || fresh.offline || fresh.exited || fresh.cwd !== s.cwd || sessionIdentity(fresh) !== sessionIdentity(s)) throw fileChanged();
}
function paired<T>(s: OverviewSession, action: object) {
  return invoke<T>("lan_phone_call", { request: { op: "mac_files", args: { sessionId: s.id, action } } });
}

export async function directoryPage(s: OverviewSession, path: string, cursor?: string) {
  if (!s.cwd || !within(path, s.cwd)) throw fileChanged();
  const directory = s.paired ? await paired<Directory>(s, { kind: "projectList", path, cursor }) :
    await invoke<Directory>("remote_directory", { machineId: s.machineId, root: s.cwd, path, cursor });
  // The platform may canonicalize e.g. /tmp to /private/tmp. Keep UI references
  // relative to the session root while checking every returned child.
  const canonical = directory.root || s.cwd;
  if (!validPath(canonical) || !within(directory.path, canonical) || directory.path !== remap(path, s.cwd, canonical)) throw fileChanged();
  const entries = directory.entries.map(e => {
    if (!e.name || e.name.includes("/") || !within(e.path, directory.path) || e.path !== directory.path.replace(/\/$/, "") + "/" + e.name)
      throw fileChanged();
    return { ...e, path: remap(e.path, canonical, s.cwd!) };
  });
  return { ...directory, path, entries };
}
function remap(path: string, root: string, to: string) {
  return path === root ? to : to.replace(/\/$/, "") + "/" + path.slice(root.length).replace(/^\/+/, "");
}

export function reference(s: OverviewSession, e: RemoteEntry): ProjectFile {
  if (e.kind !== "file" || !s.cwd || !within(e.path, s.cwd)) throw fileChanged();
  return { owner: s.key, instance: sessionIdentity(s), root: s.cwd, path: e.path, size: e.size, modifiedAt: e.modifiedAt };
}
export async function inspect(s: OverviewSession, f: ProjectFile) {
  if (sessionIdentity(s) !== f.instance || f.root !== s.cwd || !within(f.path, f.root)) throw fileChanged();
  const entry = s.paired ? await paired<Browse>(s, { kind: "projectBrowse", path: f.path }) :
    await invoke<Browse>("remote_browse_path", { machineId: s.machineId, root: f.root, path: f.path, base: f.root });
  if (entry.kind !== "file") throw fileChanged();
  let path = entry.value.path;
  if (path !== f.path) {
    // Only accept a different spelling when the session root itself is canonicalized.
    const listing = await directoryPage(s, f.root);
    if (!listing.root || remap(f.path, f.root, listing.root) !== path) throw fileChanged();
    path = f.path;
  }
  return reference(s, { ...entry.value, path });
}
export async function checkedBytes(s: OverviewSession, f: ProjectFile, check: () => void) {
  check();
  if (!s.machineId || f.size == null || f.size > limit) throw Error(t("只能预览 24 MB 以内且大小已知的文件。", "Preview requires a known size up to 24 MB."));
  if (fileVersion(f) !== fileVersion(await inspect(s, f))) throw fileChanged();
  return readInspected(s, f, check);
}
export async function readInspected(s: OverviewSession, f: ProjectFile, check: () => void) {
  check();
  if (!s.machineId || f.size == null || f.size > limit || f.root !== s.cwd || sessionIdentity(s) !== f.instance || !within(f.path, f.root)) throw fileChanged();
  const bytes = await readPreviewBytes({ machineId: s.machineId, root: f.root, macSessionId: s.paired ? s.id : undefined, project: true }, f.path);
  check();
  if (bytes.byteLength !== f.size || fileVersion(f) !== fileVersion(await inspect(s, f))) throw fileChanged();
  check();
  return bytes;
}
