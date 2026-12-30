import { Suspense } from "react";
import Link from "next/link";
import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { requireWorkspace } from "@/lib/auth";
import { compact, inr, pct } from "@/lib/format";
import { getTimeOfDayGreeting, resolveGreetingName } from "@/lib/greeting";
import { classifyAndRankReels, QUADRANT_META } from "@/lib/reels-ranking";
import { loadDashboardSummary } from "@/lib/services/dashboard";
import { listWorkspaceReels } from "@/lib/services/reels";
import { DashboardGreeting } from "./dashboard-greeting";
import { formatDateBlock, SCHEDULE_KIND_META } from "./schedule-utils";
import { DashboardCampaignOverview } from "./dashboard-campaign-overview";
import { DashboardFinancialPerformance } from "./dashboard-financial-performance";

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

  const mobileMetricCards = [
    {
      label: "Active campaigns",
      value: summary.metrics.activeCampaigns === null ? "–" : String(summary.metrics.activeCampaigns),
      href: "/campaigns?status=live",
      icon: (
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 19h16M4 15l4-4 4 3 8-8" />
        </svg>
      ),
    },
    {
      label: "Total influencers",
      value: summary.metrics.totalInfluencers === null ? "–" : summary.metrics.totalInfluencers.toLocaleString("en-IN"),
      href: "/influencers",
      icon: (
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
        </svg>
      ),
    },
    {
      label: "Active brands",
      value: summary.metrics.activeBrands === null ? "–" : String(summary.metrics.activeBrands),
      href: "/brands",
      icon: (
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 21h18M5 21V7l7-4 7 4v14" />
        </svg>
      ),
    },
    {
      label: "Published Reels",
      value: summary.metrics.publishedReels === null ? "–" : summary.metrics.publishedReels.toLocaleString("en-IN"),
      href: "/reels",
      icon: (
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="18" height="18" rx="4" />
          <polygon points="10 8.5 16 12 10 15.5 10 8.5" fill="currentColor" stroke="none" />
        </svg>
      ),
    },
  ];

  // Actionable alerts only — never repeats regular upcoming events shown in Upcoming Schedule
  const attentionItems = [
    ...(summary.attention.pendingPayoutCount > 0
      ? [
          {
            label: "Pending payments",
            detail: `${summary.attention.pendingPayoutCount} deal${summary.attention.pendingPayoutCount === 1 ? "" : "s"}${
              summary.attention.pendingPayoutAmount !== null
                ? ` · ${inr(summary.attention.pendingPayoutAmount)}`
                : ""
            }`,
            badge:
              summary.attention.pendingPayoutAmount !== null
                ? inr(summary.attention.pendingPayoutAmount)
                : String(summary.attention.pendingPayoutCount),
            href: "/campaigns",
            tone: "amber" as const,
          },
        ]
      : []),
    ...(summary.attention.overdueDeliverables > 0
      ? [
          {
            label: "Overdue deliverables",
            detail: `${summary.attention.overdueDeliverables} deliverable${summary.attention.overdueDeliverables === 1 ? "" : "s"} past due`,
            badge: String(summary.attention.overdueDeliverables),
            href: summary.attention.overdueHref,
            tone: "orange" as const,
          },
        ]
      : []),
    ...((summary.attention.overduePaymentsCount ?? 0) > 0
      ? [
          {
            label: "Overdue payments",
            detail: `${summary.attention.overduePaymentsCount} payment${summary.attention.overduePaymentsCount === 1 ? "" : "s"} past due date`,
            badge: String(summary.attention.overduePaymentsCount),
            href: "/campaigns",
            tone: "amber" as const,
          },
        ]
      : []),
    ...((summary.attention.overdueTasksCount ?? 0) > 0
      ? [
          {
            label: "Overdue tasks",
            detail: `${summary.attention.overdueTasksCount} task${summary.attention.overdueTasksCount === 1 ? "" : "s"} need follow-up`,
            badge: String(summary.attention.overdueTasksCount),
            href: "/calendar",
            tone: "orange" as const,
          },
        ]
      : []),
    ...(summary.attention.campaignsAwaitingClosure > 0
      ? [
          {
            label: "Pending campaign review",
            detail: `${summary.attention.campaignsAwaitingClosure} campaign${summary.attention.campaignsAwaitingClosure === 1 ? "" : "s"} awaiting closure`,
            badge: String(summary.attention.campaignsAwaitingClosure),
            href: "/campaigns?status=pending_closure",
            tone: "amber" as const,
          },
        ]
      : []),
  ];

  const nextScheduleItems = upcomingSchedule.slice(0, 3);

  return (
    <div className="space-y-4 lg:space-y-6">
      {/* 1. Greeting & Search + 2. Quick Actions (portaled to #dashboard-greeting-slot) */}
      <DashboardGreeting
        firstName={firstName}
        initialGreeting={initialGreeting}
        initialDate={initialDate}
        upcomingSchedule={nextScheduleItems}
        showFinancialPerformance={showFinancialPerformance}
        financialPerformanceData={summary.financialPerformance?.data ?? null}
        hasFinancialError={summary.partialErrors.financials}
      />

      {/* Mobile Dashboard (< 1024px) */}
      <div className="space-y-3.5 pb-[calc(88px+env(safe-area-inset-bottom))] lg:hidden">
        {/* 3. Campaign Overview Hero Card */}
        <DashboardCampaignOverview
          variant="mobile"
          total={summary.campaignOverview.total}
          statuses={summary.campaignOverview.statuses}
          hasError={summary.partialErrors.campaigns}
        />

        {/* 4. Key Metric Cards (2x2 grid) */}
        <section aria-label="Key metrics" className="grid grid-cols-2 gap-3">
          {mobileMetricCards.map((card) => (
            <Link
              key={card.label}
              href={card.href}
              className="flex h-full min-h-[92px] min-w-0 flex-col justify-between rounded-[22px] bg-[#FFFFFF] p-4 transition-colors active:bg-[#FFF7ED]"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F9FBFA] text-[#FB923C]">
                {card.icon}
              </span>
              <div className="mt-2.5 min-w-0">
                <div className="truncate text-[24px] font-bold leading-none tracking-[-0.02em] tabular-nums text-[#171717]">
                  {card.value}
                </div>
                <div className="mt-1 truncate text-[12px] font-medium text-[#6B7280]">
                  {card.label}
                </div>
              </div>
            </Link>
          ))}
        </section>

        {/* 5. Financial Overview */}
        {Boolean(summary.financialPerformance?.enabled && summary.financialPerformance?.authorized) && (
          <div className="[&>section]:!rounded-[24px] [&>section]:!border-0">
            <DashboardFinancialPerformance
              mobileCompact
              data={summary.financialPerformance?.data ?? null}
              hasError={summary.partialErrors.financials}
            />
          </div>
        )}

        {/* 6. Campaign Status Distribution (Rounded Progress Bars) */}
        {!summary.partialErrors.campaigns && summary.campaignOverview.total > 0 && (
          <section
            aria-label="Campaign status distribution"
            className="rounded-[24px] bg-[#FFFFFF] p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[14px] font-semibold text-[#171717]">Campaign Status</h2>
              <Link
                href="/campaigns"
                className="inline-flex min-h-[36px] items-center text-xs font-medium text-[#FB923C] hover:underline"
              >
                View All →
              </Link>
            </div>
            <div className="mt-3 space-y-3">
              {[
                { key: "live", label: "Live / Ongoing" },
                { key: "pending_closure", label: "Pending Review" },
                { key: "planning", label: "Planning" },
                { key: "completed", label: "Completed" },
              ].map(({ key, label }) => {
                const slice = summary.campaignOverview.statuses.find((s) => s.key === key);
                const count = slice?.count ?? 0;
                const pctWidth = Math.round((count / summary.campaignOverview.total) * 100);
                return (
                  <Link key={key} href={slice?.href ?? "/campaigns"} className="block space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[#171717]">{label}</span>
                      <span className="font-semibold tabular-nums text-[#6B7280]">{count}</span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${count > 0 ? Math.max(4, pctWidth) : 0}%`,
                          backgroundColor: slice?.color ?? "#FB923C",
                        }}
                      />
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {/* 7. Upcoming Schedule */}
        <section
          aria-label="Upcoming Schedule"
          className="rounded-[24px] bg-[#FFFFFF] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-[#171717]">Upcoming Schedule</h2>
            <Link
              href="/calendar"
              className="inline-flex min-h-[36px] shrink-0 items-center text-xs font-medium text-[#FB923C] hover:underline"
            >
              View Calendar →
            </Link>
          </div>
          {nextScheduleItems.length === 0 ? (
            <p className="py-3 text-xs text-[#6B7280]">No upcoming events scheduled.</p>
          ) : (
            <ul className="mt-2 divide-y divide-[#F3F4F6]">
              {nextScheduleItems.map((ev) => {
                const { day, month } = formatDateBlock(ev.date);
                const meta = SCHEDULE_KIND_META[ev.kind];
                return (
                  <li key={ev.id}>
                    <Link
                      href={ev.href}
                      className="flex min-h-[50px] items-center gap-3 py-2 transition-colors first:pt-1 last:pb-0.5 active:opacity-75"
                    >
                      <div className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl bg-[#F9FBFA] leading-none">
                        <span className="text-[13px] font-bold tabular-nums text-[#171717]">
                          {day}
                        </span>
                        {month && (
                          <span className="mt-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-[#6B7280]">
                            {month}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium text-[#171717]">
                          {ev.title}
                        </p>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#6B7280]">
                          <span className="inline-flex shrink-0 items-center gap-1">
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 rounded-full ${meta.dot}`}
                            />
                            <span>{meta.label}</span>
                          </span>
                          {ev.campaignName && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{ev.campaignName}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <svg className="h-4 w-4 shrink-0 text-[#9CA3AF]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="m9 18 6-6-6-6" />
                      </svg>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* 8. Needs Your Attention */}
        {attentionItems.length > 0 && (
          <section
            aria-label="Needs Your Attention"
            className="rounded-[24px] bg-[#FFFFFF] p-4"
          >
            <div className="flex items-center gap-2">
              <h2 className="text-[14px] font-semibold text-[#171717]">Needs Your Attention</h2>
              <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#FFE5CC] px-1.5 text-[11px] font-semibold tabular-nums text-[#C2410C]">
                {attentionItems.length}
              </span>
            </div>
            <div className="mt-2.5 space-y-2">
              {attentionItems.map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  className={`flex min-h-[44px] items-center justify-between gap-2.5 rounded-2xl px-3.5 py-2.5 transition-colors active:opacity-85 ${
                    item.tone === "amber" ? "bg-[#FFFBEB]" : "bg-[#FFF3E6]"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-semibold leading-tight text-[#171717]">
                      {item.label}
                    </div>
                    <div className="mt-0.5 text-[11px] leading-snug text-[#6B7280]">
                      {item.detail}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                      item.tone === "amber"
                        ? "bg-[#FEF3C7] text-[#92400E]"
                        : "bg-[#FFE5CC] text-[#C2410C]"
                    }`}
                  >
                    {item.badge}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* 9. Top Performing Reels */}
        <section
          aria-label="Top Performing Reels"
          className="rounded-[24px] bg-[#FFFFFF] p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-[#171717]">Top Performing Reels</h2>
            <Link
              href="/reels"
              className="inline-flex min-h-[36px] shrink-0 items-center text-xs font-medium text-[#FB923C] hover:underline"
            >
              View All →
            </Link>
          </div>
          {topReels.length === 0 ? (
            <p className="py-4 text-center text-xs text-[#6B7280]">
              No campaign Reels with performance data yet.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-[#F3F4F6]">
              {topReels.map((reel) => (
                <li key={reel.id}>
                  <Link
                    href={`/influencers/${reel.influencerId}`}
                    className="flex min-h-[56px] items-center justify-between gap-3 py-2 first:pt-1 last:pb-0.5 active:opacity-75"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {reel.thumbnailUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={reel.thumbnailUrl}
                          alt={reel.handle ? `@${reel.handle} reel thumbnail` : `${reel.influencerName} reel thumbnail`}
                          loading="lazy"
                          className="h-11 w-8 shrink-0 rounded-lg object-cover"
                        />
                      ) : (
                        <span className="flex h-11 w-8 shrink-0 items-center justify-center rounded-lg bg-[#F9FBFA] text-[9px] font-medium text-[#6B7280]">
                          Reel
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-semibold text-[#171717]">
                          {reel.handle ? `@${reel.handle}` : reel.influencerName}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] tabular-nums text-[#6B7280]">
                          <span>{compact(reel.views)} views</span>
                          <span aria-hidden="true">·</span>
                          <span>{pct(reel.engagementRate)} ER</span>
                        </div>
                      </div>
                    </div>
                    <span className="inline-flex min-w-[2rem] shrink-0 justify-center rounded-full bg-[#FFE5CC] px-2 py-0.5 text-xs font-bold tabular-nums text-[#C2410C]">
                      {reel.score}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Desktop Dashboard (1024px+, preserved unchanged) */}
      <div className="hidden lg:block lg:space-y-6">
        {/* Desktop Four Compact Horizontal KPI Cards */}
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
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4 animate-pulse lg:space-y-6" aria-busy="true" aria-label="Loading dashboard">
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-[82px] rounded-[16px] border border-[#E5E7EB] bg-white/90 p-3 lg:h-[106px] lg:rounded-[18px] lg:p-5" />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-5">
        <div className="h-[180px] rounded-[16px] border border-[#E5E7EB] bg-white/90 p-4 lg:h-[248px] lg:rounded-[18px] lg:p-5" />
        <div className="h-[180px] rounded-[16px] border border-[#E5E7EB] bg-white/90 p-4 lg:h-[248px] lg:rounded-[18px] lg:p-5" />
      </div>
    </div>
  );
}
