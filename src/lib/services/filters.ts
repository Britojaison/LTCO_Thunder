import { z } from "zod";

/**
 * Influencer search filters. One schema is used for URL params, saved searches,
 * the AI brief parser and the search RPC, so they can never drift apart.
 */

const list = z.array(z.string().trim().toLowerCase().min(1)).max(30).optional();
const num = z.coerce.number().nonnegative().optional();

export const RATE_FORMATS = ["reel", "story", "carousel", "collab"] as const;
export const GENDERS = ["female", "male", "other", "mixed"] as const;
export const SORTS = ["fit", "followers", "er", "rate", "recent"] as const;

export const filtersSchema = z.object({
  q: z.string().trim().max(100).optional(),
  niches: list,
  cities: list,
  states: list,
  languages: list,
  formats: list,
  gender: z.enum(GENDERS).optional(),
  followers_min: num,
  followers_max: num,
  er_min: num,
  er_max: num,
  rate_format: z.enum(RATE_FORMATS).optional(),
  rate_min: num,
  rate_max: num,
  worked_before: z.boolean().optional(),
  include_blacklisted: z.boolean().optional(),
  competitor_brand_id: z.uuid().optional(),
  competitor_days: z.coerce.number().int().min(1).max(730).optional(),
  region: z.string().trim().max(60).optional(),
  followers: z.string().trim().max(40).optional(),
});
export type Filters = z.infer<typeof filtersSchema>;

const LIST_KEYS = ["niches", "cities", "states", "languages", "formats"] as const;
const BOOL_KEYS = ["worked_before", "include_blacklisted"] as const;

type Params = Record<string, string | string[] | undefined>;

/** URL search params → validated filters. Lists are comma-separated. Invalid values are dropped. */
export function filtersFromParams(params: Params): Filters {
  const raw: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    const v = Array.isArray(value) ? value.join(",") : value;
    if (v === undefined || v === "") continue;
    if ((LIST_KEYS as readonly string[]).includes(key)) raw[key] = v.split(",").map((s) => s.trim()).filter(Boolean);
    else if ((BOOL_KEYS as readonly string[]).includes(key)) raw[key] = v === "true" ? true : v === "false" ? false : undefined;
    else raw[key] = v;
  }
  const out: Record<string, unknown> = {};
  const shape = filtersSchema.shape;
  for (const [key, value] of Object.entries(raw)) {
    if (!(key in shape)) continue;
    const parsed = shape[key as keyof typeof shape].safeParse(value);
    if (parsed.success && parsed.data !== undefined) out[key] = parsed.data;
  }
  return out as Filters;
}

/** Filters → URL query string (stable key order, so saved links look the same). */
export function filtersToQuery(filters: Filters, extra: Record<string, string | undefined> = {}): string {
  const sp = new URLSearchParams();
  for (const key of Object.keys(filtersSchema.shape)) {
    const v = filters[key as keyof Filters];
    if (v === undefined || v === null || (Array.isArray(v) && v.length === 0) || v === "") continue;
    sp.set(key, Array.isArray(v) ? v.join(",") : String(v));
  }
  for (const [k, v] of Object.entries(extra)) if (v) sp.set(k, v);
  const s = sp.toString();
  return s ? `?${s}` : "";
}

const inr = (n: number) => `₹${n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : n}`;
const compact = (n: number) => (n >= 1_000_000 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : `${n}`);

export type Chip = { key: keyof Filters | "followers" | "er" | "rate" | "competitor"; label: string; remove: (keyof Filters)[] };

/** Human-readable chips for active filters. Each chip knows which keys to clear when removed. */
export function filterChips(f: Filters, brandName?: string): Chip[] {
  const chips: Chip[] = [];
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  if (f.q) chips.push({ key: "q", label: `“${f.q}”`, remove: ["q"] });
  if (f.niches?.length) chips.push({ key: "niches", label: `Niche: ${f.niches.map(cap).join(", ")}`, remove: ["niches"] });
  if (f.cities?.length) chips.push({ key: "cities", label: `City: ${f.cities.map(cap).join(", ")}`, remove: ["cities"] });
  if (f.states?.length) chips.push({ key: "states", label: `State: ${f.states.map(cap).join(", ")}`, remove: ["states"] });
  if (f.languages?.length) chips.push({ key: "languages", label: `Language: ${f.languages.map(cap).join(", ")}`, remove: ["languages"] });
  if (f.formats?.length) chips.push({ key: "formats", label: `Format: ${f.formats.map(cap).join(", ")}`, remove: ["formats"] });
  if (f.gender) chips.push({ key: "gender", label: cap(f.gender), remove: ["gender"] });
  if (f.region) chips.push({ key: "region", label: `Region: ${cap(f.region)}`, remove: ["region"] });
  if (f.followers) chips.push({ key: "followers", label: `Followers: ${f.followers}`, remove: ["followers"] });
  if (f.followers_min !== undefined || f.followers_max !== undefined)
    chips.push({
      key: "followers",
      label: `Followers ${f.followers_min !== undefined ? compact(f.followers_min) : "0"}–${f.followers_max !== undefined ? compact(f.followers_max) : "any"}`,
      remove: ["followers_min", "followers_max"],
    });
  if (f.er_min !== undefined || f.er_max !== undefined)
    chips.push({ key: "er", label: `ER ${f.er_min ?? 0}%–${f.er_max !== undefined ? `${f.er_max}%` : "any"}`, remove: ["er_min", "er_max"] });
  if (f.rate_min !== undefined || f.rate_max !== undefined)
    chips.push({
      key: "rate",
      label: `${cap(f.rate_format ?? "reel")} rate ${f.rate_min !== undefined ? inr(f.rate_min) : "₹0"}–${f.rate_max !== undefined ? inr(f.rate_max) : "any"}`,
      remove: ["rate_min", "rate_max", "rate_format"],
    });
  if (f.worked_before !== undefined)
    chips.push({ key: "worked_before", label: f.worked_before ? "Worked with us" : "New to us", remove: ["worked_before"] });
  if (f.include_blacklisted) chips.push({ key: "include_blacklisted", label: "Including blacklisted", remove: ["include_blacklisted"] });
  if (f.competitor_brand_id)
    chips.push({
      key: "competitor",
      label: `No ${brandName ?? "brand"} competitors in ${f.competitor_days ?? 90} days`,
      remove: ["competitor_brand_id", "competitor_days"],
    });
  return chips;
}

export function withoutKeys(f: Filters, keys: (keyof Filters)[]): Filters {
  const copy = { ...f };
  for (const k of keys) delete copy[k];
  return copy;
}

const NICHE_QUERY_STOPWORDS = new Set([
  "influencer", "influencers", "creator", "creators", "content", "niche", "niches", "category", "categories",
  "industry", "industries", "sector", "field", "space", "followers", "follower", "following",
  "top", "best", "popular", "famous", "instagram", "in", "from", "for", "and", "the", "of", "with", "about", "around", "above", "over",
]);

const KNOWN_REGIONS = [
  "tamil nadu", "andhra pradesh", "uttar pradesh", "madhya pradesh", "west bengal", "new delhi",
  "india", "indian", "global", "worldwide",
  "chennai", "coimbatore", "bangalore", "bengaluru", "mumbai", "delhi", "ncr", "hyderabad", "kolkata", "pune", "kochi", "ahmedabad", "jaipur", "surat", "lucknow", "chandigarh", "indore",
  "kerala", "karnataka", "maharashtra", "telangana", "gujarat", "rajasthan", "punjab",
  "usa", "us", "uk", "dubai", "uae", "singapore", "canada", "australia",
] as const;

/** Parses values like "100k", "1.5L", "2 lakh", "1M", "1Cr", "50,000". */
export function parseFollowerCount(raw: string): number | undefined {
  const clean = raw.trim().toLowerCase().replace(/,/g, "");
  const m = clean.match(/^(\d+(?:\.\d+)?)\s*(k|m|l|lakh|lakhs|cr|crore)?$/);
  if (!m) return undefined;
  const num = Number(m[1]);
  if (!Number.isFinite(num) || num < 0) return undefined;
  const unit = m[2] ?? "";
  const mult = unit === "k" ? 1_000
    : unit === "m" ? 1_000_000
      : unit === "l" || unit === "lakh" || unit === "lakhs" ? 100_000
        : unit === "cr" || unit === "crore" ? 10_000_000
          : 1;
  return Math.round(num * mult);
}

/** Parses expressions like "100k", "100k+", "50k-500k", "under 100k" into min/max follower bounds. */
export function parseFollowerRange(raw: string | undefined): { min?: number; max?: number } {
  if (!raw?.trim()) return {};
  const s = raw.trim().toLowerCase().replace(/\bfollowers?\b/g, "").trim();
  const range = s.match(/^(?:between\s+)?([0-9.,]+\s*(?:k|m|l|lakh|lakhs|cr|crore)?)\s*(?:-|–|to|and)\s*([0-9.,]+\s*(?:k|m|l|lakh|lakhs|cr|crore)?)\+?$/);
  if (range) {
    const a = parseFollowerCount(range[1]);
    const b = parseFollowerCount(range[2]);
    if (a !== undefined && b !== undefined) return { min: Math.min(a, b), max: Math.max(a, b) };
  }
  const maxOnly = s.match(/^(?:under|below|less\s+than|max|<|<=)\s*([0-9.,]+\s*(?:k|m|l|lakh|lakhs|cr|crore)?)$/);
  if (maxOnly) {
    const max = parseFollowerCount(maxOnly[1]);
    if (max !== undefined) return { max };
  }
  const minOnly = s.match(/^(?:over|above|min|>|>=)?\s*([0-9.,]+\s*(?:k|m|l|lakh|lakhs|cr|crore)?)\+?$/);
  if (minOnly) {
    const min = parseFollowerCount(minOnly[1]);
    if (min !== undefined) return { min };
  }
  return {};
}

export type ParsedCreatorQuery = {
  topic?: string;
  matchedNiches: string[];
  region?: string;
  followersMin?: number;
  followersMax?: number;
  isStructured: boolean;
};

/** Parses natural-language queries like "100k followers in gaming industry" or "food creators in Chennai 50k+". */
export function parseCreatorSearchQuery(
  query: string | undefined,
  niches: readonly string[],
  cities: readonly string[] = [],
): ParsedCreatorQuery {
  if (!query?.trim()) return { matchedNiches: [], isStructured: false };
  const raw = query.trim();
  if (raw.startsWith("@") || /instagram\.com\//i.test(raw)) {
    return { matchedNiches: [], isStructured: false };
  }

  let working = raw.toLowerCase();
  const hasIntentWord = /\b(followers?|industry|niche|category|influencers?|creators?)\b/i.test(working);
  let followersMin: number | undefined;
  let followersMax: number | undefined;

  const rangeMatch = working.match(/\b(?:between\s+)?(\d+(?:[.,]\d+)?\s*(?:k|m|l|lakh|lakhs|cr|crore)?)\s*(?:-|–|to|and)\s*(\d+(?:[.,]\d+)?\s*(?:k|m|l|lakh|lakhs|cr|crore)?)\s*\+?\s*(?:followers?)?\b/i);
  if (rangeMatch) {
    const a = parseFollowerCount(rangeMatch[1]);
    const b = parseFollowerCount(rangeMatch[2]);
    if (a !== undefined && b !== undefined) {
      followersMin = Math.min(a, b);
      followersMax = Math.max(a, b);
      working = working.replace(rangeMatch[0], " ");
    }
  } else {
    const maxMatch = working.match(/(?:^|\s)(?:under|below|less\s+than|max|<|<=)\s*(\d+(?:[.,]\d+)?\s*(?:k|m|l|lakh|lakhs|cr|crore)?)(?:\s*followers?)?\b/i);
    if (maxMatch) {
      const val = parseFollowerCount(maxMatch[1]);
      if (val !== undefined) {
        followersMax = val;
        working = working.replace(maxMatch[0], " ");
      }
    } else {
      const minWithUnit = working.match(/\b(\d+(?:[.,]\d+)?\s*(?:k|m|l|lakh|lakhs|cr|crore))\s*\+?\s*(?:followers?)?\b/i)
        ?? working.match(/\b(\d+(?:[.,]\d+)?)\s*\+?\s*followers?\b/i);
      if (minWithUnit) {
        const val = parseFollowerCount(minWithUnit[1]);
        if (val !== undefined) {
          followersMin = val;
          working = working.replace(minWithUnit[0], " ");
        }
      }
    }
  }

  let region: string | undefined;
  const allRegions = [...new Set([...KNOWN_REGIONS, ...cities.map((c) => c.toLowerCase())])].sort((a, b) => b.length - a.length);
  for (const r of allRegions) {
    const escaped = r.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rx = new RegExp(`\\b(?:in\\s+|from\\s+)?${escaped}\\b`, "i");
    if (rx.test(working)) {
      region = r === "indian" ? "india" : r;
      working = working.replace(rx, " ");
      break;
    }
  }

  const tokens = working
    .split(/[\s,+/&]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !NICHE_QUERY_STOPWORDS.has(t));

  const topic = tokens.length ? tokens.join(" ") : undefined;
  const matchedNiches = topic ? matchNichesFromQuery(topic, niches) : [];
  const isStructured = Boolean(
    followersMin !== undefined
    || followersMax !== undefined
    || region
    || matchedNiches.length > 0
    || (hasIntentWord && topic),
  );

  return { topic, matchedNiches, region, followersMin, followersMax, isStructured };
}

/** Extracts meaningful tokens from a category/niche search phrase like "Food influencers". */
export function extractSearchKeywords(query: string | undefined): string[] {
  if (!query) return [];
  const normalized = query.trim().toLowerCase();
  if (!normalized || normalized.startsWith("@") || /instagram\.com\//i.test(normalized)) return [];
  return normalized
    .split(/[\s,+/&]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !NICHE_QUERY_STOPWORDS.has(t));
}

/** Matches search queries like "food" or "food influencer" against workspace niches. */
export function matchNichesFromQuery(
  query: string | undefined,
  niches: readonly string[],
  { prefixMinLength = 3 }: { prefixMinLength?: number } = {},
): string[] {
  if (!niches.length) return [];
  const tokens = extractSearchKeywords(query);
  if (!tokens.length) return [];
  const cleanedPhrase = tokens.join(" ");
  return niches.filter((niche) => {
    const n = niche.toLowerCase();
    if (n === cleanedPhrase || (cleanedPhrase.length >= prefixMinLength && n.includes(cleanedPhrase))) return true;
    return tokens.some((token) =>
      n === token || n.split(/[\s,+/&-]+/).some((part) => part === token || (token.length >= prefixMinLength && part.startsWith(token))),
    );
  });
}
