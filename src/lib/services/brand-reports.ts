import "server-only";
import type { Db } from "@/lib/supabase/server";
import { httpsImageUrl, instagramPostLink } from "@/lib/reel-links";
import { memberName, type CampaignStatus, type Member } from "./campaigns";
import { fromDb } from "./errors";
import { signedUrls } from "./storage";
import { resolveMissingReelThumbnails } from "./reel-thumbnails";
import type { Metrics } from "./metrics";

export type BrandReportCampaign = {
  id: string; name: string; status: CampaignStatus; poc: string | null;
  startDate: string | null; endDate: string | null; influencers: number; costToClient: number | null;
};

export type BrandReportReel = {
  id: string; campaignId: string; creatorId: string; creatorName: string; handle: string;
  reelUrl?: string; thumbnailUrl?: string; postedAt: string | null; metrics: Metrics;
};

export type BrandReportInfluencer = {
  campaignId: string; creatorId: string; creatorName: string; handle: string; costToClient: number | null;
  followers?: number | null; city?: string | null; deliverables?: { format: string; count: number }[]; status?: string | null;
};

type DealRow = {
  campaign_id: string; deal_id: string; influencer_id: string; influencer_name: string; influencer_handle: string;
  client_price: number | null;
};
type ReelRow = {
  post_id: string; url: string; posted_at: string | null;
  thumbnail_url?: string | null; thumbnail_path: string | null;
  views: number | null; likes: number | null; comments: number | null; shares: number | null;
  saves: number | null; reposts: number | null; reach: number | null;
};
type ContentRow = DealRow & (ReelRow | { post_id: null; thumbnail_path?: null });

async function readAll<T>(read: (start: number, end: number) => PromiseLike<{
  data: T[] | null; error: { message: string; code?: string } | null;
}>, label: string, onMissingView?: () => Promise<T[]>): Promise<T[]> {
  const pageSize = 500;
  const rows: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await read(offset, offset + pageSize - 1);
    if (onMissingView && (error?.code === "PGRST205" || error?.code === "42P01")) return onMissingView();
    fromDb(error, label);
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) return rows;
  }
}

/** The pre-migration views use the same report eligibility rules. */
async function loadLegacyContent(db: Db, workspaceId: string, campaignIds: string[]): Promise<ContentRow[]> {
  const content: ContentRow[] = [];
  for (let offset = 0; offset < campaignIds.length; offset += 50) {
    const ids = campaignIds.slice(offset, offset + 50);
    const [deals, posts] = await Promise.all([
      readAll<DealRow>((start, end) => db.from("report_deals_thunder")
        .select("campaign_id, deal_id, influencer_id, influencer_name, influencer_handle, client_price")
        .eq("workspace_id", workspaceId).in("campaign_id", ids).order("deal_id").range(start, end), "Loading report creators"),
      readAll<ReelRow & { deal_id: string; format: string }>((start, end) => db.from("report_post_metrics_thunder")
        .select("deal_id, post_id, url, format, posted_at, thumbnail_path, views, likes, comments, shares, saves, reposts, reach")
        .eq("workspace_id", workspaceId).in("campaign_id", ids)
        .or("format.eq.reel,url.ilike.%instagram.com/%reel/%,url.ilike.%instagram.com/%reels/%")
        .order("post_id").order("captured_at", { ascending: false, nullsFirst: false }).range(start, end), "Loading report reel metrics"),
    ]);
    const dealById = new Map(deals.map((deal) => [deal.deal_id, deal]));
    const seenPosts = new Set<string>();
    for (const post of posts) {
      const deal = dealById.get(post.deal_id);
      const link = instagramPostLink(post.url);
      if (!deal || seenPosts.has(post.post_id) || (post.format !== "reel" && !link?.permalink.startsWith("https://www.instagram.com/reel/"))) continue;
      seenPosts.add(post.post_id);
      content.push({ ...deal, ...post });
    }
    // Include bookings that have no reel. The report counts each deal only once.
    content.push(...deals.map((deal) => ({ ...deal, post_id: null })));
  }
  return content;
}

export async function loadBrandReport(db: Db, workspaceId: string, brandId: string, logoPath: string | null) {
  const campaignsQuery = readAll((start, end) => db.from("campaigns_thunder")
    .select("id, name, status, start_date, end_date, poc:workspace_members_thunder(full_name, email)")
    .eq("workspace_id", workspaceId).eq("brand_id", brandId).is("deleted_at", null)
    .order("start_date", { ascending: false, nullsFirst: false }).order("id").range(start, end), "Loading report campaigns");
  const [campaignRows, content] = await Promise.all([
    campaignsQuery,
    readAll<ContentRow>((start, end) => db.from("brand_report_content_thunder")
      .select("campaign_id, deal_id, influencer_id, influencer_name, influencer_handle, client_price, post_id, url, posted_at, thumbnail_url, thumbnail_path, views, likes, comments, shares, saves, reposts, reach")
      .eq("workspace_id", workspaceId).eq("brand_id", brandId).order("deal_id").order("post_id").range(start, end),
    "Loading report reels", async () => loadLegacyContent(db, workspaceId, (await campaignsQuery).map((row) => row.id))),
  ]);

  const urls = await signedUrls(db, [logoPath, ...content.map((row) => row.thumbnail_path)]).catch(() => ({} as Record<string, string>));
  const influencersByCampaign = new Map<string, Map<string, BrandReportInfluencer>>();
  const seenDeals = new Set<string>();
  const reels: BrandReportReel[] = [];

  for (const row of content) {
    if (!seenDeals.has(row.deal_id)) {
      seenDeals.add(row.deal_id);
      const influencers = influencersByCampaign.get(row.campaign_id) ?? new Map<string, BrandReportInfluencer>();
      const influencer = influencers.get(row.influencer_id) ?? {
        campaignId: row.campaign_id, creatorId: row.influencer_id, creatorName: row.influencer_name,
        handle: row.influencer_handle, costToClient: null,
      };
      if (row.client_price !== null) influencer.costToClient = (influencer.costToClient ?? 0) + Number(row.client_price);
      influencers.set(row.influencer_id, influencer);
      influencersByCampaign.set(row.campaign_id, influencers);
    }
    if (row.post_id !== null) {
      const { views, likes, comments, shares, saves, reposts, reach } = row;
      reels.push({
        id: row.post_id, campaignId: row.campaign_id, creatorId: row.influencer_id,
        creatorName: row.influencer_name, handle: row.influencer_handle,
        reelUrl: instagramPostLink(row.url)?.permalink,
        thumbnailUrl: (row.thumbnail_path ? urls[row.thumbnail_path] : undefined) ?? httpsImageUrl(row.thumbnail_url),
        postedAt: row.posted_at,
        metrics: { views, likes, comments, shares, saves, reposts, reach },
      });
    }
  }

  // Also include all active linked influencers from deals_thunder (e.g. Shortlisted / newly imported)
  // while never selecting internal agency payout, profit, or margin fields.
  const campaignIds = campaignRows.map((row) => row.id as string);
  if (campaignIds.length > 0) {
    try {
      const dealsQuery = db
        .from("deals_thunder")
        .select(
          "id, campaign_id, influencer_id, client_price, deliverables, influencer:influencers_thunder(id, name, handle, followers, city), stage:pipeline_stages_thunder(name, kind)",
        )
        .eq("workspace_id", workspaceId)
        .in("campaign_id", campaignIds)
        .is("deleted_at", null)
        .order("created_at");
      const { data: dealRows } = await dealsQuery;
      for (const d of dealRows ?? []) {
        const stageRaw = d.stage as unknown as { name?: string; kind?: string } | { name?: string; kind?: string }[] | null;
        const stageObj = Array.isArray(stageRaw) ? stageRaw[0] : stageRaw;
        if (stageObj?.kind === "dropped") continue;

        const infRaw = d.influencer as unknown as { id?: string; name?: string; handle?: string; followers?: number | null; city?: string | null } | { id?: string; name?: string; handle?: string; followers?: number | null; city?: string | null }[] | null;
        const inf = Array.isArray(infRaw) ? infRaw[0] : infRaw;
        if (!inf?.id) continue;

        const campId = d.campaign_id as string;
        const influencers = influencersByCampaign.get(campId) ?? new Map<string, BrandReportInfluencer>();
        const existing = influencers.get(inf.id);
        const deliverables = Array.isArray(d.deliverables) ? (d.deliverables as { format: string; count: number }[]) : [];
        const statusName = stageObj?.name ?? "Shortlisted";

        if (existing) {
          existing.followers = inf.followers ?? existing.followers ?? null;
          existing.city = inf.city ?? existing.city ?? null;
          existing.deliverables = deliverables.length > 0 ? deliverables : existing.deliverables;
          existing.status = statusName;
          if (!seenDeals.has(d.id as string) && d.client_price !== null) {
            existing.costToClient = (existing.costToClient ?? 0) + Number(d.client_price);
          }
        } else {
          influencers.set(inf.id, {
            campaignId: campId,
            creatorId: inf.id,
            creatorName: inf.name ?? "",
            handle: inf.handle ?? "",
            costToClient: d.client_price !== null ? Number(d.client_price) : null,
            followers: inf.followers ?? null,
            city: inf.city ?? null,
            deliverables,
            status: statusName,
          });
        }
        seenDeals.add(d.id as string);
        influencersByCampaign.set(campId, influencers);
      }
    } catch {
      // Optional enrichment fallback when using minimal query mocks
    }
  }

  const missingThumbnails = await resolveMissingReelThumbnails(reels).catch(() => new Map<string, string>());
  if (missingThumbnails.size > 0) {
    for (const reel of reels) {
      if (!reel.thumbnailUrl) {
        const found = missingThumbnails.get(reel.id);
        if (found) reel.thumbnailUrl = found;
      }
    }
  }

  const campaigns: BrandReportCampaign[] = campaignRows.map((row) => {
    const influencers = influencersByCampaign.get(row.id);
    let costToClient: number | null = null;
    for (const influencer of influencers?.values() ?? []) {
      if (influencer.costToClient !== null) costToClient = (costToClient ?? 0) + influencer.costToClient;
    }
    const relation = row.poc as unknown as Member | Member[] | null;
    return {
      id: row.id, name: row.name, status: row.status,
      poc: memberName(Array.isArray(relation) ? relation[0] : relation),
      startDate: row.start_date, endDate: row.end_date,
      influencers: influencers?.size ?? 0, costToClient,
    };
  });
  const influencers = [...influencersByCampaign.values()].flatMap((byId) => [...byId.values()]);
  return { campaigns, reels, influencers, logoUrl: logoPath ? urls[logoPath] : undefined };
}
