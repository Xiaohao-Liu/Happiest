export const interfaceScaleOptions = [70, 80, 90, 100, 110, 120] as const;

export function interfaceScale() {
  return Number(document.documentElement.style.getPropertyValue("--interface-scale")) || 1;
}

export function layoutRect(element: HTMLElement): DOMRect {
  const rect = element.getBoundingClientRect();
  const scale = interfaceScale();
  const root = document.getElementById("root");
  // Legacy WebViews already report zoomed elements in their layout units.
  if (scale === 1 || !root || Math.abs(root.getBoundingClientRect().width - root.offsetWidth) <= 1) return rect;
  return new DOMRect(rect.x / scale, rect.y / scale, rect.width / scale, rect.height / scale);
}
