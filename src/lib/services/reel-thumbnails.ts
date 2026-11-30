import "server-only";
import { httpsImageUrl, instagramPostLink } from "@/lib/reel-links";
import { discoverOwnMediaThumbnail, discoverReelThumbnail, fetchOwnMediaMap } from "./instagram";

function instagramImage(value: unknown) {
  const url = httpsImageUrl(value);
  if (!url) return;
  const { hostname, port } = new URL(url);
  if (!port && /(^|\.)(cdninstagram\.com|fbcdn\.net)$/i.test(hostname)) return url;
}

function openGraph(html: string, property: string) {
  for (const tag of html.matchAll(/<meta\s+[^>]*>/gi)) {
    const attrs = Object.fromEntries([...tag[0].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
      .map(([, key, double, single]) => [key.toLowerCase(), double ?? single]));
    if (attrs.property === property || attrs.name === property) {
      return attrs.content?.replace(/&(?:amp|#38|#x26);/gi, "&");
    }
  }
}

async function resolveFromOg(permalink: string, expectedCode: string): Promise<string | undefined> {
  // Read a bounded head from the canonical origin. Reject redirects and login pages.
  try {
    const response = await fetch(permalink, { redirect: "error", signal: AbortSignal.timeout(4500), cache: "no-store" });
    if (!response.ok || !response.headers.get("content-type")?.includes("text/html") || !response.body) {
      await response.body?.cancel();
      return;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let html = "";
    try {
      while (html.length < 256_000 && !/<\/head>/i.test(html)) {
        const { done, value } = await reader.read();
        if (done) break;
        html += decoder.decode(value.subarray(0, 256_000 - html.length), { stream: true });
      }
    } finally {
      await reader.cancel();
    }
    if (instagramPostLink(openGraph(html, "og:url"))?.code === expectedCode) {
      return instagramImage(openGraph(html, "og:image"));
    }
  } catch {
    return;
  }
}

export async function resolveReelThumbnail(reelUrl: string, creatorHandle?: string): Promise<string | undefined> {
  const link = instagramPostLink(reelUrl);
  if (!link) return;

  // 1. Check the configured agency account's own media via /{META_IG_USER_ID}/media.
  const ownImage = instagramImage(await discoverOwnMediaThumbnail(link.code).catch(() => undefined));
  if (ownImage) return ownImage;

  // 2. Check external creator Business/Creator account via Business Discovery.
  const handle = creatorHandle || link.handle;
  if (handle && /^[a-z0-9._]{1,30}$/i.test(handle)) {
    const image = instagramImage(await discoverReelThumbnail(handle, link.code).catch(() => undefined));
    if (image) return image;
  }

  // 3. Fallback: read canonical og:image.
  return resolveFromOg(link.permalink, link.code);
}

export async function resolveMissingReelThumbnails(
  items: { id: string; reelUrl?: string; handle: string; thumbnailUrl?: string }[],
): Promise<Map<string, string>> {
  const resolved = new Map<string, string>();
  const missing = items.filter((item) => !item.thumbnailUrl && item.reelUrl);
  if (!missing.length) return resolved;

  // Fetch agency /{META_IG_USER_ID}/media once for the whole report instead of per-reel.
  const ownMedia = await fetchOwnMediaMap().catch(() => new Map<string, string>());
  const cache = new Map<string, Promise<string | undefined>>();

  const resolveOne = async (item: { id: string; reelUrl?: string; handle: string }) => {
    const link = instagramPostLink(item.reelUrl);
    if (!link) return;

    const own = instagramImage(ownMedia.get(link.code));
    if (own) {
      resolved.set(item.id, own);
      return;
    }

    const key = `${link.permalink}|${item.handle}`;
    let promise = cache.get(key);
    if (!promise) {
      promise = (async () => {
        const handle = item.handle || link.handle;
        if (handle && /^[a-z0-9._]{1,30}$/i.test(handle)) {
          const image = instagramImage(await discoverReelThumbnail(handle, link.code).catch(() => undefined));
          if (image) return image;
        }
        return resolveFromOg(link.permalink, link.code);
      })();
      cache.set(key, promise);
    }
    const url = await promise;
    if (url) resolved.set(item.id, url);
  };

  // Process all missing reels with bounded concurrency (5 at a time) so none are skipped.
  const concurrency = 5;
  for (let i = 0; i < missing.length; i += concurrency) {
    await Promise.all(missing.slice(i, i + concurrency).map(resolveOne));
  }
  return resolved;
}
