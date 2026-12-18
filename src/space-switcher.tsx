import { eventShortcut, shortcutAllowed, shortcutAria, shortcutText } from "./workbench-shortcuts";
import { uiText } from "./ui-language";
import { useEffect, useLayoutEffect, useRef } from "react";
import { Archive } from "lucide-react";
import { useTrackpadSpaces } from "./trackpad-scroll";
import { archiveSpace, type Space } from "./spaces";

export function useSpaceSwipe(enabled: boolean, spaces: Space[], active: string, select: (id: string) => void) {
  const panel = useRef<HTMLElement>(null);
  const latest = useRef({ spaces, active, select });
  latest.current = { spaces, active, select };
  useEffect(() => {
    const surface = panel.current;
    if (!enabled || !surface) return;
    let start: { id: number; x: number; y: number } | undefined;
    const clear = () => { start = undefined; };
    function onStart(event: TouchEvent) {
      clear();
      const { spaces, active } = latest.current;
      if (event.touches.length !== 1 || spaces.length < (active === archiveSpace ? 1 : 2)) return;
      if (!(event.target instanceof Element) || !event.target.closest(".session-section, .archive-dashboard") ||
          event.target.closest("input, select, textarea, [popover]")) return;
      const touch = event.touches[0];
      start = { id: touch.identifier, x: touch.clientX, y: touch.clientY };
    }
    function onMove(event: TouchEvent) {
      const touch = event.touches[0];
      if (!start || event.touches.length !== 1 || touch.identifier !== start.id) return clear();
      const dx = Math.abs(touch.clientX - start.x);
      const dy = Math.abs(touch.clientY - start.y);
      if (dy >= 14 && dy >= dx) clear();
    }
    function onEnd(event: TouchEvent) {
      const origin = start;
      clear();
      if (!origin) return;
      const touch = Array.from(event.changedTouches).find((item) => item.identifier === origin.id);
      if (!touch) return;
      const dx = touch.clientX - origin.x;
      const dy = touch.clientY - origin.y;
      if (Math.abs(dx) < 44 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      if (event.cancelable) event.preventDefault();
      const { spaces, active, select } = latest.current;
      const index = spaces.findIndex((space) => space.id === active);
      const destination = active === archiveSpace ? dx < 0 ? spaces.at(-1) : undefined : spaces[index + (dx < 0 ? 1 : -1)];
      if (destination) select(destination.id);
    }
    surface.addEventListener("touchstart", onStart, { passive: true });
    surface.addEventListener("touchmove", onMove, { passive: true });
    surface.addEventListener("touchend", onEnd, { passive: false });
    surface.addEventListener("touchcancel", clear);
    return () => {
      surface.removeEventListener("touchstart", onStart);
      surface.removeEventListener("touchmove", onMove);
      surface.removeEventListener("touchend", onEnd);
      surface.removeEventListener("touchcancel", clear);
    };
  }, [enabled]);
  return panel;
}

export function SpaceSwitcher({ spaces, active, activity, preview: keyboardPreview, trackpadPreview, select, onPreview, onTrackpadPreview, forwardKey, reverseKey, openArchive, archiveActive = false }: {
  spaces: Space[];
  active: string;
  activity: { running: ReadonlySet<string>; waiting: ReadonlySet<string>; unseen: ReadonlySet<string> };
  preview: string | null;
  trackpadPreview: string | null;
  select: (id: string) => void;
  onPreview: (id: string | null) => void;
  onTrackpadPreview?: (id: string | null) => void;
  forwardKey?: string | null; reverseKey?: string | null; openArchive?: () => void; archiveActive?: boolean;
}) {
  const trackpadCommit = useRef(false);
  useTrackpadSpaces(spaces, active, keyboardPreview, onTrackpadPreview, id => {
    trackpadCommit.current = true;
    select(id);
  });
  const preview = keyboardPreview ?? trackpadPreview;
  const navRef = useRef<HTMLElement>(null);
  const previousSidebar = useRef({ id: active, trackpad: false });
  const slide = useRef<Animation | undefined>(undefined);
  const previewRef = useRef<string | null>(null);
  const latest = useRef({ spaces, active, select, onPreview });
  latest.current = { spaces, active, select, onPreview };

  useLayoutEffect(() => {
    const id = preview ?? active;
    const previous = previousSidebar.current;
    const fromTrackpad = Boolean(trackpadPreview || previous.trackpad || trackpadCommit.current);
    previousSidebar.current = { id, trackpad: Boolean(trackpadPreview) };
    trackpadCommit.current = false;
    if (id !== previous.id) {
      slide.current?.cancel();
      if (fromTrackpad && !keyboardPreview && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const items = latest.current.spaces;
        const direction = Math.sign(items.findIndex(item => item.id === id) - items.findIndex(item => item.id === previous.id));
        const list = navRef.current?.closest(".session-section")?.querySelector(".space-session-list");
        if (list && direction) slide.current = list.animate([
          { transform: `translateX(${direction * 10}px)` }, { transform: "translateX(0px)" },
        ], { duration: 120, easing: "cubic-bezier(.2,.75,.25,1)" });
      }
    }
    const behavior = preview || fromTrackpad ? "instant" : "smooth";
    const nav = navRef.current;
    if (!nav || nav.scrollWidth <= nav.clientWidth + 1) return;
    const target = nav.querySelector<HTMLElement>('[data-preview="true"]') ?? nav.querySelector<HTMLElement>('[aria-current="true"]');
    if (!target) return;
    const left = target.offsetLeft, right = left + target.offsetWidth;
    if (left < nav.scrollLeft) nav.scrollTo({ left, behavior });
    else if (right > nav.scrollLeft + nav.clientWidth) nav.scrollTo({ left: right - nav.clientWidth, behavior });
  }, [active, preview, keyboardPreview, trackpadPreview, spaces.length]);

  useEffect(() => {
    let required = "";
    function clearPreview(commit: boolean) {
      const id = previewRef.current;
      previewRef.current = null;
      latest.current.onPreview(null);
      if (commit && id) latest.current.select(id);
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && previewRef.current) {
        event.preventDefault();
        event.stopPropagation();
        clearPreview(false);
        return;
      }
      if (!shortcutAllowed(event, true)) return;
      const chord = eventShortcut(event);
      if (!chord || (chord !== forwardKey && chord !== reverseKey)) return;
      required = chord;
      const { spaces, active } = latest.current;
      if (spaces.length < 2) return;
      event.preventDefault();
      event.stopPropagation();
      const currentId = previewRef.current ?? active;
      const index = spaces.findIndex((space) => space.id === currentId);
      const direction = chord === reverseKey ? -1 : 1;
      const next = spaces[index < 0 ? direction < 0 ? spaces.length - 1 : 0 : (index + direction + spaces.length) % spaces.length];
      previewRef.current = next.id;
      latest.current.onPreview(next.id);
    }

    function onKeyUp(event: KeyboardEvent) {
      if (previewRef.current && required.split("+").slice(0, -1).includes(event.key)) clearPreview(true);
    }

    function onBlur() { clearPreview(false); }
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [forwardKey, reverseKey]);

  const archiveLabel = uiText("归档", "Archive");
  return <div className="space-navigation"><nav ref={navRef} className="space-switcher" aria-label={uiText("空间", "Spaces")} aria-keyshortcuts={[shortcutAria(forwardKey), shortcutAria(reverseKey)].filter(Boolean).join(" ") || undefined}
    title={[forwardKey && shortcutText(forwardKey), reverseKey && shortcutText(reverseKey)].filter(Boolean).join(" · ") || undefined}>
      {spaces.map((space) => {
        const state = activity.waiting.has(space.id) ? "waiting" : activity.running.has(space.id) ? "running"
          : activity.unseen.has(space.id) ? "completed" : undefined;
        const label = state === "waiting" ? uiText("有会话需要你确认", "A session needs your input")
          : state === "running" ? uiText("运行中", "Running") : state === "completed" ? uiText("已完成，待查看", "Finished, unseen") : "";
        return (
        <button key={space.id} type="button"
          className="space-item" title={[space.name, label].filter(Boolean).join(" · ")} aria-label={[space.name, space.id === active ? uiText("当前空间", "Current space") : "", label].filter(Boolean).join(" · ")}
          aria-current={space.id === active} data-preview={space.id === preview || undefined}
          data-activity={state} onClick={() => {
            previewRef.current = null;
            latest.current.onPreview(null);
            select(space.id);
          }}>
          <span className="space-indicator" aria-hidden="true">
            <i className="space-dot" />
            {state && <span className="space-orbit"><svg viewBox="0 0 18 18"><circle cx="9" cy="9" r="7" pathLength="100" /></svg></span>}
          </span>
          <span className="space-name">{space.name}</span>
        </button>
        );
      })}
    </nav>
    {openArchive && <button type="button" className="icon-button space-archive" aria-label={archiveLabel} title={archiveLabel}
      aria-current={archiveActive ? "page" : undefined} onClick={() => { previewRef.current = null; onPreview(null); openArchive(); }}><Archive aria-hidden="true" /></button>}
    </div>;
}
