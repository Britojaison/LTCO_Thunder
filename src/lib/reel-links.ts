export function httpsImageUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {
    return;
  }
}

/** Validate the submitted permalink, then build a URL on a fixed Instagram origin. */
export function instagramPostLink(value: unknown) {
  if (typeof value !== "string" || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.port || url.username || url.password) return;
    if (!["instagram.com", "www.instagram.com", "m.instagram.com"].includes(url.hostname)) return;
    const match = /^\/(?:([a-z0-9._]{1,30})\/)?(reels?|p|tv)\/([a-z0-9_-]{1,80})\/?$/i.exec(url.pathname);
    if (!match) return;
    const [, handle, kind, code] = match;
    const path = kind.toLowerCase().startsWith("reel") ? "reel" : kind.toLowerCase();
    return { code, handle, permalink: `https://www.instagram.com/${path}/${code}/` };
  } catch {
    return;
  }
}
