import { Suspense } from "react";
import Link from "next/link";
import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { requireWorkspace } from "@/lib/auth";
import { compact, pct } from "@/lib/format";
import { getTimeOfDayGreeting, resolveGreetingName } from "@/lib/greeting";
import { classifyAndRankReels, QUADRANT_META } from "@/lib/reels-ranking";
import { loadDashboardSummary } from "@/lib/services/dashboard";
import { listWorkspaceReels } from "@/lib/services/reels";
import { DashboardGreeting } from "./dashboard-greeting";
import { DashboardCampaignOverview } from "./dashboard-campaign-overview";

export const metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return (
    <section className="space-y-6">
      <ThunderLoadingBoundary message="Loading dashboard...">
        <Suspense fallback={<DashboardSkeleton />}>
          <DashboardContent />
        </Suspense>
      </ThunderLoadingBoundary>
    </section>
  );
}

function formatDisplayFirstName(raw: string): string {
  const first = raw.trim().split(/\s+/)[0] || raw.trim();
  if (!first) return "there";
  return first.charAt(0).toUpperCase() + first.slice(1);
}

async function DashboardContent() {
  const { db, user, workspace } = await requireWorkspace();
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const fullName = resolveGreetingName(user.name, user.email);
  const firstName = formatDisplayFirstName(fullName);
  const initialGreeting = `${getTimeOfDayGreeting(now.getHours())}, ${firstName}`;
  const initialDate = now.toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });

  const [summary, reelsData] = await Promise.all([
    loadDashboardSummary(db, workspace.id, user.id, today),
    listWorkspaceReels(db, workspace.id).catch(() => ({
      reels: [],
      brands: [],
      campaigns: [],
      influencers: [],
    })),
  ]);

  const topReels = classifyAndRankReels(reelsData.reels).ranked.slice(0, 3);
  const upcomingSchedule = summary.upcomingSchedule ?? [];

  const metricCards = [
    {
      label: "Active campaigns",
      value: summary.metrics.activeCampaigns === null ? "–" : String(summary.metrics.activeCampaigns),
      href: "/campaigns?status=live",
    },
    {
      label: "Total influencers",
      value: summary.metrics.totalInfluencers === null ? "–" : summary.metrics.totalInfluencers.toLocaleString("en-IN"),
      href: "/influencers",
    },
    {
      label: "Active brands",
      value: summary.metrics.activeBrands === null ? "–" : String(summary.metrics.activeBrands),
      href: "/brands",
    },
    {
      label: "Published Reels",
      value: summary.metrics.publishedReels === null ? "–" : summary.metrics.publishedReels.toLocaleString("en-IN"),
      href: "/reels",
    },
  ];

  const showFinancialPerformance = Boolean(
    summary.financialPerformance?.enabled && summary.financialPerformance?.authorized,
  );

  return (
    <div className="space-y-6">
      <DashboardGreeting
        firstName={firstName}
        initialGreeting={initialGreeting}
        initialDate={initialDate}
        upcomingSchedule={upcomingSchedule.slice(0, 3)}
        showFinancialPerformance={showFinancialPerformance}
        financialPerformanceData={summary.financialPerformance?.data ?? null}
        hasFinancialError={summary.partialErrors.financials}
      />

      {/* Four Compact Horizontal KPI Cards */}
      <div className="flex flex-wrap items-center justify-center gap-4">
        {metricCards.map((card) => (
          <Link
            key={card.label}
            href={card.href}
            className="flex h-[54px] w-full items-center justify-center gap-2.5 rounded-[12px] border border-[#E5E7EB] bg-[#FFFFFF] px-3.5 shadow-none transition-colors duration-200 hover:border-[#FED7AA] sm:w-[212px]"
          >
            <span className="shrink-0 text-[26px] font-medium leading-none tracking-[-0.02em] tabular-nums text-[#1C1917]">
              {card.value}
            </span>
            <span className="whitespace-nowrap text-[13px] font-medium leading-none text-[#78716C]">
              {card.label}
            </span>
          </Link>
        ))}
      </div>

      {/* Campaign Overview & Top Performing Reels */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2">
        <DashboardCampaignOverview
          total={summary.campaignOverview.total}
          statuses={summary.campaignOverview.statuses}
          hasError={summary.partialErrors.campaigns}
        />

        <section className="flex flex-col rounded-[18px] border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-none">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[#1C1917]">Top Performing Reels</h2>
            <Link
              href="/reels"
              className="text-xs font-medium text-[#F97316] hover:underline"
            >
              View all Reels →
            </Link>
          </div>

          {topReels.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-10 text-center">
              <p className="text-xs text-[#78716C]">
                No campaign Reels with performance data yet.
              </p>
            </div>
          ) : (
            <ul className="mt-4 flex-1 divide-y divide-[#F5F5F4]">
              {topReels.map((reel) => {
                const meta = QUADRANT_META[reel.quadrant];
                return (
                  <li key={reel.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="flex min-w-0 items-center gap-3">
                      {reel.thumbnailUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={reel.thumbnailUrl}
                          alt=""
                          loading="lazy"
                          className="h-12 w-9 shrink-0 rounded-lg border border-[#E7E5E4] object-cover"
                        />
                      ) : (
                        <span className="flex h-12 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] text-[10px] font-medium text-[#78716C]">
                          Reel
                        </span>
                      )}
                      <div className="min-w-0">
                        <Link
                          href={`/influencers/${reel.influencerId}`}
                          className="block truncate text-xs font-semibold text-[#1C1917] hover:text-[#F97316]"
                        >
                          {reel.handle ? `@${reel.handle}` : reel.influencerName}
                        </Link>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#78716C] tabular-nums">
                          <span>{compact(reel.views)} views</span>
                          <span>·</span>
                          <span>{pct(reel.engagementRate)} ER</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className={`hidden rounded-full border px-2 py-0.5 text-[10px] font-medium sm:inline-flex ${meta.badgeCls}`}>
                        {meta.label}
                      </span>
                      <span className="inline-flex min-w-[2rem] justify-center rounded-full bg-[#FFF7ED] px-2 py-0.5 text-xs font-bold tabular-nums text-[#F97316]">
                        {reel.score}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true" aria-label="Loading dashboard">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-[106px] rounded-[18px] border border-[#E7E5E4] bg-white/90 p-5" />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="h-[248px] rounded-[18px] border border-[#E7E5E4] bg-white/90 p-5" />
        <div className="h-[248px] rounded-[18px] border border-[#E7E5E4] bg-white/90 p-5" />
      </div>
    </div>
  );
}
