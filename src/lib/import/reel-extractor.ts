import { instagramPostLink } from "@/lib/reel-links";

export type ExtractedReelLink = {
  url: string;
  code: string;
  handleInUrl: string | null;
};

const REEL_URL_REGEX =
  /https?:\/\/(?:www\.|m\.)?instagram\.com\/(?:[A-Za-z0-9._]+\/)?(?:reel|reels|p|tv)\/[A-Za-z0-9_-]+[^\s,;"'<>]*/gi;

/**
 * Extracts and validates all unique Instagram Reel/post links from arbitrary text
 * (pasted text, .txt files, or multi-link spreadsheet cells).
 */
export function extractReelLinksFromText(rawText: string): ExtractedReelLink[] {
  if (!rawText || typeof rawText !== "string") return [];
  const matches = rawText.match(REEL_URL_REGEX) ?? [];
  const byCode = new Map<string, ExtractedReelLink>();

  for (const m of matches) {
    const cleaned = m.replace(/[),.;!?]+$/, "");
    const link = instagramPostLink(cleaned);
    if (!link) continue;
    if (!byCode.has(link.code)) {
      byCode.set(link.code, {
        url: link.permalink,
        code: link.code,
        handleInUrl: link.handle ?? null,
      });
    }
  }
  return [...byCode.values()];
}

/**
 * Extracts all unique Instagram Reel/post links across a raw spreadsheet row,
 * checking any mapped Reel/sample_posts value first, then scanning all cell values.
 */
export function extractReelLinksFromRow(
  rawRow: Record<string, string>,
  explicitValue?: string | null,
): ExtractedReelLink[] {
  const byCode = new Map<string, ExtractedReelLink>();
  const addFrom = (text: string | null | undefined) => {
    if (!text) return;
    for (const item of extractReelLinksFromText(text)) {
      if (!byCode.has(item.code)) byCode.set(item.code, item);
    }
  };

  addFrom(explicitValue);
  for (const val of Object.values(rawRow)) {
    if (typeof val === "string" && /instagram\.com/i.test(val)) {
      addFrom(val);
    }
  }
  return [...byCode.values()];
}
