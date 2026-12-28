import type { SearchResultItem } from "./google-search-provider";

const RESERVED_IG_SEGMENTS = new Set([
  "p",
  "reel",
  "reels",
  "tv",
  "stories",
  "explore",
  "accounts",
  "direct",
  "about",
  "developer",
  "legal",
  "privacy",
]);

/**
 * Parses a raw handle, "@handle", or Instagram profile URL into a clean lowercase username.
 * Rejects post/reel/system URLs and strips trailing punctuation without weakening validation.
 */
export function extractInstagramUsername(raw: string): string | null {
  let trimmed = raw.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/instagram\.com\/([^/?#\s]+)/i);
  if (urlMatch) {
    const seg = urlMatch[1].toLowerCase();
    if (RESERVED_IG_SEGMENTS.has(seg)) return null;
    trimmed = seg;
  }

  const cleaned = trimmed.replace(/^@+/, "").replace(/[,;.)\]]+$/, "").toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(cleaned)) return null;
  if (/^\.|\.\.|\.$/.test(cleaned)) return null;
  return cleaned;
}

export type ExtractedCandidate = {
  username: string;
  source: "google_search" | "meta_hashtag" | "manual_handles" | "csv_handles";
};

/** Extracts and deduplicates Instagram profile usernames from legitimate search provider URLs. */
export function extractUsernamesFromSearchResults(items: SearchResultItem[]): ExtractedCandidate[] {
  const seen = new Set<string>();
  const out: ExtractedCandidate[] = [];
  for (const item of items) {
    const u = extractInstagramUsername(item.url);
    if (u && !seen.has(u)) {
      seen.add(u);
      out.push({ username: u, source: "google_search" });
    }
  }
  return out;
}
