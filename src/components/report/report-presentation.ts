import type { BrandReportCampaign, BrandReportInfluencer, BrandReportReel } from "@/lib/services/brand-reports";
import type { CampaignReportContent } from "@/lib/services/brand-report-config";
import { sumMetrics } from "@/lib/services/metrics";
import { uniqueMedia } from "@/lib/reel-links";

export type BrandReportData = {
  brandName: string; logoUrl?: string; campaigns: BrandReportCampaign[]; reels: BrandReportReel[];
  influencers: BrandReportInfluencer[];
};

export function scopeBrandReport(
  data: BrandReportData, selectedCampaignIds?: readonly string[], excludedInfluencerIds?: readonly string[],
) {
  const campaignSelection = selectedCampaignIds === undefined ? undefined : new Set(selectedCampaignIds);
  const campaigns = data.campaigns.filter(({ id }) => !campaignSelection || campaignSelection.has(id));
  const campaignIds = new Set(campaigns.map(({ id }) => id));
  const excluded = new Set(excludedInfluencerIds);
  const availableInfluencers = new Map<string, BrandReportInfluencer>();
  const includedByCampaign = new Map<string, BrandReportInfluencer[]>();
  const influencerIds = new Set<string>();

  for (const influencer of data.influencers) {
    if (!campaignIds.has(influencer.campaignId)) continue;
    availableInfluencers.set(influencer.creatorId, influencer);
    if (excluded.has(influencer.creatorId)) continue;
    influencerIds.add(influencer.creatorId);
    const entries = includedByCampaign.get(influencer.campaignId) ?? [];
    entries.push(influencer);
    includedByCampaign.set(influencer.campaignId, entries);
  }

  const reportData: BrandReportData = {
    ...data,
    campaigns: campaigns.map((campaign) => {
      const entries = includedByCampaign.get(campaign.id) ?? [];
      const costToClient = entries.reduce<number | null>(
        (sum, entry) => entry.costToClient === null ? sum : (sum ?? 0) + entry.costToClient, null,
      );
      return { ...campaign, influencers: entries.length, costToClient };
    }),
    influencers: [...includedByCampaign.values()].flat(),
    reels: data.reels.filter((reel) => campaignIds.has(reel.campaignId) && influencerIds.has(reel.creatorId)),
  };
  return { reportData, campaignIds, influencerIds, availableInfluencers: [...availableInfluencers.values()] };
}

export const REPORT_ENGAGEMENT_METRICS = ["likes", "comments", "reposts", "shares", "saves"] as const;

export const BRAND_REPORT_SECTIONS = [
  ["header", "kpis", "summary", "source"],
  ["reel-results"],
  ["creators"],
  ["highlights", "next-steps"],
] as const;

export const BRAND_OVERALL_ID = "__brand_all__";

export function buildOverallBrandCampaign(data: BrandReportData): BrandReportCampaign {
  const starts = data.campaigns.map((c) => c.startDate).filter((d): d is string => Boolean(d)).sort();
  const ends = data.campaigns.map((c) => c.endDate).filter((d): d is string => Boolean(d)).sort();
  const totalCost = data.campaigns.reduce<number | null>(
    (sum, c) => (c.costToClient === null ? sum : (sum ?? 0) + c.costToClient),
    null,
  );
  return {
    id: BRAND_OVERALL_ID,
    name: data.brandName,
    status: "live",
    poc: null,
    startDate: starts[0] ?? null,
    endDate: ends.at(-1) ?? null,
    influencers: data.campaigns.reduce((sum, c) => sum + c.influencers, 0),
    costToClient: totalCost,
  };
}

export function reportTitle(campaign: BrandReportCampaign, content: CampaignReportContent) {
  if (content.reportTitle.trim()) return content.reportTitle.trim();
  return campaign.id === BRAND_OVERALL_ID ? `${campaign.name} Overall Report` : campaign.name;
}

const numbers = new Intl.NumberFormat("en-IN");
export const formatReportNumber = (value: number | null | undefined) => value == null ? "—" : numbers.format(value);

export function getReelPerformance(data: BrandReportData, campaignId?: string) {
  const includeAll = !campaignId || campaignId === BRAND_OVERALL_ID;
  const ranked = data.reels
    .filter((reel) => includeAll || reel.campaignId === campaignId)
    .sort((a, b) =>
      (b.metrics.views ?? -1) - (a.metrics.views ?? -1) || (b.postedAt ?? "").localeCompare(a.postedAt ?? ""));
  const reels = uniqueMedia(ranked, (reel) => reel.reelUrl, (reel) => reel.id);
  const creators = new Map<string, BrandReportReel[]>();
  for (const reel of reels) {
    const entries = creators.get(reel.creatorId);
    if (entries) entries.push(reel);
    else creators.set(reel.creatorId, [reel]);
  }
  return { reels, creators, totals: sumMetrics(reels.map((reel) => reel.metrics)) };
}
