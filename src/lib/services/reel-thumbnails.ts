import "server-only";
import { httpsImageUrl, instagramPostLink } from "@/lib/reel-links";
import { discoverReelThumbnail } from "./instagram";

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

export async function resolveReelThumbnail(reelUrl: string, creatorHandle?: string): Promise<string | undefined> {
  const link = instagramPostLink(reelUrl);
  if (!link) return;
  const handle = creatorHandle || link.handle;
  if (handle && /^[a-z0-9._]{1,30}$/i.test(handle)) {
    const image = instagramImage(await discoverReelThumbnail(handle, link.code).catch(() => undefined));
    if (image) return image;
  }

  // Read a bounded head from the canonical origin. Reject redirects and login pages.
  try {
    const response = await fetch(link.permalink, { redirect: "error", signal: AbortSignal.timeout(3500), cache: "no-store" });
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
    if (instagramPostLink(openGraph(html, "og:url"))?.code === link.code) {
      return instagramImage(openGraph(html, "og:image"));
    }
  } catch {
    return;
  }
}
