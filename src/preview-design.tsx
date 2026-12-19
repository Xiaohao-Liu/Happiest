import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { Copy, Crosshair, MousePointer2, Send, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AnnotationNumber, type AnnotationAnchor } from "./preview-annotation-notes";
import { localPreviewDelivery, limitDesignScreenshots, type DesignDelivery, type DesignItem } from "./dia-design";
import { htmlPagePath } from "./html-page";
import { DesignTargetPicker } from "./design-target-picker";
import type { DesignTarget } from "./design-targets";
import { invoke } from "./native";
import { useSpaceVisibility } from "./retained-space";
import { getUiLanguage, uiText } from "./ui-language";
import { shortcutAria, shortcutText, usePreviewBinding } from "./workbench-shortcuts";

/** One element in the preview's design list. `uid` only identifies the row in Happiest. */
export type PreviewDesignItem = DesignItem & { uid: string; page?: string; pickedId?: number };
type AnchorUpdate = { anchors: AnnotationAnchor[]; clicked: string | null };
type Picked = Omit<DesignItem, "note" | "shot"> & { id: number };

const storagePrefix = "happiest.previewDesign.";
const maxItems = 20;
const keepFor = 14 * 24 * 3600_000;

/** Reads the list saved for one preview tab, dropping anything malformed. Old lists from closed tabs are pruned. */
export function readSavedDesign(storage: Pick<Storage, "getItem" | "removeItem" | "key" | "length">, key: string, now = Date.now()): PreviewDesignItem[] {
  for (let index = storage.length - 1; index >= 0; index--) {
    const name = storage.key(index);
    if (!name?.startsWith(storagePrefix) || name === storagePrefix + key) continue;
    try { if (now - (JSON.parse(storage.getItem(name) ?? "{}").at ?? 0) > keepFor) storage.removeItem(name); } catch { storage.removeItem(name); }
  }
  try {
    const saved = JSON.parse(storage.getItem(storagePrefix + key) ?? "null");
    if (!Array.isArray(saved?.items)) return [];
    return saved.items.slice(0, maxItems).flatMap((item: Record<string, unknown>) => typeof item?.selector === "string" && typeof item.html === "string"
      ? [{ uid: crypto.randomUUID(), selector: item.selector, html: item.html, truncated: item.truncated === true, tag: String(item.tag ?? ""),
        page: typeof item.page === "string" ? item.page : undefined, note: String(item.note ?? "").slice(0, 600), styles: item.styles && typeof item.styles === "object" ? item.styles as Record<string, string> : {},
        rect: item.rect && typeof item.rect === "object" ? item.rect as DesignItem["rect"] : { x: 0, y: 0, width: 0, height: 0 },
        shot: typeof item.shot === "string" && item.shot.startsWith("data:image/png;base64,") ? item.shot : null }]
      : []);
  } catch {
    return [];
  }
}

/** Saves the list; when screenshots do not fit in storage, the requests are kept without them. */
export function saveDesign(storage: Pick<Storage, "setItem" | "removeItem">, key: string, items: PreviewDesignItem[], now = Date.now()) {
  if (!items.length) { storage.removeItem(storagePrefix + key); return; }
  const strip = (withShots: boolean) => JSON.stringify({ at: now, items: items.map(({ uid: _uid, pickedId: _pickedId, ...item }) => withShots ? item : { ...item, shot: null }) });
  try { storage.setItem(storagePrefix + key, strip(true)); } catch {
    try { storage.setItem(storagePrefix + key, strip(false)); } catch { /* Storage is full; the list stays in memory. */ }
  }
}

/** The batch sent to a workbench, in the same shape as a Dia batch. */
export function previewDesignBatch(target: string, page: { url: string; title?: string }, items: PreviewDesignItem[]) {
  const path = htmlPagePath(page.url);
  return { target, page: { url: path ? "" : page.url, title: page.title ?? "", ...(path ? { path } : {}) }, items: items.map(({ uid: _uid, page: _page, pickedId: _pickedId, ...item }) => item) };
}

export function defaultTarget(targets: DesignTarget[], current: string) {
  return targets.some(({ key }) => key === current) ? current : targets.find(({ focused }) => focused)?.key ?? targets[0]?.key ?? "";
}

/** Design mode for one web preview: the page script highlights and reads elements, the list lives here. */
export function usePreviewDesign({ id, ready, storageKey, address, title, surfaceVisible, surface }: {
  id: string; ready: boolean; storageKey: string; address: string; title?: string; surfaceVisible: () => boolean; surface: () => HTMLDivElement | null;
}) {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [items, setItems] = useState<PreviewDesignItem[]>(() => readSavedDesign(localStorage, storageKey).map((item) => ({ ...item, page: item.page || address })));
  const [selected, setSelected] = useState("");
  const [editing, setEditing] = useState("");
  const editor = useRef({ editing, items, busy: false });
  const lastNoteBounds = useRef("");
  const jump = useRef("");
  const queued = useRef<PreviewDesignItem[]>(items);
  const pageItems = items.filter((item) => item.page === address);
  const selectedOnPage = pageItems.some(({ uid }) => uid === selected) ? selected : pageItems[0]?.uid ?? "";
  const marks = JSON.stringify(pageItems.map(({ uid, selector, pickedId }, index) => ({ key: uid, selector, pickedId, number: index + 1 })));
  const currentEdit = pageItems.some(({ uid }) => uid === editing) ? editing : "";
  const pendingNotes = pageItems.some(({ note }) => !note.trim());
  const [targets, setTargets] = useState<DesignTarget[]>([]);
  const [target, setTarget] = useState("");
  const [status, setStatus] = useState("");
  const [manualInstruction, setManualInstruction] = useState("");
  const [copied, setCopied] = useState<PreviewDesignItem[]>([]);
  const prepared = useRef<{ target: string; address: string; items: PreviewDesignItem[]; delivery: DesignDelivery } | null>(null);
  const [busy, setBusy] = useState(false);
  const [capturing, setCapturing] = useState(0);
  const [closing, setClosing] = useState(false);
  editor.current = { editing: currentEdit, items: pageItems, busy };
  const visible = useSpaceVisibility();
  const run = useRef(0);
  const modeChange = useRef(Promise.resolve<unknown>(undefined));
  const screenshots = useRef(Promise.resolve());
  const binding = usePreviewBinding("previewDesign");
  const call = <T,>(action: string, extra: Record<string, unknown> = {}) => invoke<T>("web_preview_design", { id, action, ...extra });

  useEffect(() => { saveDesign(localStorage, storageKey, items); }, [storageKey, items]);
  function setDrafts(next: PreviewDesignItem[]) {
    setCopied([]);
    prepared.current = null;
    queued.current = next;
    setItems(next);
  }
  function changePicking<T,>(action: "start" | "stop" | "clear" | "annotations", extra?: Record<string, unknown>) {
    const next = modeChange.current.catch(() => {}).then(() => call<T>(action, extra));
    modeChange.current = next;
    return next;
  }

  useEffect(() => () => {
    run.current++;
    void changePicking("clear").catch(() => {});
  }, [id]);

  useEffect(() => {
    if (!open || !ready || !visible || document.hidden || marks === "[]") {
      hideNote();
      if (ready && (!open || !visible)) void changePicking("clear").catch(() => {});
      else if (ready) void changePicking("annotations", { annotations: { marks: [], dark: true } }).catch(() => {});
      return;
    }
    let cancelled = false;
    let timer = 0;
    let lastLayout = "";
    const currentMarks = JSON.parse(marks);
    async function position() {
      await modeChange.current.catch(() => {});
      if (cancelled) return;
      if (!document.hidden) {
        const destination = jump.current;
        jump.current = "";
        const annotations = { marks: currentMarks, selected: selectedOnPage || null, editing: currentEdit || null, jump: destination || null,
          dark: document.documentElement.dataset.theme !== "light" };
        const layout = JSON.stringify({ ...annotations, jump: null });
        let next = !destination && layout === lastLayout
          ? await call<AnchorUpdate | null>("anchors").catch(() => null) : null;
        if (!next && !cancelled) {
          next = await changePicking<AnchorUpdate>("annotations", { annotations }).catch(() => null);
          lastLayout = next ? layout : "";
        }
        if (cancelled) return;
        if (next?.clicked && currentMarks.some(({ key }: { key: string }) => key === next.clicked)) {
          setSelected(next.clicked);
          setEditing(next.clicked);
        }
        if (next) positionNote(next.anchors);
      }
      timer = window.setTimeout(position, 180);
    }
    void position();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [id, ready, open, visible, marks, selectedOnPage, currentEdit]);

  function hideNote() {
    if (!lastNoteBounds.current) return;
    lastNoteBounds.current = "";
    void call("note_layout").catch(() => {});
  }

  function positionNote(anchors: AnnotationAnchor[]) {
    const { editing, items, busy } = editor.current;
    const area = surface();
    const index = items.findIndex(({ uid }) => uid === editing);
    if (!area || index < 0 || busy || !surfaceVisible() || document.querySelector("dialog:modal, .todos-panel:popover-open")) {
      hideNote();
      return;
    }
    const areaRect = area.getBoundingClientRect();
    const width = Math.floor(Math.min(220, areaRect.width - 12));
    const height = 113;
    if (width < 95 || areaRect.height < height + 8) { hideNote(); return; }
    const anchor = anchors.find(({ key }) => key === editing);
    if (anchor?.found && anchor.y === null) { hideNote(); return; }
    const x = anchor?.x ?? 0;
    const right = x + (anchor?.width ?? 0);
    const left = areaRect.width - right >= width + 8 ? right + 8 : x >= width + 8 ? x - width - 8 : areaRect.width - width - 6;
    const top = Math.max(4, Math.min(anchor?.y ?? 4, areaRect.height - height - 4));
    const noteBounds = { x: Math.round(Math.max(0, areaRect.left + left)), y: Math.round(Math.max(0, areaRect.top + top)), width, height };
    const item = items[index];
    const noteInput = { key: item.uid, number: index + 1, selector: item.selector, note: item.note,
      dark: document.documentElement.dataset.theme !== "light", language: getUiLanguage() };
    const layout = JSON.stringify([noteBounds, item.uid, index, noteInput.dark, noteInput.language]);
    if (layout === lastNoteBounds.current) return;
    lastNoteBounds.current = layout;
    void call("note_layout", { noteBounds, noteInput }).catch(() => { if (lastNoteBounds.current === layout) lastNoteBounds.current = ""; });
  }

  useEffect(() => {
    const stop = listen<{ id: string; key: string; action: string; note: string }>("preview-note-change", ({ payload }) => {
      if (payload.id !== id || !queued.current.some(({ uid }) => uid === payload.key)) return;
      if (payload.action === "note_edit") {
        setDrafts(queued.current.map((item) => item.uid === payload.key ? { ...item, note: payload.note } : item));
      } else {
        setEditing((current) => current === payload.key ? "" : current);
        hideNote();
        if (payload.action === "note_delete") setDrafts(queued.current.filter(({ uid }) => uid !== payload.key));
      }
    }, { target: getCurrentWebview().label });
    void stop.catch(() => {});
    return () => { void stop.then((remove) => remove()).catch(() => {}); hideNote(); };
  }, [id]);

  async function loadTargets() {
    const listed = await call<DesignTarget[]>("targets").catch(() => []);
    const valid = Array.isArray(listed) ? listed.filter((item) => typeof item?.key === "string" && typeof item.title === "string") : [];
    setTargets(valid);
    setTarget((current) => defaultTarget(valid, current));
  }

  function stopPicking() {
    run.current++;
    setPicking(false);
    void changePicking("stop").catch(() => {});
  }

  useEffect(() => {
    if (!picking) return;
    if (!visible || items.length >= maxItems) { stopPicking(); return; }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.isComposing || event.defaultPrevented || !surfaceVisible()) return;
      if (event.target instanceof Element && event.target.closest(".xterm")) return;
      event.preventDefault();
      stopPicking();
    }
    function onVisibility() {
      if (document.hidden) stopPicking();
    }
    window.addEventListener("keydown", escape);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("keydown", escape);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [picking, visible, items.length, id]);

  const lastAddress = useRef(address);
  useEffect(() => {
    if (lastAddress.current === address) return;
    lastAddress.current = address;
    setCopied([]);
    setManualInstruction("");
    setStatus("");
    jump.current = "";
    setEditing("");
    hideNote();
    stopPicking();
  }, [address]);

  async function startPicking() {
    if (!visible || items.length >= maxItems) return;
    const token = ++run.current;
    setPicking(true);
    setStatus("");
    try {
      await changePicking("start");
      while (token === run.current) {
        await new Promise((resolve) => window.setTimeout(resolve, 250));
        if (token !== run.current) return;
        const read = await call<{ items: Picked[]; picking: boolean } | null>("read");
        if (token !== run.current) return;
        // The page navigated: its script is gone, so arm the new page.
        if (!read) { await changePicking("start"); continue; }
        const next = [...queued.current];
        for (const { id: pickedId, ...element } of read.items) {
          const existing = next.find((item) => item.page === address && item.selector === element.selector);
          if (existing) { setSelected(existing.uid); setEditing(existing.uid); continue; }
          if (next.length >= maxItems) break;
          const uid = crypto.randomUUID();
          next.push({ ...element, uid, page: address, pickedId, note: "", shot: null });
          setSelected(uid);
          setEditing("");
          hideNote();
          setCapturing((count) => count + 1);
          screenshots.current = screenshots.current.then(async () => {
            const shot = await call<string | null>("shot", { item: pickedId }).catch(() => null);
            if (shot) setDrafts(queued.current.map((item) => item.uid === uid ? { ...item, shot } : item));
            setCapturing((count) => count - 1);
          });
        }
        if (next.length !== queued.current.length) setDrafts(next);
        if (read.items.length || !read.picking) break;
      }
    } catch {
      if (token === run.current) setStatus(uiText("未能读取网页元素，请刷新后重试。", "Could not read the element. Refresh and try again."));
    }
    if (token === run.current) stopPicking();
  }

  function toggle() {
    if (open) { stopPicking(); setEditing(""); hideNote(); setOpen(false); return; }
    setOpen(true);
    setStatus("");
    void loadTargets();
    if (ready) void startPicking();
  }

  async function deliver(action: "send" | "copy") {
    if (busy || capturing || pendingNotes || !pageItems.length || !target) return;
    stopPicking();
    setBusy(true);
    setEditing("");
    hideNote();
    setManualInstruction("");
    setCopied([]);
    const cached = prepared.current;
    const same = cached?.target === target && cached.address === address && cached.items.length === pageItems.length &&
      cached.items.every((item, index) => item === pageItems[index]);
    const submit = (batch: unknown) => localPreviewDelivery
      ? localPreviewDelivery({ batch, copyOnly: action === "copy" })
      : call<DesignDelivery | { expired: true }>(action, { batch });
    setStatus(action === "send" ? uiText("正在发送批注…", "Sending notes…")
      : same ? uiText("正在复制指令…", "Copying instruction…") : uiText("正在保存批注…", "Saving notes…"));
    try {
      let delivery: DesignDelivery | undefined;
      if (same && action === "copy") delivery = cached.delivery;
      else if (same && cached.delivery.preparedId) {
        const result = await submit({ target, preparedId: cached.delivery.preparedId });
        if (!("expired" in result)) delivery = { ...result, omittedShots: cached.delivery.omittedShots };
      }
      if (!delivery) {
        const limited = limitDesignScreenshots(pageItems);
        const omitted = pageItems.filter(({ shot }, index) => shot && !limited[index].shot).length;
        const result = await submit(previewDesignBatch(target, { url: address, title }, limited));
        if ("expired" in result) throw uiText("请重新保存批注。", "Save the notes again.");
        delivery = { ...result, omittedShots: result.omittedShots + omitted };
        prepared.current = { target, address, items: pageItems, delivery };
      }
      const warning = delivery.omittedShots
        ? uiText(` 有 ${delivery.omittedShots} 张截图超过大小限制，文字批注已保留。`, ` ${delivery.omittedShots} screenshots exceeded the size limit. Their notes were saved.`)
        : "";
      if (action === "copy") {
        try {
          await invoke("terminal_clipboard_write", { text: delivery.instruction });
          if (lastAddress.current === address) setCopied(pageItems.filter(item => queued.current.includes(item)));
          setStatus(uiText("已复制指令。粘贴到目标会话后按回车。", "Instruction copied. Paste it into the target session and press Enter.") + warning);
        } catch {
          setManualInstruction(delivery.instruction);
          setStatus(uiText("请手动复制下方指令，粘贴到目标会话后按回车。", "Copy the instruction below, paste it into the target session, and press Enter.") + warning);
        }
      } else if (delivery.filled) {
        setDrafts(queued.current.filter(item => !pageItems.includes(item)));
        setStatus(uiText("已写入要求，并在目标会话终端填入说明；按回车提交。", "Request written and filled into the target terminal; press Enter there to submit.") + warning);
      } else {
        setStatus(uiText("批注已保存，终端暂时无法填入。用「复制指令」手动提交。", "Notes saved. The terminal could not accept input. Use Copy instruction to submit manually.") + warning);
      }
    } catch (error) {
      setStatus(error instanceof Error ? error.message : typeof error === "string" ? error : uiText("未能保存批注。", "Could not save notes."));
    } finally {
      setBusy(false);
    }
  }

  /** Returns false the first time a preview with unsent requests is closed, and shows a warning instead. */
  function confirmClose() {
    stopPicking();
    setEditing("");
    hideNote();
    if (!items.length || closing) { saveDesign(localStorage, storageKey, []); return true; }
    setOpen(true);
    setClosing(true);
    return false;
  }

  // ⌥⇧D (from the app menu) toggles design mode in the preview the user is looking at.
  const toggleLatest = useRef(toggle);
  toggleLatest.current = toggle;

  const name = uiText("设计模式", "Design mode");
  const title_ = name + (binding ? " · " + shortcutText(binding) : "");
  function select(uid: string) {
    jump.current = uid;
    setSelected(uid);
    setEditing(uid);
  }
  const count = pageItems.length;
  return {
    confirmClose,
    stop: stopPicking,
    toggle: () => { if (surfaceVisible()) toggleLatest.current(); },
    button: <button type="button" className="icon-button preview-design-toggle" aria-pressed={open} disabled={!ready && !items.length}
      title={title_} aria-label={name} aria-keyshortcuts={shortcutAria(binding)} data-count={!open && items.length ? items.length : undefined}
      onClick={toggle}><MousePointer2 aria-hidden="true" /></button>,
    panel: open && <section className="preview-design" data-id={id} aria-label={name}>
      <header>
        <button type="button" className="preview-annotation-pick" aria-pressed={picking} disabled={!ready || busy || items.length >= maxItems}
          title={picking ? uiText("停止选择（Esc）", "Stop picking (Esc)") : uiText("选择元素", "Pick element")}
          onClick={() => picking ? stopPicking() : void startPicking()}>
          <Crosshair aria-hidden="true" />{picking ? uiText("选择中", "Picking") : uiText("选择元素", "Pick element")}
        </button>
        <strong>{uiText("批注", "Annotations")} {count || ""}</strong>
        <button type="button" className="icon-button" title={uiText("关闭设计模式", "Close design mode")}
          aria-label={uiText("关闭设计模式", "Close design mode")} onClick={toggle}><X aria-hidden="true" /></button>
      </header>
      {closing && items.length > 0 && <p className="preview-design-warning" role="alert">
        {uiText(`还有 ${items.length} 条批注未发送。再次关闭会丢弃它们。`, `${items.length} unsent. Close again to discard.`)}
      </p>}
      {count > 0 ? <ol aria-label={uiText("跳转到批注", "Jump to annotation")}>
        {pageItems.map((item, index) => <li key={item.uid}>
          <button type="button" aria-current={item.uid === selectedOnPage ? "true" : undefined}
            aria-label={uiText("跳转到批注 ", "Jump to annotation ") + (index + 1)} title={item.note || item.selector}
            onClick={() => select(item.uid)}>
            <AnnotationNumber>{index + 1}</AnnotationNumber>
            {item.shot && <img src={item.shot} alt="" />}
            <span>{item.note.trim() || item.selector}</span>
          </button>
        </li>)}
      </ol> : <p className="preview-design-empty">{uiText("点击网页元素添加批注。", "Click an element to add a note.")}</p>}
      <footer>
        <DesignTargetPicker targets={targets} value={target} onChange={setTarget} disabled={busy} />
        <button type="button" className="icon-button preview-design-copy" disabled={busy || capturing > 0 || pendingNotes || !count || !target}
          title={uiText("复制指令", "Copy instruction")} aria-label={uiText("复制指令", "Copy instruction")} onClick={() => void deliver("copy")}>
          <Copy aria-hidden="true" />
        </button>
        <button type="button" className="primary" disabled={busy || capturing > 0 || pendingNotes || !count || !target}
          title={pendingNotes ? uiText("先填写所有批注", "Write each annotation first") : undefined} onClick={() => void deliver("send")}>
          <Send aria-hidden="true" />{uiText("发送批注", "Send notes")}
        </button>
      </footer>
      {status && <p className="preview-design-status" role="status">{status}</p>}
      {copied.length > 0 && <div className="preview-design-choice">
        <button type="button" className="preview-design-keep" onClick={() => setCopied([])}>{uiText("保留批注", "Keep notes")}</button>
        <button type="button" className="preview-design-clear-copied" onClick={() => {
          setDrafts(queued.current.filter(item => !copied.includes(item)));
          setStatus(uiText("已清空复制的批注。", "Copied notes cleared."));
        }}>{uiText("清空已复制的批注", "Clear copied notes")}</button>
      </div>}
      {manualInstruction && <input className="preview-design-instruction" aria-label={uiText("批注指令", "Annotation instruction")}
        value={manualInstruction} readOnly onFocus={(event) => event.currentTarget.select()} />}
    </section>,
  };
}
