import "server-only";
import type { Db } from "@/lib/supabase/server";
import { fromDb, isMissingColumn } from "./errors";
import { derive, type Metrics } from "./metrics";
import { httpsImageUrl } from "@/lib/reel-links";
import { BUCKET } from "./storage";
import type { ReelItem } from "@/lib/reels-ranking";
import type { WorkspaceReelSyncState } from "@/lib/reels-sync-schedule";
import { getWorkspaceReelSyncOverview } from "./reels-sync";

export type ReelsDirectoryData = {
  reels: ReelItem[];
  brands: Array<{ id: string; name: string }>;
  campaigns: Array<{ id: string; name: string; brandId: string | null }>;
  influencers: Array<{ id: string; name: string; handle: string | null }>;
  lastSyncedAt?: string | null;
  syncState?: WorkspaceReelSyncState;
  finalSyncPending?: boolean;
};

type PostRow = {
  id: string;
  deal_id: string;
  url: string;
  format: string;
  caption: string | null;
  posted_at: string | null;
  thumbnail_path: string | null;
  thumbnail_url?: string | null;
  sync_status?: string | null;
};

type DealRow = {
  id: string;
  campaign_id: string;
  influencer_id: string;
};

type CampaignRow = {
  id: string;
  name: string;
  brand_id: string | null;
};

type BrandRow = {
  id: string;
  name: string;
};

type InfluencerRow = {
  id: string;
  name: string;
  handle: string | null;
};

function isReelPost(post: Pick<PostRow, "format" | "url">): boolean {
  return post.format === "reel" || /instagram\.com\/(?:[^/]+\/)?reel\//i.test(post.url);
}

/** Loads all non-deleted campaign reels in the workspace (or a single campaign / influencer) with latest metrics. */
export async function listWorkspaceReels(
  db: Db,
  workspaceId: string,
  opts?: { campaignId?: string; influencerId?: string },
): Promise<ReelsDirectoryData> {
  const baseCols = "id, deal_id, url, format, caption, posted_at, thumbnail_path";
  const loadPosts = (cols: string) =>
    db
      .from("posts_thunder")
      .select(cols)
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("posted_at", { ascending: false, nullsFirst: false })
      .overrideTypes<PostRow[], { merge: false }>();

  const [current, brandsRes, campaignsRes, syncOverview] = await Promise.all([
    loadPosts(`${baseCols}, thumbnail_url, sync_status`),
    db
      .from("brands_thunder")
      .select("id, name")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("name"),
    db
      .from("campaigns_thunder")
      .select("id, name, brand_id")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .order("name"),
    getWorkspaceReelSyncOverview(db, workspaceId).catch(() => null),
  ]);

  const { data: postRows, error: postError } =
    isMissingColumn(current.error, "thumbnail_url") || isMissingColumn(current.error, "sync_status")
      ? await loadPosts(baseCols)
      : current;
  fromDb(postError, "Loading reels");
  fromDb(brandsRes.error, "Loading reel brands");
  fromDb(campaignsRes.error, "Loading reel campaigns");

  const brands = (brandsRes.data ?? []) as BrandRow[];
  const campaigns = (campaignsRes.data ?? []) as CampaignRow[];
  const posts = (postRows ?? []).filter(isReelPost);

  if (posts.length === 0) {
    return {
      reels: [],
      brands,
      campaigns: campaigns.map((c) => ({ id: c.id, name: c.name, brandId: c.brand_id })),
      influencers: [],
    };
  }

  const dealIds = [...new Set(posts.map((p) => p.deal_id))];
  const postIds = posts.map((p) => p.id);

  let dealsQuery = db
    .from("deals_thunder")
    .select("id, campaign_id, influencer_id")
    .eq("workspace_id", workspaceId)
    .in("id", dealIds)
    .is("deleted_at", null);
  if (opts?.campaignId) {
    dealsQuery = dealsQuery.eq("campaign_id", opts.campaignId);
  }
  if (opts?.influencerId) {
    dealsQuery = dealsQuery.eq("influencer_id", opts.influencerId);
  }

  const [dealsRes, metricsRes, lastSyncRes] = await Promise.all([
    dealsQuery,
    db
      .from("post_latest_metrics_thunder")
      .select("post_id, views, likes, comments, shares, saves, reposts, reach")
      .eq("workspace_id", workspaceId)
      .in("post_id", postIds),
    db
      .from("metric_snapshots_thunder")
      .select("captured_at")
      .eq("workspace_id", workspaceId)
      .eq("source", "api")
      .in("post_id", postIds)
      .order("captured_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  fromDb(dealsRes.error, "Loading reel deals");
  fromDb(metricsRes.error, "Loading reel metrics");

  const deals = (dealsRes.data ?? []) as DealRow[];
  const dealMap = new Map(deals.map((d) => [d.id, d]));
  const influencerIds = [...new Set(deals.map((d) => d.influencer_id))];

  const influencersRes = influencerIds.length
    ? await db
        .from("influencers_thunder")
        .select("id, name, handle")
        .eq("workspace_id", workspaceId)
        .in("id", influencerIds)
        .is("deleted_at", null)
    : { data: [], error: null };
  fromDb(influencersRes.error, "Loading reel influencers");

  const influencers = (influencersRes.data ?? []) as InfluencerRow[];
  const brandMap = new Map(brands.map((b) => [b.id, b]));
  const campaignMap = new Map(campaigns.map((c) => [c.id, c]));
  const influencerMap = new Map(influencers.map((i) => [i.id, i]));
  const metricMap = new Map(
    ((metricsRes.data ?? []) as Array<Metrics & { post_id: string }>).map((m) => [m.post_id, m]),
  );

  // Sign uploaded reel thumbnails in batch when present
  const thumbPaths = posts
    .map((p) => p.thumbnail_path)
    .filter((p): p is string => typeof p === "string" && p.length > 0);
  const signedThumbMap = new Map<string, string>();
  if (thumbPaths.length > 0 && typeof db.storage?.from === "function") {
    const { data: signed } = await db.storage.from(BUCKET).createSignedUrls(thumbPaths, 3600).catch(() => ({ data: null }));
    for (const item of signed ?? []) {
      if (item.path && item.signedUrl) signedThumbMap.set(item.path, item.signedUrl);
    }
  }

  const reels: ReelItem[] = [];
  for (const post of posts) {
    const deal = dealMap.get(post.deal_id);
    if (!deal) continue;
    const campaign = campaignMap.get(deal.campaign_id);
    const influencer = influencerMap.get(deal.influencer_id);
    if (!campaign || !influencer) continue;

    const brand = campaign.brand_id ? brandMap.get(campaign.brand_id) : undefined;
    const m: {
      views?: number | null;
      likes?: number | null;
      comments?: number | null;
      shares?: number | null;
      saves?: number | null;
      reach?: number | null;
    } = metricMap.get(post.id) ?? {};
    const views = m.views ?? null;
    const likes = m.likes ?? null;
    const derived = derive(m, null);
    const fallbackEr =
      derived.engagementRate !== null
        ? derived.engagementRate
        : views && views > 0 && likes !== null
          ? Math.round((likes / views) * 10000) / 100
          : null;

    const thumbnailUrl =
      (post.thumbnail_path ? signedThumbMap.get(post.thumbnail_path) : undefined) ??
      httpsImageUrl(post.thumbnail_url) ??
      null;

    reels.push({
      id: post.id,
      url: post.url,
      caption: post.caption,
      postedAt: post.posted_at,
      thumbnailUrl,
      brandId: brand?.id ?? null,
      brandName: brand?.name ?? null,
      campaignId: campaign.id,
      campaignName: campaign.name,
      influencerId: influencer.id,
      influencerName: influencer.name,
      handle: influencer.handle,
      views,
      likes,
      comments: m.comments ?? null,
      shares: m.shares ?? null,
      saves: m.saves ?? null,
      reach: m.reach ?? null,
      engagementRate: fallbackEr,
      hasSnapshot: metricMap.has(post.id),
      isPartialEr: derived.isPartialEr,
    });
  }

  return {
    reels,
    brands: [...brands].sort((a, b) => a.name.localeCompare(b.name)),
    campaigns: [...campaigns]
      .map((c) => ({ id: c.id, name: c.name, brandId: c.brand_id }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    influencers: [...influencers].sort((a, b) => a.name.localeCompare(b.name)),
    lastSyncedAt:
      syncOverview?.state.lastSuccessAt ??
      (lastSyncRes.data as { captured_at?: string } | null)?.captured_at ??
      null,
    syncState: syncOverview?.state,
    finalSyncPending: posts.some(
      (p) =>
        dealMap.has(p.deal_id) &&
        (p.sync_status === "retry_pending" ||
          p.sync_status === "rate_limited" ||
          p.sync_status === "syncing"),
    ),
  };
}
