import type { CampaignReportContent } from "@/lib/services/brand-report-config";
import type { BrandReportCampaign, BrandReportReel } from "@/lib/services/brand-reports";
import { METRIC_LABELS, type Metrics } from "@/lib/services/metrics";
import { BrandReportCover } from "./brand-report-cover";
import { ReelThumbnail } from "./reel-thumbnail";
import { ReportCreatorScorecards } from "./report-creator-scorecards";
import { BRAND_REPORT_SECTIONS, REPORT_ENGAGEMENT_METRICS as METRICS, formatReportNumber as number, getReelPerformance, type BrandReportData } from "./report-presentation";
import { ReportSheets } from "./report-sheets";

const crimson = "text-[#8f1d2c]";
const band = "bg-[#8f1d2c] font-semibold text-white";

function PageHeading({ title, subtitle, kicker, campaign }: { title: string; subtitle?: string; kicker?: string; campaign: string }) {
  return (
    <header className="flex items-start justify-between gap-4 border-b border-stone-200 pb-3">
      <div className="min-w-0">
        {kicker && <p className={`mb-1 text-xs font-semibold tracking-wider uppercase ${crimson}`}>{kicker}</p>}
        <h2 className="text-2xl font-bold leading-tight tracking-tight text-zinc-900">{title}</h2>
        {subtitle && <p className="mt-1 text-sm text-zinc-500">{subtitle}</p>}
      </div>
      <span className="max-w-[36%] rounded-full bg-[#fce9eb] px-3 py-1 text-right text-[11px] font-semibold text-[#8f1d2c]">
        {campaign}
      </span>
    </header>
  );
}

function ReelResults({ brand, campaign, reels, totals, showBars }: {
  brand: string; campaign: string; reels: BrandReportReel[]; totals: Metrics; showBars: boolean;
}) {
  const maxViews = reels[0]?.metrics.views ?? 0;
  return (
    <section data-report-section="reel-results" className="space-y-3">
      <PageHeading title="Reel-by-reel results" kicker={`${brand} Influencer performance`} campaign={campaign} />
      {reels.length ? (
        <>
          <table className="w-full table-fixed border-collapse bg-white text-left text-[11px] tabular-nums [&_td]:px-1.5 [&_td]:py-1.5 [&_th]:px-1.5 [&_th]:py-1.5">
            <caption className="sr-only">Instagram reel metrics ranked by views</caption>
            <colgroup>
              <col className="w-[9%]" /><col className="w-[5%]" /><col className="w-[22%]" /><col className="w-[14%]" />
              {METRICS.map((key) => <col key={key} className="w-[10%]" />)}
            </colgroup>
            <thead style={{ backgroundColor: "#8f1d2c" }} className={`${band} text-[10px] tracking-wide uppercase`}>
              <tr>
                {["Reel", "#", "Influencer", "Views", ...METRICS.map((key) => METRIC_LABELS[key])].map((label, index) => (
                  <th scope="col" key={label} className={`whitespace-nowrap ${index === 3 ? "text-center" : index > 3 ? "text-right" : ""}`}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody data-report-flow className="divide-y divide-[#f0e7dc] [&_tr]:break-inside-avoid">
              {reels.map((reel, index) => (
                <tr key={reel.id}>
                  <td>
                    <ReelThumbnail src={reel.thumbnailUrl} reelUrl={reel.reelUrl} creator={reel.creatorName}
                      handle={reel.handle} variant="table" className="w-[44px]" />
                  </td>
                  <td className={`font-semibold ${crimson}`}>{index + 1}</td>
                  <th scope="row" className="font-semibold">
                    {reel.creatorName || reel.handle}
                    {reel.handle && <div className="text-[10px] font-normal text-zinc-500">@{reel.handle}</div>}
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
            <tfoot data-report-final className={`${band} break-inside-avoid`}>
              <tr>
                <th scope="row" colSpan={3}>Total</th>
                <td className="text-center">{number(totals.views)}</td>
                {METRICS.map((key) => <td key={key} className="text-right">{number(totals[key])}</td>)}
              </tr>
            </tfoot>
          </table>
          {showBars && <p data-report-final className="text-[11px] text-zinc-500">Bars under views show each reel relative to the top reel.</p>}
        </>
      ) : <p className="text-sm text-zinc-500">No reportable reels for this campaign.</p>}
    </section>
  );
}

function Highlights({ campaign, reels, items }: { campaign: string; reels: BrandReportReel[]; items: string[] }) {
  const standouts = reels.filter((reel) => reel.metrics.views != null).slice(0, 3);
  const notes = items.filter((item) => item.trim());
  return (
    <section data-report-section="highlights" className="space-y-4">
      <PageHeading title="Campaign highlights" subtitle="What worked best" campaign={campaign} />
      <div data-report-flow className="divide-y divide-stone-200">
        {standouts.map((reel) => {
          const metrics = METRICS.flatMap((key) => reel.metrics[key] == null ? [] : [`${number(reel.metrics[key])} ${METRIC_LABELS[key].toLowerCase()}`]);
          return (
            <article key={reel.id} className="print-keep-together py-3">
              <p className={`flex flex-wrap items-baseline justify-between gap-x-3 font-bold ${crimson}`}>
                <span>{reel.creatorName || reel.handle}</span>
                <span className="text-lg tabular-nums">{number(reel.metrics.views)} views</span>
              </p>
              {metrics.length > 0 && <p className="mt-1 text-xs text-zinc-600">{metrics.join(" · ")}</p>}
            </article>
          );
        })}
        {notes.map((item, index) => <p key={index} className="print-keep-together py-3 text-sm leading-relaxed whitespace-pre-wrap text-zinc-700">{item}</p>)}
        {!standouts.length && !notes.length && <p className="py-3 text-sm text-zinc-500">Reel view counts are unavailable for comparison.</p>}
      </div>
    </section>
  );
}

function NextSteps({ items }: { items: string[] }) {
  return (
    <section data-report-section="next-steps" className="space-y-3 border-t border-stone-200 pt-4">
      <h2 className="text-lg font-bold text-zinc-900">Next steps</h2>
      <ol data-report-flow className="list-decimal space-y-3 pl-6 text-sm leading-relaxed whitespace-pre-wrap text-zinc-700 marker:font-bold marker:text-[#8f1d2c]">
        {items.map((item, index) => {
          const value = item.trim().replace(/^\d+[.)]\s+/, "");
          const punctuation = /[.!?](?=\s|$)/.exec(value);
          const end = punctuation ? punctuation.index + 1 : value.length;
          return <li key={index} className="print-keep-together pl-1"><strong className="text-zinc-900">{value.slice(0, end)}</strong>{value.slice(end)}</li>;
        })}
      </ol>
    </section>
  );
}

export function PerformanceDeckDocument({ data, campaign, content }: {
  data: BrandReportData; campaign: BrandReportCampaign; content: CampaignReportContent;
}) {
  const performance = getReelPerformance(data, campaign.id);
  const { reels, totals } = performance;
  const { sections } = content;
  const steps = content.nextSteps.filter((item) => item.trim());
  const defaultStep = reels[0]?.metrics.views != null
    ? "Review the top-performing reels. Use their results when planning the next campaign."
    : "Collect Instagram Insights. Record the missing metrics for the published reels.";

  return (
    <div className="brand-performance-deck report-doc text-zinc-900">
      <ReportSheets groups={BRAND_REPORT_SECTIONS} cover fitToSheet={false} footer={`${data.brandName} · ${campaign.name}`}>
        <BrandReportCover data={data} campaign={campaign} content={content} performance={performance} />
        {sections.reelTable && <ReelResults brand={data.brandName} campaign={campaign.name} reels={reels} totals={totals} showBars={sections.viewBars} />}
        {sections.creatorScorecards && <ReportCreatorScorecards campaign={campaign.name}
          cards={reels.map((reel) => ({ reel, metrics: reel.metrics }))} notes={content.creatorNotes} />}
        {sections.highlightsAndNextSteps && <Highlights campaign={campaign.name} reels={reels} items={content.highlights} />}
        {sections.highlightsAndNextSteps && <NextSteps items={steps.length ? steps : [defaultStep]} />}
      </ReportSheets>
    </div>
  );
}
