const origin = "happiest-html://file/";

export function isHtmlFile(path: string) {
  return /\.html?$/i.test(path);
}

export function htmlPageUrl(machineId: string, path: string) {
  if (!machineId || !path.startsWith("/") || path.includes("\0") || !isHtmlFile(path)) return undefined;
  const url = new URL(origin);
  url.searchParams.set("machine", machineId);
  url.searchParams.set("path", path);
  return url.href;
}

export function htmlPagePath(address: string) {
  try {
    const url = new URL(address);
    const path = url.searchParams.get("path");
    return url.protocol === "happiest-html:" && url.host === "file" && url.pathname === "/" &&
      url.searchParams.get("machine") && path?.startsWith("/") && isHtmlFile(path) ? path : undefined;
  } catch {
    return undefined;
  }
}

export function isWebPreviewUrl(address: string) {
  return /^https?:\/\//i.test(address) || Boolean(htmlPagePath(address));
}
