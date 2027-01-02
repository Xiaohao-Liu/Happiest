import { workspaceStorage as localStorage } from "./workspace-storage";
import { useSyncExternalStore } from "react";
import { invoke } from "./native";

const storageKey = "happiest.sessionOutputs";
const changeEvent = "happiest-session-outputs";
const limit = 800;

export type OutputTarget =
  | { kind: "web"; target: string; title?: string }
  | { kind: "file" | "directory"; target: string };
export type SessionOutput = OutputTarget & { session: string; openedAt: number };

let lastRaw: string | null | undefined;
let snapshot: SessionOutput[] = [];

function validOutput(value: SessionOutput) {
  if (!value || typeof value.session !== "string" || typeof value.target !== "string" ||
      !Number.isFinite(value.openedAt)) return false;
  if (value.kind === "web") {
    try {
      const url = new URL(value.target);
      return (url.protocol === "https:" || url.protocol === "http:") && value.target.length <= 8192;
    } catch { return false; }
  }
  return (value.kind === "file" || value.kind === "directory") &&
    value.target.startsWith("/") && !value.target.includes("\0") && value.target.length <= 4096;
}

function readOutputs() {
  const raw = localStorage.getItem(storageKey);
  if (raw === lastRaw) return snapshot;
  lastRaw = raw;
  try {
    const saved: unknown = JSON.parse(raw ?? "[]");
    snapshot = Array.isArray(saved) ? saved.filter(validOutput).slice(0, limit) : [];
  } catch { snapshot = []; }
  return snapshot;
}

function writeOutputs(entries: SessionOutput[]) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(entries));
    window.dispatchEvent(new Event(changeEvent));
  } catch (error) {
    console.warn("Could not save session outputs", error);
  }
}

function subscribe(callback: () => void) {
  const onStorage = (event: StorageEvent) => { if (!event.key || event.key === storageKey) callback(); };
  window.addEventListener("storage", onStorage);
  window.addEventListener(changeEvent, callback);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(changeEvent, callback);
  };
}

export function useSessionOutputs() {
  return useSyncExternalStore(subscribe, readOutputs);
}

export function outputKey(output: SessionOutput) {
  return JSON.stringify([output.session, output.kind === "web" ? "web" : "path", output.target]);
}

export function removeSessionOutput(output: SessionOutput) {
  const key = outputKey(output);
  writeOutputs(readOutputs().filter((entry) => outputKey(entry) !== key));
}

export function rememberOutput(session: string, target: OutputTarget) {
  const previous = readOutputs();
  let entry = { ...target, session, openedAt: Math.max(Date.now(), (previous[0]?.openedAt ?? 0) + 1) };
  if (!validOutput(entry)) return;
  if (entry.kind === "web") {
    const href = new URL(entry.target).href;
    const saved = previous.find((old) => old.kind === "web" && old.session === session && new URL(old.target).href === href);
    entry = { ...entry, target: saved?.target ?? href, title: entry.title || (saved?.kind === "web" ? saved.title : undefined) };
  }
  const key = outputKey(entry);
  writeOutputs([entry, ...previous.filter((old) => outputKey(old) !== key)].slice(0, limit));
}

export function setOutputTitle(session: string, url: string, value: string) {
  const title = value.trim().slice(0, 256);
  if (!title) return;
  let href: string;
  try { href = new URL(url).href; } catch { return; }
  const previous = readOutputs();
  const index = previous.findIndex((item) => item.kind === "web" && item.session === session && new URL(item.target).href === href);
  if (index < 0) return;
  const entry = previous[index];
  if (entry.kind === "web" && entry.title !== title) {
    const next = previous.slice();
    next[index] = { ...entry, title };
    writeOutputs(next);
  }
}

export function remapSessionOutputs(from: string, to: string) {
  const oldPrefix = JSON.stringify([from]).slice(0, -1) + ",";
  const newPrefix = JSON.stringify([to]).slice(0, -1) + ",";
  const previous = readOutputs();
  if (!previous.some(({ session }) => session.startsWith(oldPrefix))) return;
  const entries = new Map<string, SessionOutput>();
  for (const entry of previous) {
    const remapped = entry.session.startsWith(oldPrefix)
      ? { ...entry, session: newPrefix + entry.session.slice(oldPrefix.length) } : entry;
    const key = outputKey(remapped);
    if (!entries.has(key)) entries.set(key, remapped);
  }
  writeOutputs([...entries.values()]);
}

export async function pruneMissingOutputs(machineId: string, entries: SessionOutput[], macSessionId?: string, signal?: AbortSignal) {
  const files = entries.filter(({ kind }) => kind !== "web");
  const paths = [...new Set(files.map(({ target }) => target))];
  const missing = new Set<string>();
  try {
    for (let offset = 0; offset < paths.length && !signal?.aborted; offset += 32) {
      const batch = paths.slice(offset, offset + 32);
      const result = await (macSessionId
        ? invoke<string[]>("lan_phone_call", { request: {
          op: "mac_files", args: { sessionId: macSessionId, action: { kind: "missingPaths", paths: batch } },
        } })
        : invoke<string[]>("remote_missing_paths", { machineId, paths: batch }));
      for (const path of result) missing.add(path);
    }
  } finally {
    if (!signal?.aborted && missing.size) removeCheckedOutputs(files, missing);
  }
}

function removeCheckedOutputs(files: SessionOutput[], missing: Set<string>) {
  const checked = new Map(files.filter(({ target }) => missing.has(target)).map((item) => [outputKey(item), item.openedAt]));
  const previous = readOutputs();
  const remaining = previous.filter((entry) => checked.get(outputKey(entry)) !== entry.openedAt);
  if (remaining.length !== previous.length) writeOutputs(remaining);
}
