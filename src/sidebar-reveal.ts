import { useLayoutEffect, useRef, useState } from "react";

export function useSidebarReveal(hidden: boolean, keyboardPreview: boolean) {
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (!hidden || keyboardPreview) setOpen(false);
    return () => window.clearTimeout(timer.current);
  }, [hidden, keyboardPreview]);

  function schedule(next: boolean, delay: number) {
    window.clearTimeout(timer.current);
    if (hidden && !keyboardPreview) timer.current = window.setTimeout(() => setOpen(next), delay);
  }
  function show() {
    window.clearTimeout(timer.current);
    if (hidden && !keyboardPreview) setOpen(true);
  }
  function dismiss() {
    window.clearTimeout(timer.current);
    setOpen(false);
  }
  return { open: hidden && (open || keyboardPreview), approach: () => schedule(true, 100), show, leave: () => schedule(false, 230), dismiss };
}
