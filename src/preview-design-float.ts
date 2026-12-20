import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { invoke } from "./native";
import { getUiLanguage } from "./ui-language";
import type { AnnotationAnchor, DesignControls, NoteInput } from "./preview-annotation-notes";

type Change = { id: string; key: string; action: string; note: string; value?: string };
type Options = {
  id: string; address: string; visible: boolean; surface: () => HTMLDivElement | null;
  editing: string; notes: { uid: string; selector: string; note: string }[];
  controls?: DesignControls; onChange: (change: Change) => void;
};

// One trusted child per preview. Reuse it for the compact bar and the anchored editor.
// Only geometry and pin identifiers ever cross into the webpage.
export function useDesignFloat(options: Options) {
  const { id, address, editing, notes, controls } = options;
  const toolbarKey = useMemo(() => crypto.randomUUID(), [address]);
  const anchors = useRef<AnnotationAnchor[]>([]);
  const last = useRef("");
  const shown = useRef("");
  const size = useRef({ key: "", height: 0 });
  const moved = useRef<{ key: string; x: number; y: number } | null>(null);
  const origin = useRef({ x: 0, y: 0 });
  const current = useRef(options);
  current.current = options;
  const language = getUiLanguage();
  const dark = document.documentElement.dataset.theme !== "light";
  const index = notes.findIndex(item => item.uid === editing);
  const targetList = useMemo(() => JSON.stringify(controls?.targets), [controls?.targets]);
  const controlsKey = controls ? JSON.stringify({ ...controls, targets: undefined }) + targetList : "";

  function hide() {
    if (!last.current) return;
    last.current = shown.current = "";
    void invoke("web_preview_design", { id, action: "note_layout" }).catch(() => {});
  }

  function place(next?: AnnotationAnchor[]) {
    if (next) anchors.current = next;
    const area = options.surface();
    if (!options.visible || document.hidden || !area?.getClientRects().length ||
      document.querySelector("dialog:modal, .todos-panel:popover-open")) return hide();
    const rect = area.getBoundingClientRect();
    const anchor = anchors.current.find(a => a.key === editing);
    if (notes[index] && !anchor) return; // Wait for the first page coordinates before showing the editor.
    const item = anchor?.found && anchor.y === null ? undefined : notes[index];
    if (!item && !controls) return hide();
    const key = item?.uid ?? toolbarKey;
    const width = Math.floor(Math.min(controls ? 366 : 220, rect.width - 12));
    const measured = size.current.key === key ? size.current.height : 0;
    const height = Math.min(Math.floor(rect.height - 8), measured || (item ? 113 : 0) + (controls ? 46 : 0));
    if (width < 95 || height < 38) return hide();

    let x = (rect.width - width) / 2, y = 12;
    if (item) {
      const left = anchor?.x ?? 0;
      const right = left + (anchor?.width ?? 0);
      x = rect.width - right >= width + 8 ? right + 8 : left >= width + 8 ? left - width - 8 : rect.width - width - 6;
      y = anchor?.y ?? 4;
    }
    if (moved.current?.key === key) ({ x, y } = moved.current);
    x = Math.round(Math.max(6, Math.min(x, rect.width - width - 6)));
    y = Math.round(Math.max(4, Math.min(y, rect.height - height - 4)));
    origin.current = { x, y };
    const noteBounds = { x: Math.max(0, Math.round(rect.left + x)), y: Math.max(0, Math.round(rect.top + y)), width, height };
    const noteInput: NoteInput = { key, number: item ? index + 1 : 0, selector: item?.selector ?? "", note: item?.note ?? "", dark, language, controls };
    // Typing is local to the editor. Do not echo every keystroke or reset its selection.
    const layout = JSON.stringify([noteBounds, key, noteInput.number, dark, language]) + controlsKey;
    if (layout === last.current) return;
    shown.current = key;
    last.current = layout;
    void invoke("web_preview_design", { id, action: "note_layout", noteBounds, noteInput })
      .catch(() => { if (last.current === layout) last.current = ""; });
  }

  const position = useRef(place);
  position.current = place;
  useLayoutEffect(() => { place(); }, [options.visible, controlsKey, editing, index, toolbarKey, language, dark]);
  useEffect(() => {
    const stop = listen<Change>("preview-note-change", ({ payload }) => {
      if (payload.id !== id || payload.key !== shown.current || !current.current.visible) return;
      if (payload.action === "note_size") {
        const height = Number(payload.value);
        if (!Number.isFinite(height) || height < 38) return;
        size.current = { key: payload.key, height: Math.ceil(height) };
        position.current();
      } else if (payload.action === "note_move") {
        const [dx, dy] = (payload.value ?? "").split(",").map(Number);
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
        moved.current = { key: payload.key, x: origin.current.x + dx, y: origin.current.y + dy };
        position.current();
      } else current.current.onChange(payload);
    }, { target: getCurrentWebview().label });
    void stop.catch(() => {});
    return () => { void stop.then(remove => remove()).catch(() => {}); hide(); };
  }, [id]);

  const surfaceLayout = useRef((_shown: boolean) => {});
  surfaceLayout.current = available => { if (available) place(); else hide(); };
  return { hide, position, surfaceLayout };
}
