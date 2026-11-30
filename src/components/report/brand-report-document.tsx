import type { ReactNode } from "react";
import type { BrandReportLayout, CampaignReportContent } from "@/lib/services/brand-report-config";
import type { BrandReportCampaign, BrandReportReel } from "@/lib/services/brand-reports";
import { METRIC_LABELS, sumMetrics } from "@/lib/services/metrics";
import { BrandReportCover } from "./brand-report-cover";
import { ReelThumbnail } from "./reel-thumbnail";
import { ReportCreatorScorecards } from "./report-creator-scorecards";
import { BRAND_REPORT_SECTIONS, REPORT_ENGAGEMENT_METRICS as METRICS, formatReportNumber as number, getReelPerformance, type BrandReportData } from "./report-presentation";
import { PerformanceDeckDocument } from "./performance-deck-document";
import { ReportSheets } from "./report-sheets";

export { reportTitle, type BrandReportData } from "./report-presentation";

const panel = "rounded-lg border border-amber-100 bg-[#fffaf1]";

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section data-report-section={id} className="space-y-3">
      <h2 className="text-lg font-bold tracking-tight print:break-after-avoid">{title}</h2>
      {children}
    </section>
  );
}

function Cover({ reel, width }: { reel: BrandReportReel; width: string }) {
  return <ReelThumbnail src={reel.thumbnailUrl} reelUrl={reel.reelUrl} creator={reel.creatorName}
    handle={reel.handle} className={width} />;
}

function ReelResults({ reels, totals, showViews }: {
  reels: BrandReportReel[]; totals: ReturnType<typeof sumMetrics>; showViews: boolean;
}) {
  const maxViews = reels[0]?.metrics.views ?? 0;
  return (
    <Section id="reel-results" title="Reel-by-reel results">
      {!reels.length ? (
        <p className={`${panel} p-3 text-sm text-slate-600`}>No reportable reels for this campaign.</p>
      ) : (
        <table className="w-full table-fixed border-collapse text-left text-xs [&_td]:px-1.5 [&_td]:py-1 [&_th]:px-1.5 [&_th]:py-1">
          <caption className="sr-only">Instagram Reel metrics ranked by views</caption>
          <colgroup>
            <col className="w-[5%]" /><col className="w-[12%]" /><col className="w-[19%]" /><col className="w-[14%]" />
            {METRICS.map((key) => <col key={key} className="w-[10%]" />)}
          </colgroup>
          <thead style={{ backgroundColor: "#fee5c0" }} className="font-semibold text-[#713414]">
            <tr>
              {["#", "Reel", "Influencer", "Views", ...METRICS.map((key) => METRIC_LABELS[key])].map((label, index) => (
                <th scope="col" key={label} className={index >= 3 ? "text-right" : undefined}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody data-report-flow className="divide-y divide-amber-100 tabular-nums [&_tr]:break-inside-avoid">
            {reels.map((reel, index) => (
              <tr key={reel.id} className="odd:bg-[#fffaf1]">
                <td className="font-semibold text-[#8a3a13]">{index + 1}</td>
                <td><Cover reel={reel} width="w-full max-w-9" /></td>
                <th scope="row" className="font-semibold">
                  {reel.creatorName || reel.handle}
                  {reel.handle && <div className="font-normal text-slate-600">@{reel.handle}</div>}
                </th>
                <td className="text-right font-semibold">
                  {number(reel.metrics.views)}
                  {showViews && reel.metrics.views != null && (
                    <div data-view-progress aria-hidden="true" className="mt-1 h-1.5 overflow-hidden rounded-full bg-amber-100">
                      <div className="h-full rounded-full bg-[#c05621]"
                        style={{ width: `${maxViews > 0 ? (100 * reel.metrics.views) / maxViews : 0}%` }} />
                    </div>
                  )}
                </td>
                {METRICS.map((key) => <td key={key} className="text-right">{number(reel.metrics[key])}</td>)}
              </tr>
            ))}
          </tbody>
          <tfoot data-report-final className="bg-[#fee5c0] font-bold tabular-nums text-[#713414]">
            <tr className="break-inside-avoid">
              <th scope="row" colSpan={3}>Total</th>
              <td className="text-right">{number(totals.views)}</td>
              {METRICS.map((key) => <td key={key} className="text-right">{number(totals[key])}</td>)}
            </tr>
          </tfoot>
        </table>
      )}
    </Section>
  );
}

export function BrandReportDocument({ data, campaign, content, layout = "performance_deck" }: {
  data: BrandReportData; campaign: BrandReportCampaign; content: CampaignReportContent; layout?: BrandReportLayout;
}) {
  if (layout === "performance_deck") return <PerformanceDeckDocument data={data} campaign={campaign} content={content} />;
  const { sections } = content;
  const performance = getReelPerformance(data, campaign.id);
  const { reels, creators, totals } = performance;
  const scorecards = [...creators.values()].map((entries) => ({
    reel: entries[0], metrics: sumMetrics(entries.map((entry) => entry.metrics)),
  })).sort((a, b) => (b.metrics.views ?? -1) - (a.metrics.views ?? -1));
  const highlights = content.highlights.filter((item) => item.trim());
  const nextSteps = content.nextSteps.filter((item) => item.trim());
  const top = reels[0];
  const fallbackHighlight = top?.metrics.views != null
    ? `${top.handle ? `@${top.handle}` : top.creatorName} posted the highest-viewed reel in the report, with ${number(top.metrics.views)} recorded views.`
    : "Reel view counts are unavailable for comparison.";

  return (
    <div className="brand-campaign-document report-doc text-slate-900">
      <ReportSheets groups={BRAND_REPORT_SECTIONS} cover>
        <BrandReportCover data={data} campaign={campaign} content={content} performance={performance} />
        {sections.reelTable && <ReelResults reels={reels} totals={totals} showViews={sections.viewBars} />}
        {sections.creatorScorecards && <ReportCreatorScorecards campaign={campaign.name} cards={scorecards}
          notes={content.creatorNotes} groupedByCreator={scorecards.length < reels.length} />}
        {sections.highlightsAndNextSteps && <Section id="highlights" title="Campaign highlights">
          <h3 className="text-sm font-semibold text-[#8a3a13]">What worked best</h3>
          <ul data-report-flow className="list-disc space-y-2 pl-5 text-sm">
            {(highlights.length ? highlights : [fallbackHighlight]).map((item, index) => <li key={index} className="whitespace-pre-wrap">{item}</li>)}
          </ul>
        </Section>}
        {sections.highlightsAndNextSteps && <Section id="next-steps" title="Next steps">
          <ol data-report-flow className={`${panel} list-decimal space-y-2 py-3 pr-3 pl-8 text-sm marker:font-bold marker:text-[#8a3a13]`}>
            {(nextSteps.length ? nextSteps : [top?.metrics.views != null
              ? "Review the highest-viewed reels when planning the next campaign."
              : "Collect Instagram Insights for the published reels."]).map((item, index) => (
              <li key={index} className="whitespace-pre-wrap">{item}</li>
            ))}
          </ol>
        </Section>}
      </ReportSheets>
    </div>
  );
}
