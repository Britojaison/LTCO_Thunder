import type { BrandReportCampaign, BrandReportReel } from "@/lib/services/brand-reports";
import type { CampaignReportContent } from "@/lib/services/brand-report-config";
import { sumMetrics } from "@/lib/services/metrics";

export type BrandReportData = {
  brandName: string; logoUrl?: string; campaigns: BrandReportCampaign[]; reels: BrandReportReel[];
};

export const REPORT_ENGAGEMENT_METRICS = ["likes", "comments", "reposts", "shares", "saves"] as const;

export const BRAND_REPORT_SECTIONS = [
  ["header", "kpis", "summary", "source"],
  ["reel-results"],
  ["creators"],
  ["highlights", "next-steps"],
] as const;

export function reportTitle(campaign: BrandReportCampaign, content: CampaignReportContent) {
  return content.reportTitle.trim() || campaign.name;
}

const numbers = new Intl.NumberFormat("en-IN");
export const formatReportNumber = (value: number | null | undefined) => value == null ? "—" : numbers.format(value);

export function getReelPerformance(data: BrandReportData, campaignId: string) {
  const reels = data.reels.filter((reel) => reel.campaignId === campaignId).sort((a, b) =>
    (b.metrics.views ?? -1) - (a.metrics.views ?? -1) || (b.postedAt ?? "").localeCompare(a.postedAt ?? ""));
  const creators = new Map<string, BrandReportReel[]>();
  for (const reel of reels) {
    const entries = creators.get(reel.creatorId);
    if (entries) entries.push(reel);
    else creators.set(reel.creatorId, [reel]);
  }
  return { reels, creators, totals: sumMetrics(reels.map((reel) => reel.metrics)) };
}
