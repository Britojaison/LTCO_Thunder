import type { CSSProperties } from "react";
import { uniqueImages } from "@/lib/reel-links";
import {
  DEFAULT_FONT_COLOR, DEFAULT_PRIMARY_COLOR, DEFAULT_SECONDARY_COLOR,
  type CampaignReportContent,
} from "@/lib/services/brand-report-config";
import type { BrandReportCampaign, BrandReportReel } from "@/lib/services/brand-reports";
import { METRIC_LABELS, type Metrics } from "@/lib/services/metrics";
import { BrandReportCover } from "./brand-report-cover";
import { ReelThumbnail } from "./reel-thumbnail";
import { ReportCreatorScorecards } from "./report-creator-scorecards";
import { BRAND_OVERALL_ID, BRAND_REPORT_SECTIONS, REPORT_ENGAGEMENT_METRICS as METRICS, formatReportNumber as number, getReelPerformance, type BrandReportData } from "./report-presentation";
import { ReportSheets } from "./report-sheets";

export type ReportThemeColors = {
  primaryColor: string;
  secondaryColor: string;
  fontColor: string;
};

function PageHeading({ title, subtitle, kicker, campaign }: { title: string; subtitle?: string; kicker?: string; campaign: string }) {
  return (
    <header style={{ borderColor: "color-mix(in srgb, var(--report-font) 16%, transparent)" }} className="flex items-start justify-between gap-4 border-b pb-3">
      <div className="min-w-0">
        {kicker && <p style={{ color: "var(--report-secondary)" }} className="mb-1 text-xs font-semibold tracking-wider uppercase">{kicker}</p>}
        <h2 style={{ color: "var(--report-secondary)" }} className="text-2xl font-bold leading-tight tracking-tight">{title}</h2>
        {subtitle && <p style={{ color: "var(--report-font)", opacity: 0.78 }} className="mt-1 text-sm">{subtitle}</p>}
      </div>
      <span
        style={{
          backgroundColor: "color-mix(in srgb, var(--report-secondary) 12%, transparent)",
          color: "var(--report-secondary)",
        }}
        className="max-w-[36%] rounded-full px-3 py-1 text-right text-[11px] font-semibold"
      >
        {campaign}
      </span>
    </header>
  );
}

function ReelResults({ brand, campaign, reels, totals, showBars, secondaryColor, primaryColor }: {
  brand: string; campaign: string; reels: BrandReportReel[]; totals: Metrics; showBars: boolean; secondaryColor: string; primaryColor: string;
}) {
  const maxViews = reels[0]?.metrics.views ?? 0;
  const covers = uniqueImages(reels, (reel) => reel.thumbnailUrl);
  return (
    <section data-report-section="reel-results" className="space-y-3">
      <PageHeading title="Reel-by-reel results" kicker={`${brand} Influencer performance`} campaign={campaign} />
      {reels.length ? (
        <>
          <table style={{ color: "var(--report-font)" }} className="w-full table-fixed border-collapse text-left text-[11px] tabular-nums [&_td]:px-1.5 [&_td]:py-1.5 [&_th]:px-1.5 [&_th]:py-1.5">
            <caption className="sr-only">Instagram reel metrics ranked by views</caption>
            <colgroup>
              <col className="w-[9%]" /><col className="w-[5%]" /><col className="w-[22%]" /><col className="w-[14%]" />
              {METRICS.map((key) => <col key={key} className="w-[10%]" />)}
            </colgroup>
            <thead style={{ backgroundColor: secondaryColor, color: primaryColor }} className="font-semibold text-[10px] tracking-wide uppercase">
              <tr>
                {["Reel", "#", "Influencer", "Views", ...METRICS.map((key) => METRIC_LABELS[key])].map((label, index) => (
                  <th scope="col" key={label} className={`whitespace-nowrap ${index === 3 ? "text-center" : index > 3 ? "text-right" : ""}`}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody data-report-flow className="divide-y divide-stone-200/60 [&_tr]:break-inside-avoid">
              {reels.map((reel, index) => (
                <tr key={reel.id}>
                  <td>
                    <ReelThumbnail src={covers.get(reel)} reelUrl={reel.reelUrl} creator={reel.creatorName}
                      handle={reel.handle} variant="table" className="w-[44px]" />
                  </td>
                  <td style={{ color: "var(--report-secondary)" }} className="font-semibold">{index + 1}</td>
                  <th scope="row" className="font-semibold">
                    {reel.creatorName || reel.handle}
                    {reel.handle && <div className="text-[10px] font-normal opacity-75">@{reel.handle}</div>}
                  </th>
                  <td className="text-center font-semibold">
                    {number(reel.metrics.views)}
                    {showBars && reel.metrics.views != null && (
                      <div data-view-progress aria-hidden="true" className="mx-auto mt-1 h-1.5 w-full max-w-16 overflow-hidden rounded-full bg-[#f8ebd6]">
                        <div className="h-full rounded-full bg-[#db8b29]"
                          style={{ width: `${maxViews > 0 ? (100 * reel.metrics.views) / maxViews : 0}%` }} />
                      </div>
                    )}
                  </td>
                  {METRICS.map((key) => <td key={key} className="text-right">{number(reel.metrics[key])}</td>)}
                </tr>
              ))}
            </tbody>
            <tfoot
              data-report-final
              style={{
                backgroundColor: "color-mix(in srgb, var(--report-secondary) 14%, var(--report-primary))",
                color: "var(--report-font)",
              }}
              className="font-bold break-inside-avoid"
            >
              <tr>
                <th scope="row" colSpan={3}>Total</th>
                <td className="text-center">{number(totals.views)}</td>
                {METRICS.map((key) => <td key={key} className="text-right">{number(totals[key])}</td>)}
              </tr>
            </tfoot>
          </table>
          {showBars && <p data-report-final style={{ color: "var(--report-font)", opacity: 0.75 }} className="text-[11px]">Bars under views show each reel relative to the top reel.</p>}
        </>
      ) : <p style={{ color: "var(--report-font)", opacity: 0.75 }} className="text-sm">No reportable reels for this campaign.</p>}
    </section>
  );
}

function Highlights({ campaign, reels, items }: { campaign: string; reels: BrandReportReel[]; items: string[] }) {
  const standouts = reels.filter((reel) => reel.metrics.views != null).slice(0, 3);
  const notes = items.filter((item) => item.trim());
  return (
    <section data-report-section="highlights" className="space-y-4">
      <PageHeading title="Campaign highlights" subtitle="What worked best" campaign={campaign} />
      <div data-report-flow className="divide-y divide-stone-200/70">
        {standouts.map((reel) => {
          const metrics = METRICS.flatMap((key) => reel.metrics[key] == null ? [] : [`${number(reel.metrics[key])} ${METRIC_LABELS[key].toLowerCase()}`]);
          return (
            <article key={reel.id} className="print-keep-together py-3">
              <p style={{ color: "var(--report-secondary)" }} className="flex flex-wrap items-baseline justify-between gap-x-3 font-bold">
                <span>{reel.creatorName || reel.handle}</span>
                <span className="text-lg tabular-nums">{number(reel.metrics.views)} views</span>
              </p>
              {metrics.length > 0 && <p style={{ color: "var(--report-font)", opacity: 0.85 }} className="mt-1 text-xs">{metrics.join(" · ")}</p>}
            </article>
          );
        })}
        {notes.map((item, index) => <p key={index} style={{ color: "var(--report-font)" }} className="print-keep-together py-3 text-sm leading-relaxed whitespace-pre-wrap">{item}</p>)}
        {!standouts.length && !notes.length && <p style={{ color: "var(--report-font)", opacity: 0.75 }} className="py-3 text-sm">Reel view counts are unavailable for comparison.</p>}
      </div>
    </section>
  );
}

function NextSteps({ items }: { items: string[] }) {
  return (
    <section data-report-section="next-steps" style={{ borderColor: "color-mix(in srgb, var(--report-font) 16%, transparent)" }} className="space-y-3 border-t pt-4">
      <h2 style={{ color: "var(--report-secondary)" }} className="text-lg font-bold">Next steps</h2>
      <ol data-report-flow style={{ color: "var(--report-font)" }} className="list-decimal space-y-3 pl-6 text-sm leading-relaxed whitespace-pre-wrap marker:font-bold">
        {items.map((item, index) => {
          const value = item.trim().replace(/^\d+[.)]\s+/, "");
          const punctuation = /[.!?](?=\s|$)/.exec(value);
          const end = punctuation ? punctuation.index + 1 : value.length;
          return <li key={index} className="print-keep-together pl-1"><strong>{value.slice(0, end)}</strong>{value.slice(end)}</li>;
        })}
      </ol>
    </section>
  );
}

export function PerformanceDeckDocument({ data, campaign, content, colors }: {
  data: BrandReportData;
  campaign: BrandReportCampaign;
  content: CampaignReportContent;
  colors?: ReportThemeColors;
}) {
  const performance = getReelPerformance(data, campaign.id);
  const { reels, totals } = performance;
  const { sections } = content;
  const steps = content.nextSteps.filter((item) => item.trim());
  const defaultStep = reels[0]?.metrics.views != null
    ? "Review the top-performing reels. Use their results when planning the next campaign."
    : "Collect Instagram Insights. Record the missing metrics for the published reels.";

  const primaryColor = colors?.primaryColor ?? DEFAULT_PRIMARY_COLOR;
  const secondaryColor = colors?.secondaryColor ?? DEFAULT_SECONDARY_COLOR;
  const fontColor = colors?.fontColor ?? DEFAULT_FONT_COLOR;
  const themeStyle = {
    "--report-primary": primaryColor,
    "--report-secondary": secondaryColor,
    "--report-font": fontColor,
    color: fontColor,
  } as CSSProperties;

  const isOverall = campaign.id === BRAND_OVERALL_ID;
  const badgeLabel = isOverall
    ? `${data.campaigns.length} ${data.campaigns.length === 1 ? "Campaign" : "Campaigns"}`
    : campaign.name;
  const footerLabel = isOverall ? `${data.brandName} · Overall Brand Report` : `${data.brandName} · ${campaign.name}`;

  return (
    <div style={themeStyle} className="brand-performance-deck report-doc">
      <ReportSheets groups={BRAND_REPORT_SECTIONS} cover fitToSheet={false} footer={footerLabel}>
        <BrandReportCover data={data} campaign={campaign} content={content} performance={performance} />
        {sections.reelTable && <ReelResults brand={data.brandName} campaign={badgeLabel} reels={reels} totals={totals} showBars={sections.viewBars} secondaryColor={secondaryColor} primaryColor={primaryColor} />}
        {sections.creatorScorecards && <ReportCreatorScorecards campaign={badgeLabel}
          cards={reels.map((reel) => ({ reel, metrics: reel.metrics }))} notes={content.creatorNotesById} />}
        {sections.highlightsAndNextSteps && <Highlights campaign={badgeLabel} reels={reels} items={content.highlights} />}
        {sections.highlightsAndNextSteps && <NextSteps items={steps.length ? steps : [defaultStep]} />}
      </ReportSheets>
    </div>
  );
}
