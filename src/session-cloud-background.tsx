import { useEffect, useRef } from "react";
import type { CloudSea } from "./clouds";

export function SessionCloudBackground() {
  const container = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const root = container.current;
    const surface = canvas.current;
    if (!root || !surface) return;

    let mounted = true;
    let clouds: CloudSea | null = null;
    void import("./clouds").then(({ createCloudSea }) => {
      if (mounted) clouds = createCloudSea(root, surface);
    }).catch(() => {
      // The CSS gradient stays visible when the renderer is unavailable.
    });
    return () => {
      mounted = false;
      clouds?.destroy();
    };
  }, []);

  return <div ref={container} className="session-cloud-background" aria-hidden="true">
    <canvas ref={canvas} />
  </div>;
}
