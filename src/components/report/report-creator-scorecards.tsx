import type { CampaignReportContent } from "@/lib/services/brand-report-config";
import type { BrandReportReel } from "@/lib/services/brand-reports";
import { uniqueImages, uniqueMedia } from "@/lib/reel-links";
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
  notes: CampaignReportContent["creatorNotesById"];
  groupedByCreator?: boolean;
}) {
  const badge = /\bcampaigns?\b/i.test(campaign) ? campaign : `${campaign} Campaign`;
  const uniqueCards = uniqueMedia(cards, ({ reel }) => reel.reelUrl, ({ reel }) => reel.id);
  const covers = uniqueImages(uniqueCards, ({ reel }) => reel.thumbnailUrl);
  return (
    <section data-report-section="creators" className="brand-creator-scorecards space-y-2.5 pt-2">
      <header className="flex items-end justify-between gap-3 border-b-[3px] border-[#efb341] pb-1">
        <div className="min-w-0">
          <h2 style={{ color: "var(--report-secondary)" }} className="text-[21px] leading-tight font-bold tracking-tight">Creator scorecards</h2>
          <p style={{ color: "var(--report-font)", opacity: 0.85 }} className="text-xs leading-tight">
            {groupedByCreator ? "Individual metrics for every creator" : "Individual metrics for every reel"}
          </p>
        </div>
        <span style={{ backgroundColor: "var(--report-secondary)", color: "var(--report-primary)" }} className="max-w-[40%] rounded-full px-2.5 py-0.5 text-right text-[9px] leading-tight font-bold tracking-widest uppercase">
          {badge}
        </span>
      </header>
      {uniqueCards.length ? (
        <div data-report-flow className="grid grid-cols-3 gap-2.5">
          {uniqueCards.map((card, index) => {
            const { reel, metrics } = card;
            const takeaway = notes[reel.creatorId]?.trim() || metricTakeaway(metrics);
            return (
              <article
                key={reel.id}
                style={{
                  backgroundColor: "color-mix(in srgb, var(--report-font) 4%, var(--report-primary))",
                  borderColor: "color-mix(in srgb, var(--report-font) 16%, transparent)",
                  color: "var(--report-font)",
                }}
                className="print-keep-together overflow-hidden rounded-[9px] border shadow-[0_1px_2px_#3d261315]"
              >
                <ReelThumbnail src={covers.get(card)} reelUrl={reel.reelUrl} creator={reel.creatorName}
                  handle={reel.handle} variant="scorecard" className="w-full" />
                <div className="px-2 pt-1.5 pb-2">
                  <h3 style={{ color: "var(--report-secondary)" }} className="text-xs leading-tight font-bold">{index + 1}. {reel.creatorName || reel.handle}</h3>
                  <p className="flex flex-wrap items-baseline gap-x-1 text-[21px] leading-[1.1] font-bold tabular-nums">
                    {number(metrics.views)} <span className="text-[8px] font-semibold tracking-wide opacity-75 uppercase">VIEWS</span>
                  </p>
                  <dl style={{ borderColor: "color-mix(in srgb, var(--report-font) 18%, transparent)" }} className="mt-0.5 grid grid-cols-5 gap-px border-y py-1 text-center tabular-nums">
                    {REPORT_ENGAGEMENT_METRICS.map((key) => (
                      <div key={key} className="flex min-w-0 flex-col">
                        <dt className="order-2 text-[7px] leading-[1.1] tracking-tight whitespace-nowrap opacity-75 uppercase">{METRIC_LABELS[key]}</dt>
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
      ) : <p style={{ color: "var(--report-font)", opacity: 0.75 }} className="text-sm">No creators with reportable reels for this campaign.</p>}
    </section>
  );
}
