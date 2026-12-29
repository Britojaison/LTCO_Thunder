import type { CountryCode } from "libphonenumber-js";
import { mediaUrlKey, uniqueMedia, uniqueMediaUrls } from "@/lib/reel-links";
import { categorizeInfluencer } from "./categorizer";
import { computeRowFinancials, type RowFinancialCalculation } from "./financial-calc";
import { extractEmailStatusRaw, normalizeEmailStatus } from "./email-status";
import { validatePaymentAndInvoice } from "./payment-status";
import {
  cleanMultilineText,
  cleanText,
  cleanUrlText,
  extractInstagramMediaUrl,
  normalizeBoolean,
  normalizeEmail,
  normalizeFacebookUrl,
  normalizeFormats,
  normalizeGender,
  normalizeInstagramInput,
  normalizeList,
  normalizeManagerContact,
  normalizePercentage,
  normalizePhone,
  normalizePrice,
  normalizeYouTubeUrl,
  parseAbbreviatedCount,
  parseAnySocialInput,
  standardizeCategories,
  validateLocationText,
} from "./cleaner";
import type { ThunderFieldKey } from "./fields";
import { getCustomFieldName, isCampaignFinancialTarget, isCustomFieldTarget, type ColumnMappingRecord } from "./mapper";
import { classifyPlatformTiers, type PlatformTiers } from "./tiers";

/**
 * Normalisation, validation, categorisation, tiering & 2-level duplicate detection pipeline.
 * Pure TypeScript — runs identically on server and in unit tests.
 */

export type RowClassification =
  | "new"
  | "existing"
  | "duplicate_in_file"
  | "potential_duplicate"
  | "invalid"
  | "requires_review";

export type DuplicateStrategy = "skip" | "update" | "merge";

export interface ExistingInfluencerSnapshot {
  id: string;
  name: string;
  handle: string | null;
  profile_url: string | null;
  youtube_channel_name: string | null;
  youtube_handle: string | null;
  youtube_channel_url: string | null;
  youtube_subscribers: number | null;
  facebook_profile_url: string | null;
  other_profiles: { platform: string; url: string; handle?: string | null }[];
  platform_account_ids: Record<string, string>;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  followers: number | null;
  avg_reel_views: number | null;
  avg_likes: number | null;
  avg_comments: number | null;
  engagement_rate: number | null;
  niche_tags: string[];
  subcategory: string | null;
  bio: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  languages: string[];
  gender: string | null;
  age_group: string | null;
  content_styles: string[];
  formats: string[];
  rate_reel: number | null;
  rate_story: number | null;
  rate_carousel: number | null;
  rate_youtube_video: number | null;
  rate_collab: number | null;
  rate_currency: string | null;
  open_to_barter: boolean;
  gst_registered: boolean | null;
  manager_name: string | null;
  manager_contact: string | null;
  negotiation_notes: string | null;
  tags: string[];
  sample_posts?: string[];
  known_post_urls?: string[];
  custom_fields?: Record<string, unknown>;
  enrichment_required: boolean;
  platform_tiers: Record<string, string>;
  updated_at?: string;
}

export interface NormalizedInfluencerRecord {
  name: string | null;
  handle: string | null;
  profile_url: string | null;
  youtube_channel_name: string | null;
  youtube_handle: string | null;
  youtube_channel_url: string | null;
  youtube_subscribers: number | null;
  facebook_profile_url: string | null;
  other_profiles: { platform: string; url: string; handle: string | null }[];
  sample_posts: string[];
  custom_fields: Record<string, unknown>;
  platform_account_ids: Record<string, string>;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  followers: number | null;
  avg_reel_views: number | null;
  avg_likes: number | null;
  avg_comments: number | null;
  engagement_rate: number | null;
  niche_tags: string[];
  subcategory: string | null;
  bio: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  languages: string[];
  gender: "female" | "male" | "other" | "mixed" | null;
  age_group: string | null;
  content_styles: string[];
  formats: string[];
  rate_reel: number | null;
  rate_story: number | null;
  rate_carousel: number | null;
  rate_youtube_video: number | null;
  rate_collab: number | null;
  rate_currency: string | null;
  open_to_barter: boolean | null;
  gst_registered: boolean | null;
  manager_name: string | null;
  manager_contact: string | null;
  negotiation_notes: string | null;
  tags: string[];
  source: "import";
  enrichment_required: boolean;
  platform_tiers: PlatformTiers;
  auto_categorized: boolean;
}

export interface FieldComparison {
  field: string;
  label: string;
  existingValue: string;
  incomingValue: string;
  conflicting: boolean;
}

export interface CellValidationIssue {
  rowNumber: number;
  column: string;
  value: string;
  reason: string;
  severity: "error" | "warning";
}

export interface AnalyzedImportRow {
  rowNumber: number;
  raw: Record<string, string>;
  normalized: NormalizedInfluencerRecord;
  classification: RowClassification;
  errors: string[];
  warnings: string[];
  cellIssues?: CellValidationIssue[];
  matchedInfluencerId: string | null;
  matchedInfluencerName: string | null;
  matchReason: string | null;
  duplicateOfRow: number | null;
  duplicatePostMatch?: { url: string; reason: string; influencerId?: string };
  isDuplicate?: boolean;
  comparisons: FieldComparison[];
  excluded: boolean;
  financial?: RowFinancialCalculation;
}

export interface ImportAnalysisSummary {
  total: number;
  newCount: number;
  existingCount: number;
  duplicateInFileCount: number;
  potentialDuplicateCount: number;
  invalidCount: number;
  requiresReviewCount: number;
  readyToImportCount: number;
}

export interface PipelineOptions {
  defaultCountry?: CountryCode;
  defaultCurrency?: string | null;
  autoCategorize?: boolean;
  allowCategoryOverwrite?: boolean;
  enrichmentRequired?: boolean;
  excludedRowNumbers?: readonly number[];
}

function normalizeMatchText(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .normalize("NFD")
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeCompactText(value: string | null | undefined): string {
  return normalizeMatchText(value).replace(/\s+/g, "");
}

function normalizeUrlKey(value: string | null | undefined): string {
  const cleaned = cleanUrlText(value);
  if (!cleaned) return "";
  try {
    const parsed = new URL(/^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`);
    const host = parsed.hostname.toLowerCase().replace(/^(?:www\.|m\.|mbasic\.)/, "");
    const pathname = parsed.pathname.replace(/\/+$/, "").toLowerCase();
    // Preserve facebook profile.php?id=...
    if (host.includes("facebook.com") && pathname === "/profile.php" && parsed.searchParams.get("id")) {
      return `${host}${pathname}?id=${parsed.searchParams.get("id")!.toLowerCase()}`;
    }
    return `${host}${pathname}`;
  } catch {
    return cleaned.replace(/^https?:\/\/(www\.|m\.)?/i, "").split(/[?#]/)[0]!.replace(/\/+$/, "").toLowerCase();
  }
}

function normalizeMediaUrlKey(value: string | null | undefined): string {
  const cleaned = cleanUrlText(value);
  if (!cleaned) return "";
  return mediaUrlKey(extractInstagramMediaUrl(cleaned)?.canonicalUrl ?? cleaned) ?? "";
}

function normalizeSamplePost(value: string) {
  const text = cleanUrlText(value);
  if (!text) return "";
  if (/^[A-Za-z0-9_-]{5,80}$/.test(text)) return "https://www.instagram.com/p/" + text + "/";
  if (/^\/?(?:reels?|p|tv)\//i.test(text)) return "https://www.instagram.com/" + text.replace(/^\//, "");
  return text;
}

export function importIdentityKeys(row: NormalizedInfluencerRecord | ExistingInfluencerSnapshot): string[] {
  const handle = normalizeInstagramInput(row.handle).handle ?? normalizeInstagramInput(row.profile_url).handle;
  const youtube = normalizeUrlKey(row.youtube_channel_url);
  const facebook = normalizeUrlKey(row.facebook_profile_url);
  const media = [
    ...(row.other_profiles ?? []).map((profile) => profile.url),
    ...(row.sample_posts ?? []).map(normalizeSamplePost),
    ...("known_post_urls" in row ? (row.known_post_urls ?? []).map(normalizeSamplePost) : []),
  ].map(normalizeMediaUrlKey).filter(Boolean);
  return [...new Set([
    ...(handle ? ["instagram-handle:" + handle] : []),
    ...(youtube ? ["youtube-profile:" + youtube] : []),
    ...(facebook ? ["facebook-profile:" + facebook] : []),
    ...Object.entries(row.platform_account_ids ?? {}).filter(([, value]) => value)
      .map(([platform, value]) => "account:" + platform + ":" + value.trim().toLowerCase()),
    ...media.map((key) => "media:" + key),
  ])];
}

const CITY_SYNONYM_MAP: Record<string, string> = {
  bangalore: "bengaluru",
  bombay: "mumbai",
  madras: "chennai",
  calcutta: "kolkata",
  gurgaon: "gurugram",
  mysore: "mysuru",
  trivandrum: "thiruvananthapuram",
  baroda: "vadodara",
  poona: "pune",
  cochin: "kochi",
  benaras: "varanasi",
  ncr: "delhi",
  "new delhi": "delhi",
  "delhi ncr": "delhi",
};

function canonicalCity(city: string | null | undefined): string {
  const norm = normalizeMatchText(city);
  if (!norm) return "";
  return CITY_SYNONYM_MAP[norm] ?? norm;
}

function citiesMatch(cityA: string | null | undefined, cityB: string | null | undefined): boolean {
  const a = canonicalCity(cityA);
  const b = canonicalCity(cityB);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.split(" ").some((tok) => tok.length >= 4 && b.split(" ").includes(tok))) return true;
  return diceCoefficient(a, b) >= 0.78;
}

function diceCoefficient(a: string, b: string): number {
  const s1 = normalizeCompactText(a);
  const s2 = normalizeCompactText(b);
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) return 0;

  const bigrams = new Map<string, number>();
  for (let i = 0; i < s1.length - 1; i++) {
    const bg = s1.slice(i, i + 2);
    bigrams.set(bg, (bigrams.get(bg) ?? 0) + 1);
  }
  let hits = 0;
  for (let i = 0; i < s2.length - 1; i++) {
    const bg = s2.slice(i, i + 2);
    const count = bigrams.get(bg) ?? 0;
    if (count > 0) {
      bigrams.set(bg, count - 1);
      hits++;
    }
  }
  return (2 * hits) / (s1.length - 1 + (s2.length - 1));
}

function collectMappedValues(raw: Record<string, string>, mapping: ColumnMappingRecord): Partial<Record<ThunderFieldKey, string>> {
  const out: Partial<Record<ThunderFieldKey, string>> = {};
  for (const [col, target] of Object.entries(mapping)) {
    if (!target || isCustomFieldTarget(target) || isCampaignFinancialTarget(target)) continue;
    const val = raw[col];
    if (val !== undefined && val !== "") {
      out[target as ThunderFieldKey] = val;
    }
  }
  return out;
}

export function normalizeAndValidateRow(
  raw: Record<string, string>,
  mapping: ColumnMappingRecord,
  options: PipelineOptions = {},
): { normalized: NormalizedInfluencerRecord; errors: string[]; warnings: string[] } {
  const mapped = collectMappedValues(raw, mapping);
  const errors: string[] = [];
  const warnings: string[] = [];
  const defaultCountry = options.defaultCountry ?? "IN";
  const defaultCurrency = options.defaultCurrency ?? null;

  // 1. Social identifiers
  let handle: string | null = null;
  let profileUrl: string | null = null;
  let hadSocialError = false;
  let needsHandleEnrichment = false;
  let samplePosts: string[] = [];

  const handleInstagramMediaFallback = (rawVal: string, errorMsg: string) => {
    const media = extractInstagramMediaUrl(rawVal);
    if (!media) {
      errors.push(errorMsg);
      hadSocialError = true;
      return;
    }
    samplePosts.push(media.canonicalUrl);
    if (media.handle) {
      if (!handle) {
        handle = media.handle;
        profileUrl = media.profileUrl;
        warnings.push(`Extracted @${media.handle} from Instagram ${media.kind} link.`);
      } else if (handle !== media.handle) {
        warnings.push(`Instagram username (@${handle}) differs from ${media.kind} link (@${media.handle}).`);
      }
    } else {
      needsHandleEnrichment = true;
      const label = media.kind === "reel" ? "Reel" : media.kind === "tv" ? "IGTV" : media.kind === "story" ? "Story" : "Post";
      warnings.push(`Instagram ${label} link saved under sample posts — add @username later to enable profile sync.`);
    }
  };

  if (mapped.handle) {
    const ig = normalizeInstagramInput(mapped.handle);
    if (ig.error) {
      handleInstagramMediaFallback(mapped.handle, ig.error);
    } else {
      handle = ig.handle;
      profileUrl = ig.profileUrl;
    }
  }
  if (mapped.instagram_profile_url) {
    const igUrl = normalizeInstagramInput(mapped.instagram_profile_url, { requireUrl: true });
    if (igUrl.error) {
      handleInstagramMediaFallback(mapped.instagram_profile_url, igUrl.error);
    } else if (igUrl.handle) {
      if (handle && handle !== igUrl.handle) {
        warnings.push(`Instagram username (@${handle}) differs from profile URL (@${igUrl.handle}); using profile URL.`);
      }
      handle = igUrl.handle;
      profileUrl = igUrl.profileUrl;
    }
  }

  let youtubeHandle: string | null = null;
  let youtubeUrl: string | null = null;
  let youtubeAccountId: string | null = null;
  if (mapped.youtube_channel_url) {
    const yt = normalizeYouTubeUrl(mapped.youtube_channel_url);
    if (yt.error) {
      errors.push(yt.error);
      hadSocialError = true;
    } else {
      youtubeHandle = yt.handle;
      youtubeUrl = yt.canonicalUrl;
      youtubeAccountId = yt.accountId;
    }
  }

  let facebookUrl: string | null = null;
  let facebookAccountId: string | null = null;
  if (mapped.facebook_profile_url) {
    const fb = normalizeFacebookUrl(mapped.facebook_profile_url);
    if (fb.error) {
      errors.push(fb.error);
      hadSocialError = true;
    } else {
      facebookUrl = fb.canonicalUrl;
      facebookAccountId = fb.accountId;
    }
  }

  const splitMultiUrls = (rawVal: string): string[] => {
    const joinedWrapped = rawVal.replace(/\r\n/g, "\n").replace(/\n+(?!\s*(?:https?:\/\/|www\.|@))/gi, "");
    return joinedWrapped
      .split(/[,;\n]+/)
      .map((s) => cleanUrlText(s) ?? "")
      .filter(Boolean);
  };

  const otherProfiles: { platform: string; url: string; handle: string | null }[] = [];
  if (mapped.other_profiles) {
    for (const part of splitMultiUrls(mapped.other_profiles)) {
      const parsed = parseAnySocialInput(part);
      if (parsed.error || !parsed.canonicalUrl) {
        warnings.push(`Skipped unrecognized social profile "${part}": ${parsed.error ?? "invalid URL"}`);
      } else if (parsed.platform === "instagram" && !handle && parsed.handle) {
        handle = parsed.handle;
        profileUrl = parsed.canonicalUrl;
      } else if (parsed.platform === "youtube" && !youtubeUrl && parsed.canonicalUrl) {
        youtubeUrl = parsed.canonicalUrl;
        youtubeHandle = parsed.handle;
      } else if (parsed.platform === "facebook" && !facebookUrl && parsed.canonicalUrl) {
        facebookUrl = parsed.canonicalUrl;
      } else {
        otherProfiles.push({ platform: parsed.platform, url: parsed.canonicalUrl, handle: parsed.handle });
      }
    }
  }

  if (mapped.sample_posts) {
    const lines = mapped.sample_posts.split(/[,;\n]+/).map((line) => line.trim()).filter(Boolean);
    const posts = lines.every((line) => extractInstagramMediaUrl(normalizeSamplePost(line))) ? lines : splitMultiUrls(mapped.sample_posts);
    for (const part of posts) {
      const media = extractInstagramMediaUrl(normalizeSamplePost(part));
      if (media) {
        samplePosts.push(media.canonicalUrl);
        if (media.handle && !handle) {
          handle = media.handle;
          profileUrl = media.profileUrl;
          warnings.push(`Extracted @${media.handle} from Instagram ${media.kind} link.`);
        }
        continue;
      }
      const ig = normalizeInstagramInput(part);
      if (!ig.error && ig.handle) {
        if (!handle) {
          handle = ig.handle;
          profileUrl = ig.profileUrl;
        }
        continue;
      }
      if (/^https?:\/\//i.test(part)) {
        samplePosts.push(part);
      } else {
        warnings.push(`Skipped unrecognized sample post link "${part}".`);
      }
    }
    if (!handle && samplePosts.length > 0) {
      needsHandleEnrichment = true;
      warnings.push("Instagram Reel/Post link saved under sample posts — add @username later to enable profile sync.");
    }
  }

  samplePosts = uniqueMediaUrls(samplePosts);
  if (!handle && samplePosts.length > 0) {
    for (const postUrl of samplePosts) {
      otherProfiles.push({ platform: "instagram_post", url: postUrl, handle: null });
    }
  }

  const platformAccountIds: Record<string, string> = {};
  const explicitPlatformId = cleanText(mapped.platform_account_id);
  if (explicitPlatformId) platformAccountIds.primary = explicitPlatformId;
  if (youtubeAccountId) platformAccountIds.youtube = youtubeAccountId;
  if (facebookAccountId) platformAccountIds.facebook = facebookAccountId;

  // 2. Contact
  const emailRes = normalizeEmail(mapped.email);
  if (emailRes.error) errors.push(emailRes.error);

  const phoneRes = normalizePhone(mapped.phone, defaultCountry);
  if (phoneRes.error) errors.push(phoneRes.error);

  const waRes = normalizePhone(mapped.whatsapp, defaultCountry);
  if (waRes.error) errors.push(waRes.error);

  // 3. Metrics (never treat missing as 0)
  const followersRes = parseAbbreviatedCount(mapped.followers);
  if (followersRes.error) errors.push(followersRes.error);

  const ytSubsRes = parseAbbreviatedCount(mapped.youtube_subscribers);
  if (ytSubsRes.error) errors.push(ytSubsRes.error);

  const avgViewsRes = parseAbbreviatedCount(mapped.avg_reel_views);
  if (avgViewsRes.error) errors.push(avgViewsRes.error);

  const avgLikesRes = parseAbbreviatedCount(mapped.avg_likes);
  if (avgLikesRes.error) errors.push(avgLikesRes.error);

  const avgCommentsRes = parseAbbreviatedCount(mapped.avg_comments);
  if (avgCommentsRes.error) errors.push(avgCommentsRes.error);

  const avgSharesRes = parseAbbreviatedCount(mapped.avg_shares);
  if (avgSharesRes.error) errors.push(avgSharesRes.error);

  const avgSavesRes = parseAbbreviatedCount(mapped.avg_saves);
  if (avgSavesRes.error) errors.push(avgSavesRes.error);

  const avgRepostsRes = parseAbbreviatedCount(mapped.avg_reposts);
  if (avgRepostsRes.error) errors.push(avgRepostsRes.error);

  const erRes = normalizePercentage(mapped.engagement_rate);
  if (erRes.error) errors.push(erRes.error);

  // 4. Pricing
  const reelPrice = normalizePrice(mapped.rate_reel, defaultCurrency);
  if (reelPrice.error) errors.push(reelPrice.error);

  const storyPrice = normalizePrice(mapped.rate_story, defaultCurrency);
  if (storyPrice.error) errors.push(storyPrice.error);

  const postPrice = normalizePrice(mapped.rate_carousel, defaultCurrency);
  if (postPrice.error) errors.push(postPrice.error);

  const ytPrice = normalizePrice(mapped.rate_youtube_video, defaultCurrency);
  if (ytPrice.error) errors.push(ytPrice.error);

  const collabPrice = normalizePrice(mapped.rate_collab, defaultCurrency);
  if (collabPrice.error) errors.push(collabPrice.error);

  const cityRes = validateLocationText(mapped.city, "City");
  if (cityRes.error) errors.push(cityRes.error);
  const stateRes = validateLocationText(mapped.state, "State");
  if (stateRes.error) errors.push(stateRes.error);
  const countryRes = validateLocationText(mapped.country, "Country");
  if (countryRes.error) errors.push(countryRes.error);
  const cityClean = cityRes.value;

  const formatsRes = normalizeFormats(mapped.formats);
  if (formatsRes.warning) warnings.push(formatsRes.warning);

  const managerContactRes = normalizeManagerContact(mapped.manager_contact, defaultCountry);
  if (managerContactRes.error) errors.push(managerContactRes.error);

  const managerNameClean = cleanText(mapped.manager_name);
  if (managerNameClean && (/^https?:\/\//i.test(managerNameClean) || /[^\s@]+@[^\s@]+\.[^\s@]+/.test(managerNameClean))) {
    warnings.push(`Manager name "${managerNameClean}" looks like a URL or email.`);
  }

  // 5. Name & non-blocking social identity check
  const creatorNameClean = cleanText(mapped.creator_name);
  if (creatorNameClean) {
    if (/^https?:\/\//i.test(creatorNameClean)) {
      errors.push(`Creator name "${creatorNameClean}" cannot be a URL.`);
    } else if (/^\d+(?:[.,]\d+)?$/.test(creatorNameClean)) {
      warnings.push(`Creator name "${creatorNameClean}" is numeric-only — verify creator name.`);
    }
  }

  const youtubeChannelName = cleanText(mapped.youtube_channel_name);
  if (youtubeChannelName && /^https?:\/\//i.test(youtubeChannelName)) {
    errors.push(`YouTube Channel Name "${youtubeChannelName}" cannot be a raw URL.`);
  }
  const hasNameColInMapping = Object.values(mapping).some((t) => t === "name");
  let name = cleanText(mapped.name)?.normalize("NFC") ?? youtubeChannelName;
  if (name && /^https?:\/\//i.test(name)) {
    errors.push(`Influencer name "${name}" cannot be a URL.`);
  } else if (name && /^\d+(?:[.,]\d+)?$/.test(name)) {
    warnings.push(`Influencer name "${name}" is numeric-only — verify creator name.`);
  }
  if (!name) {
    if (hasNameColInMapping || samplePosts.length === 0) {
      errors.push("Influencer Name is required and cannot be empty.");
    } else {
      const codeMatch = samplePosts[0].match(/\/(?:reel|p|tv)\/([a-z0-9_-]+)/i);
      name = handle ?? (codeMatch ? `Creator (${codeMatch[1]})` : "Unnamed Creator");
    }
  }

  const hasSupportingRowData =
    followersRes.value !== null ||
    ytSubsRes.value !== null ||
    avgViewsRes.value !== null ||
    avgLikesRes.value !== null ||
    avgCommentsRes.value !== null ||
    avgSharesRes.value !== null ||
    avgSavesRes.value !== null ||
    avgRepostsRes.value !== null ||
    erRes.value !== null ||
    reelPrice.amount !== null ||
    storyPrice.amount !== null ||
    postPrice.amount !== null ||
    ytPrice.amount !== null ||
    collabPrice.amount !== null ||
    emailRes.value !== null ||
    phoneRes.value !== null ||
    waRes.value !== null ||
    cityClean !== null;

  const hasIgUrlColInMapping = Object.values(mapping).some((t) => t === "instagram_profile_url");
  const hasIgColInMapping = Object.values(mapping).some(
    (t) => t === "handle" || t === "instagram_profile_url",
  );
  const hasSamplePostsColInMapping = Object.values(mapping).some((t) => t === "sample_posts");

  if (hasSamplePostsColInMapping && !hasIgColInMapping && !hasNameColInMapping && samplePosts.length === 0 && !hadSocialError) {
    errors.push("Reel Link is required when importing reels.");
  }

  if (!hadSocialError && !handle && !youtubeUrl && !youtubeHandle && !facebookUrl && otherProfiles.length === 0) {
    if (hasIgUrlColInMapping) {
      errors.push("Instagram Profile URL or Instagram Username is required for Instagram imports.");
    } else if (name && hasSupportingRowData) {
      otherProfiles.push({ platform: "unlinked", url: "", handle: null });
      needsHandleEnrichment = true;
      warnings.push("No social handle or URL provided — saved for review so you can attach @username later.");
    } else {
      errors.push("Missing social identifier: provide an Instagram handle/URL, YouTube URL, Facebook URL, or other social profile.");
    }
  }

  const rateCurrency =
    reelPrice.currency ??
    storyPrice.currency ??
    postPrice.currency ??
    ytPrice.currency ??
    collabPrice.currency ??
    defaultCurrency ??
    null;

  // 6. Profile, location, tags & booleans
  const genderRes = normalizeGender(mapped.gender);
  if (genderRes.error) warnings.push(genderRes.error);

  const barterRes = normalizeBoolean(mapped.open_to_barter);
  if (barterRes.error) warnings.push(barterRes.error);

  const gstRes = normalizeBoolean(mapped.gst_registered);
  if (gstRes.error) warnings.push(gstRes.error);

  const bio = cleanMultilineText(mapped.bio);
  const subcategory = cleanText(mapped.subcategory);
  const notes = cleanMultilineText(mapped.negotiation_notes);
  const tagsList = normalizeList(mapped.tags);
  const explicitCategories = standardizeCategories(mapped.niche_tags);

  const autoCat = options.autoCategorize === false
    ? { categories: explicitCategories, autoAssigned: false }
    : categorizeInfluencer(
        {
          explicitCategories,
          bio,
          subcategory,
          tags: tagsList,
          notes,
        },
        { allowOverwrite: options.allowCategoryOverwrite },
      );

  const platformTiers = classifyPlatformTiers({
    followers: followersRes.value,
    youtubeSubscribers: ytSubsRes.value,
  });

  const customFields: Record<string, unknown> = {};
  if (creatorNameClean) customFields.creator_name = creatorNameClean;
  if (avgSharesRes.value !== null) customFields.avg_shares = avgSharesRes.value;
  if (avgSavesRes.value !== null) customFields.avg_saves = avgSavesRes.value;
  if (avgRepostsRes.value !== null) customFields.avg_reposts = avgRepostsRes.value;
  for (const [col, target] of Object.entries(mapping)) {
    if (!isCustomFieldTarget(target)) continue;
    const val = cleanText(raw[col]);
    const fieldName = getCustomFieldName(col, target);
    if (val) customFields[fieldName] = val;
  }

  const normalized: NormalizedInfluencerRecord = {
    name,
    handle,
    profile_url: profileUrl,
    youtube_channel_name: youtubeChannelName,
    youtube_handle: youtubeHandle,
    youtube_channel_url: youtubeUrl,
    youtube_subscribers: ytSubsRes.value,
    facebook_profile_url: facebookUrl,
    other_profiles: uniqueMedia(otherProfiles, (profile) => profile.url),
    sample_posts: samplePosts,
    custom_fields: customFields,
    platform_account_ids: platformAccountIds,
    email: emailRes.value,
    phone: phoneRes.value,
    whatsapp: waRes.value,
    followers: followersRes.value,
    avg_reel_views: avgViewsRes.value,
    avg_likes: avgLikesRes.value,
    avg_comments: avgCommentsRes.value,
    engagement_rate: erRes.value,
    niche_tags: autoCat.categories,
    subcategory,
    bio,
    city: cityClean,
    state: stateRes.value,
    country: countryRes.value,
    languages: normalizeList(mapped.languages),
    gender: genderRes.value,
    age_group: cleanText(mapped.age_group),
    content_styles: normalizeList(mapped.content_styles),
    formats: formatsRes.values,
    rate_reel: reelPrice.amount,
    rate_story: storyPrice.amount,
    rate_carousel: postPrice.amount,
    rate_youtube_video: ytPrice.amount,
    rate_collab: collabPrice.amount,
    rate_currency: rateCurrency,
    open_to_barter: barterRes.value,
    gst_registered: gstRes.value,
    manager_name: managerNameClean,
    manager_contact: managerContactRes.value,
    negotiation_notes: notes,
    tags: tagsList,
    source: "import",
    enrichment_required:
      options.enrichmentRequired === true ||
      needsHandleEnrichment ||
      (followersRes.value === null && ytSubsRes.value === null && !emailRes.value && !phoneRes.value),
    platform_tiers: platformTiers,
    auto_categorized: autoCat.autoAssigned,
  };

  return { normalized, errors, warnings };
}

function stringifyCompareVal(val: unknown): string {
  if (val === null || val === undefined || val === "") return "";
  if (Array.isArray(val)) return val.join(", ");
  return String(val);
}

const COMPARE_FIELDS: { key: keyof ExistingInfluencerSnapshot & keyof NormalizedInfluencerRecord; label: string }[] = [
  { key: "name", label: "Name" },
  { key: "handle", label: "Instagram Handle" },
  { key: "youtube_channel_url", label: "YouTube URL" },
  { key: "facebook_profile_url", label: "Facebook URL" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "followers", label: "Followers" },
  { key: "youtube_subscribers", label: "Subscribers" },
  { key: "engagement_rate", label: "Engagement Rate" },
  { key: "avg_reel_views", label: "Avg Views" },
  { key: "city", label: "City" },
  { key: "state", label: "State" },
  { key: "niche_tags", label: "Category" },
  { key: "rate_reel", label: "Reel Rate" },
  { key: "rate_story", label: "Story Rate" },
  { key: "rate_carousel", label: "Post Rate" },
  { key: "rate_collab", label: "Collab Rate" },
  { key: "sample_posts", label: "Reel / Post URLs" },
];

export function buildComparisons(existing: ExistingInfluencerSnapshot, incoming: NormalizedInfluencerRecord): FieldComparison[] {
  const out: FieldComparison[] = [];
  for (const f of COMPARE_FIELDS) {
    const ex = stringifyCompareVal(existing[f.key]);
    const inc = stringifyCompareVal(incoming[f.key]);
    if (!ex && !inc) continue;
    const conflicting = Boolean(ex && inc && ex.toLowerCase() !== inc.toLowerCase());
    out.push({ field: f.key, label: f.label, existingValue: ex || "—", incomingValue: inc || "—", conflicting });
  }
  return out;
}

/**
 * Runs 2-level duplicate detection (within-file + against existing DB records)
 * and computes final classifications and summary counts.
 */
export function analyzeImportDataset(
  rows: Record<string, string>[],
  mapping: ColumnMappingRecord,
  existingRecords: ExistingInfluencerSnapshot[],
  options: PipelineOptions = {},
): { rows: AnalyzedImportRow[]; summary: ImportAnalysisSummary } {
  // Build fast lookup indexes for existing DB influencers
  const byIdentity = new Map<string, Map<string, ExistingInfluencerSnapshot>>();
  const byEmail = new Map<string, ExistingInfluencerSnapshot[]>();
  const byPhone = new Map<string, ExistingInfluencerSnapshot[]>();

  type IndexedExistingName = {
    ex: ExistingInfluencerSnapshot;
    normName: string;
    compactName: string;
    firstToken: string;
    city: string | null;
  };
  const indexedNames: IndexedExistingName[] = [];
  const byCompactName = new Map<string, IndexedExistingName[]>();

  for (const ex of existingRecords) {
    for (const key of importIdentityKeys(ex)) {
      const matches = byIdentity.get(key) ?? new Map<string, ExistingInfluencerSnapshot>();
      matches.set(ex.id, ex);
      byIdentity.set(key, matches);
    }
    if (ex.email) {
      const k = ex.email.toLowerCase();
      byEmail.set(k, [...(byEmail.get(k) ?? []), ex]);
    }
    if (ex.phone) {
      byPhone.set(ex.phone, [...(byPhone.get(ex.phone) ?? []), ex]);
    }

    const normName = normalizeMatchText(ex.name);
    const compactName = normName.replace(/\s+/g, "");
    if (compactName) {
      const entry: IndexedExistingName = {
        ex,
        normName,
        compactName,
        firstToken: normName.split(" ")[0] ?? "",
        city: ex.city,
      };
      indexedNames.push(entry);
      const list = byCompactName.get(compactName);
      if (list) list.push(entry);
      else byCompactName.set(compactName, [entry]);
    }
  }

  const excludedRows = new Set(options.excludedRowNumbers);
  const fileSeenOther = new Map<string, number>();
  const fileSeenEmail = new Map<string, number>();
  const fileSeenPhone = new Map<string, number>();
  const fileSeenName = new Map<string, { rowNumber: number; city: string | null }[]>();

  const analyzed: AnalyzedImportRow[] = [];

  const SUMMARY_LABEL_RE = /^(?:grand\s+total|sub[-\s]?total|total(?:\s*[:(].*)?|summary|overall\s+total|average|avg)(?:\s*\(\d+\))?$/i;
  const DIVIDER_LABEL_RE = /^(?:campaign(?:\s+name)?|section)(?:\s*[:\-].*)?$/i;

  const isSummaryOrDividerRow = (raw: Record<string, string>): boolean => {
    const mapped = collectMappedValues(raw, mapping);
    const nonEmptyMapped = Object.values(mapped).map((v) => cleanText(v)).filter((v): v is string => v !== null);
    if (nonEmptyMapped.length === 0) return true;

    const firstRawCell = Object.values(raw).map((v) => cleanText(v)).find((v) => v !== null) ?? "";
    const leadText = cleanText(mapped.name) ?? firstRawCell;

    const hasSocialOrContact = Boolean(
      cleanText(mapped.handle) ||
        cleanText(mapped.instagram_profile_url) ||
        cleanText(mapped.sample_posts) ||
        cleanText(mapped.youtube_channel_url) ||
        cleanText(mapped.facebook_profile_url) ||
        cleanText(mapped.other_profiles) ||
        cleanText(mapped.email) ||
        cleanText(mapped.phone) ||
        cleanText(mapped.whatsapp),
    );

    if (!hasSocialOrContact && SUMMARY_LABEL_RE.test(leadText)) return true;

    const hasMetricOrPrice = Boolean(
      cleanText(mapped.followers) ||
        cleanText(mapped.youtube_subscribers) ||
        cleanText(mapped.avg_reel_views) ||
        cleanText(mapped.avg_likes) ||
        cleanText(mapped.avg_comments) ||
        cleanText(mapped.avg_shares) ||
        cleanText(mapped.avg_saves) ||
        cleanText(mapped.avg_reposts) ||
        cleanText(mapped.rate_reel) ||
        cleanText(mapped.rate_collab),
    );

    if (!hasSocialOrContact && !hasMetricOrPrice && DIVIDER_LABEL_RE.test(leadText)) return true;

    // Repeated header rows inside multi-section spreadsheets (e.g. Name == "Name", City == "City")
    const matchingHeaders = Object.entries(raw).filter(([col, val]) => {
      const cleaned = cleanText(val);
      return cleaned !== null && cleaned.toLowerCase() === col.trim().toLowerCase();
    });
    if (matchingHeaders.length >= 2 && matchingHeaders.length >= Math.min(3, nonEmptyMapped.length)) {
      return true;
    }

    return false;
  };

  const hasAnyValidDataRow = rows.some((r) => !isSummaryOrDividerRow(r));

  for (let i = 0; i < rows.length; i++) {
    const rowNumber = i + 1;
    const raw = rows[i];
    if (hasAnyValidDataRow && isSummaryOrDividerRow(raw)) {
      continue;
    }
    const { normalized, errors, warnings } = normalizeAndValidateRow(raw, mapping, options);
    const financial = computeRowFinancials(raw, mapping, options.defaultCurrency ?? null);
    if (financial.errors.length > 0) errors.push(...financial.errors);
    if (financial.warnings.length > 0) warnings.push(...financial.warnings);

    const payInvoiceCheck = validatePaymentAndInvoice(raw, mapping);
    if (payInvoiceCheck.errors.length > 0) errors.push(...payInvoiceCheck.errors);
    if (payInvoiceCheck.warnings.length > 0) warnings.push(...payInvoiceCheck.warnings);

    const emailStatusCheck = normalizeEmailStatus(extractEmailStatusRaw(raw, mapping));
    if (emailStatusCheck.warning) warnings.push(emailStatusCheck.warning);

    const findColForTarget = (targetKey: string): string => {
      for (const [col, t] of Object.entries(mapping)) {
        if (t === targetKey) return col;
      }
      return "";
    };
    const inferColumnForMessage = (msg: string): string => {
      const m = msg.toLowerCase();
      if (/financial mismatch/.test(m)) return findColForTarget("__deal_profit__") || findColForTarget("__deal_client_price__");
      if (/cost to influencer|payout/.test(m)) return findColForTarget("__deal_payout__");
      if (/cost to client|client price/.test(m)) return findColForTarget("__deal_client_price__");
      if (/profit/.test(m)) return findColForTarget("__deal_profit__") || findColForTarget("__deal_client_price__");
      if (/invoice link/.test(m)) return findColForTarget("__deal_invoice_url__");
      if (/payment status|invoice state/.test(m)) return findColForTarget("__deal_payment_status__");
      if (/email status/.test(m)) return findColForTarget("__deal_email_status__");
      if (/reel link is required/.test(m)) return findColForTarget("sample_posts");
      if (/instagram profile url or instagram username is required/.test(m)) return findColForTarget("instagram_profile_url") || findColForTarget("handle");
      if (/instagram/.test(m)) return findColForTarget("instagram_profile_url") || findColForTarget("handle");
      if (/youtube/.test(m)) return findColForTarget("youtube_channel_url") || findColForTarget("youtube_subscribers");
      if (/facebook/.test(m)) return findColForTarget("facebook_profile_url");
      if (/email/.test(m)) return findColForTarget("email");
      if (/whatsapp/.test(m)) return findColForTarget("whatsapp");
      if (/phone/.test(m)) return findColForTarget("phone");
      if (/follower|numeric count|non-negative/.test(m)) return findColForTarget("followers") || findColForTarget("avg_reel_views");
      if (/engagement/.test(m)) return findColForTarget("engagement_rate");
      if (/manager contact/.test(m)) return findColForTarget("manager_contact");
      if (/city/.test(m)) return findColForTarget("city");
      if (/state/.test(m)) return findColForTarget("state");
      if (/country/.test(m)) return findColForTarget("country");
      if (/format/.test(m)) return findColForTarget("formats");
      if (/yes\/no/.test(m)) return findColForTarget("open_to_barter") || findColForTarget("gst_registered");
      if (/price/.test(m)) return findColForTarget("rate_reel") || findColForTarget("rate_collab");
      if (/name/.test(m)) return findColForTarget("name");
      return "";
    };
    const cellIssues: CellValidationIssue[] = [
      ...errors.map((reason) => {
        const column = inferColumnForMessage(reason);
        return {
          rowNumber,
          column: column || "Row",
          value: column ? (raw[column] ?? "") : "",
          reason,
          severity: "error" as const,
        };
      }),
      ...warnings.map((reason) => {
        const column = inferColumnForMessage(reason);
        return {
          rowNumber,
          column: column || "Row",
          value: column ? (raw[column] ?? "") : "",
          reason,
          severity: "warning" as const,
        };
      }),
    ];

    if (errors.length > 0) {
      analyzed.push({
        rowNumber,
        raw,
        normalized,
        classification: "invalid",
        errors,
        warnings,
        cellIssues,
        matchedInfluencerId: null,
        matchedInfluencerName: null,
        matchReason: null,
        duplicateOfRow: null,
        comparisons: [],
        excluded: false,
        financial,
      });
      continue;
    }

    let duplicateOfRow: number | null = null;
    const identities = importIdentityKeys(normalized);

    const postUrls = [
      ...normalized.sample_posts.filter((url) => extractInstagramMediaUrl(url)?.kind !== "story"),
      ...normalized.other_profiles.flatMap(({ url }) => {
        const post = extractInstagramMediaUrl(url);
        return post && post.kind !== "story" ? [url] : [];
      }),
    ];
    let duplicatePostMatch: AnalyzedImportRow["duplicatePostMatch"];
    for (const url of postUrls) {
      const key = normalizeMediaUrlKey(url);
      const earlierRow = fileSeenOther.get(key);
      const existing = byIdentity.get("media:" + key)?.values().next().value;
      if (earlierRow !== undefined || existing) {
        duplicatePostMatch = {
          url,
          reason: earlierRow !== undefined
            ? `This Reel/Post URL also appears in row ${earlierRow}.`
            : `This Reel/Post URL is already linked to ${existing?.name ?? "an existing influencer"}.`,
          influencerId: existing?.id,
        };
        break;
      }
    }

    if (!excludedRows.has(rowNumber)) {
      for (const key of identities) {
        if (key.startsWith("media:") && !fileSeenOther.has(key.slice(6))) {
          fileSeenOther.set(key.slice(6), rowNumber);
        }
      }
    }

    const matches = new Map<string, ExistingInfluencerSnapshot>();
    for (const key of identities) {
      for (const [id, record] of byIdentity.get(key) ?? []) matches.set(id, record);
    }
    if (matches.size > 1) {
      analyzed.push({
        rowNumber, raw, normalized, classification: "invalid",
        errors: ["Account or media links match different influencers. Correct the identifiers before importing."],
        warnings, matchedInfluencerId: null, matchedInfluencerName: null, matchReason: null,
        duplicateOfRow: null, duplicatePostMatch, comparisons: [], excluded: false, financial,
      });
      continue;
    }
    const matched = matches.values().next().value;
    const matchReason = "Matched an existing influencer by account or media link.";

    if (matched) {
      analyzed.push({
        rowNumber,
        raw,
        normalized,
        classification: "existing",
        errors: [],
        warnings,
        cellIssues,
        matchedInfluencerId: matched.id,
        matchedInfluencerName: matched.name,
        matchReason,
        duplicateOfRow: null,
        duplicatePostMatch,
        comparisons: buildComparisons(matched, normalized),
        excluded: false,
        financial,
      });
      continue;
    }

    // Secondary signals (evaluated for every row including name-only & reel-link rows!)
    let potentialMatch: ExistingInfluencerSnapshot | undefined;
    let potentialReason: string | null = null;

    if (normalized.email && byEmail.has(normalized.email.toLowerCase())) {
      potentialMatch = byEmail.get(normalized.email.toLowerCase())![0];
      potentialReason = `Shares email (${normalized.email}) with "${potentialMatch.name}" — review before merging`;
    } else if (normalized.phone && byPhone.has(normalized.phone)) {
      potentialMatch = byPhone.get(normalized.phone)![0];
      potentialReason = `Shares phone (${normalized.phone}) with "${potentialMatch.name}" — review before merging`;
    } else if (normalized.email && fileSeenEmail.has(normalized.email.toLowerCase())) {
      const prevRow = fileSeenEmail.get(normalized.email.toLowerCase())!;
      potentialReason = `Shares email (${normalized.email}) with row ${prevRow} in file`;
      duplicateOfRow = prevRow;
    } else if (normalized.phone && fileSeenPhone.has(normalized.phone)) {
      const prevRow = fileSeenPhone.get(normalized.phone)!;
      potentialReason = `Shares phone (${normalized.phone}) with row ${prevRow} in file`;
      duplicateOfRow = prevRow;
    } else if (normalized.name) {
      const incNormName = normalizeMatchText(normalized.name);
      const incCompact = incNormName.replace(/\s+/g, "");
      const incFirstTok = incNormName.split(" ")[0] ?? "";
      const isGenericPlaceholder = /^creator\s*\(/i.test(normalized.name) || /^unnamed creator/i.test(normalized.name);

      if (!isGenericPlaceholder && incCompact.length >= 2) {
        // Fast exact normalized match check first, then multi-signal scoring across existing records
        const exactHits = byCompactName.get(incCompact);
        if (exactHits && exactHits.length > 0) {
          const withCity = normalized.city
            ? exactHits.find((e) => citiesMatch(normalized.city, e.city))
            : undefined;
          const bestExact = withCity ?? exactHits[0];
          potentialMatch = bestExact.ex;
          potentialReason = withCity
            ? `Matching name & location ("${bestExact.ex.name}", ${bestExact.ex.city}) — @${bestExact.ex.handle ?? "no-ig"}`
            : `Exact name match with existing influencer "${bestExact.ex.name}" (@${bestExact.ex.handle ?? "no-ig"})`;
        } else {
          let bestCandidate: IndexedExistingName | undefined;
          let bestCombinedScore = 0;
          let matchedWithCity = false;

          for (const entry of indexedNames) {
            const sim = diceCoefficient(incNormName, entry.normName);
            const sameCity = citiesMatch(normalized.city, entry.city);
            const firstTokenPrefix =
              sameCity &&
              ((incFirstTok.length >= 4 && entry.firstToken === incFirstTok) ||
                (entry.firstToken.length >= 4 && incFirstTok === entry.firstToken));

            const qualifies = sim >= 0.85 || (sameCity && (sim >= 0.72 || firstTokenPrefix));
            if (!qualifies) continue;

            const combined = sim + (sameCity ? 0.2 : 0) + (firstTokenPrefix ? 0.05 : 0);
            if (combined > bestCombinedScore) {
              bestCombinedScore = combined;
              bestCandidate = entry;
              matchedWithCity = sameCity;
            }
          }

          if (bestCandidate) {
            potentialMatch = bestCandidate.ex;
            potentialReason = matchedWithCity
              ? `Similar name & matching location ("${bestCandidate.ex.name}", ${bestCandidate.ex.city}) — @${bestCandidate.ex.handle ?? "no-ig"}`
              : `Similar name to existing influencer "${bestCandidate.ex.name}" (@${bestCandidate.ex.handle ?? "no-ig"})`;
          }
        }

        // Also check within-file repeated normalized name (when no handle matched earlier)
        if (!potentialMatch && fileSeenName.has(incCompact)) {
          const prevMatches = fileSeenName.get(incCompact)!;
          const prevSameCity = normalized.city
            ? prevMatches.find((p) => citiesMatch(normalized.city, p.city))
            : prevMatches[0];
          const hit = prevSameCity ?? (prevMatches.length > 0 && incCompact.length >= 4 ? prevMatches[0] : undefined);
          if (hit) {
            duplicateOfRow = hit.rowNumber;
            potentialReason = normalized.city && prevSameCity
              ? `Same name & city (${normalized.city}) as row ${hit.rowNumber} in file`
              : `Same name as row ${hit.rowNumber} in file`;
          }
        }
      }
    }

    if (!excludedRows.has(rowNumber) && normalized.email) fileSeenEmail.set(normalized.email.toLowerCase(), rowNumber);
    if (!excludedRows.has(rowNumber) && normalized.phone) fileSeenPhone.set(normalized.phone, rowNumber);
    if (!excludedRows.has(rowNumber) && normalized.name) {
      const k = normalizeCompactText(normalized.name);
      if (k.length >= 2) {
        const list = fileSeenName.get(k);
        if (list) list.push({ rowNumber, city: normalized.city });
        else fileSeenName.set(k, [{ rowNumber, city: normalized.city }]);
      }
    }

    if (potentialMatch || potentialReason) {
      analyzed.push({
        rowNumber,
        raw,
        normalized,
        classification: "potential_duplicate",
        errors: [],
        warnings,
        cellIssues,
        matchedInfluencerId: potentialMatch?.id ?? null,
        matchedInfluencerName: potentialMatch?.name ?? null,
        matchReason: potentialReason,
        duplicateOfRow,
        duplicatePostMatch,
        comparisons: potentialMatch ? buildComparisons(potentialMatch, normalized) : [],
        excluded: false,
        financial,
      });
      continue;
    }

    const classification: RowClassification = warnings.length > 0 ? "requires_review" : "new";
    analyzed.push({
      rowNumber,
      raw,
      normalized,
      classification,
      errors: [],
      warnings,
      cellIssues,
      matchedInfluencerId: null,
      matchedInfluencerName: null,
      matchReason: null,
      duplicateOfRow: null,
      duplicatePostMatch,
      comparisons: [],
      excluded: false,
      financial,
    });
  }

  for (const row of analyzed) row.excluded = excludedRows.has(row.rowNumber);
  groupExactDuplicates(analyzed, existingRecords);
  return {
    rows: analyzed,
    summary: summarizeAnalyzedRows(analyzed),
  };
}

function groupExactDuplicates(rows: AnalyzedImportRow[], existing: ExistingInfluencerSnapshot[]) {
  const active = rows.filter((row) => !row.excluded && row.classification !== "invalid");
  const parents = active.map((_, index) => index);
  const firstByIdentity = new Map<string, number>();
  const find = (index: number) => {
    while (parents[index] !== index) {
      parents[index] = parents[parents[index]];
      index = parents[index];
    }
    return index;
  };
  active.forEach((row, index) => {
    const keys = importIdentityKeys(row.normalized);
    if (row.classification === "existing") keys.push("existing:" + row.matchedInfluencerId);
    for (const key of keys) {
      const previous = firstByIdentity.get(key);
      if (previous === undefined) firstByIdentity.set(key, index);
      else parents[find(index)] = find(previous);
    }
  });

  const groups = new Map<number, AnalyzedImportRow[]>();
  active.forEach((row, index) => {
    const root = find(index);
    const group = groups.get(root) ?? [];
    group.push(row);
    groups.set(root, group);
  });
  const existingById = new Map(existing.map((row) => [row.id, row]));

  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const [first, ...duplicates] = group;
    const ids = new Set(group.flatMap((row) =>
      row.classification === "existing" && row.matchedInfluencerId ? [row.matchedInfluencerId] : [],
    ));
    if (ids.size > 1) {
      for (const row of group) {
        row.classification = "invalid";
        row.errors.push("These grouped rows match different existing influencers. Correct the identifiers before importing.");
      }
      continue;
    }
    const matched = existingById.get([...ids][0]);
    if (matched) {
      first.classification = "existing";
      first.matchedInfluencerId = matched.id;
      first.matchedInfluencerName = matched.name;
      first.matchReason = "Matched an existing influencer through a linked row in the file.";
      first.duplicateOfRow = null;
      first.comparisons = buildComparisons(matched, first.normalized);
    }
    for (const duplicate of duplicates) {
      duplicate.classification = "duplicate_in_file";
      duplicate.duplicateOfRow = first.rowNumber;
      duplicate.matchReason = `Shares an account or media link with row ${first.rowNumber}.`;
    }
  }
}

export function summarizeAnalyzedRows(rows: AnalyzedImportRow[]): ImportAnalysisSummary {
  let newCount = 0;
  let existingCount = 0;
  let duplicateInFileCount = 0;
  let potentialDuplicateCount = 0;
  let invalidCount = 0;
  let requiresReviewCount = 0;
  let readyToImportCount = 0;

  for (const r of rows) {
    if (r.classification === "new") newCount++;
    else if (r.classification === "existing") existingCount++;
    else if (r.classification === "duplicate_in_file") duplicateInFileCount++;
    else if (r.classification === "potential_duplicate") potentialDuplicateCount++;
    else if (r.classification === "invalid") invalidCount++;
    else if (r.classification === "requires_review") requiresReviewCount++;

    if (!r.excluded && r.classification !== "invalid" && r.classification !== "duplicate_in_file" && r.classification !== "potential_duplicate") {
      readyToImportCount++;
    }
  }

  return {
    total: rows.length,
    newCount,
    existingCount,
    duplicateInFileCount,
    potentialDuplicateCount,
    invalidCount,
    requiresReviewCount,
    readyToImportCount,
  };
}

const SCALAR_DB_KEYS = [
  "name",
  "handle",
  "youtube_channel_name",
  "youtube_handle",
  "youtube_channel_url",
  "youtube_subscribers",
  "facebook_profile_url",
  "email",
  "phone",
  "whatsapp",
  "followers",
  "avg_reel_views",
  "avg_likes",
  "avg_comments",
  "engagement_rate",
  "subcategory",
  "bio",
  "city",
  "state",
  "country",
  "gender",
  "age_group",
  "rate_reel",
  "rate_story",
  "rate_carousel",
  "rate_youtube_video",
  "rate_collab",
  "rate_currency",
  "open_to_barter",
  "gst_registered",
  "manager_name",
  "manager_contact",
  "negotiation_notes",
] as const;

const ARRAY_DB_KEYS = ["niche_tags", "languages", "content_styles", "formats", "tags"] as const;

/**
 * Builds the database patch object for an existing influencer according to the
 * chosen DuplicateStrategy ("merge" or "update").
 * Never overwrites existing information with blank/null/empty imported values.
 */
export function buildDbPatchForExisting(
  existing: ExistingInfluencerSnapshot,
  incoming: NormalizedInfluencerRecord,
  strategy: Exclude<DuplicateStrategy, "skip">,
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};

  for (const key of SCALAR_DB_KEYS) {
    const incVal = incoming[key];
    if (incVal === null || incVal === undefined || incVal === "") continue;
    const exVal = existing[key];
    const isEmptyExisting = exVal === null || exVal === undefined || exVal === "";

    if (strategy === "update") {
      if (exVal !== incVal) patch[key] = incVal;
    } else if (strategy === "merge" && isEmptyExisting) {
      patch[key] = incVal;
    }
  }

  for (const key of ARRAY_DB_KEYS) {
    const incArr = incoming[key] ?? [];
    if (incArr.length === 0) continue;
    const exArr = existing[key] ?? [];
    if (strategy === "update") {
      patch[key] = incArr;
    } else if (strategy === "merge") {
      const merged = [...new Set([...exArr, ...incArr])];
      if (merged.length > exArr.length) patch[key] = merged;
    }
  }

  // Merge platform_account_ids and platform_tiers without erasing existing keys
  const mergedIds = { ...(existing.platform_account_ids ?? {}), ...(incoming.platform_account_ids ?? {}) };
  if (Object.keys(mergedIds).length > Object.keys(existing.platform_account_ids ?? {}).length) {
    patch.platform_account_ids = mergedIds;
  }

  const mergedTiers = { ...(existing.platform_tiers ?? {}), ...(incoming.platform_tiers ?? {}) };
  if (JSON.stringify(mergedTiers) !== JSON.stringify(existing.platform_tiers ?? {})) {
    patch.platform_tiers = mergedTiers;
  }

  const existingProfiles = existing.other_profiles ?? [];
  const combinedProfiles = uniqueMedia([...existingProfiles, ...incoming.other_profiles.filter((p) => p.url)], (p) => p.url);
  if (JSON.stringify(combinedProfiles) !== JSON.stringify(existingProfiles)) {
    patch.other_profiles = combinedProfiles;
  }

  if (Object.keys(incoming.custom_fields).length > 0) {
    const existingCustom = existing.custom_fields ?? {};
    const mergedCustom =
      strategy === "update"
        ? { ...existingCustom, ...incoming.custom_fields }
        : { ...incoming.custom_fields, ...existingCustom };
    if (JSON.stringify(mergedCustom) !== JSON.stringify(existingCustom)) {
      patch.custom_fields = mergedCustom;
    }
  }

  const existingPosts = existing.sample_posts ?? [];
  const combinedPosts = uniqueMediaUrls([...existingPosts, ...incoming.sample_posts]);
  if (combinedPosts.length !== existingPosts.length || combinedPosts.some((url, index) => url !== existingPosts[index])) {
    patch.sample_posts = combinedPosts;
  }

  return patch;
}

export function buildDbInsertPayload(
  incoming: NormalizedInfluencerRecord,
  workspaceId: string,
  userId: string,
): Record<string, unknown> {
  return {
    workspace_id: workspaceId,
    created_by: userId,
    source: "import",
    name: incoming.name,
    handle: incoming.handle,
    youtube_channel_name: incoming.youtube_channel_name,
    youtube_handle: incoming.youtube_handle,
    youtube_channel_url: incoming.youtube_channel_url,
    youtube_subscribers: incoming.youtube_subscribers,
    facebook_profile_url: incoming.facebook_profile_url,
    other_profiles: uniqueMedia(incoming.other_profiles, (profile) => profile.url),
    sample_posts: uniqueMediaUrls(incoming.sample_posts),
    custom_fields: incoming.custom_fields,
    platform_account_ids: incoming.platform_account_ids,
    email: incoming.email,
    phone: incoming.phone,
    whatsapp: incoming.whatsapp,
    followers: incoming.followers,
    avg_reel_views: incoming.avg_reel_views,
    avg_likes: incoming.avg_likes,
    avg_comments: incoming.avg_comments,
    engagement_rate: incoming.engagement_rate,
    niche_tags: incoming.niche_tags,
    subcategory: incoming.subcategory,
    bio: incoming.bio,
    city: incoming.city,
    state: incoming.state,
    country: incoming.country,
    languages: incoming.languages,
    gender: incoming.gender,
    age_group: incoming.age_group,
    content_styles: incoming.content_styles,
    formats: incoming.formats,
    rate_reel: incoming.rate_reel,
    rate_story: incoming.rate_story,
    rate_carousel: incoming.rate_carousel,
    rate_youtube_video: incoming.rate_youtube_video,
    rate_collab: incoming.rate_collab,
    rate_currency: incoming.rate_currency ?? "INR",
    open_to_barter: incoming.open_to_barter ?? false,
    gst_registered: incoming.gst_registered,
    manager_name: incoming.manager_name,
    manager_contact: incoming.manager_contact,
    negotiation_notes: incoming.negotiation_notes,
    tags: incoming.tags,
    enrichment_required: incoming.enrichment_required,
    platform_tiers: incoming.platform_tiers,
  };
}
