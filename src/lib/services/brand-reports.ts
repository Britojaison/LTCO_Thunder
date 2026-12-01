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
  const campaignTotals = new Map<string, { creators: Set<string>; price: number | null }>();
  const seenDeals = new Set<string>();
  const reels: BrandReportReel[] = [];

  for (const row of content) {
    if (!seenDeals.has(row.deal_id)) {
      seenDeals.add(row.deal_id);
      const totals = campaignTotals.get(row.campaign_id) ?? { creators: new Set<string>(), price: null };
      totals.creators.add(row.influencer_id);
      if (row.client_price !== null) totals.price = (totals.price ?? 0) + Number(row.client_price);
      campaignTotals.set(row.campaign_id, totals);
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
    const totals = campaignTotals.get(row.id);
    const relation = row.poc as unknown as Member | Member[] | null;
    return {
      id: row.id, name: row.name, status: row.status,
      poc: memberName(Array.isArray(relation) ? relation[0] : relation),
      startDate: row.start_date, endDate: row.end_date,
      influencers: totals?.creators.size ?? 0, costToClient: totals?.price ?? null,
    };
  });
  return { campaigns, reels, logoUrl: logoPath ? urls[logoPath] : undefined };
}
