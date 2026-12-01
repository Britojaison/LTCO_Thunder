import type { ReactNode } from "react";
import type { CampaignReportContent } from "@/lib/services/brand-report-config";
import type { BrandReportCampaign } from "@/lib/services/brand-reports";
import { engagements } from "@/lib/services/metrics";
import { BRAND_OVERALL_ID, formatReportNumber as number, type BrandReportData, type getReelPerformance } from "./report-presentation";

type Performance = ReturnType<typeof getReelPerformance>;

function summaryBullets({ reels, creators, totals }: Performance): ReactNode[] {
  if (!reels.length) return ["No reportable Instagram reels have been added for this campaign."];

  const totalEngagements = engagements(totals);
  const recordedTotals = [
    totals.views == null ? null : <strong key="views">{number(totals.views)} views</strong>,
    totalEngagements == null ? null : <strong key="engagements">{number(totalEngagements)} engagements</strong>,
  ].filter((metric) => metric !== null);
  const bullets: ReactNode[] = [
    <>{number(reels.length)} influencer {reels.length === 1 ? "reel" : "reels"} from {number(creators.size)} {creators.size === 1 ? "creator" : "creators"}
      {recordedTotals.length ? <> recorded {recordedTotals[0]}{recordedTotals[1] && <> and {recordedTotals[1]}</>}.</> : <> {reels.length === 1 ? "is" : "are"} included in this report.</>}</>,
  ];

  const leaders = [...creators.values()].map(([reel]) => reel).filter((reel) => reel.metrics.views != null).slice(0, 2);
  if (leaders.length) {
    bullets.push(<>{leaders.map((reel, index) => (
      <span key={reel.id}>{index > 0 && " and "}<strong>{reel.creatorName || reel.handle}</strong> recorded {number(reel.metrics.views)} views
        {reel.metrics.likes != null && <> and {number(reel.metrics.likes)} likes</>}</span>
    ))}.</>);
  }

  if (totals.shares != null || totals.saves != null) {
    bullets.push(<>Viewers {totals.shares != null && <>shared reels <strong>{number(totals.shares)} times</strong></>}
      {totals.shares != null && totals.saves != null && " and "}
      {totals.saves != null && <>saved them <strong>{number(totals.saves)} times</strong></>}.</>);
  }

  const lowestViews = reels.at(-1)?.metrics.views;
  if (reels.length > 1 && lowestViews != null) {
    bullets.push(<>Every reel recorded at least <strong>{number(lowestViews)} views</strong>.</>);
  }
  return bullets;
}

export function BrandReportCover({ data, campaign, content, performance }: {
  data: BrandReportData; campaign: BrandReportCampaign; content: CampaignReportContent; performance: Performance;
}) {
  const { reels, totals } = performance;
  const { sections } = content;
  const stats = [
    ["Total Views", number(totals.views)],
    ["Influencer Reels", number(reels.length)],
    ["Total Engagements", number(engagements(totals))],
    ["Likes", number(totals.likes)],
    ["Shares", number(totals.shares)],
    ["Saves", number(totals.saves)],
  ];
  const isOverall = campaign.id === BRAND_OVERALL_ID;
  const eventLabel = content.eventLabel.trim();
  const year = (campaign.startDate ?? campaign.endDate ?? reels.find((reel) => reel.postedAt)?.postedAt)?.slice(0, 4);
  const eventName = isOverall
    ? `${data.campaigns.length} ${data.campaigns.length === 1 ? "Campaign" : "Campaigns"}`
    : (campaign.name.replace(/\s+(?:influencer\s+)?campaign$/i, "") || campaign.name);
  const event = `${eventName}${year && !eventName.includes(year) ? ` ${year}` : ""}`;
  const kicker = eventLabel === "Instagram Reels" ? `${event} · ${eventLabel}` : eventLabel;
  const campaignTitle = content.reportTitle.trim() ||
    (isOverall
      ? "Overall Influencer Report"
      : (/\bcampaign\b/i.test(campaign.name) ? campaign.name : `${campaign.name} Influencer Campaign`));
  const customSummary = content.summaryText.trim().split(/\r?\n/).map((line) =>
    line.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, ""),
  ).filter(Boolean);
  const bullets = customSummary.length ? customSummary : summaryBullets(performance);

  return (
    <>
      <header data-report-section="header" className="print-keep-together">
        {kicker && (
          <p style={{ color: "var(--report-secondary)" }} className="mb-2 text-[10px] leading-4 font-semibold tracking-[.26em] uppercase">
            {kicker}
          </p>
        )}
        <h1 style={{ color: "var(--report-secondary)" }} className="text-[35px] leading-[1.06] font-bold tracking-tight">
          <span className="block">{data.brandName}</span>
          <span className="block">{campaignTitle}</span>
        </h1>
        <p style={{ color: "var(--report-font)", opacity: 0.85 }} className="mt-1.5 text-[13px] leading-5">
          {content.subtitle.trim() || "Campaign performance report"}
        </p>
      </header>
      {sections.kpiGrid && (
        <section data-report-section="kpis" aria-label="KPI summary" className="print-keep-together">
          <dl className="grid grid-cols-3 gap-2">
            {stats.map(([label, value]) => (
              <div
                key={label}
                style={{
                  borderColor: "color-mix(in srgb, var(--report-secondary) 35%, transparent)",
                  backgroundColor: "color-mix(in srgb, var(--report-font) 4%, transparent)",
                }}
                className="flex min-h-[69px] flex-col justify-center rounded-[10px] border px-3 py-2.5"
              >
                <dt style={{ color: "var(--report-font)", opacity: 0.8 }} className="order-2 text-[10px] leading-3 tracking-[.07em] uppercase">{label}</dt>
                <dd style={{ color: "var(--report-font)" }} className="text-[28px] leading-[1.04] font-bold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {sections.campaignSummary && (
        <section
          data-report-section="summary"
          style={{
            backgroundColor: "color-mix(in srgb, var(--report-font) 4%, var(--report-primary))",
            border: "1px solid color-mix(in srgb, var(--report-font) 14%, transparent)",
            color: "var(--report-font)",
          }}
          className="min-h-[144px] rounded-xl p-3.5"
        >
          <h2 style={{ color: "var(--report-secondary)" }} className="mb-1 text-[14px] leading-5 font-bold">Campaign summary</h2>
          <ul data-report-flow className="list-disc space-y-1 pl-4 text-[11.5px] leading-[1.4]">
            {bullets.map((bullet, index) => <li key={index}>{bullet}</li>)}
          </ul>
        </section>
      )}
      <p data-report-section="source" style={{ color: "var(--report-font)", opacity: 0.8 }} className="text-[10px] leading-[1.25]">
        Source: Latest recorded Instagram metrics and creator Insights. Engagements = likes + comments + reposts + shares + saves. A dash indicates unavailable data.
      </p>
    </>
  );
}
