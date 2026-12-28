import "server-only";
import { z } from "zod";
import type { Db } from "@/lib/supabase/server";
import { fromDb, ServiceError } from "./errors";
import {
  createInfluencer,
  findByHandle,
  normalizeHandle,
} from "./influencers";
import {
  cacheInstagramCoverImage,
  inferNichesFromBio,
  lookupProfile,
  refreshInfluencerFromInstagram,
  searchHashtagMedia,
  type HashtagMediaItem,
  type HashtagSearchDiagnostic,
} from "./instagram";
import {
  scoreDiscoveredInfluencer,
  type FinderCriteria,
  type LocationVerificationStatus,
} from "@/lib/smart-finder-matching";

export type StagedDiscoveryRow = {
  id: string;
  workspace_id: string;
  instagram_username: string;
  instagram_user_id: string | null;
  full_name: string | null;
  biography: string | null;
  followers_count: number | null;
  following_count: number | null;
  media_count: number | null;
  engagement_rate: number | null;
  avg_reel_views: number | null;
  profile_picture_url: string | null;
  niche_tags: string[];
  city: string | null;
  state: string | null;
  discovery_source: string;
  matched_hashtags: string[];
  match_score: number;
  match_reasons: string[];
  missing_fields: string[];
  location_verification_status: LocationVerificationStatus;
  discovery_status: "discovered" | "saved" | "dismissed";
  saved_influencer_id: string | null;
  last_fetched_at: string;
  created_at: string;
  confidence?: number;
};

export const finderCriteriaSchema = z.object({
  niches: z
    .array(z.string().trim().toLowerCase().min(1))
    .transform((arr) => [...new Set(arr)])
    .pipe(z.array(z.string()).max(25))
    .default([]),
  city: z.string().trim().max(80).optional(),
  state: z.string().trim().max(80).optional(),
  hashtags: z
    .array(z.string().trim().min(1))
    .transform((arr) => [...new Set(arr.map((h) => h.replace(/^#+/, "").toLowerCase()).filter(Boolean))])
    .pipe(z.array(z.string()).max(30))
    .default([]),
  minFollowers: z.coerce.number().int().nonnegative().optional(),
  maxFollowers: z.coerce.number().int().nonnegative().optional(),
  minEngagementRate: z.coerce.number().nonnegative().max(100).optional(),
  minAvgReelViews: z.coerce.number().int().nonnegative().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

function isMissingDiscoveryTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" || /influencer_discovery_thunder/i.test(error.message ?? "");
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function listStagedDiscoveries(db: Db, workspaceId: string): Promise<StagedDiscoveryRow[]> {
  const { data, error } = await db
    .from("influencer_discovery_thunder")
    .select("*")
    .eq("workspace_id", workspaceId)
    .neq("discovery_status", "dismissed")
    .order("match_score", { ascending: false })
    .order("last_fetched_at", { ascending: false })
    .limit(100);

  if (isMissingDiscoveryTable(error)) return [];
  fromDb(error, "Loading staged discoveries");
  return (data ?? []) as StagedDiscoveryRow[];
}

export type DiscoveryOutcome =
  | "success"
  | "api_permission_error"
  | "hashtag_not_found"
  | "no_media_returned"
  | "media_without_usernames"
  | "no_eligible_professional_accounts"
  | "business_discovery_failed"
  | "all_rejected_by_filters";

export type CreatorDiscoveryResult = {
  results: StagedDiscoveryRow[];
  uniqueCandidates: number;
  businessDiscoverySuccesses: number;
  rejectedCount: number;
  rejectionReasons: string[];
  outcome: DiscoveryOutcome;
  outcomeMessage: string;
  tableReady: boolean;
};

export type HashtagContentResult = {
  media: HashtagMediaItem[];
  diagnostics: HashtagSearchDiagnostic[];
  extractedHandles: string[];
  outcome: DiscoveryOutcome;
  outcomeMessage: string;
};

export type UnifiedSmartDiscoveryResult = {
  mode: "hashtag_auto" | "manual_handles" | "csv_handles";
  media: HashtagMediaItem[];
  diagnostics: HashtagSearchDiagnostic[];
  results: StagedDiscoveryRow[];
  uniqueCandidates: number;
  businessDiscoverySuccesses: number;
  rejectedCount: number;
  rejectionReasons: string[];
  outcome: DiscoveryOutcome;
  outcomeMessage: string;
  tableReady: boolean;
};

const RESERVED_IG_PATH_SEGMENTS = new Set(["p", "reel", "reels", "tv", "stories", "explore", "accounts", "direct"]);

/**
 * Parses a raw handle, "@handle", or Instagram profile URL into a clean lowercase username.
 * Rejects post/reel URLs and strips trailing punctuation without weakening format validation.
 */
export function parseCandidateHandle(raw: string): string | null {
  let trimmed = raw.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/instagram\.com\/([^/?#\s]+)/i);
  if (urlMatch) {
    const seg = urlMatch[1].toLowerCase();
    if (RESERVED_IG_PATH_SEGMENTS.has(seg)) return null;
    trimmed = seg;
  }

  // Strip leading @ and trailing punctuation (e.g. commas, semicolons, periods, parens)
  const cleaned = trimmed.replace(/^@+/, "").replace(/[,;.)\]]+$/, "").toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(cleaned)) return null;
  if (/^\.|\.\.|\.$/.test(cleaned)) return null;
  return cleaned;
}

/**
 * A. Hashtag Content Discovery: retrieves public media for hashtags via Meta Hashtag Search API.
 * Extracts `username` only when Meta exposes it in the response; never fabricates usernames.
 */
export async function runHashtagContentDiscovery(
  rawHashtags: string[],
  limit = 20,
): Promise<HashtagContentResult> {
  const hashtags = [...new Set(
    rawHashtags
      .map((h) => h.trim().replace(/^#/, "").toLowerCase().replace(/[^a-z0-9_]/g, ""))
      .filter(Boolean),
  )].slice(0, 10);

  if (hashtags.length === 0) {
    throw new ServiceError("Enter at least one Instagram hashtag or select a niche to discover influencers.", "validation");
  }

  const allMedia = new Map<string, HashtagMediaItem>();
  const diagnostics: HashtagSearchDiagnostic[] = [];

  for (const tag of hashtags) {
    const { media, diagnostic } = await searchHashtagMedia(tag, limit);
    diagnostics.push(diagnostic);
    for (const item of media) {
      if (!allMedia.has(item.id)) allMedia.set(item.id, item);
    }
  }

  const mediaList = Array.from(allMedia.values()).slice(0, limit);
  const extractedHandles = [
    ...new Set(
      mediaList
        .map((m) => (m as { username?: string | null }).username)
        .filter((u): u is string => Boolean(u)),
    ),
  ];

  let outcome: DiscoveryOutcome = "no_media_returned";
  let outcomeMessage = "No public media was returned for the requested hashtags.";

  if (mediaList.length > 0 && extractedHandles.length > 0) {
    outcome = "success";
    outcomeMessage = `Found ${mediaList.length} public media items and extracted ${extractedHandles.length} unique creator username${extractedHandles.length === 1 ? "" : "s"}.`;
  } else if (mediaList.length > 0) {
    outcome = "media_without_usernames";
    outcomeMessage = `Retrieved ${mediaList.length} public media item${mediaList.length === 1 ? "" : "s"}, but Meta's Hashtag Search API does not expose the publishing account's username for these posts. You can review the posts below or optionally look up specific @handles / CSV.`;
  } else if (diagnostics.some((d) => d.outcome === "api_permission_error")) {
    const firstPerm = diagnostics.find((d) => d.outcome === "api_permission_error");
    outcome = "api_permission_error";
    outcomeMessage = `Meta API permission error (${firstPerm?.errorCode ?? "auth"}): ${firstPerm?.errorMessage ?? "Instagram Public Content Access or required permissions are missing."}`;
  } else if (diagnostics.every((d) => d.outcome === "hashtag_not_found")) {
    outcome = "hashtag_not_found";
    outcomeMessage = "None of the requested hashtags returned a valid Instagram hashtag ID.";
  } else if (diagnostics.some((d) => d.outcome === "api_error")) {
    const firstErr = diagnostics.find((d) => d.outcome === "api_error");
    outcome = "business_discovery_failed";
    outcomeMessage = firstErr?.errorMessage ?? "Meta Hashtag Search API request failed.";
  }

  return { media: mediaList, diagnostics, extractedHandles, outcome, outcomeMessage };
}

/**
 * Primary Smart Influencer Finder entry point:
 * - If manual/CSV handles are provided (optional fallback), looks those up directly via Business Discovery.
 * - Otherwise, runs Hashtag Discovery automatically, extracts any exposed usernames, and chains into
 *   Business Discovery + scoring + filtering. If Meta omits usernames, returns media + clear limitation notice.
 */
export async function runPrimarySmartDiscovery(
  db: Db,
  workspaceId: string,
  input: {
    handles?: string[];
    source?: "manual_handles" | "csv_handles";
    niches: string[];
    city?: string;
    state?: string;
    hashtags: string[];
    minFollowers?: number;
    maxFollowers?: number;
    minEngagementRate?: number;
    minAvgReelViews?: number;
    limit: number;
  },
): Promise<UnifiedSmartDiscoveryResult> {
  const parsed = finderCriteriaSchema.safeParse(input);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0]?.message ?? "Invalid search criteria", "validation");
  }
  const criteria = parsed.data;

  const rawManual = input.handles ?? [];
  if (rawManual.length > 0) {
    const creatorRes = await runCreatorProfileDiscovery(
      db,
      workspaceId,
      rawManual,
      criteria,
      input.source ?? "manual_handles",
    );
    return {
      mode: input.source ?? "manual_handles",
      media: [],
      diagnostics: [],
      ...creatorRes,
    };
  }

  // Primary Hashtag Workflow: use entered hashtags, or derive from selected niches + city
  const effectiveHashtags =
    criteria.hashtags.length > 0
      ? criteria.hashtags
      : criteria.niches.slice(0, 3).map((n) => (criteria.city ? `${criteria.city}${n}` : `${n}india`));

  const hashtagRes = await runHashtagContentDiscovery(effectiveHashtags, Math.max(20, criteria.limit * 2));

  if (hashtagRes.extractedHandles.length === 0) {
    return {
      mode: "hashtag_auto",
      media: hashtagRes.media,
      diagnostics: hashtagRes.diagnostics,
      results: [],
      uniqueCandidates: 0,
      businessDiscoverySuccesses: 0,
      rejectedCount: 0,
      rejectionReasons: [],
      outcome: hashtagRes.outcome,
      outcomeMessage: hashtagRes.outcomeMessage,
      tableReady: true,
    };
  }

  const creatorRes = await runCreatorProfileDiscovery(
    db,
    workspaceId,
    hashtagRes.extractedHandles,
    criteria,
    "manual_handles",
  );

  return {
    mode: "hashtag_auto",
    media: hashtagRes.media,
    diagnostics: hashtagRes.diagnostics,
    ...creatorRes,
  };
}

/**
 * B. Creator Profile Discovery: looks up deduplicated Instagram usernames (manual or CSV)
 * via Meta Business Discovery, scores them, and stages eligible profiles.
 */
export async function runCreatorProfileDiscovery(
  db: Db,
  workspaceId: string,
  rawHandles: string[],
  rawCriteria: unknown,
  source: "manual_handles" | "csv_handles" = "manual_handles",
): Promise<CreatorDiscoveryResult> {
  const parsed = finderCriteriaSchema.safeParse(rawCriteria);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0]?.message ?? "Invalid search criteria", "validation");
  }
  const criteria: FinderCriteria = parsed.data;

  const uniqueHandles = [...new Set(
    rawHandles
      .map((h) => parseCandidateHandle(h))
      .filter((h): h is string => Boolean(h)),
  )];

  if (uniqueHandles.length === 0) {
    throw new ServiceError("Enter or upload at least one valid Instagram username.", "validation");
  }

  const { data: existingRows, error: existingErr } = await db
    .from("influencers_thunder")
    .select("id, handle, is_blacklisted, deleted_at, city, state, niche_tags")
    .eq("workspace_id", workspaceId)
    .limit(5000);
  fromDb(existingErr, "Loading workspace influencers");

  const blockedHandles = new Set<string>();
  const existingByHandle = new Map<string, { id: string; city: string | null; state: string | null; niche_tags: string[] }>();

  for (const row of existingRows ?? []) {
    const h = typeof row.handle === "string" ? normalizeHandle(row.handle) : "";
    if (!h) continue;
    if (row.is_blacklisted || row.deleted_at) {
      blockedHandles.add(h);
    } else {
      existingByHandle.set(h, {
        id: row.id as string,
        city: (row.city as string | null) ?? null,
        state: (row.state as string | null) ?? null,
        niche_tags: (row.niche_tags as string[] | null) ?? [],
      });
    }
  }

  const rejectionReasons: string[] = [];
  const eligibleHandles: string[] = [];
  for (const h of uniqueHandles) {
    if (blockedHandles.has(h)) {
      rejectionReasons.push(`@${h}: excluded (blacklisted or deleted in workspace)`);
    } else {
      eligibleHandles.push(h);
    }
  }

  const toCheck = eligibleHandles.slice(0, criteria.limit);
  const results: StagedDiscoveryRow[] = [];
  let businessDiscoverySuccesses = 0;
  let ineligibleCount = 0;
  let apiFailureCount = 0;
  let filterRejectedCount = 0;
  let tableReady = true;

  for (let i = 0; i < toCheck.length; i++) {
    if (i > 0) await sleep(250);
    const handle = toCheck[i];
    try {
      const profile = await lookupProfile(handle, []);
      businessDiscoverySuccesses += 1;

      if (criteria.minFollowers !== undefined && (profile.followers ?? 0) < criteria.minFollowers) {
        filterRejectedCount += 1;
        rejectionReasons.push(`@${handle}: followers (${profile.followers ?? "unknown"}) below min ${criteria.minFollowers}`);
        continue;
      }
      if (criteria.maxFollowers !== undefined && profile.followers !== null && profile.followers > criteria.maxFollowers) {
        filterRejectedCount += 1;
        rejectionReasons.push(`@${handle}: followers (${profile.followers}) above max ${criteria.maxFollowers}`);
        continue;
      }
      if (criteria.minEngagementRate !== undefined && (profile.engagement_rate ?? 0) < criteria.minEngagementRate) {
        filterRejectedCount += 1;
        rejectionReasons.push(`@${handle}: engagement rate (${profile.engagement_rate ?? "unknown"}%) below min ${criteria.minEngagementRate}%`);
        continue;
      }
      if (criteria.minAvgReelViews !== undefined && (profile.avg_reel_views ?? 0) < criteria.minAvgReelViews) {
        filterRejectedCount += 1;
        rejectionReasons.push(`@${handle}: avg reel views (${profile.avg_reel_views ?? "unknown"}) below min ${criteria.minAvgReelViews}`);
        continue;
      }

      const existing = existingByHandle.get(handle);
      const inferredNiches = inferNichesFromBio(profile.bio);
      const nicheTags = [...new Set([...(existing?.niche_tags ?? []), ...inferredNiches])];

      const evaluation = scoreDiscoveredInfluencer(
        {
          handle: profile.handle,
          fullName: profile.name,
          biography: profile.bio,
          followersCount: profile.followers,
          followingCount: null,
          mediaCount: profile.media_count,
          engagementRate: profile.engagement_rate,
          avgReelViews: profile.avg_reel_views,
          nicheTags,
          city: existing?.city ?? null,
          state: existing?.state ?? null,
          matchedHashtags: criteria.hashtags,
        },
        criteria,
      );

      const nowIso = new Date().toISOString();
      const payload = {
        workspace_id: workspaceId,
        instagram_username: normalizeHandle(profile.handle),
        instagram_user_id: null,
        full_name: profile.name,
        biography: profile.bio,
        followers_count: profile.followers,
        following_count: null,
        media_count: profile.media_count,
        engagement_rate: profile.engagement_rate,
        avg_reel_views: profile.avg_reel_views,
        profile_picture_url: profile.instagram_cover_url ?? null,
        niche_tags: nicheTags,
        city: existing?.city ?? null,
        state: existing?.state ?? null,
        discovery_source: source,
        matched_hashtags: criteria.hashtags,
        match_score: evaluation.matchScore,
        match_reasons: evaluation.matchReasons,
        missing_fields: evaluation.missingFields,
        location_verification_status: evaluation.locationVerificationStatus,
        discovery_status: existing ? ("saved" as const) : ("discovered" as const),
        saved_influencer_id: existing?.id ?? null,
        last_fetched_at: nowIso,
        updated_at: nowIso,
      };

      const { data: upserted, error: upsertErr } = await db
        .from("influencer_discovery_thunder")
        .upsert(payload, { onConflict: "workspace_id,lower(instagram_username)" })
        .select("*")
        .maybeSingle();

      if (isMissingDiscoveryTable(upsertErr)) {
        tableReady = false;
        results.push({
          ...payload,
          id: `temp-${handle}`,
          created_at: nowIso,
          confidence: evaluation.confidence,
        });
      } else {
        fromDb(upsertErr, "Saving discovered influencer");
        if (upserted) {
          results.push({ ...(upserted as StagedDiscoveryRow), confidence: evaluation.confidence });
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Business Discovery failed";
      if (err instanceof ServiceError && err.code === "validation") {
        ineligibleCount += 1;
      } else {
        apiFailureCount += 1;
      }
      rejectionReasons.push(`@${handle}: ${msg}`);
    }
  }

  results.sort((a, b) => b.match_score - a.match_score);

  const rejectedCount = rejectionReasons.length;
  let outcome: DiscoveryOutcome = "success";
  let outcomeMessage = `Looked up ${toCheck.length} unique username${toCheck.length === 1 ? "" : "s"} · ${results.length} eligible profile${results.length === 1 ? "" : "s"} ready.`;

  if (results.length === 0) {
    if (filterRejectedCount > 0 && businessDiscoverySuccesses > 0) {
      outcome = "all_rejected_by_filters";
      outcomeMessage = `All ${businessDiscoverySuccesses} fetched profile${businessDiscoverySuccesses === 1 ? "" : "s"} were rejected by your follower, engagement, or reel view filters.`;
    } else if (ineligibleCount > 0 && apiFailureCount === 0) {
      outcome = "no_eligible_professional_accounts";
      outcomeMessage = `None of the ${toCheck.length} username${toCheck.length === 1 ? "" : "s"} are eligible public Instagram Business or Creator accounts.`;
    } else if (apiFailureCount > 0) {
      outcome = "business_discovery_failed";
      outcomeMessage = `Business Discovery failed for ${apiFailureCount} account${apiFailureCount === 1 ? "" : "s"}. Check Meta API token/permissions or rate limits.`;
    } else {
      outcome = "all_rejected_by_filters";
      outcomeMessage = "All candidate usernames were excluded (blacklisted or deleted in this workspace).";
    }
  }

  console.info(
    "[smart-finder:creators]",
    JSON.stringify({
      uniqueCandidates: toCheck.length,
      businessDiscoverySuccesses,
      accepted: results.length,
      rejectedCount,
      outcome,
    }),
  );

  return {
    results,
    uniqueCandidates: toCheck.length,
    businessDiscoverySuccesses,
    rejectedCount,
    rejectionReasons,
    outcome,
    outcomeMessage,
    tableReady,
  };
}

export async function updateStagedVerification(
  db: Db,
  workspaceId: string,
  discoveryId: string,
  patch: {
    nicheTags: string[];
    city: string | null;
    state: string | null;
    locationVerificationStatus: LocationVerificationStatus;
  },
) {
  if (!z.uuid().safeParse(discoveryId).success) {
    throw new ServiceError("Invalid discovery record.", "validation");
  }
  const { data, error } = await db
    .from("influencer_discovery_thunder")
    .update({
      niche_tags: [...new Set(patch.nicheTags.map((t) => t.trim().toLowerCase()).filter(Boolean))],
      city: patch.city?.trim() || null,
      state: patch.state?.trim() || null,
      location_verification_status: patch.locationVerificationStatus,
      updated_at: new Date().toISOString(),
    })
    .eq("workspace_id", workspaceId)
    .eq("id", discoveryId)
    .select("*")
    .maybeSingle();

  fromDb(error, "Updating discovery verification");
  if (!data) throw new ServiceError("Discovery record not found.", "not_found");
  return data as StagedDiscoveryRow;
}

export async function saveDiscoveredInfluencers(
  db: Db,
  workspaceId: string,
  userId: string,
  discoveryIds: string[],
): Promise<{ saved: number; updated: number }> {
  const validIds = [...new Set(discoveryIds.filter((id) => z.uuid().safeParse(id).success))];
  if (validIds.length === 0) {
    throw new ServiceError("Select at least one persisted discovery record to save.", "validation");
  }

  const { data: stagedRows, error } = await db
    .from("influencer_discovery_thunder")
    .select("*")
    .eq("workspace_id", workspaceId)
    .in("id", validIds);
  fromDb(error, "Loading discoveries to save");

  let saved = 0;
  let updated = 0;

  for (const row of (stagedRows ?? []) as StagedDiscoveryRow[]) {
    const existing = await findByHandle(db, workspaceId, row.instagram_username);
    if (existing) {
      // Update only missing fields without overwriting manually verified values
      const { data: current } = await db
        .from("influencers_thunder")
        .select("id, name, followers, avg_reel_views, engagement_rate, city, state, niche_tags, instagram_cover_url")
        .eq("workspace_id", workspaceId)
        .eq("id", existing.id)
        .maybeSingle();

      if (current) {
        const patch: Record<string, unknown> = {};
        if (!current.name && row.full_name) patch.name = row.full_name;
        if (current.followers === null && row.followers_count !== null) patch.followers = row.followers_count;
        if (current.avg_reel_views === null && row.avg_reel_views !== null) patch.avg_reel_views = row.avg_reel_views;
        if (current.engagement_rate === null && row.engagement_rate !== null) patch.engagement_rate = row.engagement_rate;
        if (!current.city && row.city) patch.city = row.city;
        if (!current.state && row.state) patch.state = row.state;
        if ((!current.niche_tags || current.niche_tags.length === 0) && row.niche_tags.length > 0) {
          patch.niche_tags = row.niche_tags;
        }
        if (!current.instagram_cover_url && row.profile_picture_url) {
          patch.instagram_cover_url = row.profile_picture_url;
        }

        if (Object.keys(patch).length > 0) {
          await db.from("influencers_thunder").update(patch).eq("workspace_id", workspaceId).eq("id", existing.id);
        }
      }

      await db
        .from("influencer_discovery_thunder")
        .update({ discovery_status: "saved", saved_influencer_id: existing.id, updated_at: new Date().toISOString() })
        .eq("workspace_id", workspaceId)
        .eq("id", row.id);
      updated += 1;
      continue;
    }

    const newId = await createInfluencer(db, workspaceId, userId, {
      name: row.full_name?.trim() || row.instagram_username,
      handle: row.instagram_username,
      followers: row.followers_count,
      avg_reel_views: row.avg_reel_views,
      engagement_rate: row.engagement_rate,
      niche_tags: row.niche_tags,
      city: row.city,
      state: row.state,
      open_to_barter: false,
    });

    if (row.profile_picture_url) {
      await db
        .from("influencers_thunder")
        .update({ instagram_cover_url: row.profile_picture_url })
        .eq("workspace_id", workspaceId)
        .eq("id", newId);
      await cacheInstagramCoverImage(db, workspaceId, newId, row.profile_picture_url).catch(() => null);
    }

    await db
      .from("influencer_discovery_thunder")
      .update({ discovery_status: "saved", saved_influencer_id: newId, updated_at: new Date().toISOString() })
      .eq("workspace_id", workspaceId)
      .eq("id", row.id);
    saved += 1;
  }

  return { saved, updated };
}

export async function refreshDiscoveredInfluencer(
  db: Db,
  workspaceId: string,
  discoveryId: string,
): Promise<StagedDiscoveryRow> {
  if (!z.uuid().safeParse(discoveryId).success) {
    throw new ServiceError("Invalid discovery record.", "validation");
  }
  const { data: row, error } = await db
    .from("influencer_discovery_thunder")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("id", discoveryId)
    .maybeSingle();
  fromDb(error, "Loading discovery record");
  const staged = row as StagedDiscoveryRow | null;
  if (!staged) throw new ServiceError("Discovery record not found.", "not_found");

  if (staged.saved_influencer_id) {
    const refreshed = await refreshInfluencerFromInstagram(db, workspaceId, staged.saved_influencer_id);
    const { data: updated } = await db
      .from("influencer_discovery_thunder")
      .update({
        full_name: refreshed.name ?? staged.full_name,
        biography: refreshed.bio ?? staged.biography,
        followers_count: refreshed.followers ?? staged.followers_count,
        media_count: refreshed.media_count ?? staged.media_count,
        engagement_rate: refreshed.engagement_rate ?? staged.engagement_rate,
        avg_reel_views: refreshed.avg_reel_views ?? staged.avg_reel_views,
        profile_picture_url: refreshed.instagram_cover_url ?? staged.profile_picture_url,
        last_fetched_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("workspace_id", workspaceId)
      .eq("id", discoveryId)
      .select("*")
      .single();
    return updated as StagedDiscoveryRow;
  }

  const profile = await lookupProfile(staged.instagram_username, []);
  const { data: updated, error: updateErr } = await db
    .from("influencer_discovery_thunder")
    .update({
      full_name: profile.name ?? staged.full_name,
      biography: profile.bio ?? staged.biography,
      followers_count: profile.followers ?? staged.followers_count,
      media_count: profile.media_count ?? staged.media_count,
      engagement_rate: profile.engagement_rate ?? staged.engagement_rate,
      avg_reel_views: profile.avg_reel_views ?? staged.avg_reel_views,
      profile_picture_url: profile.instagram_cover_url ?? staged.profile_picture_url,
      last_fetched_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq("workspace_id", workspaceId)
    .eq("id", discoveryId)
    .select("*")
    .single();
  fromDb(updateErr, "Updating discovery record");
  return updated as StagedDiscoveryRow;
}
