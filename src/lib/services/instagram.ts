import "server-only";
import { instagramImageUrl, instagramPostLink, uniqueMedia } from "@/lib/reel-links";
import type { Db } from "@/lib/supabase/server";
import { ServiceError, fromDb, isMissingColumn } from "./errors";
import { normalizeHandle } from "./influencers";
import { METRIC_KEYS, type MetricKey } from "./metrics";
import { BUCKET } from "./storage";

/**
 * Instagram public data through Meta's Business Discovery API (app: Infini8Graph for now).
 * Reads other creators' public numbers: followers, post count, and likes, comments and views per post.
 * view_count is reels only, and Meta omits it when the creator has turned off reel downloads.
 * Saves, shares and reach are owner-only (Insights), so those stay manual.
 * Token and IG account id live only on the server (environment variables).
 */

const VERSION = () => process.env.META_GRAPH_VERSION || "v24.0";

export function instagramEnabled() {
  return Boolean(process.env.META_ACCESS_TOKEN && process.env.META_IG_USER_ID);
}

type GraphMedia = {
  id: string; permalink?: string; shortcode?: string; timestamp?: string; like_count?: number; comments_count?: number; view_count?: number; reposts_count?: number;
  media_type?: string; media_product_type?: string; media_url?: string; thumbnail_url?: string;
};
type Discovery = {
  id?: string;
  username: string; name?: string; biography?: string; followers_count?: number; media_count?: number;
  profile_picture_url?: string;
  media?: { data: GraphMedia[]; paging?: { cursors?: { after?: string } } };
};

// reposts_count is documented as public but not explicitly for Business Discovery: if Meta
// rejects it, drop it for the rest of this server's life and retry once.
let repostsSupported = true;

async function discover(handle: string, mediaFields: string): Promise<Discovery> {
  try {
    return await discoverOnce(handle, repostsSupported ? mediaFields : mediaFields.replace(",reposts_count", ""));
  } catch (e) {
    if (repostsSupported && mediaFields.includes("reposts_count") && e instanceof ServiceError && /reposts_count/i.test(e.message)) {
      repostsSupported = false;
      return discoverOnce(handle, mediaFields.replace(",reposts_count", ""));
    }
    throw e;
  }
}

function parseRetryAfterSeconds(header: string | null): number {
  if (!header) return 3600;
  const numeric = Number(header.trim());
  if (Number.isFinite(numeric) && numeric > 0) return Math.min(24 * 3600, Math.ceil(numeric));
  const dateMs = Date.parse(header);
  if (!Number.isNaN(dateMs)) {
    const diff = Math.ceil((dateMs - Date.now()) / 1000);
    if (diff > 0) return Math.min(24 * 3600, diff);
  }
  return 3600;
}

export class InstagramRateLimitError extends ServiceError {
  retryAfterSeconds: number;
  constructor(message: string, retryAfterSeconds = 3600) {
    super(message);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

async function discoverOnce(handle: string, mediaFields: string, signal = AbortSignal.timeout(15000)): Promise<Discovery> {
  if (!instagramEnabled()) throw new ServiceError("Instagram lookup isn't set up. Add META_ACCESS_TOKEN and META_IG_USER_ID to the environment variables (.env.local, or Vercel → Settings → Environment Variables).", "validation");
  const h = normalizeHandle(handle);
  if (!/^[a-z0-9._]{1,30}$/.test(h)) throw new ServiceError("Enter a valid Instagram handle.", "validation");
  const fields = `business_discovery.username(${h}){id,username,name,biography,followers_count,media_count,${mediaFields}}`;
  const url = `https://graph.facebook.com/${VERSION()}/${process.env.META_IG_USER_ID}?fields=${encodeURIComponent(fields)}`;
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${process.env.META_ACCESS_TOKEN}` }, cache: "no-store", redirect: "error", signal });
  } catch {
    throw new ServiceError("Couldn't reach Instagram. Try again in a minute.");
  }
  const body = await res.json().catch(() => ({}));
  if (res.status === 429) {
    throw new InstagramRateLimitError(
      "Instagram rate limit reached. Try again in about an hour.",
      parseRetryAfterSeconds(res.headers.get("retry-after")),
    );
  }
  if (!res.ok || body.error) {
    const err = graphError(body.error, h);
    if (err instanceof InstagramRateLimitError) {
      err.retryAfterSeconds = parseRetryAfterSeconds(res.headers.get("retry-after"));
    }
    throw err;
  }
  return body.business_discovery as Discovery;
}

function graphError(err: { code?: number; error_subcode?: number; message?: string } | undefined, handle: string) {
  const code = err?.code;
  if (code === 190) return new ServiceError("Meta rejected the Instagram token (expired or invalid). Generate a new one and update META_ACCESS_TOKEN in the environment variables.");
  if (code === 4 || code === 17 || code === 32 || code === 613 || code === 80002)
    return new InstagramRateLimitError("Instagram rate limit reached. Try again in about an hour.");
  if ((code === 100 || code === 10 || code === 200) && /\bprofile_picture_url\b/i.test(err?.message ?? ""))
    return new ServiceError(`Instagram: ${err?.message}`);
  if (code === 10 || code === 200) return new ServiceError("The Instagram token is missing a permission (instagram_basic, instagram_manage_insights, pages_read_engagement).");
  if (code === 100 && /reposts_count/i.test(err?.message ?? "")) return new ServiceError(`Instagram: ${err?.message}`);
  // Our own account (META_IG_USER_ID) can't be read with this token: a setup problem, not the creator's account.
  if (code === 100 && (err?.error_subcode === 33 || /Unsupported get request|does not exist|missing permissions/i.test(err?.message ?? "")))
    return new ServiceError("Thunder can't reach the agency Instagram account in META_IG_USER_ID with this token. Check that the System User has the agency Page and Instagram account assigned, and that META_IG_USER_ID is that account's id.");
  if (code === 110 || err?.error_subcode === 2207013 || (code === 100 && /cannot be found|username/i.test(err?.message ?? "")))
    return new ServiceError(`@${handle} can't be looked up: it isn't a professional (Business or Creator) Instagram account, or the handle is wrong. Public personal accounts can't be read by apps.`, "validation");
  if (code === 100) return new ServiceError(`Instagram: ${err?.message ?? "request not allowed"}`);
  return new ServiceError(`Instagram: ${err?.message ?? "unknown error"}`);
}

export type ProfileLookup = {
  instagram_account_id: string | null;
  handle: string; name: string | null; bio: string | null; followers: number | null; media_count: number | null;
  /** Average (likes + comments) of recent posts as % of followers. */
  engagement_rate: number | null; posts_sampled: number;
  /** Average views of recent reels (null if none returned views). */
  avg_reel_views: number | null; reels_sampled: number;
  instagram_cover_url?: string;
};

export async function lookupProfile(handle: string, samplePosts?: string[]): Promise<ProfileLookup> {
  const imageFields = samplePosts ? ",permalink,media_type,media_url,thumbnail_url" : "";
  const mediaFields = `media.limit(12){like_count,comments_count,view_count,timestamp${imageFields}}`;
  let d: Discovery;
  try {
    d = await discover(handle, samplePosts ? `${mediaFields},profile_picture_url` : mediaFields);
  } catch (error) {
    if (!samplePosts || !(error instanceof ServiceError) || !/\bprofile_picture_url\b/i.test(error.message)) throw error;
    d = await discover(handle, mediaFields);
  }
  if (!d?.username) throw new ServiceError(`Instagram did not return a profile for @${handle}.`, "not_found");
  const media = uniqueMedia(d.media?.data ?? [], (m) => m.permalink, (m) => m.id);
  const posts = media.filter((m) => m.like_count !== undefined);
  const followers = d.followers_count ?? null;
  const reels = media.filter((m) => typeof m.view_count === "number");
  const avg = posts.length ? posts.reduce((t, m) => t + (m.like_count ?? 0) + (m.comments_count ?? 0), 0) / posts.length : null;
  const rawNumericId = typeof d.id === "string" ? d.id.trim() : "";
  const instagramAccountId = /^\d+$/.test(rawNumericId) ? rawNumericId : null;
  return {
    instagram_account_id: instagramAccountId,
    handle: d.username, name: d.name ?? null, bio: d.biography ?? null, followers, media_count: d.media_count ?? null,
    engagement_rate: avg !== null && followers ? Math.round((avg / followers) * 100 * 100) / 100 : null,
    posts_sampled: posts.length,
    avg_reel_views: reels.length ? Math.round(reels.reduce((t, m) => t + (m.view_count ?? 0), 0) / reels.length) : null,
    reels_sampled: reels.length,
    ...(samplePosts ? { instagram_cover_url: selectInstagramCover(media, samplePosts, d.profile_picture_url) } : {}),
  };
}

function selectInstagramCover(media: GraphMedia[], samplePosts: string[], profilePicture?: string) {
  const imageOf = (item: GraphMedia) => {
    if (item.media_type === "VIDEO") return instagramImageUrl(item.thumbnail_url);
    if (item.media_type === "IMAGE" || item.media_type === "CAROUSEL_ALBUM") return instagramImageUrl(item.media_url);
  };
  for (const sample of samplePosts) {
    const code = shortcode(sample);
    const match = code && media.find((item) => item.permalink && shortcode(item.permalink) === code);
    if (match) {
      const image = imageOf(match);
      if (image) return image;
    }
  }
  return instagramImageUrl(profilePicture) ?? media.map(imageOf).find(Boolean);
}

const COVER_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const MAX_COVER_BYTES = 2_500_000;

/** Workspace-scoped storage key for a creator's cached Instagram cover image. */
export function creatorCoverCachePath(workspaceId: string, influencerId: string) {
  return `${workspaceId}/influencers/${influencerId}/ig-cover`;
}

/** Downloads an Instagram CDN cover image and persists it in workspace storage so CDN expiry doesn't drop it. */
export async function cacheInstagramCoverImage(
  db: Db,
  workspaceId: string,
  influencerId: string,
  imageUrl: string,
): Promise<{ buffer: ArrayBuffer; contentType: string } | null> {
  const safeUrl = instagramImageUrl(imageUrl);
  if (!safeUrl) return null;
  let res: Response;
  try {
    res = await fetch(safeUrl, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000) });
  } catch {
    return null;
  }
  const contentType = res.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!res.ok || !COVER_MIME_TYPES.has(contentType)) {
    await res.body?.cancel();
    return null;
  }
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_COVER_BYTES) {
    await res.body?.cancel();
    return null;
  }
  const buffer = await res.arrayBuffer();
  if (!buffer.byteLength || buffer.byteLength > MAX_COVER_BYTES) return null;
  if (typeof db.storage?.from === "function") {
    await db.storage.from(BUCKET).upload(creatorCoverCachePath(workspaceId, influencerId), buffer, {
      contentType,
      upsert: true,
    }).catch(() => {});
  }
  return { buffer, contentType };
}

const BIO_NICHE_KEYWORDS: ReadonlyArray<[string, RegExp]> = [
  ["food", /\b(food|foodie|foodies|recipe|recipes|chef|cooking|culinary|baker|baking|cafe|restaurant|eats|streetfood)\b/i],
  ["fashion", /\b(fashion|style|stylist|outfit|outfits|ootd|apparel|wardrobe|menswear|womenswear)\b/i],
  ["beauty", /\b(beauty|makeup|skincare|cosmetics|mua|glam|haircare)\b/i],
  ["tech", /\b(tech|technology|gadget|gadgets|unboxing|software|coding|developer|ai)\b/i],
  ["fitness", /\b(fitness|gym|workout|workouts|yoga|athlete|bodybuilding|health|nutrition)\b/i],
  ["travel", /\b(travel|traveler|traveller|wanderlust|backpacking|trips)\b/i],
  ["comedy", /\b(comedy|comedian|humor|humour|skit|skits|meme|memes|satire)\b/i],
  ["parenting", /\b(mom|mama|motherhood|dad|parenting|family|toddler|baby)\b/i],
  ["finance", /\b(finance|fintech|investing|stocks|crypto|personalfinance|money)\b/i],
  ["gaming", /\b(gaming|gamer|esports|streamer|twitch)\b/i],
  ["education", /\b(education|educator|teacher|tutor|study|mentor|learning)\b/i],
  ["lifestyle", /\b(lifestyle|vlog|vlogger|grwm)\b/i],
];

/** Infers starter category tags from an Instagram bio so newly added/refreshed creators can be filtered by niche. */
export function inferNichesFromBio(bio: string | null | undefined): string[] {
  if (!bio) return [];
  return BIO_NICHE_KEYWORDS.filter(([, pattern]) => pattern.test(bio)).map(([niche]) => niche);
}

/** Updates profile metrics and the card cover together for the current handle. */
export async function refreshInfluencerFromInstagram(db: Db, workspaceId: string, influencerId: string) {
  const load = (fields: string) => db.from("influencers_thunder").select(fields)
    .eq("workspace_id", workspaceId).eq("id", influencerId).is("deleted_at", null).maybeSingle();
  const current = await load("handle, sample_posts, instagram_cover_url, niche_tags");
  const missingImageColumn = isMissingColumn(current.error, "instagram_cover_url");
  const { data, error } = missingImageColumn ? await load("handle, sample_posts") : current;
  fromDb(error, "Loading influencer");
  const inf = data as {
    handle: string | null;
    sample_posts: string[] | null;
    instagram_cover_url?: string | null;
    niche_tags?: string[] | null;
  } | null;
  if (!inf) throw new ServiceError("Influencer not found", "not_found");
  if (!inf.handle) throw new ServiceError("This influencer has no Instagram handle.", "validation");
  const p = await lookupProfile(inf.handle, missingImageColumn ? undefined : inf.sample_posts ?? []);
  const patch: Record<string, unknown> = { followers_updated_at: new Date().toISOString() };
  if (p.followers !== null) patch.followers = p.followers;
  if (p.engagement_rate !== null) patch.engagement_rate = p.engagement_rate;
  if (p.avg_reel_views !== null) patch.avg_reel_views = p.avg_reel_views;
  if ((!inf.niche_tags || inf.niche_tags.length === 0) && p.bio) {
    const inferred = inferNichesFromBio(p.bio);
    if (inferred.length > 0) patch.niche_tags = inferred;
  }
  const save = (values: Record<string, unknown>) => db.from("influencers_thunder").update(values)
    .eq("workspace_id", workspaceId).eq("id", influencerId).eq("handle", inf.handle)
    .is("deleted_at", null).select("id").maybeSingle();
  let saved = await save(p.instagram_cover_url ? { ...patch, instagram_cover_url: p.instagram_cover_url } : patch);
  const missingOnSave = isMissingColumn(saved.error, "instagram_cover_url");
  if (missingOnSave) saved = await save(patch);
  fromDb(saved.error, "Saving Instagram profile");
  if (!saved.data) throw new ServiceError("The Instagram handle changed during refresh. Try again.", "validation");
  if (p.instagram_cover_url && !missingImageColumn && !missingOnSave && typeof db.storage?.from === "function") {
    await cacheInstagramCoverImage(db, workspaceId, influencerId, p.instagram_cover_url).catch(() => null);
  }
  const imageStatus = missingImageColumn || missingOnSave ? "migration_required"
    : p.instagram_cover_url ? "updated"
      : instagramImageUrl(inf.instagram_cover_url) ? "kept" : "unavailable";
  return { ...p, instagram_cover_url: missingOnSave ? undefined : p.instagram_cover_url, imageStatus } as const;
}

export type HashtagMediaItem = {
  id: string;
  hashtag: string;
  username: null;
  mediaType: string | null;
  mediaUrl: string | null;
  permalink: string | null;
  caption: string | null;
  timestamp: null;
  likeCount: number | null;
  commentsCount: number | null;
};

export type HashtagSearchDiagnostic = {
  hashtag: string;
  httpStatus: number | null;
  errorCode?: number;
  errorSubcode?: number;
  errorMessage?: string;
  mediaReturned: number;
  usernamesExtracted: 0;
  usernameExposed: false;
  responseFields: string[];
  outcome:
    | "api_permission_error"
    | "hashtag_not_found"
    | "no_media_returned"
    | "media_without_usernames"
    | "api_error";
};

const HASHTAG_MEDIA_CACHE_TTL_MS = 15 * 60 * 1000;
const hashtagMediaCache = new Map<
  string,
  { expiresAt: number; media: HashtagMediaItem[]; diagnostic: HashtagSearchDiagnostic }
>();

/**
 * Searches Meta's Instagram Hashtag Search API (`ig_hashtag_search` + `top_media` + `recent_media`)
 * using only supported hashtag media fields: id, caption, comments_count, like_count, media_type,
 * media_url, permalink. Meta's Hashtag API does not expose publisher usernames.
 */
export async function searchHashtagMedia(
  rawHashtag: string,
  limit = 25,
): Promise<{ media: HashtagMediaItem[]; diagnostic: HashtagSearchDiagnostic }> {
  if (!instagramEnabled()) {
    throw new ServiceError(
      "Instagram lookup isn't set up. Add META_ACCESS_TOKEN and META_IG_USER_ID to environment variables.",
      "validation",
    );
  }
  const cleanTag = rawHashtag.trim().replace(/^#/, "").toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (!cleanTag) {
    return {
      media: [],
      diagnostic: {
        hashtag: rawHashtag,
        httpStatus: null,
        mediaReturned: 0,
        usernamesExtracted: 0,
        usernameExposed: false,
        responseFields: [],
        outcome: "hashtag_not_found",
      },
    };
  }

  const cached = hashtagMediaCache.get(cleanTag);
  if (cached && cached.expiresAt > Date.now()) {
    return { media: cached.media.slice(0, limit), diagnostic: cached.diagnostic };
  }

  const igUserId = process.env.META_IG_USER_ID!;
  const headers = { Authorization: `Bearer ${process.env.META_ACCESS_TOKEN}` };

  const searchUrl = `https://graph.facebook.com/${VERSION()}/ig_hashtag_search?user_id=${encodeURIComponent(igUserId)}&q=${encodeURIComponent(cleanTag)}`;
  let searchRes: Response;
  try {
    searchRes = await fetch(searchUrl, { headers, cache: "no-store", signal: AbortSignal.timeout(12000) });
  } catch {
    const diag: HashtagSearchDiagnostic = {
      hashtag: cleanTag,
      httpStatus: null,
      errorMessage: "Network error reaching Instagram Hashtag Search API",
      mediaReturned: 0,
      usernamesExtracted: 0,
      usernameExposed: false,
      responseFields: [],
      outcome: "api_error",
    };
    console.info("[smart-finder:hashtag]", JSON.stringify(diag));
    return { media: [], diagnostic: diag };
  }

  const searchBody = await searchRes.json().catch(() => ({}));
  if (!searchRes.ok || searchBody.error) {
    const err = searchBody.error as { code?: number; error_subcode?: number; message?: string } | undefined;
    const isPerm = err?.code === 10 || err?.code === 200 || /permission|public content/i.test(err?.message ?? "");
    const diag: HashtagSearchDiagnostic = {
      hashtag: cleanTag,
      httpStatus: searchRes.status,
      errorCode: err?.code,
      ...(err?.error_subcode ? { errorSubcode: err.error_subcode } : {}),
      errorMessage: err?.message ?? `HTTP ${searchRes.status}: ${JSON.stringify(searchBody).slice(0, 200)}`,
      mediaReturned: 0,
      usernamesExtracted: 0,
      usernameExposed: false,
      responseFields: [],
      outcome: isPerm ? "api_permission_error" : "api_error",
    };
    console.info("[smart-finder:hashtag]", JSON.stringify(diag));
    return { media: [], diagnostic: diag };
  }

  const hashtagId = (searchBody.data as Array<{ id?: string }> | undefined)?.[0]?.id;
  if (!hashtagId) {
    const diag: HashtagSearchDiagnostic = {
      hashtag: cleanTag,
      httpStatus: searchRes.status,
      mediaReturned: 0,
      usernamesExtracted: 0,
      usernameExposed: false,
      responseFields: [],
      outcome: "hashtag_not_found",
    };
    console.info("[smart-finder:hashtag]", JSON.stringify(diag));
    return { media: [], diagnostic: diag };
  }

  // Only supported Meta Hashtag Media API fields (no timestamp, username, or owner)
  const fields = "id,caption,comments_count,like_count,media_type,media_url,permalink";
  const fetchLimit = Math.min(50, Math.max(10, limit));
  const endpoints = ["top_media", "recent_media"] as const;
  const seenMedia = new Map<string, HashtagMediaItem>();
  const fieldNames = new Set<string>();
  let lastStatus = searchRes.status;
  let lastError: { code?: number; error_subcode?: number; message?: string } | undefined;
  let anyEdgeSucceeded = false;

  for (const edge of endpoints) {
    const mediaUrl = `https://graph.facebook.com/${VERSION()}/${encodeURIComponent(hashtagId)}/${edge}?user_id=${encodeURIComponent(igUserId)}&fields=${encodeURIComponent(fields)}&limit=${fetchLimit}`;
    try {
      const res = await fetch(mediaUrl, { headers, cache: "no-store", signal: AbortSignal.timeout(12000) });
      lastStatus = res.status;
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body.error) {
        const err = body.error as { code?: number; error_subcode?: number; message?: string } | undefined;
        lastError = err ?? { message: `HTTP ${res.status} on ${edge}: ${JSON.stringify(body).slice(0, 200)}` };
        continue;
      }
      if (!Array.isArray(body.data)) {
        lastError = { message: `Unexpected ${edge} response shape: ${JSON.stringify(body).slice(0, 200)}` };
        continue;
      }
      anyEdgeSucceeded = true;
      for (const item of body.data as Array<Record<string, unknown>>) {
        for (const key of Object.keys(item)) fieldNames.add(key);
        const id = typeof item.id === "string" ? item.id : "";
        if (!id || seenMedia.has(id)) continue;
        seenMedia.set(id, {
          id,
          hashtag: cleanTag,
          username: null,
          mediaType: typeof item.media_type === "string" ? item.media_type : null,
          mediaUrl: typeof item.media_url === "string" ? item.media_url : null,
          permalink: typeof item.permalink === "string" ? item.permalink : null,
          caption: typeof item.caption === "string" ? item.caption : null,
          timestamp: null,
          likeCount: typeof item.like_count === "number" ? item.like_count : null,
          commentsCount: typeof item.comments_count === "number" ? item.comments_count : null,
        });
      }
    } catch (err) {
      lastError = { message: err instanceof Error ? err.message : `Network error fetching ${edge}` };
    }
  }

  const media = Array.from(seenMedia.values());
  const isPermError =
    !anyEdgeSucceeded &&
    lastError &&
    (lastError.code === 10 || lastError.code === 200 || /permission|public content/i.test(lastError.message ?? ""));

  const outcome: HashtagSearchDiagnostic["outcome"] =
    media.length > 0
      ? "media_without_usernames"
      : anyEdgeSucceeded
        ? "no_media_returned"
        : isPermError
          ? "api_permission_error"
          : "api_error";

  const diagnostic: HashtagSearchDiagnostic = {
    hashtag: cleanTag,
    httpStatus: lastStatus,
    ...(lastError?.code ? { errorCode: lastError.code } : {}),
    ...(lastError?.error_subcode ? { errorSubcode: lastError.error_subcode } : {}),
    ...(lastError?.message ? { errorMessage: lastError.message } : {}),
    mediaReturned: media.length,
    usernamesExtracted: 0,
    usernameExposed: false,
    responseFields: Array.from(fieldNames),
    outcome,
  };
  console.info("[smart-finder:hashtag]", JSON.stringify(diagnostic));

  if (media.length > 0) {
    hashtagMediaCache.set(cleanTag, {
      expiresAt: Date.now() + HASHTAG_MEDIA_CACHE_TTL_MS,
      media,
      diagnostic,
    });
  }

  return { media: media.slice(0, limit), diagnostic };
}

/** Shortcode from an instagram.com/p/…, /reel/… or /tv/… link. */
export function shortcode(url: string) {
  return instagramPostLink(url)?.code ?? null;
}

const MEDIA = "like_count,comments_count,view_count,timestamp,permalink,reposts_count,media_url,thumbnail_url";

export async function fetchOwnMediaMap(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!instagramEnabled()) return map;
  const idsByCode = new Map<string, string>();
  const thumbsById = new Map<string, string>();
  let nextUrl: string | undefined =
    `https://graph.facebook.com/${VERSION()}/${process.env.META_IG_USER_ID}/media?fields=${encodeURIComponent("id,media_type,media_product_type,media_url,thumbnail_url,permalink,shortcode")}&limit=50`;

  for (let page = 0; page < 3 && nextUrl; page++) {
    let res: Response;
    try {
      res = await fetch(nextUrl, {
        headers: { Authorization: `Bearer ${process.env.META_ACCESS_TOKEN}` },
        cache: "no-store",
        signal: AbortSignal.timeout(4500),
      });
    } catch {
      break;
    }
    const body = (await res.json().catch(() => ({}))) as {
      data?: GraphMedia[];
      paging?: { next?: string };
      error?: unknown;
    };
    if (!res.ok || body.error || !Array.isArray(body.data)) break;

    for (const m of body.data) {
      const code = m.shortcode || (m.permalink ? shortcode(m.permalink) : null);
      const thumb = instagramImageUrl(m.thumbnail_url) ?? instagramImageUrl(m.media_url);
      if (m.id) {
        if (code && !idsByCode.has(code)) idsByCode.set(code, m.id);
        if (thumb && !thumbsById.has(m.id)) thumbsById.set(m.id, thumb);
      }
      if (code && thumb && !map.has(code)) map.set(code, thumb);
    }
    nextUrl = body.paging?.next;
  }
  for (const [code, id] of idsByCode) {
    const thumb = thumbsById.get(id);
    if (thumb) map.set(code, thumb);
  }
  return map;
}

export async function discoverOwnMediaThumbnail(code: string): Promise<string | undefined> {
  if (!code) return;
  const map = await fetchOwnMediaMap();
  return map.get(code);
}

export async function discoverReelThumbnail(handle: string, code: string) {
  if (!instagramEnabled()) return;
  let after: string | undefined;
  for (let page = 0; page < 3; page++) {
    const edge = after
      ? `media.after(${after}).limit(50){permalink,media_url,thumbnail_url}`
      : `media.limit(50){permalink,media_url,thumbnail_url}`;
    const discovery = await discoverOnce(handle, edge, AbortSignal.timeout(4500));
    const items = discovery.media?.data ?? [];
    for (const item of items) {
      if (!item.permalink || shortcode(item.permalink) !== code) continue;
      const image = instagramImageUrl(item.thumbnail_url) ?? instagramImageUrl(item.media_url);
      if (image) return image;
    }
    after = discovery.media?.paging?.cursors?.after;
    if (!after || !items.length) break;
  }
}
const MAX_PAGES = 6; // 6 × 50 = the influencer's latest 300 posts

export type IncomingReelApiMetrics = {
  likes: number | null;
  comments: number | null;
  views: number | null;
  reposts: number | null;
  likesExplicitlyOmitted?: boolean;
};

export type MetricAvailabilityState =
  | "available"
  | "last_known"
  | "hidden"
  | "unavailable"
  | "sync_pending";

export interface MergedReelMetricsResult {
  metrics: Record<MetricKey, number | null>;
  staleKeys: MetricKey[];
  hiddenKeys: MetricKey[];
  source: "api";
  lastSuccessfulUpdate: string;
}

/**
 * Shared metric merging helper used by both refreshPostsFromInstagram and refreshSelectedReelsFromInstagram.
 * Preserves genuine zero values (0 !== null), preserves previously available or manual values when
 * the latest API response omits a field (marking preserved older API fields as stale), and never fabricates values.
 */
export function mergeReelMetrics(
  incoming: IncomingReelApiMetrics,
  previous: Partial<Record<MetricKey, number | null>> | null | undefined,
  nowIso: string,
): MergedReelMetricsResult {
  const prev = previous ?? {};
  const metrics = {} as Record<MetricKey, number | null>;
  const staleKeys: MetricKey[] = [];
  const hiddenKeys: MetricKey[] = [];

  const apiValues: Partial<Record<MetricKey, number | null>> = {
    likes: incoming.likes,
    comments: incoming.comments,
    views: incoming.views,
    reposts: incoming.reposts,
  };

  for (const key of METRIC_KEYS) {
    if (key in apiValues) {
      const apiVal = apiValues[key];
      if (typeof apiVal === "number" && Number.isFinite(apiVal)) {
        metrics[key] = apiVal;
      } else if (typeof prev[key] === "number" && Number.isFinite(prev[key])) {
        metrics[key] = prev[key] as number;
        staleKeys.push(key);
      } else {
        metrics[key] = null;
        if (key === "likes" && incoming.likesExplicitlyOmitted) {
          hiddenKeys.push("likes");
        }
      }
    } else {
      // Owner-only / manual metrics (shares, saves, reach, profile_visits, link_clicks)
      metrics[key] = typeof prev[key] === "number" && Number.isFinite(prev[key]) ? (prev[key] as number) : null;
    }
  }

  return {
    metrics,
    staleKeys,
    hiddenKeys,
    source: "api",
    lastSuccessfulUpdate: nowIso,
  };
}

/** Finds the given posts in a creator's feed and returns likes, comments, views, reposts, timestamp and thumbnail URL by shortcode. */
async function findMedia(handle: string, codes: Set<string>, oldest: number) {
  const found = new Map<
    string,
    {
      likes: number | null;
      comments: number | null;
      views: number | null;
      reposts: number | null;
      likesExplicitlyOmitted: boolean;
      publishedAt: string | null;
      thumbnailUrl: string | null;
    }
  >();
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES && found.size < codes.size; page++) {
    const edge = after ? `media.after(${after}).limit(50){${MEDIA}}` : `media.limit(50){${MEDIA}}`;
    const d = await discover(handle, edge);
    const items = d.media?.data ?? [];
    for (const m of items) {
      const c = m.permalink ? shortcode(m.permalink) : null;
      if (c && codes.has(c)) {
        const hasLikeCount = Object.prototype.hasOwnProperty.call(m, "like_count");
        found.set(c, {
          likes: typeof m.like_count === "number" ? m.like_count : null,
          comments: typeof m.comments_count === "number" ? m.comments_count : null,
          views: typeof m.view_count === "number" ? m.view_count : null,
          reposts: typeof m.reposts_count === "number" ? m.reposts_count : null,
          likesExplicitlyOmitted: !hasLikeCount,
          publishedAt: m.timestamp ?? null,
          thumbnailUrl: instagramImageUrl(m.thumbnail_url) ?? instagramImageUrl(m.media_url) ?? null,
        });
      }
    }
    after = d.media?.paging?.cursors?.after;
    const last = items.at(-1)?.timestamp;
    if (!after || !items.length || (last && new Date(last).getTime() < oldest)) break;
  }
  return found;
}

export const fetchCreatorMediaForReels = findMedia;

export type RefreshResult = { updated: number; notFound: string[]; skipped: string[]; errors: string[] };

/**
 * Pulls likes, comments and (for reels) views, and saves them as an "adhoc" snapshot (source: api).
 * Saves, shares, reach etc. (and views when Meta doesn't return them) are carried over from the post's latest snapshot so the
 * post's "latest numbers" don't lose them. One lookup per influencer, not per post.
 */
export async function refreshPostsFromInstagram(db: Db, workspaceId: string, userId: string, filter: { dealId?: string; campaignId?: string }): Promise<RefreshResult> {
  let dealIds: string[];
  if (filter.dealId) dealIds = [filter.dealId];
  else {
    const { data, error } = await db.from("deals_thunder").select("id").eq("workspace_id", workspaceId).eq("campaign_id", filter.campaignId!).is("deleted_at", null);
    fromDb(error, "Loading deals");
    dealIds = (data ?? []).map((d) => d.id);
  }
  const out: RefreshResult = { updated: 0, notFound: [], skipped: [], errors: [] };
  if (!dealIds.length) return out;

  const [{ data: posts, error: pErr }, { data: deals, error: dErr }] = await Promise.all([
    db.from("posts_thunder").select("id, deal_id, url, format, posted_at, thumbnail_path").eq("workspace_id", workspaceId).in("deal_id", dealIds).is("deleted_at", null),
    db.from("deals_thunder").select("id, influencer:influencers_thunder(handle)").eq("workspace_id", workspaceId).in("id", dealIds),
  ]);
  fromDb(pErr ?? dErr, "Loading posts");
  const handleOf = new Map((deals ?? []).map((d) => {
    const i = d.influencer as unknown as { handle: string } | { handle: string }[] | null;
    return [d.id, Array.isArray(i) ? i[0]?.handle : i?.handle];
  }));

  // Group posts by influencer handle.
  const groups = new Map<string, { id: string; code: string; url: string; posted_at: string | null; thumbnail_path: string | null }[]>();
  for (const p of posts ?? []) {
    const code = shortcode(p.url);
    const h = handleOf.get(p.deal_id);
    if (p.format === "story" || !code || !h) { out.skipped.push(p.url); continue; }
    groups.set(h, [...(groups.get(h) ?? []), { id: p.id, code, url: p.url, posted_at: p.posted_at, thumbnail_path: p.thumbnail_path ?? null }]);
  }
  if (!groups.size) return out;

  const ids = [...groups.values()].flat().map((p) => p.id);
  const { data: latest, error: lErr } = await db.from("post_latest_metrics_thunder").select("*").eq("workspace_id", workspaceId).in("post_id", ids);
  fromDb(lErr, "Loading metrics");
  const latestOf = new Map((latest ?? []).map((m) => [m.post_id as string, m as Record<string, number | null>]));

  const rows: Record<string, unknown>[] = [];
  const pendingThumbs: { postId: string; thumbnailUrl: string }[] = [];
  const now = new Date().toISOString();
  for (const [handle, list] of groups) {
    const oldest = Math.min(...list.map((p) => (p.posted_at ? new Date(p.posted_at).getTime() : 0))) - 3 * 864e5;
    let found: Awaited<ReturnType<typeof findMedia>>;
    try {
      found = await findMedia(handle, new Set(list.map((p) => p.code)), oldest);
    } catch (e) {
      const notReadable = e instanceof ServiceError && e.code === "validation" && /can't be looked up/.test(e.message);
      out.errors.push(notReadable
        ? `@${handle} isn't a Business/Creator account (or the handle changed), so Instagram doesn't let Thunder read its posts. Enter the numbers with "Enter metrics" (from their Insights screenshot), or check the handle on their profile.`
        : `@${handle}: ${e instanceof ServiceError ? e.message : "lookup failed"}`);
      if (e instanceof ServiceError && /token|rate limit|permission|isn't set up|META_IG_USER_ID/.test(e.message)) break;
      continue;
    }
    for (const p of list) {
      const m = found.get(p.code);
      if (!m) { out.notFound.push(p.url); continue; }
      if (!p.thumbnail_path && m.thumbnailUrl) {
        pendingThumbs.push({ postId: p.id, thumbnailUrl: m.thumbnailUrl });
      }
      const merged = mergeReelMetrics(m, latestOf.get(p.id), now);
      rows.push({
        ...merged.metrics,
        workspace_id: workspaceId,
        post_id: p.id,
        snapshot_point: "adhoc",
        captured_at: merged.lastSuccessfulUpdate,
        screenshot_paths: [],
        source: merged.source,
        created_by: userId,
      });
    }
  }
  if (rows.length) {
    const { error } = await db.from("metric_snapshots_thunder").insert(rows);
    fromDb(error, "Saving metrics");
    out.updated = rows.length;
  }
  if (pendingThumbs.length) {
    const { cacheReelThumbnailToStorage } = await import("./reel-thumbnails");
    await Promise.all(
      pendingThumbs.map(async ({ postId, thumbnailUrl }) => {
        const path = await cacheReelThumbnailToStorage(db, workspaceId, postId, thumbnailUrl);
        if (path) {
          await db
            .from("posts_thunder")
            .update({ thumbnail_path: path })
            .eq("workspace_id", workspaceId)
            .eq("id", postId)
            .is("thumbnail_path", null);
        }
      }),
    );
  }
  return out;
}

export type ReelResyncItemOutcome = {
  postId: string;
  url: string;
  handle: string | null;
  reason: string;
};

export type ReelResyncResult = {
  processed: number;
  updated: number;
  failed: ReelResyncItemOutcome[];
  skipped: ReelResyncItemOutcome[];
  syncedAt: string | null;
};

/**
 * Refreshes latest Instagram metrics for an explicit list of Reel post IDs within a workspace.
 * Groups lookups by influencer handle to avoid duplicate API requests, preserves existing
 * metrics when fields or posts are unavailable, and never overwrites unavailable values with 0.
 */
export async function refreshSelectedReelsFromInstagram(
  db: Db,
  workspaceId: string,
  userId: string,
  postIds: string[],
): Promise<ReelResyncResult> {
  const uniqueIds = [...new Set(postIds)].filter(Boolean);
  if (!uniqueIds.length) {
    return { processed: 0, updated: 0, failed: [], skipped: [], syncedAt: null };
  }

  const { data: posts, error: pErr } = await db
    .from("posts_thunder")
    .select("id, deal_id, url, format, posted_at, thumbnail_path")
    .eq("workspace_id", workspaceId)
    .in("id", uniqueIds)
    .is("deleted_at", null);
  fromDb(pErr, "Loading reels for resync");

  const postRows = posts ?? [];
  const dealIds = [...new Set(postRows.map((p) => p.deal_id))];
  const { data: deals, error: dErr } = dealIds.length
    ? await db
        .from("deals_thunder")
        .select("id, influencer:influencers_thunder(handle)")
        .eq("workspace_id", workspaceId)
        .in("id", dealIds)
        .is("deleted_at", null)
    : { data: [], error: null };
  fromDb(dErr, "Loading reel deals");

  const handleOf = new Map(
    (deals ?? []).map((d) => {
      const i = d.influencer as unknown as { handle: string } | { handle: string }[] | null;
      return [d.id, Array.isArray(i) ? i[0]?.handle : i?.handle];
    }),
  );

  const out: ReelResyncResult = {
    processed: postRows.length,
    updated: 0,
    failed: [],
    skipped: [],
    syncedAt: null,
  };
  if (!postRows.length) return out;

  const groups = new Map<
    string,
    { id: string; code: string; url: string; posted_at: string | null; thumbnail_path: string | null }[]
  >();
  for (const p of postRows) {
    const code = shortcode(p.url);
    const h = handleOf.get(p.deal_id) ?? null;
    if (p.format === "story" || !code || !h) {
      out.skipped.push({
        postId: p.id,
        url: p.url,
        handle: h,
        reason: !h ? "Missing influencer Instagram handle" : "Invalid or unsupported Reel URL",
      });
      continue;
    }
    const list = groups.get(h) ?? [];
    list.push({
      id: p.id,
      code,
      url: p.url,
      posted_at: p.posted_at,
      thumbnail_path: p.thumbnail_path ?? null,
    });
    groups.set(h, list);
  }
  if (!groups.size) return out;

  const eligibleIds = [...groups.values()].flat().map((p) => p.id);
  const { data: latest, error: lErr } = await db
    .from("post_latest_metrics_thunder")
    .select("*")
    .eq("workspace_id", workspaceId)
    .in("post_id", eligibleIds);
  fromDb(lErr, "Loading existing reel metrics");
  const latestOf = new Map((latest ?? []).map((m) => [m.post_id as string, m as Record<string, number | null>]));

  const rows: Record<string, unknown>[] = [];
  const pendingThumbs: { postId: string; thumbnailUrl: string }[] = [];
  const now = new Date().toISOString();
  let fatalError: string | null = null;

  for (const [handle, list] of groups) {
    if (fatalError) {
      for (const p of list) {
        out.failed.push({ postId: p.id, url: p.url, handle, reason: fatalError });
      }
      continue;
    }

    const oldest = Math.min(...list.map((p) => (p.posted_at ? new Date(p.posted_at).getTime() : 0))) - 3 * 864e5;
    let found: Awaited<ReturnType<typeof findMedia>>;
    try {
      found = await findMedia(handle, new Set(list.map((p) => p.code)), oldest);
    } catch (e) {
      const notReadable = e instanceof ServiceError && e.code === "validation" && /can't be looked up/.test(e.message);
      const reason = notReadable
        ? `@${handle} is not a public Business/Creator account or handle changed`
        : e instanceof ServiceError
          ? e.message
          : "Instagram lookup failed";
      for (const p of list) {
        out.failed.push({ postId: p.id, url: p.url, handle, reason });
      }
      if (e instanceof ServiceError && /token|rate limit|permission|isn't set up|META_IG_USER_ID/.test(e.message)) {
        fatalError = reason;
      }
      continue;
    }

    for (const p of list) {
      const m = found.get(p.code);
      if (!m) {
        out.skipped.push({
          postId: p.id,
          url: p.url,
          handle,
          reason: "Reel not found in creator's recent 300 posts (or deleted)",
        });
        continue;
      }
      if (!p.thumbnail_path && m.thumbnailUrl) {
        pendingThumbs.push({ postId: p.id, thumbnailUrl: m.thumbnailUrl });
      }
      const merged = mergeReelMetrics(m, latestOf.get(p.id), now);
      rows.push({
        ...merged.metrics,
        workspace_id: workspaceId,
        post_id: p.id,
        snapshot_point: "adhoc",
        captured_at: merged.lastSuccessfulUpdate,
        screenshot_paths: [],
        source: merged.source,
        created_by: userId,
      });
    }
  }

  if (rows.length) {
    const { error } = await db.from("metric_snapshots_thunder").insert(rows);
    fromDb(error, "Saving refreshed reel metrics");
    out.updated = rows.length;
    out.syncedAt = now;
  }

  if (pendingThumbs.length) {
    const { cacheReelThumbnailToStorage } = await import("./reel-thumbnails");
    await Promise.all(
      pendingThumbs.map(async ({ postId, thumbnailUrl }) => {
        const path = await cacheReelThumbnailToStorage(db, workspaceId, postId, thumbnailUrl);
        if (path) {
          await db
            .from("posts_thunder")
            .update({ thumbnail_path: path })
            .eq("workspace_id", workspaceId)
            .eq("id", postId)
            .is("thumbnail_path", null);
        }
      }),
    );
  }

  return out;
}
