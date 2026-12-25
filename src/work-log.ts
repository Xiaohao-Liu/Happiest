import { useEffect, useState } from "react";
import { invoke, macTerminal } from "./native";
import { uiText as t } from "./ui-language";

// Each operation has its own key. A second workbench cannot overwrite an
// unrelated receipt with an older copy of the entire log.
export function shelf<T extends { id: string; at: number }>(name: string, limit: number, keep = (_row: T) => false) {
  const prefix = "happiest.work." + name + ".";
  function read(id: string): T | undefined {
    try {
      const row = JSON.parse(localStorage.getItem(prefix + id) ?? "null");
      return row?.id === id ? row : undefined;
    } catch { return undefined; }
  }
  function all() {
    return Object.keys(localStorage).filter(k => k.startsWith(prefix))
      .flatMap(k => read(k.slice(prefix.length)) ?? []).sort((a,b) => b.at - a.at);
  }
  function remove(id: string) {
    localStorage.removeItem(prefix + id);
    window.dispatchEvent(new Event(prefix));
  }
  // Group synchronous imports into a single retention pass and subscriber update.
  let depth = 0, changed = false;
  function publish() {
    if (!changed || depth) return;
    changed = false;
    for (const item of all().filter(item => !keep(item)).slice(limit)) localStorage.removeItem(prefix + item.id);
    window.dispatchEvent(new Event(prefix));
  }
  function put(row: T) {
    localStorage.setItem(prefix + row.id, JSON.stringify(row));
    changed = true;
    publish();
  }
  function batch(write: () => void) {
    depth++;
    try { write(); } finally { depth--; publish(); }
  }
  function useRows(enabled = true) {
    const [rows, set] = useState(() => enabled ? all() : []);
    useEffect(() => {
      if (!enabled) return;
      set(all());
      const update = (event: Event) => {
        if (event instanceof StorageEvent && !event.key?.startsWith(prefix)) return;
        set(all());
      };
      window.addEventListener(prefix, update);
      window.addEventListener("storage", update);
      return () => { window.removeEventListener(prefix, update); window.removeEventListener("storage", update); };
    }, [enabled]);
    return enabled ? rows : [];
  }
  return { read, all, remove, put, batch, useRows };
}

type State = "queued" | "uncertain" | "filled" | "confirmed";
export type Receipt = { id: string; at: number; key: string; text: string; source: string; state: State;
  error?: string; createdAt?: number | null; attempts?: number };
export const deliveries = shelf<Receipt>("delivery", 60, row => row.state === "queued" || row.state === "uncertain");
export function record(key: string, text: string, source: string, state: State, createdAt?: number | null) {
  const row = { id: crypto.randomUUID(), at: Date.now(), key, text, source, state, createdAt };
  deliveries.put(row);
  return row;
}
export function enqueue(key: string, text: string, createdAt?: number | null) {
  if (!text.trim() || text.length > 2400 || createdAt == null) throw Error(t("需要有效会话和 1–2400 字符。", "A live session and 1–2400 characters are required."));
  if (deliveries.all().some(r => r.key === key && r.text === text && (r.state === "queued" || r.state === "uncertain")))
    throw Error(t("已有相同指令，请检查投递记录。", "Already pending. Check the delivery log."));
  return record(key, text, "CLI", "queued", createdAt);
}
const active = new Set<string>();
export async function track<T>(key: string, text: string, source: string, run: () => Promise<T>, state: State = "filled") {
  const id = JSON.stringify([key, text]);
  if (active.has(id)) throw Error(t("正在投递", "Delivery in progress"));
  active.add(id);
  try {
    let receipt: Receipt;
    try { receipt = record(key, text, source, "uncertain"); }
    catch { return await run(); } // History quota must not prevent an explicit paste.
    try {
      const result = await run();
      try { deliveries.put({ ...receipt, state }); } catch { /* Leave the claim uncertain. */ }
      return result;
    } catch (error) {
      try { deliveries.put({ ...receipt, error: String(error).slice(0, 400) }); } catch { /* Preserve the original error. */ }
      throw error;
    }
  } finally { active.delete(id); }
}

type Target = { createdAt?: number | null; machineId: string; id: string; paired: boolean; idle: boolean };
export async function drain(lookup: (key: string) => Target | undefined) {
  const rows = deliveries.all();
  const waiting = rows.filter(r => r.state === "queued").reverse();
  const visited = new Set<string>();
  for (const r of waiting) {
    if (visited.has(r.key)) continue;
    visited.add(r.key);
    const target = lookup(r.key);
    if (deliveries.read(r.id)?.state !== "queued") continue;
    if (Date.now() - r.at > 86400000 || (target && target.createdAt !== r.createdAt)) {
      deliveries.put({ ...r, state: "uncertain", error: t("会话已变化或超过 24 小时，未自动重试。", "Session changed or expired after 24 hours.") });
      continue;
    }
    if (!target?.idle) continue;
    if (rows.some(item => item.key === r.key && item.state === "uncertain" && item.attempts)) continue;
    // Claim before touching the PTY. A crash or unknown response must never replay the paste.
    const claimed: Receipt = { ...r, attempts: (r.attempts ?? 0) + 1, state: "uncertain" };
    deliveries.put(claimed);
    try {
      const args = { sessionId: target.id, text: r.text };
      const filled = target.paired ? await macTerminal<boolean>("stageRotation", args)
        : await invoke<boolean>("terminal_auto_tied", { ...args, machineId: target.machineId });
      deliveries.put({ ...claimed, state: filled ? "filled" : "queued" });
    } catch (error) { deliveries.put({ ...claimed, error: String(error).slice(0, 400) }); }
  }
}
export function useDeliveryQueue(lookup: (key: string) => Target | undefined) {
  const [context] = useState(() => ({ lookup }));
  context.lookup = lookup;
  useEffect(() => {
    const tick = () => {
      if (navigator.locks) void navigator.locks.request("happiest-delivery", { ifAvailable: true },
        lock => lock ? drain(context.lookup) : undefined).catch(() => {});
    };
    const timer = setInterval(tick, 6000);
    return () => clearInterval(timer);
  }, [context]);
}

export type ReviewItem = { label: string; note: string; result?: "accept" | "return"; reason?: string };
type Batch = { id: string; at: number; key: string; page: string; items: ReviewItem[]; source: string; instruction: string };
export const reviews = shelf<Batch>("review", 24, batch => batch.items.some(i => i.result !== "accept"));
export function reviewBatch(key: string, source: string, page: string, instruction: string, items: ReviewItem[]) {
  const id = crypto.randomUUID();
  try { reviews.put({ id, at: Date.now(), key, source, page, instruction, items }); return id; }
  catch { return undefined; } // A history write must not turn a successful paste into a retry.
}
export function corrections(batch: Batch) {
  const lines = batch.items.flatMap((item, i) => item.result !== "return" ? [] :
    [`#${i+1} ${item.label} · ${item.note}\n${item.reason || ""}`]);
  return lines.length ? [t("仅返工下列批注，先前要求仅用作定位参考。", "Rework only the listed annotations. Earlier requirements are for context only."),
    batch.page, ...lines, batch.instruction.match(/(?:\/|~\/)[^\n]*?request\.md/)?.[0],
    batch.source === "Overleaf" ? t("核对项目 ID 后用 propose 提交修改建议，等待审批。", "Verify the project ID, use propose and wait for approval.") : ""].filter(Boolean).join("\n") : "";
}
