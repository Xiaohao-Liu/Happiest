import { useSyncExternalStore } from "react";
import type { JumpPlace } from "./jump-search";
import { endpointId, machineName, type Profile } from "./machines";
import type { TiedGroup } from "./tied-sessions";
import { uiText } from "./ui-language";
import { hosted } from "./workspace-client";
import { sessionGit } from "./worktrees";

type SessionRef = { key: string; title: string; machineId: string; spaceId: string; machineLabel: string };
export type SettingsPage = "general" | "workspace" | "sessions" | "machines" | "sync" | "plugins" | "shortcuts" | "about";

const pages: [SettingsPage, string, string][] = [["general", "通用", "General"], ["workspace", "工作区", "Workspace"], ["sessions", "会话", "Sessions"], ["machines", "机器", "Machines"],
    ["sync", "局域网同步", "LAN sync"], ["plugins", "插件", "Plugins"], ["shortcuts", "快捷键", "Shortcuts"], ["about", "关于", "About"]];

export const settingsPages = () => hosted() ? pages.filter(([key]) => key !== "sync") : pages;

/** Places other than sessions that ⌘T can jump to. Keys: space ID, Tied group ID, machine ID, session key (worktree),
 * plugin name and settings page. */
export function jumpPlaces({ spaces, ties, machines, sessions, plugins }: {
  spaces: { id: string; name: string }[]; ties: TiedGroup[]; machines: Profile[]; sessions: SessionRef[];
  plugins: { experiments: boolean; todos: boolean; overleaf: boolean };
}): JumpPlace[] {
  const byKey = new Map(sessions.map((session) => [session.key, session]));
  const places: JumpPlace[] = spaces.map((space) => ({ kind: "space", key: space.id, title: space.name, spaceId: space.id }));
  for (const group of ties) {
    const members = group.members.map((member) => ({ member, session: byKey.get(member.key) }));
    const first = members.find(({ session }) => session)?.session;
    if (!first) continue;
    const roles = members.map(({ member, session }) => member.role.trim() || session?.title || "").filter(Boolean);
    places.push({ kind: "tied", key: group.id, title: group.external?.name || roles.slice(0, 3).join(" · ") || "Tied",
      detail: first.machineLabel + " · " + uiText(`${group.members.length} 个成员`, `${group.members.length} members`),
      keywords: [...roles, ...group.tags], machineId: first.machineId, spaceId: first.spaceId });
  }
  for (const machine of machines) {
    places.push({ kind: "machine", key: endpointId(machine), title: machineName(machine), detail: machine.host, keywords: [machine.host], machineId: endpointId(machine) });
  }
  for (const session of sessions) {
    const worktree = sessionGit(session.key)?.worktree;
    if (!worktree) continue;
    const name = worktree.path.split("/").at(-1) ?? worktree.branch;
    places.push({ kind: "worktree", key: session.key, title: name, detail: worktree.branch + " · " + session.title,
      keywords: [worktree.branch, worktree.repo], machineId: session.machineId, spaceId: session.spaceId });
  }
  if (plugins.experiments) places.push({ kind: "plugin", key: "experiments", title: uiText("实验看板", "Experiment board"), keywords: ["experiments", "实验"] });
  if (plugins.todos) places.push({ kind: "plugin", key: "todos", title: "Todos", keywords: [uiText("计划", "plan")] });
  if (plugins.overleaf) places.push({ kind: "plugin", key: "overleaf", title: "Overleaf", detail: uiText("当前会话的 Overleaf 项目", "Overleaf project of this session") });
  for (const [key, zh, en] of settingsPages()) places.push({ kind: "settings", key, title: uiText("设置 → " + zh, "Settings → " + en), keywords: [zh, en, "settings", "设置"] });
  return places;
}

// The name typed in ⌘T for "New session: <name>", shown and editable in the new session form.
let pendingName = "";
const listeners = new Set<() => void>();
export function setNewSessionName(name: string) { pendingName = name; for (const listener of listeners) listener(); }
export function takeNewSessionName() { const name = pendingName.trim(); setNewSessionName(""); return name; }
export function useNewSessionName() {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => pendingName);
}

export function SessionNameField() {
  const name = useNewSessionName();
  return <label>{uiText("会话名称", "Session name")}
    <input maxLength={100} value={name} placeholder={uiText("可选，留空使用 CLI 的标题", "Optional, the CLI title is used when empty")}
      onChange={(event) => setNewSessionName(event.target.value)} />
  </label>;
}
