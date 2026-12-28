import { useEffect, useRef } from "react";

// "Rooms and org chart" from anywhere (the command bar, the sidebar's More menu): the caller shows the overview and asks
// for the Rooms view; the overview takes the request once, even when it mounts or becomes visible after the call.
let wanted = false;
const listeners = new Set<() => void>();

export function requestRooms() {
  wanted = true;
  for (const listener of listeners) listener();
}

/** Runs `open` once for each request, whether it came before or after this hook mounted. */
export function useRoomsRequest(open: () => void) {
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    const take = () => { if (wanted) { wanted = false; latest.current(); } };
    listeners.add(take);
    take();
    return () => { listeners.delete(take); };
  }, []);
}
