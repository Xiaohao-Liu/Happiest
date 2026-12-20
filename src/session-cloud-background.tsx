import { useEffect, useRef } from "react";
import { getActivity, subscribeActivity } from "./activity-state";
import type { CloudSea } from "./clouds";
import { useSpaceVisibility } from "./retained-space";

export function SessionCloudBackground({ animated }: { animated: boolean }) {
  const visible = useSpaceVisibility();
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const root = container.current;
    const surface = canvas.current;
    if (!root || !surface || !animated || !visible) return;

    let clouds: CloudSea | null = null;
    let timer: number | undefined;
    let mounted = true;
    // A restored session often replaces this placeholder within a few frames.
    const start = () => {
      void import("./clouds").then(({ createCloudSea }) => {
        if (!mounted || clouds || getActivity() !== "foreground") return;
        clearTimeout(timer);
        unsubscribe();
        clouds = createCloudSea(root, surface);
      }).catch(() => {
        // The CSS gradient stays visible when the renderer is unavailable.
      });
    };
    const schedule = () => {
      clearTimeout(timer);
      if (getActivity() === "foreground") timer = window.setTimeout(start, 350);
    };
    const unsubscribe = subscribeActivity(schedule);
    schedule();
    return () => {
      mounted = false;
      unsubscribe();
      clearTimeout(timer);
      clouds?.destroy();
    };
  }, [animated, visible]);

  return <div ref={container} className="session-cloud-background" aria-hidden="true">
    {animated && visible && <canvas ref={canvas} />}
  </div>;
}
