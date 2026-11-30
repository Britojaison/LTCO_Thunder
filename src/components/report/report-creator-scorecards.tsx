import type { CampaignReportContent } from "@/lib/services/brand-report-config";
import type { BrandReportReel } from "@/lib/services/brand-reports";
import { METRIC_LABELS, type Metrics } from "@/lib/services/metrics";
import { ReelThumbnail } from "./reel-thumbnail";
import { formatReportNumber as number, REPORT_ENGAGEMENT_METRICS } from "./report-presentation";

type Scorecard = {
  reel: BrandReportReel;
  metrics: Metrics;
};

function metricTakeaway(metrics: Metrics) {
  const supporting = (["saves", "shares", "likes", "comments", "reposts"] as const)
    .filter((key) => metrics[key] != null)
    .slice(0, 2)
    .map((key) => `${number(metrics[key])} ${METRIC_LABELS[key].toLowerCase()}`);
  const facts = metrics.views == null ? supporting : [`${number(metrics.views)} views`, ...supporting];
  return facts.length ? `${facts.join(" · ")}.` : "";
}

export function ReportCreatorScorecards({ campaign, cards, notes, groupedByCreator = false }: {
  campaign: string;
  cards: Scorecard[];
  notes: CampaignReportContent["creatorNotes"];
  groupedByCreator?: boolean;
}) {
  const badge = /\bcampaign\b/i.test(campaign) ? campaign : `${campaign} Campaign`;
  return (
    <section data-report-section="creators" className="brand-creator-scorecards space-y-2.5 pt-2">
      <header className="flex items-end justify-between gap-3 border-b-[3px] border-[#efb341] pb-1">
        <div className="min-w-0">
          <h2 className="text-[21px] leading-tight font-bold tracking-tight text-[#801428]">Creator scorecards</h2>
          <p className="text-xs leading-tight text-[#4f372e]">
            {groupedByCreator ? "Individual metrics for every creator" : "Individual metrics for every reel"}
          </p>
        </div>
        <span className="max-w-[40%] rounded-full bg-[#801428] px-2.5 py-0.5 text-right text-[9px] leading-tight font-bold tracking-widest text-white uppercase">
          {badge}
        </span>
      </header>
      {cards.length ? (
        <div data-report-flow className="grid grid-cols-3 gap-2.5">
          {cards.map(({ reel, metrics }, index) => {
            const takeaway = notes[reel.creatorId]?.trim() || metricTakeaway(metrics);
            return (
              <article key={reel.id} className="print-keep-together overflow-hidden rounded-[9px] border border-[#e6d8cf] bg-white shadow-[0_1px_2px_#3d261315]">
                <ReelThumbnail src={reel.thumbnailUrl} reelUrl={reel.reelUrl} creator={reel.creatorName}
                  handle={reel.handle} variant="scorecard" className="w-full" />
                <div className="px-2 pt-1.5 pb-2">
                  <h3 className="text-xs leading-tight font-bold text-[#801428]">{index + 1}. {reel.creatorName || reel.handle}</h3>
                  <p className="flex flex-wrap items-baseline gap-x-1 text-[21px] leading-[1.1] font-bold tabular-nums">
                    {number(metrics.views)} <span className="text-[8px] font-semibold tracking-wide text-[#60443b]">VIEWS</span>
                  </p>
                  <dl className="mt-0.5 grid grid-cols-5 gap-px border-y border-[#efddce] py-1 text-center tabular-nums">
                    {REPORT_ENGAGEMENT_METRICS.map((key) => (
                      <div key={key} className="flex min-w-0 flex-col">
                        <dt className="order-2 text-[7px] leading-[1.1] tracking-tight whitespace-nowrap text-[#60443b] uppercase">{METRIC_LABELS[key]}</dt>
                        <dd className="text-[10px] leading-[1.1] font-bold">
                          {metrics[key] == null ? <abbr title="Not reported" className="no-underline">n/r</abbr> : number(metrics[key])}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {takeaway && <p className="mt-1 text-[10px] leading-[1.35] whitespace-pre-wrap">{takeaway}</p>}
                </div>
              </article>
            );
          })}
        </div>
      ) : <p className="text-sm text-zinc-500">No creators with reportable reels for this campaign.</p>}
    </section>
  );
}
