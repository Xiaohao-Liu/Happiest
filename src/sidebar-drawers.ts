import { useCallback, useEffect, useState } from "react";

/** The sidebar's bottom drawers (Todos and session activity) open one at a time, so together they never squeeze the
 * session list more than one drawer does. */
export type SidebarDrawer = "todos" | "activity";

let current: SidebarDrawer | null = null;
const listeners = new Set<() => void>();

/** Opens `name` and closes the other drawer. */
export function openSidebarDrawer(name: SidebarDrawer) {
  current = name;
  for (const listener of listeners) listener();
}

export function useSidebarDrawer(name: SidebarDrawer, initial = false): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => initial && (current === null || current === name));
  useEffect(() => {
    const follow = () => setOpen(current === name);
    listeners.add(follow);
    return () => { listeners.delete(follow); };
  }, [name]);
  const change = useCallback((next: boolean) => {
    if (next) openSidebarDrawer(name);
    else { if (current === name) current = null; setOpen(false); }
  }, [name]);
  return [open, change];
}
