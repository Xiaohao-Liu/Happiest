import { useLayoutEffect, useRef, useState } from "react";
import { compactDirectory } from "./directory-label";

export function DirectoryLabel({ path }: { path: string }) {
  const label = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(path);
  useLayoutEffect(() => {
    const element = label.current;
    const context = document.createElement("canvas").getContext("2d");
    if (!element || !context) return;
    function resize() {
      if (!element || !context) return;
      const style = getComputedStyle(element);
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      let low = 1;
      let high = Array.from(path).length;
      while (low < high) {
        const length = Math.ceil((low + high) / 2);
        if (context.measureText(compactDirectory(path, length)).width <= element.clientWidth) low = length;
        else high = length - 1;
      }
      setVisible(compactDirectory(path, low));
    }
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    return () => observer.disconnect();
  }, [path]);
  return <small ref={label} className="group-machine" title={path}>{visible}</small>;
}
