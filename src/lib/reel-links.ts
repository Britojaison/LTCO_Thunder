function webUrl(value: unknown): URL | undefined {
  if (typeof value !== "string") return;
  try {
    const url = new URL(value);
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return url;
  } catch {
    return;
  }
}

const metaCdn = /(^|\.)(cdninstagram\.com|fbcdn\.net)$/;
const supabaseSignedPath = "/storage/v1/object/sign/";
const tracking = /^(utm_.*|snk|srtk|igsh|igshid|fbclid)$/i;

function normalizeMediaUrl(url: URL, identity = false): string {
  const isMeta = metaCdn.test(url.hostname);
  const isSupabaseSigned = url.pathname.startsWith(supabaseSignedPath);
  // Signed URLs must retain their original path and query when fetched.
  if (!identity && (isMeta || isSupabaseSigned || [...url.searchParams.keys()].some((key) =>
    /^(token|signature|sig|expires|policy|key-pair-id|x-amz-.*|x-goog-.*)$/i.test(key)))) return url.href;

  if (identity && (isMeta || isSupabaseSigned)) url.search = "";
  else {
    for (const key of [...url.searchParams.keys()]) {
      if (tracking.test(key)) url.searchParams.delete(key);
    }
    if (identity) url.searchParams.sort();
  }
  url.hash = "";
  url.pathname = url.pathname.replace(/\/+$/, "") || "/";
  return url.href;
}

export function httpsImageUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || value.length > 2048) return;
  const url = webUrl(value);
  if (url?.protocol === "https:") return normalizeMediaUrl(url);
}

export function instagramImageUrl(value: unknown): string | undefined {
  const image = httpsImageUrl(value);
  if (!image) return;
  const { hostname, port } = new URL(image);
  if (!port && metaCdn.test(hostname)) return image;
}

/** True when a Meta CDN signed URL carries an `oe` hex expiry timestamp in the past. */
export function isMetaImageExpired(value: unknown, nowMs = Date.now()): boolean {
  const image = instagramImageUrl(value);
  if (!image) return false;
  const oe = new URL(image).searchParams.get("oe");
  if (!oe || !/^[0-9a-f]{6,16}$/i.test(oe)) return false;
  return parseInt(oe, 16) * 1000 <= nowMs;
}

/** Extracts an Instagram handle from a search query if it looks like `@handle`, URL, or single handle token. */
export function extractInstagramSearchHandle(raw: unknown): { handle: string; explicit: boolean } | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  const explicit = trimmed.startsWith("@") || /instagram\.com\//i.test(trimmed);
  let h = trimmed;
  const match = h.match(/instagram\.com\/([^/?#]+)/i);
  if (match) h = match[1];
  h = h.replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9._]{2,30}$/.test(h)) return null;
  if (["reel", "reels", "p", "tv", "stories", "explore"].includes(h)) return null;
  return { handle: h, explicit };
}

function mediaWebUrl(value: unknown): URL | undefined {
  if (typeof value !== "string") return;
  const trimmed = value.trim();
  const hasBareHost = /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?=[:/?#]|$)/i.test(trimmed);
  return webUrl(hasBareHost ? `https://${trimmed}` : trimmed);
}

export function canonicalMediaUrl(value: unknown): string | undefined {
  const url = mediaWebUrl(value);
  if (url) return instagramPostLink(url.href)?.permalink ?? normalizeMediaUrl(url);
}

export function mediaUrlKey(value: unknown): string | undefined {
  const url = mediaWebUrl(value);
  if (!url) return;
  const post = instagramPostLink(url.href);
  return post ? `instagram:${post.code}` : normalizeMediaUrl(url, true);
}

/** Keeps the first entry for a media ID or URL, in input order. */
export function uniqueMedia<T>(items: readonly T[], getUrl: (item: T) => unknown, getId?: (item: T) => string | undefined): T[] {
  const urls = new Set<string>();
  const ids = new Set<string>();
  return items.filter((item) => {
    const id = getId?.(item);
    const url = mediaUrlKey(getUrl(item));
    const duplicate = Boolean((id && ids.has(id)) || (url && urls.has(url)));
    if (id) ids.add(id);
    if (url) urls.add(url);
    return !duplicate;
  });
}

export function uniqueMediaUrls(values: readonly string[]): string[] {
  const urls = values.flatMap((value) => {
    const url = canonicalMediaUrl(value);
    return url ? [url] : [];
  });
  return uniqueMedia(urls, (url) => url);
}

/** Resolve signed image URLs by storage path and keep one occurrence of each image. */
export function uniqueImages<T>(items: readonly T[], getUrl: (item: T) => string | undefined): Map<T, string> {
  const images = items.flatMap((item) => {
    const url = getUrl(item);
    return url ? [{ item, url }] : [];
  });
  return new Map(uniqueMedia(images, (image) => image.url).map(({ item, url }) => [item, url]));
}

/** Validate the submitted permalink, then build a URL on a fixed Instagram origin. */
export function instagramPostLink(value: unknown) {
  if (typeof value !== "string" || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol) || url.port || url.username || url.password) return;
    if (!/^(?:(?:www|m)\.)?(?:instagram\.com|instagr\.am)$/.test(url.hostname)) return;
    const match = /^\/(?:([a-z0-9._]{1,30})\/)?(reels?|p|tv)\/([a-z0-9_-]{1,80})\/*$/i.exec(url.pathname);
    if (!match) return;
    const [, handle, kind, code] = match;
    const path = kind.toLowerCase().startsWith("reel") ? "reel" : kind.toLowerCase();
    return { code, handle, path, permalink: `https://www.instagram.com/${path}/${code}/` };
  } catch {
    return;
  }
}
