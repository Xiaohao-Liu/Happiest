import "../extensions/dia-browser/design-capture.js";
import { NoteAcceptance, type ReviewRef } from "./note-acceptance";
import { useDesignFloat } from "./preview-design-float";
import { Copy, Crosshair, PenLine, MousePointer2, Send, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AnnotationNumber, type AnnotationAnchor } from "./preview-annotation-notes";
import { designErrorMessage, localPreviewDelivery, limitDesignScreenshots, type DesignDelivery, type DesignItem } from "./dia-design";
import { htmlPagePath } from "./html-page";
import { DesignTargetPicker } from "./design-target-picker";
import type { DesignTarget } from "./design-targets";
import { useSessionFileDrop } from "./session-file-drop";
import { invoke } from "./native";
import { useSpaceVisibility } from "./retained-space";
import { getUiLanguage, uiText } from "./ui-language";
import { shortcutAria, shortcutText, usePreviewBinding } from "./workbench-shortcuts";

/** One element in the preview's design list. `uid` only identifies the row in Happiest. */
export type PreviewDesignItem = DesignItem & { uid: string; page?: string; pickedId?: number; receipt?: ReviewRef };
const media = (globalThis as typeof globalThis & { happiestDesignCapture: {
  reference: (file: File) => Promise<string>;
  extra: (tag: string, note: string, shot?: string) => DesignItem;
} }).happiestDesignCapture;
type AnchorUpdate = { hovered?: string; anchors: AnnotationAnchor[]; clicked: string | null };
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
      ? [{ uid: crypto.randomUUID(), receipt: item.receipt as ReviewRef | undefined, selector: item.selector, html: item.html, truncated: item.truncated === true, tag: String(item.tag ?? ""),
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
  if (!items.length) { storage.removeItem(storagePrefix + key); return true; }
  // Prefer pasted references over recapturable screenshots if storage is tight.
  for (const mode of ["all", "references", "text"]) {
    const saved = items.filter(item => mode !== "text" || item.tag !== "@reference")
      .map(({ uid: _uid, pickedId: _pickedId, ...item }) => mode === "all" || item.tag === "@reference" ? item : { ...item, shot: null });
    try { storage.setItem(storagePrefix + key, JSON.stringify({ at: now, items: saved })); return mode === "all"; }
    catch { /* Keep the complete list in memory. */ }
  }
  return false;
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
export function usePreviewDesign({ id, sourceSession, ready, storageKey, address, title, surfaceVisible, surface }: {
  id: string; sourceSession?: string; ready: boolean; storageKey: string; address: string; title?: string; surfaceVisible: () => boolean; surface: () => HTMLDivElement | null;
}) {
  const [expanded, setExpanded] = useState(false);
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [items, setItems] = useState<PreviewDesignItem[]>(() => readSavedDesign(localStorage, storageKey).map((item) => ({ ...item, page: item.page || address })));
  const [selected, setSelected] = useState("");
  const [editing, setEditing] = useState("");
  const sending = useRef(false);
  // The native child can queue two clicks before the busy state reaches it.
  const attempt = useRef(0);
  const jump = useRef("");
  const queued = useRef<PreviewDesignItem[]>(items);
  const order = (item: PreviewDesignItem) => item.tag === "@global" ? 0 : item.tag === "@reference" ? 1 : 2;
  const forPage = (list: PreviewDesignItem[]) => list.filter(item => item.page === address).sort((a, b) => order(a) - order(b));
  const pageItems = forPage(items);
  const brief = pageItems.find(item => item.tag === "@global");
  const references = pageItems.filter(item => item.tag === "@reference");
  const notes = pageItems.filter(item => !["@global", "@reference"].includes(item.tag ?? ""));
  const selectedOnPage = notes.some(({ uid }) => uid === selected) ? selected : notes[0]?.uid ?? "";
  const marks = JSON.stringify(notes.map(({ uid, selector, pickedId }, index) => ({ key: uid, selector, pickedId, number: index + 1 })));
  const currentEdit = notes.some(({ uid }) => uid === editing) ? editing : "";
  const missing = notes.findIndex(({ note }) => !note.trim());
  const pendingNotes = missing !== -1;
  const [targets, setTargets] = useState<DesignTarget[]>([]);
  const [target, setTarget] = useState("");
  const deliveryKey = () => JSON.stringify([target, attempt.current]);
  const [status, setStatus] = useState("");
  const [manualInstruction, setManualInstruction] = useState("");
  const [delivered, setDelivered] = useState(false);
  const [copied, setCopied] = useState<PreviewDesignItem[]>([]);
  const prepared = useRef<{ target: string; address: string; items: PreviewDesignItem[]; delivery: DesignDelivery } | null>(null);
  const [busy, setBusy] = useState(false);
  const [capturing, setCapturing] = useState(0);
  const [closing, setClosing] = useState(false);
  const [retain, setRetain] = useState(false);
  const visible = useSpaceVisibility();
  const run = useRef(0);
  const modeChange = useRef(Promise.resolve<unknown>(undefined));
  const screenshots = useRef(Promise.resolve());
  const binding = usePreviewBinding("previewDesign");
  const call = <T,>(action: string, extra: Record<string, unknown> = {}) => invoke<T>("web_preview_design", { id, action, ...extra });

  useEffect(() => {
    if (!saveDesign(localStorage, storageKey, items)) setStatus(storageWarning());
  }, [storageKey, items]);
  function storageWarning() {
    return uiText("存储空间不足，部分批注或图片仅保留在当前窗口。请先发送或复制。", "Storage full. Some notes or images are only in this window. Send or copy them first.");
  }
  function setDrafts(next: PreviewDesignItem[]) {
    setCopied([]);
    setManualInstruction("");
    setStatus("");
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
      if (open && ready && visible && !document.hidden) floating.position.current([]);
      else floating.hide();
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
        setHover(next?.hovered ?? "");
        if (next) floating.position.current(next.anchors);
      }
      timer = window.setTimeout(position, 180);
    }
    void position();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [id, ready, open, visible, marks, selectedOnPage, currentEdit, expanded, picking, address]);

  function changeTarget(value: string) {
    if (value === target || busy || !targets.some(entry => entry.key === value)) return;
    setTarget(value);
    setManualInstruction("");
    setCopied([]);
    setStatus("");
  }
  function clearDelivered() {
    if (busy || !copied.length) return;
    setDrafts(queued.current.filter(item => !copied.includes(item)));
    setStatus(delivered ? uiText("已清空已发送的批注。", "Sent notes cleared.") : uiText("已清空复制的批注。", "Copied notes cleared."));
  }

  const floating = useDesignFloat({
    id, address, surface, visible: open && ready && visible, editing: busy ? "" : currentEdit, notes,
    controls: expanded || !open ? undefined : {
      deliveryKey: deliveryKey(), count: pageItems.length, picking, canPick: items.length < maxItems, busy, capturing: capturing > 0,
      pending: pendingNotes, missing: missing + 1, targets, target, retain, status, manualInstruction, copied: !!copied.length, delivered,
    },
    onChange: ({ action, key, note, value }) => {
      if (busy || sending.current) return;
      if (action === "note_edit" || action === "note_close" || action === "note_delete") {
        if (key !== currentEdit) return;
        if (action === "note_edit") {
          setDrafts(queued.current.map(item => item.uid === key ? { ...item, note } : item));
        } else {
          setEditing("");
          if (action === "note_delete") setDrafts(queued.current.filter(item => item.uid !== key));
        }
        return;
      }
      if (expanded) return;
      switch (action) {
        case "note_pick": if (picking) stopPicking(); else void startPicking(); break;
        case "note_missing":
          if (notes[missing]) { stopPicking(); select(notes[missing].uid); }
          break;
        case "note_overview": setExpanded(true); void loadTargets(); break;
        case "note_reload": void loadTargets(); break;
        case "note_target": if (value) changeTarget(value); break;
        case "note_retain": setRetain(old => !old); break;
        case "note_keep": setCopied([]); break;
        case "note_clear": clearDelivered(); break;
        case "note_send":
        case "note_copy":
          if (value === deliveryKey()) void deliver(action === "note_send" ? "send" : "copy");
          break;
      }
    },
  });

  async function loadTargets() {
    const listed = await call<DesignTarget[]>("targets").catch(() => []);
    const valid = Array.isArray(listed) ? listed.filter((item) => typeof item?.key === "string" && typeof item.title === "string") : [];
    setTargets(valid);
    const source = sourceSession || await call<string | null>("source").catch(() => null);
    setTarget((current) => defaultTarget(valid, current || source || ""));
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
    stopPicking();
  }, [address]);

  async function startPicking() {
    if (!visible || items.length >= maxItems) return;
    setEditing("");
    const token = ++run.current;
    setPicking(true);
    setStatus("");
    try {
      await changePicking("start");
      while (token === run.current) {
        await new Promise((resolve) => window.setTimeout(resolve, 80));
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
          setEditing(uid);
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
    if (open) { stopPicking(); setEditing(""); floating.hide(); setOpen(false); return; }
    setOpen(true);
    setExpanded(!ready);
    setStatus("");
    void loadTargets();
    if (ready) void startPicking();
  }

  async function deliver(action: "send" | "copy" | "compose") {
    // A final edit and a send can arrive together before React commits the new draft.
    const pageItems = forPage(queued.current);
    if (busy || sending.current || capturing || !pageItems.length || !target ||
      pageItems.some(item => item.tag !== "@reference" && item.tag !== "@global" && !item.note.trim())) return;
    attempt.current++;
    sending.current = true;
    stopPicking();
    setBusy(true);
    setEditing("");
    setManualInstruction("");
    setCopied([]);
    const cached = prepared.current;
    const same = cached?.target === target && cached.address === address && cached.items.length === pageItems.length &&
      cached.items.every((item, index) => item === pageItems[index]);
    const submit = (batch: unknown) => localPreviewDelivery
      ? localPreviewDelivery({ batch, copyOnly: action !== "send", compose: action === "compose" })
      : call<DesignDelivery | { expired: true }>(action, { batch });
    setStatus(action === "send" ? uiText("正在发送批注…", "Sending notes…")
      : same && action === "copy" ? uiText("正在复制指令…", "Copying instruction…") : uiText("正在保存批注…", "Saving notes…"));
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
      if (action === "compose") {
        setStatus(uiText("已添加到目标输入框，可补充要求。批注已保留。", "Added to the target composer. Notes retained.") + warning);
      } else if (action === "copy") {
        try {
          await invoke("terminal_clipboard_write", { text: delivery.instruction });
          setDelivered(false);
          if (lastAddress.current === address) setCopied(pageItems.filter(item => queued.current.includes(item)));
          setStatus(uiText("已复制指令。粘贴到目标会话后按回车。", "Instruction copied. Paste it into the target session and press Enter.") + warning);
        } catch {
          setManualInstruction(delivery.instruction);
          setStatus(uiText("请手动复制下方指令，粘贴到目标会话后按回车。", "Copy the instruction below, paste it into the target session, and press Enter.") + warning);
        }
      } else if (delivery.filled) {
        if (!retain) setDrafts(queued.current.filter(item => !pageItems.includes(item)));
        else if (lastAddress.current === address) {
          const batch = delivery.reviewId;
          if (batch) {
            const retained = queued.current.map(item => {
              const index = pageItems.indexOf(item);
              return index < 0 ? item : { ...item, receipt: { batch, index } };
            });
            setDrafts(retained);
            setCopied(retained.filter(item => item.receipt?.batch === batch));
          } else setCopied(pageItems.filter(item => queued.current.includes(item)));
          setDelivered(true);
        }
        setStatus(uiText("已写入要求，并在目标会话终端填入说明；按回车提交。", "Request written and filled into the target terminal; press Enter there to submit.") + warning);
      } else {
        setManualInstruction(delivery.instruction);
        setStatus([uiText("批注已保存。", "Notes saved."), delivery.fillError,
          uiText("可重试或复制下方指令。", "Retry or copy the instruction below."), warning].filter(Boolean).join(" "));
      }
    } catch (error) {
      setStatus(designErrorMessage(error));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  /** Returns false the first time a preview with unsent requests is closed, and shows a warning instead. */
  function confirmClose() {
    stopPicking();
    setEditing("");
    floating.hide();
    if (!items.length || closing) { saveDesign(localStorage, storageKey, []); return true; }
    setOpen(true);
    setExpanded(true);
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
  function editBrief(value: string) {
    const rest = queued.current.filter(item => item.page !== address || item.tag !== "@global");
    setDrafts(value ? [{ ...media.extra("@global", value), page: address, uid: brief?.uid ?? crypto.randomUUID() }, ...rest] : rest);
  }
  const [hover, setHover] = useState("");
  const [review, setReview] = useState<{ uid: string; after?: string }>();
  const shown = pageItems.find(i => i.uid === review?.uid);
  const hovered = notes.find(i => i.uid === hover);
  const zone = useRef<HTMLDivElement>(null);
  const over = useSessionFileDrop(zone, open && expanded && visible && !busy, async dropId => {
    setCapturing(n => n + 1);
    try {
      const urls = await invoke<string[]>("design_references", { dropId });
      await addReferences(urls.map(url => {
        const [header, body] = url.split(",");
        const bytes = Uint8Array.from(atob(body), char => char.charCodeAt(0));
        return new File([bytes], "reference", { type: header.slice(5, -7) });
      }));
    } catch { setStatus(uiText("请拖入最多 3 张 PNG、JPEG 或 WebP 图片，每张不超过 20 MB。", "Drop up to 3 PNG, JPEG or WebP files, 20 MB each.")); }
    finally { setCapturing(n => n - 1); }
  });
  async function compare(item: PreviewDesignItem) {
    setCapturing(n => n + 1);
    try {
      const after = await call<string | null>("shot", { batch: item.uid });
      if (!after) throw Error();
      setReview({ uid: item.uid, after });
    } catch { setStatus(uiText("无法定位原元素，请重新选取。", "Could not locate the original element. Pick it again.")); }
    finally { setCapturing(n => n - 1); }
  }
  async function pasteReferences(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    const images = Array.from(event.clipboardData.files).filter(file => file.type.startsWith("image/"));
    if (!images.length || busy) return;
    event.preventDefault();
    await addReferences(images);
  }
  async function addReferences(images: File[]) {
    setCapturing(n => n + 1);
    try {
      for (const file of images) {
        const shot = await media.reference(file);
        const list = queued.current;
        if (list.length >= maxItems || list.filter(item => item.page === address && item.tag === "@reference").length >= 3) throw Error();
        setDrafts([...list, { ...media.extra("@reference", "", shot), page: address, uid: crypto.randomUUID() }]);
      }
    } catch { setStatus(uiText("请使用较小图片，最多 3 张，总计最多 20 项。", "Use smaller images, up to 3 references and 20 items total.")); }
    finally { setCapturing(n => n - 1); }
  }
  const count = pageItems.length;
  return {
    confirmClose,
    prepareMove() {
      if (sending.current || capturing) {
        setStatus(uiText("请等待截图或发送完成后再移动。", "Wait for capture or delivery to finish before moving."));
        return false;
      }
      if (!saveDesign(localStorage, storageKey, queued.current)) {
        setStatus(storageWarning());
        setOpen(true);
        setExpanded(true);
        return false;
      }
      return true;
    },
    surfaceLayout: floating.surfaceLayout,
    stop: stopPicking,
    toggle: () => { if (surfaceVisible()) toggleLatest.current(); },
    button: <><button type="button" className="icon-button preview-design-toggle" aria-pressed={open} disabled={!ready && !items.length}
      title={title_} aria-label={name} aria-keyshortcuts={shortcutAria(binding)} data-count={!open && items.length ? items.length : undefined}
      onClick={toggle}><MousePointer2 aria-hidden="true" /></button>
      {open && <button className="preview-design-expand" title={uiText("批注总览", "Annotation overview")} aria-expanded={expanded} onClick={() => {
        if (!expanded) void loadTargets();
        setExpanded(!expanded);
      }}>{hovered ? (hovered.note || hovered.selector).slice(0, 18) : uiText("批注", "Notes")} {count || ""} {expanded ? "⌃" : "⌄"}</button>}</>,
    panel: open && expanded && <section className="preview-design" data-id={id} aria-label={name}>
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
      <div className="preview-brief" ref={zone} data-over={over} onDragOver={e => e.preventDefault()}
        onDrop={e => { e.preventDefault(); if (!busy) void addReferences(Array.from(e.dataTransfer.files)); }}>
        <textarea rows={2} maxLength={600} value={brief?.note ?? ""} onChange={e => editBrief(e.target.value)}
          disabled={busy || (!brief && items.length >= maxItems)} onPaste={pasteReferences}
          aria-label={uiText("全局要求", "Global request")} placeholder={uiText("全局要求 · 拖入或 ⌘V 粘贴参考图", "Global request · Drop or ⌘V")} />
        {references.map(item => <span key={item.uid}><button onClick={() => setReview({ uid: item.uid })}>
          <img src={item.shot ?? undefined} alt={uiText("查看参考图", "View reference")} /></button>
          <button disabled={busy} title={uiText("移除参考图", "Remove reference")}
          onClick={() => setDrafts(queued.current.filter(other => other !== item))}>
          ×</button></span>)}
      </div>
      {notes.length > 0 ? <ol aria-label={uiText("跳转到批注", "Jump to annotation")}>
        {notes.map((item, index) => <li key={item.uid}>
          <button type="button" data-hover={item.uid === hover} aria-current={item.uid === selectedOnPage ? "true" : undefined}
            aria-label={uiText("跳转到批注 ", "Jump to annotation ") + (index + 1)} title={item.note || item.selector}
            onClick={() => select(item.uid)}>
            <AnnotationNumber>{index + 1}</AnnotationNumber>
            {item.shot && <img src={item.shot} alt="" />}
            <span>{item.note.trim() || item.selector}</span>
          </button>
          {item.receipt && <NoteAcceptance reference={item.receipt} note={item.note} />}
        </li>)}
      </ol> : <p className="preview-design-empty">{uiText("点击或拖框添加批注，⌥ 滚轮切换层级。", "Click or drag a region · ⌥ scroll for parent/child.")}</p>}
      <div className="design-check">
        <label><input type="checkbox" checked={retain} disabled={busy} onChange={e => setRetain(e.target.checked)} />{uiText("发送后保留以对比", "Keep after sending")}</label>
        {notes.filter(i => i.uid === selectedOnPage && i.shot).map(i => <button key={i.uid} disabled={!ready || busy || capturing > 0}
          onClick={() => void compare(i)}>{uiText("对比当前效果", "Compare now")}</button>)}
      </div>

      {shown?.shot && <div className="design-check images">
        <span><img src={shown.shot} alt="" />{review?.after ? uiText("修改前", "Before") : uiText("参考图", "Reference")}</span>
        {review?.after && <span><img src={review.after} alt="" />{uiText("当前", "Now")}</span>}
        <button onClick={() => setReview(undefined)} aria-label={uiText("关闭预览", "Close preview")}>×</button>
      </div>}
      <footer>
        <DesignTargetPicker targets={targets} value={target} onChange={changeTarget} disabled={busy} />
        <button type="button" className="icon-button preview-design-edit" disabled={busy || capturing > 0 || pendingNotes || !count || !target}
          title={uiText("在输入框中编辑", "Edit in composer")} aria-label={uiText("在输入框中编辑", "Edit in composer")} onClick={() => void deliver("compose")}>
          <PenLine aria-hidden="true" />
        </button>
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
        <button type="button" className="preview-design-clear-copied" onClick={clearDelivered}>{delivered ? uiText("清空已发送的批注", "Clear sent notes") : uiText("清空已复制的批注", "Clear copied notes")}</button>
      </div>}
      {manualInstruction && <input className="preview-design-instruction" aria-label={uiText("批注指令", "Annotation instruction")}
        value={manualInstruction} readOnly onFocus={(event) => event.currentTarget.select()} />}
    </section>,
  };
}
