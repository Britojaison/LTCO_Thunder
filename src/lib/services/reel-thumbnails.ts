import "server-only";
import type { Db } from "@/lib/supabase/server";
import { httpsImageUrl, instagramImageUrl, instagramPostLink } from "@/lib/reel-links";
import { discoverOwnMediaThumbnail, discoverReelThumbnail, fetchOwnMediaMap } from "./instagram";
import { BUCKET } from "./storage";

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
      return instagramImageUrl(openGraph(html, "og:image"));
    }
  } catch {
    return;
  }
}

type InstagramLink = NonNullable<ReturnType<typeof instagramPostLink>>;

function validHandle(value?: string) {
  const handle = value?.trim().replace(/^@/, "").toLowerCase();
  return handle && /^[a-z0-9._]{1,30}$/.test(handle) ? handle : undefined;
}

async function resolveExternalThumbnail(link: InstagramLink, handle?: string) {
  if (handle) {
    const image = await discoverReelThumbnail(handle, link.code).catch(() => undefined);
    if (image) return image;
  }
  return resolveFromOg(link.permalink, link.code);
}

export async function resolveReelThumbnail(reelUrl: string, creatorHandle?: string): Promise<string | undefined> {
  const link = instagramPostLink(reelUrl);
  if (!link) return;

  const ownImage = await discoverOwnMediaThumbnail(link.code).catch(() => undefined);
  return ownImage ?? resolveExternalThumbnail(link, validHandle(creatorHandle) ?? validHandle(link.handle));
}

const THUMB_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/**
 * Downloads an authorized Reel cover image and stores it in Supabase Storage so it does not
 * break when temporary CDN URLs expire. Returns the storage path or null on failure.
 */
export async function cacheReelThumbnailToStorage(
  db: Db,
  workspaceId: string,
  postId: string,
  imageUrl: string | undefined | null,
): Promise<string | null> {
  const safeUrl = httpsImageUrl(imageUrl);
  if (!safeUrl || typeof db.storage?.from !== "function") return null;

  try {
    const response = await fetch(safeUrl, {
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const rawType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    const ext = THUMB_EXT[rawType] ?? "jpg";
    if (!rawType.startsWith("image/") && rawType !== "") return null;

    const buffer = await response.arrayBuffer();
    if (buffer.byteLength === 0 || buffer.byteLength > 2_000_000) return null;

    const path = `${workspaceId}/reel-thumbnails/${postId}.${ext}`;
    const { error } = await db.storage.from(BUCKET).upload(path, buffer, {
      contentType: rawType || "image/jpeg",
      upsert: true,
    });
    if (error) return null;
    return path;
  } catch {
    return null;
  }
}

export async function resolveMissingReelThumbnails(
  items: { id: string; reelUrl?: string; handle: string; thumbnailUrl?: string }[],
): Promise<Map<string, string>> {
  const resolved = new Map<string, string>();
  const known = new Map<string, string>();
  const lookups = new Map<string, { link: InstagramLink; handle?: string; ids: Set<string> }>();
  for (const item of items) {
    const link = instagramPostLink(item.reelUrl);
    if (!link) continue;
    if (item.thumbnailUrl) {
      if (!known.has(link.code)) known.set(link.code, item.thumbnailUrl);
      continue;
    }
    const group = lookups.get(link.code) ?? { link, ids: new Set<string>() };
    group.handle ??= validHandle(item.handle) ?? validHandle(link.handle);
    group.ids.add(item.id);
    lookups.set(link.code, group);
  }
  for (const [code, group] of lookups) {
    const url = known.get(code);
    if (!url) continue;
    for (const id of group.ids) resolved.set(id, url);
    lookups.delete(code);
  }
  if (!lookups.size) return resolved;

  const ownMedia = await fetchOwnMediaMap().catch(() => new Map<string, string>());
  const missing = [...lookups.values()];
  const concurrency = 5;
  for (let i = 0; i < missing.length; i += concurrency) {
    await Promise.all(missing.slice(i, i + concurrency).map(async ({ link, handle, ids }) => {
      const url = ownMedia.get(link.code) ?? await resolveExternalThumbnail(link, handle);
      if (url) for (const id of ids) resolved.set(id, url);
    }));
  }
  return resolved;
}
