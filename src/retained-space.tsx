import { workspaceStorage as localStorage } from "./workspace-storage";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type SetStateAction } from "react";
import { readPreference } from "./preferences";

const Visibility = createContext(true);
export const SpaceVisibility = Visibility.Provider;
export const useSpaceVisibility = () => useContext(Visibility);

export function useRetainedSpaceFocus(enabled: boolean, space: string, spaces: readonly string[]) {
  const targets = useRef(new Map<string, HTMLElement>());
  useEffect(() => {
    if (!enabled) return;
    const remember = (event: FocusEvent) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      const id = target.closest<HTMLElement>("[data-retained-space]")?.dataset.retainedSpace;
      if (id) targets.current.set(id, target);
    };
    document.addEventListener("focusin", remember);
    return () => document.removeEventListener("focusin", remember);
  }, [enabled]);
  useEffect(() => {
    for (const id of targets.current.keys()) if (!spaces.includes(id)) targets.current.delete(id);
  }, [JSON.stringify(spaces)]);
  useLayoutEffect(() => {
    if (!enabled) return;
    const frame = requestAnimationFrame(() => {
      const target = targets.current.get(space);
      if (!document.hasFocus() || document.querySelector("dialog:modal") || !target?.isConnected || !target.getClientRects().length) return;
      if (document.activeElement?.closest("[data-retained-space]")?.getAttribute("data-retained-space") === space) return;
      const pane = target.closest<HTMLElement>(".terminal-pane");
      if (pane && target.matches("textarea") && pane.dataset.link !== "live") return;
      target.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [enabled, space]);
}

export function useRetainedSpaceScroll(space: string, spaces: readonly string[]) {
  const element = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, number>());
  useEffect(() => {
    for (const id of positions.current.keys()) if (!spaces.includes(id)) positions.current.delete(id);
  }, [JSON.stringify(spaces)]);
  useLayoutEffect(() => {
    const scroller = element.current;
    if (!scroller) return;
    scroller.scrollTop = positions.current.get(space) ?? 0;
    const remember = () => {
      const top = Math.max(0, scroller.scrollTop);
      positions.current.set(space, top);
      scroller.toggleAttribute("data-scrolled", top > 0);
    };
    remember();
    scroller.addEventListener("scroll", remember, { passive: true });
    return () => scroller.removeEventListener("scroll", remember);
  }, [space]);
  return element;
}

export function RetainedSpaceViews({ space, spaces, children }: { space: string; spaces: readonly string[]; children: ReactNode }) {
  const views = useRef(new Map<string, ReactNode>());
  for (const key of views.current.keys()) if (!spaces.includes(key)) views.current.delete(key);
  views.current.set(space, children);
  return [...views.current].map(([key, content]) => <Visibility.Provider key={key} value={key === space}>
    <div className="retained-space-view" data-retained-space={key} hidden={key !== space} inert={key !== space}>{content}</div>
  </Visibility.Provider>);
}

export function useSpaceState<T>(space: string, initial: T, storageKey?: string) {
  const [values, setValues] = useState<Record<string, T>>(() => {
    const value = storageKey ? readPreference<Record<string, T>>(storageKey, {}) : {};
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  });
  const set = (value: SetStateAction<T>, target = space) => setValues((current) => {
    const before = Object.hasOwn(current, target) ? current[target] : initial;
    const next = typeof value === "function" ? (value as (previous: T) => T)(before) : value;
    if (Object.is(before, next)) return current;
    const result = { ...current, [target]: next };
    if (storageKey) localStorage.setItem(storageKey, JSON.stringify(result));
    return result;
  });
  return [Object.hasOwn(values, space) ? values[space] : initial, set, values] as const;
}
