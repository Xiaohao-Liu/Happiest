import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "./native";
import { readPreference } from "./preferences";
import { windowStorageKey } from "./multi-window";

export const overleaf = <T>(operation: { kind: string; [key: string]: unknown }) => invoke<T>("overleaf_ui", { operation });
export type OverleafAccount = { id: string; server: string; label: string };
export type OverleafChoice = { id: string; name: string };
export type OverleafBinding = { account: string; project: string; name: string; writable?: boolean; live?: boolean; url?: string };
type BindingStatus = { binding: OverleafBinding; pending?: number };
type BindingMap = Record<string, BindingStatus>;
export type ReviewBlock = { id: number; status: "pending" | "applied" | "rejected"; line?: number; before?: string; after?: string };
export type ReviewDecision = { kind: "approve" | "reject"; block?: number } | { kind: "edit"; block: number; text: string }
  | { kind: "verify" | "undo" };
export type UploadItem = { name: string; size: number; sha256: string; temporary?: string; status: "pending" | "applied" | "rejected" | "skipped" | "unconfirmed" };
export type DeletionItem = { path: string; description: string; directory?: boolean; descendants?: number;
  status: "pending" | "applied" | "rejected" | "skipped" | "unconfirmed" | "conflicted" };
export type Suggestion = { id: string; revision: string; author: string; description: string; path: string;
  blocks?: ReviewBlock[]; canUndo?: boolean; kind?: "upload" | "delete"; files?: UploadItem[]; deletions?: DeletionItem[];
  directory?: boolean; descendants?: number; error?: string; dismissed?: boolean; status: "pending" | "unconfirmed" | "conflicted" | "rejected" | "applied" };
export type OverleafTree = { lastApproval?: Suggestion | null; version: string; files: { path: string; text: boolean; directory?: boolean; blob?: string }[]; suggestions: Suggestion[] };
export type OverleafDocument = { version: string; text: string };
export type OverleafBuild = { version?: string; sourceVersion?: string; pdfRevision?: string; pdf?: string; stale: boolean; error?: string; log: string };

const rememberedKey = windowStorageKey("happiest.overleaf.selection");

export function projectKey(binding: OverleafBinding) {
  return JSON.stringify([binding.account, binding.project]);
}

export function useOverleaf(enabled: boolean, session?: string) {
  const version = useRef(0);
  const [bindings, setBindings] = useState<BindingMap>({});
  const [chooser, setChooser] = useState<string>();
  const [remembered, setRemembered] = useState(() => readPreference<Record<string, OverleafBinding>>(rememberedKey, {}));
  const [error, setError] = useState("");
  const [connected, setConnected] = useState(true);
  const refresh = useCallback(async () => {
    if (!enabled) return;
    const started = version.current;
    const result = await overleaf<BindingMap>({ kind: "bindings" });
    if (version.current !== started) return;
    setBindings((current) => {
      const next = Object.fromEntries(Object.entries(result).map(([id, status]) => [id, { ...status, pending: status.pending ?? current[id]?.pending }]));
      return JSON.stringify(current) === JSON.stringify(next) ? current : next;
    });
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let timer: number;
    async function poll() {
      try { await refresh(); if (active) setConnected(true); }
      catch { if (active) setConnected(false); }
      if (active) timer = window.setTimeout(poll, 2500);
    }
    void poll();
    return () => { active = false; window.clearTimeout(timer); };
  }, [enabled, refresh]);

  const active = session ? bindings[session]?.binding : undefined;
  return {
    active,
    bindings,
    connected,
    session,
    chooser,
    preferred: chooser ? remembered[chooser] : undefined,
    error,
    open() { setChooser(session); setError(""); },
    close() { setChooser(undefined); },
    async start(account: string, project: string) {
      if (!chooser) return;
      const selected = chooser;
      const binding = await overleaf<OverleafBinding>({ kind: "start", session: selected, account, project });
      version.current++;
      setBindings((current) => ({ ...current, [selected]: { binding } }));
      setRemembered((current) => {
        const next = { ...current, [selected]: binding };
        localStorage.setItem(rememberedKey, JSON.stringify(next));
        return next;
      });
      setChooser(undefined);
    },
    async exit(target = session) {
      if (!target) return;
      try {
        await overleaf({ kind: "exit", session: target });
        version.current++;
        setBindings((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== target)));
        setChooser(undefined);
      } catch (failure) { setError(String(failure)); }
    },
  };
}

export type OverleafController = ReturnType<typeof useOverleaf>;
