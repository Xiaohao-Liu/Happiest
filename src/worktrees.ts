import { workspaceStorage as localStorage } from "./workspace-storage";
import { invoke } from "./native";
import { useSyncExternalStore } from "react";
import { readPreference } from "./preferences";

/** A session that works in its own linked git worktree. Paths are on the session's machine. */
export type WorktreeRecord = { repo: string; path: string; branch: string; startRef: string; startCommit: string };
/** Git facts kept per session: the worktree, if any, and HEAD when the session started (the review base). */
export type SessionGit = { worktree?: WorktreeRecord; startHead?: string; repo?: string };
export type RepositoryInfo = {
  repo: true; root: string; mainRoot: string; linked: boolean; head: string | null; branch: string | null;
  branches: string[]; remotes: string[];
} | { repo: false };
export type WorktreeCheck = {
  exists: boolean; reason?: string; branch?: string | null; changes?: string[]; changeCount?: number;
  unmerged?: { commit: string; subject: string }[]; unmergedCount?: number; base?: string | null;
};
export type WorktreeStatusInfo = { repo: boolean; branch?: string | null; dirty?: number; ahead?: number | null; behind?: number | null; base?: string | null };

const storageKey = "happiest.sessionGit";
let records: Record<string, SessionGit> = readPreference(storageKey, {});
const listeners = new Set<() => void>();

function save(next: Record<string, SessionGit>) {
  records = next;
  try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Records are rebuilt when the session starts again. */ }
  for (const listener of listeners) listener();
}

export function sessionGit(key: string): SessionGit | undefined {
  return records[key];
}

export function rememberSessionGit(key: string, value: SessionGit | undefined) {
  if (!value || (!value.worktree && !value.startHead)) return;
  save({ ...records, [key]: value });
}

export function forgetSessionGit(keys: string[]) {
  if (!keys.some((key) => key in records)) return;
  const next = { ...records };
  for (const key of keys) delete next[key];
  save(next);
}

export function useSessionGit(key: string | undefined) {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    () => key ? records[key] : undefined);
}

/** The directory used for "group by folder": worktree sessions group under their repository. */
export function groupingDirectory(key: string, cwd: string) {
  return records[key]?.worktree?.repo ?? cwd;
}

export async function gitTools<T>(machineId: string, operation: string, payload: Record<string, unknown>) {
  return invoke<T>("git_tools", { machineId, operation, payload });
}

/** Worktree names: letters, digits, dot, dash and underscore. Empty when the source has none of them. */
export function slugName(source: string) {
  const slug = source.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-").replace(/-{2,}/g, "-").replace(/^[-._]+|[-._]+$/g, "").replace(/\.lock$/, "").slice(0, 40)
    .replace(/[-._]+$/, "");
  return slug.includes("..") ? "" : slug;
}

/** A name derived from a role, or an agent name with the date and a short random suffix. */
export function worktreeName(source: string, fallback: string, now = new Date(), random = Math.random) {
  const slug = slugName(source);
  if (slug) return slug;
  const stamp = String(now.getMonth() + 1).padStart(2, "0") + String(now.getDate()).padStart(2, "0");
  return fallback + "-" + stamp + "-" + Math.floor(random() * 0x10000).toString(16).padStart(4, "0");
}

export function validWorktreeName(name: string) {
  return /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name) && !name.includes("..") && !name.endsWith(".lock");
}

/** Removal choices: removal is the default only when the worktree has nothing to lose. */
export function removalDefault(check: WorktreeCheck | null) {
  if (!check?.exists) return "keep" as const;
  return (check.changeCount ?? 0) > 0 || (check.unmergedCount ?? 0) > 0 ? "keep" as const : "delete" as const;
}

export function needsSecondConfirmation(check: WorktreeCheck | null, choice: "keep" | "delete") {
  return choice === "delete" && Boolean(check?.exists) && ((check?.changeCount ?? 0) > 0 || (check?.unmergedCount ?? 0) > 0);
}
