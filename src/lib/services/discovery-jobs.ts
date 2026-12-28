import "server-only";
import { z } from "zod";
import type { Db } from "@/lib/supabase/server";
import { fromDb, ServiceError } from "./errors";
import { createInfluencer, findByHandle, normalizeHandle } from "./influencers";
import { cacheInstagramCoverImage, inferNichesFromBio, lookupProfile, searchHashtagMedia, type HashtagMediaItem, type HashtagSearchDiagnostic } from "./instagram";
import { defaultSearchProvider, type SearchProvider } from "@/lib/discovery/google-search-provider";
import { extractInstagramUsername, extractUsernamesFromSearchResults } from "@/lib/discovery/username-extractor";
import { scoreDiscoveredInfluencer, type EligibilityStatus, type FinderCriteria } from "@/lib/smart-finder-matching";

export type DiscoveryJobRow = {
  id: string;
  workspace_id: string;
  created_by: string;
  niche: string[];
  location: string | null;
  keywords: string | null;
  min_followers: number | null;
  max_followers: number | null;
  status: "queued" | "running" | "completed" | "failed";
  total_candidates: number;
  processed_candidates: number;
  eligible_count: number;
  error_message: string | null;
  diagnostics: {
    searchProvider?: { available: boolean; provider: string; count: number; note?: string };
    hashtagMediaCount?: number;
    hashtagDiagnostics?: HashtagSearchDiagnostic[];
    hashtagMedia?: HashtagMediaItem[];
    rejectedCount?: number;
    rejectionReasons?: string[];
  };
  created_at: string;
  updated_at: string;
  completed_at: string | null;
};

export type DiscoveredProfileRow = {
  id: string;
  workspace_id: string;
  instagram_account_id: string | null;
  instagram_username: string;
  profile_url: string;
  profile_image_url: string | null;
  full_name: string | null;
  bio: string | null;
  followers_count: number | null;
  engagement_rate: number | null;
  avg_reel_views: number | null;
  niche_tags: string[];
  city: string | null;
  state: string | null;
  discovery_source: string;
  verification_status: "verified" | "unverified" | "rejected" | "ineligible";
  relevance_score: number;
  match_reasons: string[];
  missing_fields: string[];
  saved_influencer_id: string | null;
  last_fetched_at: string;
  eligibility_status?: EligibilityStatus;
  rejection_reason?: string | null;
};

export const jobInputSchema = z
  .object({
    niches: z
      .array(z.string().trim().toLowerCase().min(1))
      .transform((arr) => [...new Set(arr)])
      .pipe(z.array(z.string()).max(25))
      .default([]),
    city: z.string().trim().max(80).optional(),
    state: z.string().trim().max(80).optional(),
    keywords: z.string().trim().max(150).optional(),
    hashtags: z
      .array(z.string().trim().min(1))
      .transform((arr) => [...new Set(arr.map((h) => h.replace(/^#+/, "").toLowerCase()).filter(Boolean))])
      .pipe(z.array(z.string()).max(30))
      .default([]),
    handles: z.array(z.string().trim().min(1)).max(50).optional(),
    minFollowers: z.coerce.number().int().nonnegative().optional(),
    maxFollowers: z.coerce.number().int().nonnegative().optional(),
    minEngagementRate: z.coerce.number().nonnegative().max(100).optional(),
    minAvgReelViews: z.coerce.number().int().nonnegative().optional(),
    limit: z.coerce.number().int().min(1).max(50).default(12),
  })
  .refine(
    (v) => v.minFollowers === undefined || v.maxFollowers === undefined || v.minFollowers <= v.maxFollowers,
    { message: "Minimum followers cannot exceed maximum followers." },
  );

export type DiscoveryJobInput = z.infer<typeof jobInputSchema>;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function chunkArray<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    batches.push(items.slice(i, i + size));
  }
  return batches;
}

async function lookupProfileWithRetry(username: string) {
  try {
    return await lookupProfile(username, []);
  } catch (err) {
    if (err instanceof ServiceError && (err.code === "validation" || err.code === "not_found")) {
      throw err;
    }
    await sleep(1000);
    return lookupProfile(username, []);
  }
}

export async function createDiscoveryJob(
  db: Db,
  workspaceId: string,
  userId: string,
  rawInput: unknown,
): Promise<DiscoveryJobRow> {
  const parsed = jobInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0]?.message ?? "Invalid discovery criteria.", "validation");
  }
  const input = parsed.data;
  const location = [input.city, input.state].filter(Boolean).join(", ") || null;

  const { data, error } = await db
    .from("discovery_jobs")
    .insert({
      workspace_id: workspaceId,
      created_by: userId,
      niche: input.niches,
      location,
      keywords: input.keywords || null,
      min_followers: input.minFollowers ?? null,
      max_followers: input.maxFollowers ?? null,
      status: "queued",
    })
    .select("*")
    .single();
  fromDb(error, "Creating discovery job");
  return data as DiscoveryJobRow;
}

export async function processDiscoveryJob(
  db: Db,
  workspaceId: string,
  jobId: string,
  rawInput: unknown,
  searchProvider: SearchProvider = defaultSearchProvider,
): Promise<DiscoveryJobRow> {
  const parsed = jobInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0]?.message ?? "Invalid discovery criteria.", "validation");
  }
  const input = parsed.data;
  const criteria: FinderCriteria = {
    niches: input.niches,
    city: input.city,
    state: input.state,
    keywords: input.keywords,
    hashtags: input.hashtags,
    minFollowers: input.minFollowers,
    maxFollowers: input.maxFollowers,
    minEngagementRate: input.minEngagementRate,
    minAvgReelViews: input.minAvgReelViews,
    limit: input.limit,
  };

  await db
    .from("discovery_jobs")
    .update({ status: "running", updated_at: new Date().toISOString() })
    .eq("workspace_id", workspaceId)
    .eq("id", jobId);

  try {
    // 1. Load existing workspace influencers for duplicate & blacklist detection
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
      if (row.is_blacklisted || row.deleted_at) blockedHandles.add(h);
      else {
        existingByHandle.set(h, {
          id: row.id as string,
          city: (row.city as string | null) ?? null,
          state: (row.state as string | null) ?? null,
          niche_tags: (row.niche_tags as string[] | null) ?? [],
        });
      }
    }

    // 2. Collect candidates from Search Provider + Hashtag Discovery + Optional Handles
    const candidateMap = new Map<string, { username: string; source: string }>();

    for (const rawH of input.handles ?? []) {
      const u = extractInstagramUsername(rawH);
      if (u && !blockedHandles.has(u) && !candidateMap.has(u)) {
        candidateMap.set(u, { username: u, source: "manual_handles" });
      }
    }

    const searchResp = await searchProvider.search({
      niche: input.niches,
      location: [input.city, input.state].filter(Boolean).join(", ") || undefined,
      keywords: input.keywords,
      limit: input.limit,
    });
    if (searchResp.available) {
      for (const extracted of extractUsernamesFromSearchResults(searchResp.items)) {
        if (!blockedHandles.has(extracted.username) && !candidateMap.has(extracted.username)) {
          candidateMap.set(extracted.username, { username: extracted.username, source: searchResp.provider });
        }
      }
    }

    const effectiveHashtags =
      input.hashtags.length > 0
        ? input.hashtags
        : input.niches.slice(0, 2).map((n) => (input.city ? `${input.city}${n}` : `${n}india`));

    const hashtagDiagnostics: HashtagSearchDiagnostic[] = [];
    const hashtagMedia: HashtagMediaItem[] = [];

    const hashtagBatches = chunkArray(effectiveHashtags, 5);
    for (let bIdx = 0; bIdx < hashtagBatches.length; bIdx++) {
      if (bIdx > 0) await sleep(300);
      for (const tag of hashtagBatches[bIdx]) {
        const { media, diagnostic } = await searchHashtagMedia(tag, 15).catch((err) => ({
          media: [] as HashtagMediaItem[],
          diagnostic: {
            hashtag: tag,
            httpStatus: null,
            errorMessage: err instanceof Error ? err.message : "Hashtag search failed",
            mediaReturned: 0,
            usernamesExtracted: 0 as const,
            usernameExposed: false as const,
            responseFields: [],
            outcome: "api_error" as const,
          },
        }));
        hashtagDiagnostics.push(diagnostic);
        hashtagMedia.push(...media);
      }
    }

    const candidates = Array.from(candidateMap.values()).slice(0, input.limit);
    await db
      .from("discovery_jobs")
      .update({ total_candidates: candidates.length, updated_at: new Date().toISOString() })
      .eq("workspace_id", workspaceId)
      .eq("id", jobId);

    const rejectionReasons: string[] = [];
    let processed = 0;
    let eligibleCount = 0;

    const candidateBatches = chunkArray(candidates, 5);
    for (let bIdx = 0; bIdx < candidateBatches.length; bIdx++) {
      if (bIdx > 0) await sleep(400);
      const batch = candidateBatches[bIdx];
      for (let i = 0; i < batch.length; i++) {
        if (i > 0) await sleep(200);
        const c = batch[i];
        processed += 1;

        try {
          const profile = await lookupProfileWithRetry(c.username);
        const existing = existingByHandle.get(c.username);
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
            matchedHashtags: input.hashtags,
          },
          criteria,
        );

        if (evaluation.eligibilityStatus === "eligible") eligibleCount += 1;
        if (evaluation.rejectionReason) {
          rejectionReasons.push(`@${c.username}: ${evaluation.rejectionReason}`);
        }

        const verificationStatus =
          evaluation.eligibilityStatus === "eligible"
            ? "verified"
            : evaluation.eligibilityStatus === "rejected"
              ? "rejected"
              : "unverified";

        const nowIso = new Date().toISOString();
        const { data: savedProfile, error: profErr } = await db
          .from("discovered_profiles")
          .upsert(
            {
              workspace_id: workspaceId,
              instagram_account_id: profile.instagram_account_id,
              instagram_username: normalizeHandle(profile.handle),
              profile_url: `https://www.instagram.com/${normalizeHandle(profile.handle)}/`,
              profile_image_url: profile.instagram_cover_url ?? null,
              full_name: profile.name,
              bio: profile.bio,
              followers_count: profile.followers,
              engagement_rate: profile.engagement_rate,
              avg_reel_views: profile.avg_reel_views,
              niche_tags: nicheTags,
              city: existing?.city ?? null,
              state: existing?.state ?? null,
              discovery_source: c.source,
              verification_status: verificationStatus,
              relevance_score: evaluation.matchScore,
              match_reasons: evaluation.matchReasons,
              missing_fields: evaluation.missingFields,
              saved_influencer_id: existing?.id ?? null,
              last_fetched_at: nowIso,
              updated_at: nowIso,
            },
            { onConflict: "workspace_id,lower(instagram_username)" },
          )
          .select("id")
          .single();
        fromDb(profErr, "Saving discovered profile");

        if (savedProfile?.id) {
          await db.from("discovery_job_profiles").upsert(
            {
              workspace_id: workspaceId,
              job_id: jobId,
              profile_id: savedProfile.id,
              eligibility_status: evaluation.eligibilityStatus,
              rejection_reason: evaluation.rejectionReason,
              relevance_score: evaluation.matchScore,
            },
            { onConflict: "job_id,profile_id" },
          );
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : "Business Discovery failed";
        rejectionReasons.push(`@${c.username}: ${reason}`);
        const nowIso = new Date().toISOString();
        const cleanUsername = normalizeHandle(c.username);
        const { data: ineligProfile } = await db
          .from("discovered_profiles")
          .upsert(
            {
              workspace_id: workspaceId,
              instagram_account_id: null,
              instagram_username: cleanUsername,
              profile_url: `https://www.instagram.com/${cleanUsername}/`,
              profile_image_url: null,
              full_name: null,
              bio: null,
              followers_count: null,
              engagement_rate: null,
              avg_reel_views: null,
              niche_tags: [],
              city: null,
              state: null,
              discovery_source: c.source,
              verification_status: "ineligible",
              relevance_score: 0,
              match_reasons: [],
              missing_fields: ["instagram_account_id", "followers", "biography", "engagement_rate"],
              saved_influencer_id: null,
              last_fetched_at: nowIso,
              updated_at: nowIso,
            },
            { onConflict: "workspace_id,lower(instagram_username)" },
          )
          .select("id")
          .single();

        if (ineligProfile?.id) {
          await db.from("discovery_job_profiles").upsert(
            {
              workspace_id: workspaceId,
              job_id: jobId,
              profile_id: ineligProfile.id,
              eligibility_status: "rejected",
              rejection_reason: reason,
              relevance_score: 0,
            },
            { onConflict: "job_id,profile_id" },
          );
        }
      }

      await db
        .from("discovery_jobs")
        .update({
          processed_candidates: processed,
          eligible_count: eligibleCount,
          updated_at: new Date().toISOString(),
        })
        .eq("workspace_id", workspaceId)
        .eq("id", jobId);
      }
    }

    const completedAt = new Date().toISOString();
    const { data: finished, error: finishErr } = await db
      .from("discovery_jobs")
      .update({
        status: "completed",
        processed_candidates: processed,
        eligible_count: eligibleCount,
        diagnostics: {
          searchProvider: {
            available: searchResp.available,
            provider: searchResp.provider,
            count: searchResp.items.length,
            note: searchResp.note,
          },
          hashtagMediaCount: hashtagMedia.length,
          hashtagDiagnostics,
          hashtagMedia: hashtagMedia.slice(0, 15),
          rejectedCount: rejectionReasons.length,
          rejectionReasons: rejectionReasons.slice(0, 20),
        },
        completed_at: completedAt,
        updated_at: completedAt,
      })
      .eq("workspace_id", workspaceId)
      .eq("id", jobId)
      .select("*")
      .single();
    fromDb(finishErr, "Completing discovery job");
    return finished as DiscoveryJobRow;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Discovery job failed";
    const { data: failed } = await db
      .from("discovery_jobs")
      .update({
        status: "failed",
        error_message: msg,
        updated_at: new Date().toISOString(),
      })
      .eq("workspace_id", workspaceId)
      .eq("id", jobId)
      .select("*")
      .single();
    return (failed as DiscoveryJobRow) ?? {
      id: jobId,
      workspace_id: workspaceId,
      created_by: "",
      niche: input.niches,
      location: null,
      keywords: input.keywords ?? null,
      min_followers: input.minFollowers ?? null,
      max_followers: input.maxFollowers ?? null,
      status: "failed",
      total_candidates: 0,
      processed_candidates: 0,
      eligible_count: 0,
      error_message: msg,
      diagnostics: {},
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      completed_at: null,
    };
  }
}

export async function getDiscoveryJobWithProfiles(
  db: Db,
  workspaceId: string,
  jobId: string,
): Promise<{ job: DiscoveryJobRow; profiles: DiscoveredProfileRow[] }> {
  if (!z.uuid().safeParse(jobId).success) {
    throw new ServiceError("Invalid job ID.", "validation");
  }
  const { data: job, error: jobErr } = await db
    .from("discovery_jobs")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("id", jobId)
    .maybeSingle();
  fromDb(jobErr, "Loading discovery job");
  if (!job) throw new ServiceError("Discovery job not found.", "not_found");

  const { data: links, error: linksErr } = await db
    .from("discovery_job_profiles")
    .select("eligibility_status, rejection_reason, relevance_score, profile:discovered_profiles(*)")
    .eq("workspace_id", workspaceId)
    .eq("job_id", jobId)
    .order("relevance_score", { ascending: false });
  fromDb(linksErr, "Loading job profiles");

  const profiles: DiscoveredProfileRow[] = [];
  for (const row of (links ?? []) as Array<{
    eligibility_status: EligibilityStatus;
    rejection_reason: string | null;
    profile: DiscoveredProfileRow | DiscoveredProfileRow[] | null;
  }>) {
    const p = Array.isArray(row.profile) ? row.profile[0] : row.profile;
    if (!p) continue;
    profiles.push({
      ...p,
      eligibility_status: row.eligibility_status,
      rejection_reason: row.rejection_reason,
    });
  }

  return { job: job as DiscoveryJobRow, profiles };
}

export async function listRecentDiscoveryJobs(
  db: Db,
  workspaceId: string,
  limit = 10,
): Promise<DiscoveryJobRow[]> {
  const { data, error } = await db
    .from("discovery_jobs")
    .select("*")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false })
    .limit(limit);
  fromDb(error, "Listing discovery jobs");
  return (data ?? []) as DiscoveryJobRow[];
}

export async function saveDiscoveredProfilesToDatabank(
  db: Db,
  workspaceId: string,
  userId: string,
  profileIds: string[],
): Promise<{ saved: number; updated: number }> {
  const validIds = [...new Set(profileIds.filter((id) => z.uuid().safeParse(id).success))];
  if (validIds.length === 0) {
    throw new ServiceError("Select at least one discovered profile to save.", "validation");
  }

  const { data: rows, error } = await db
    .from("discovered_profiles")
    .select("*")
    .eq("workspace_id", workspaceId)
    .in("id", validIds);
  fromDb(error, "Loading discovered profiles to save");

  let saved = 0;
  let updated = 0;

  for (const row of (rows ?? []) as DiscoveredProfileRow[]) {
    const existing = await findByHandle(db, workspaceId, row.instagram_username);
    if (existing) {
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
        if (!current.instagram_cover_url && row.profile_image_url) {
          patch.instagram_cover_url = row.profile_image_url;
        }

        if (Object.keys(patch).length > 0) {
          await db.from("influencers_thunder").update(patch).eq("workspace_id", workspaceId).eq("id", existing.id);
        }
      }

      await db
        .from("discovered_profiles")
        .update({ saved_influencer_id: existing.id, updated_at: new Date().toISOString() })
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

    if (row.profile_image_url) {
      await db
        .from("influencers_thunder")
        .update({ instagram_cover_url: row.profile_image_url })
        .eq("workspace_id", workspaceId)
        .eq("id", newId);
      await cacheInstagramCoverImage(db, workspaceId, newId, row.profile_image_url).catch(() => null);
    }

    await db
      .from("discovered_profiles")
      .update({ saved_influencer_id: newId, updated_at: new Date().toISOString() })
      .eq("workspace_id", workspaceId)
      .eq("id", row.id);
    saved += 1;
  }

  return { saved, updated };
}
