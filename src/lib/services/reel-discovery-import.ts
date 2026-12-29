import "server-only";
import { normalizeHandle } from "./influencers";
import {
  inferNichesFromBio,
  lookupProfile,
  type ProfileLookup,
} from "./instagram";
import { extractReelLinksFromRow } from "@/lib/import/reel-extractor";
import type { ColumnMappingRecord } from "@/lib/import/mapper";
import type { ExistingInfluencerSnapshot } from "@/lib/import/pipeline";
import { instagramPostLink, canonicalMediaUrl } from "@/lib/reel-links";
import type { Db } from "@/lib/supabase/server";

const OG_HANDLE_FROM_TITLE = /\(@([a-z0-9._]{1,30})\)/i;

async function extractCreatorHandleFromOg(permalink: string): Promise<string | null> {
  try {
    const res = await fetch(permalink, {
      redirect: "error",
      signal: AbortSignal.timeout(4500),
      cache: "no-store",
    });
    if (!res.ok || !res.headers.get("content-type")?.includes("text/html") || !res.body) {
      await res.body?.cancel();
      return null;
    }
    const reader = res.body.getReader();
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

    const ogUrl = html.match(/<meta[^>]+property=["']og:url["'][^>]+content=["']([^"']+)["']/i)?.[1];
    const fromOgUrl = instagramPostLink(ogUrl)?.handle;
    if (fromOgUrl) return normalizeHandle(fromOgUrl);

    const ogTitle =
      html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ??
      html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)?.[1];
    const titleMatch = ogTitle?.match(OG_HANDLE_FROM_TITLE)?.[1];
    return titleMatch ? normalizeHandle(titleMatch) : null;
  } catch {
    return null;
  }
}

export function findExistingInfluencerByIg(
  existing: ExistingInfluencerSnapshot[],
  handle: string | null,
  igAccountId?: string | null,
): ExistingInfluencerSnapshot | null {
  if (igAccountId) {
    const byId = existing.find(
      (e) => e.platform_account_ids?.instagram?.trim() === igAccountId.trim(),
    );
    if (byId) return byId;
  }
  if (handle) {
    const norm = normalizeHandle(handle);
    const byHandle = existing.find((e) => e.handle && normalizeHandle(e.handle) === norm);
    if (byHandle) return byHandle;
  }
  return null;
}

function findMappedColumn(mapping: ColumnMappingRecord, target: string): string | null {
  for (const [col, t] of Object.entries(mapping)) {
    if (t === target) return col;
  }
  return null;
}

export type ReelEnrichmentSummary = {
  enrichedRows: Record<string, string>[];
  enrichedMapping: ColumnMappingRecord;
  discoveredCreators: number;
  unresolvedReelRows: number[];
};

/**
 * Automatically discovers and enriches creator profiles for any imported rows that
 * contain Instagram Reel links without complete creator identity/profile metadata.
 * - Matches existing workspace influencers by Instagram Account ID first, then handle.
 * - Preserves manually entered data on existing influencers.
 * - Calls Meta Business Discovery once per unique new creator handle (respecting rate limits).
 * - Never fabricates a creator identity when handle cannot be determined.
 */
export async function enrichRowsWithReelCreators(
  rows: Record<string, string>[],
  mapping: ColumnMappingRecord,
  existing: ExistingInfluencerSnapshot[],
): Promise<ReelEnrichmentSummary> {
  const handleCol = findMappedColumn(mapping, "handle");
  const nameCol = findMappedColumn(mapping, "name");
  const sampleCol = findMappedColumn(mapping, "sample_posts");

  const nextMapping: ColumnMappingRecord = { ...mapping };
  let needsHandleCol = false;
  let needsNameCol = false;
  let needsSampleCol = false;
  let needsFollowersCol = false;
  let needsErCol = false;
  let needsViewsCol = false;
  let needsNicheCol = false;
  let needsBioCol = false;
  let needsIgIdCol = false;

  const profileCache = new Map<string, ProfileLookup | null>();
  const unresolvedReelRows: number[] = [];
  let discoveredCreators = 0;

  const outRows = rows.map((r) => ({ ...r }));

  for (let i = 0; i < outRows.length; i++) {
    const row = outRows[i];
    const explicitReel = sampleCol ? row[sampleCol] : undefined;
    const reels = extractReelLinksFromRow(row, explicitReel);
    if (reels.length === 0) continue;

    if (!sampleCol) {
      needsSampleCol = true;
      row.__thunder_reel_urls = reels.map((x) => x.url).join(", ");
    }

    const existingHandleRaw = handleCol ? row[handleCol]?.trim() : "";
    let resolvedHandle = existingHandleRaw ? normalizeHandle(existingHandleRaw) : null;

    if (!resolvedHandle) {
      resolvedHandle = reels.find((x) => x.handleInUrl)?.handleInUrl ?? null;
      if (resolvedHandle) resolvedHandle = normalizeHandle(resolvedHandle);
    }

    if (!resolvedHandle) {
      resolvedHandle = await extractCreatorHandleFromOg(reels[0].url);
    }

    if (!resolvedHandle) {
      unresolvedReelRows.push(i + 1);
      continue;
    }

    if (!handleCol) {
      needsHandleCol = true;
      row.__thunder_handle = resolvedHandle;
    } else if (!row[handleCol]?.trim()) {
      row[handleCol] = resolvedHandle;
    }

    // Check if influencer already exists in workspace (by handle before network lookup)
    const matchedExisting = findExistingInfluencerByIg(existing, resolvedHandle);
    if (matchedExisting) {
      // Preserve existing influencer's manually entered details; just ensure name/handle align for dedupe
      if (!nameCol) {
        needsNameCol = true;
        row.__thunder_name = matchedExisting.name;
      } else if (!row[nameCol]?.trim()) {
        row[nameCol] = matchedExisting.name;
      }
      continue;
    }

    // New creator: look up public profile via Meta Business Discovery once per handle
    let profile = profileCache.get(resolvedHandle);
    if (profile === undefined) {
      try {
        profile = await lookupProfile(
          resolvedHandle,
          reels.map((x) => x.url),
        );
        discoveredCreators++;
      } catch {
        profile = null;
      }
      profileCache.set(resolvedHandle, profile);
    }

    // Also re-check existing by Instagram Account ID if returned
    if (profile?.instagram_account_id) {
      const byId = findExistingInfluencerByIg(existing, resolvedHandle, profile.instagram_account_id);
      if (byId) {
        if (!nameCol) {
          needsNameCol = true;
          row.__thunder_name = byId.name;
        } else if (!row[nameCol]?.trim()) {
          row[nameCol] = byId.name;
        }
        continue;
      }
    }

    const displayName = profile?.name?.trim() || `@${resolvedHandle}`;
    if (!nameCol) {
      needsNameCol = true;
      row.__thunder_name = displayName;
    } else if (!row[nameCol]?.trim()) {
      row[nameCol] = displayName;
    }

    if (profile?.followers !== null && profile?.followers !== undefined && !findMappedColumn(nextMapping, "followers")) {
      needsFollowersCol = true;
      row.__thunder_followers = String(profile.followers);
    }
    if (profile?.engagement_rate !== null && profile?.engagement_rate !== undefined && !findMappedColumn(nextMapping, "engagement_rate")) {
      needsErCol = true;
      row.__thunder_er = String(profile.engagement_rate);
    }
    if (profile?.avg_reel_views !== null && profile?.avg_reel_views !== undefined && !findMappedColumn(nextMapping, "avg_reel_views")) {
      needsViewsCol = true;
      row.__thunder_views = String(profile.avg_reel_views);
    }
    if (profile?.bio && !findMappedColumn(nextMapping, "bio")) {
      needsBioCol = true;
      row.__thunder_bio = profile.bio;
    }
    if (profile?.instagram_account_id && !findMappedColumn(nextMapping, "platform_account_id")) {
      needsIgIdCol = true;
      row.__thunder_ig_id = profile.instagram_account_id;
    }
    const niches = inferNichesFromBio(profile?.bio);
    if (niches.length > 0 && !findMappedColumn(nextMapping, "niche_tags")) {
      needsNicheCol = true;
      row.__thunder_niches = niches.join(", ");
    }
  }

  if (needsHandleCol) nextMapping.__thunder_handle = "handle";
  if (needsNameCol) nextMapping.__thunder_name = "name";
  if (needsSampleCol) nextMapping.__thunder_reel_urls = "sample_posts";
  if (needsFollowersCol) nextMapping.__thunder_followers = "followers";
  if (needsErCol) nextMapping.__thunder_er = "engagement_rate";
  if (needsViewsCol) nextMapping.__thunder_views = "avg_reel_views";
  if (needsBioCol) nextMapping.__thunder_bio = "bio";
  if (needsIgIdCol) nextMapping.__thunder_ig_id = "platform_account_id";
  if (needsNicheCol) nextMapping.__thunder_niches = "niche_tags";

  return {
    enrichedRows: outRows,
    enrichedMapping: nextMapping,
    discoveredCreators,
    unresolvedReelRows,
  };
}

/**
 * Inserts non-duplicate Reel records into posts_thunder for imported campaign deals
 * and triggers best-effort metric refresh without failing on rate limits.
 */
export async function linkImportedReelsToCampaign(
  db: Db,
  workspaceId: string,
  userId: string,
  dealReels: Array<{ dealId: string; reelUrls: string[] }>,
): Promise<{ linkedPosts: number; syncedPosts: number; skippedDuplicates: string[] }> {
  const dealIds = [...new Set(dealReels.map((d) => d.dealId))];
  if (dealIds.length === 0) return { linkedPosts: 0, syncedPosts: 0, skippedDuplicates: [] };

  const { data: dealMeta } = await db
    .from("deals_thunder")
    .select("id, campaign_id")
    .eq("workspace_id", workspaceId)
    .in("id", dealIds)
    .is("deleted_at", null);

  const campaignIds = [...new Set((dealMeta ?? []).map((d) => d.campaign_id).filter(Boolean))];
  let allCampaignDealIds = dealIds;
  if (campaignIds.length > 0) {
    const { data: campDeals } = await db
      .from("deals_thunder")
      .select("id")
      .eq("workspace_id", workspaceId)
      .in("campaign_id", campaignIds)
      .is("deleted_at", null);
    const ids = (campDeals ?? []).map((d) => d.id).filter(Boolean);
    if (ids.length > 0) allCampaignDealIds = ids;
  }

  const { data: existingPosts } = await db
    .from("posts_thunder")
    .select("id, deal_id, url")
    .eq("workspace_id", workspaceId)
    .in("deal_id", allCampaignDealIds)
    .is("deleted_at", null);

  const seenCampaignCodes = new Set<string>();
  for (const p of existingPosts ?? []) {
    const url = typeof p.url === "string" ? p.url : "";
    if (!url) continue;
    const code = instagramPostLink(url)?.code ?? canonicalMediaUrl(url) ?? url;
    seenCampaignCodes.add(code);
  }

  const skippedDuplicates: string[] = [];
  const toInsert: Array<{
    id: string;
    workspace_id: string;
    deal_id: string;
    url: string;
    format: "reel";
    created_by: string;
  }> = [];

  for (const entry of dealReels) {
    for (const rawUrl of entry.reelUrls) {
      const link = instagramPostLink(rawUrl);
      if (!link) continue;
      if (seenCampaignCodes.has(link.code)) {
        skippedDuplicates.push(link.permalink);
        continue;
      }
      seenCampaignCodes.add(link.code);
      toInsert.push({
        id: crypto.randomUUID(),
        workspace_id: workspaceId,
        deal_id: entry.dealId,
        url: link.permalink,
        format: "reel",
        created_by: userId,
      });
    }
  }

  if (toInsert.length === 0) return { linkedPosts: 0, syncedPosts: 0, skippedDuplicates };

  const { error } = await db.from("posts_thunder").insert(toInsert);
  if (error) {
    console.error("[import:reel-link] Failed inserting reel posts:", error);
    return { linkedPosts: 0, syncedPosts: 0, skippedDuplicates };
  }

  let syncedPosts = 0;
  try {
    const { refreshSelectedReelsFromInstagram } = await import("./instagram");
    const res = await refreshSelectedReelsFromInstagram(
      db,
      workspaceId,
      userId,
      toInsert.map((p) => p.id),
    );
    syncedPosts = res.updated;
  } catch {
    // Rate-limit or transient API errors never fail import; reels remain queued for Adaptive Smart Sync
  }

  return { linkedPosts: toInsert.length, syncedPosts, skippedDuplicates };
}
