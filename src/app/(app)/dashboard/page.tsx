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
import { DashboardCampaignOverview } from "./dashboard-campaign-overview";
import { DashboardFinancialOverview } from "./dashboard-financial-overview";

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

function formatShortDate(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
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
      icon: (
        <svg className="h-5 w-5 shrink-0 text-[#F97316]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m3 11 18-5v12L3 14v-3z" />
          <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
        </svg>
      ),
    },
    {
      label: "Total influencers",
      value: summary.metrics.totalInfluencers === null ? "–" : summary.metrics.totalInfluencers.toLocaleString("en-IN"),
      href: "/influencers",
      icon: (
        <svg className="h-5 w-5 shrink-0 text-[#F97316]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      ),
    },
    {
      label: "Active brands",
      value: summary.metrics.activeBrands === null ? "–" : String(summary.metrics.activeBrands),
      href: "/brands",
      icon: (
        <svg className="h-5 w-5 shrink-0 text-[#F97316]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z" />
          <path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" />
          <path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" />
          <path d="M10 6h4M10 10h4M10 14h4M10 18h4" />
        </svg>
      ),
    },
    {
      label: "Published Reels",
      value: summary.metrics.publishedReels === null ? "–" : summary.metrics.publishedReels.toLocaleString("en-IN"),
      href: "/reels",
      icon: (
        <svg className="h-5 w-5 shrink-0 text-[#F97316]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z" />
          <path d="m6.2 5.3 3.1 3.9" />
          <path d="m12.4 3.4 3.1 4" />
          <path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
        </svg>
      ),
    },
  ];

  const attentionItems: Array<{
    key: string;
    label: string;
    value: string;
    href: string;
    severity: "red" | "amber";
  }> = [];

  if (summary.attention.overdueDeliverables > 0) {
    attentionItems.push({
      key: "overdue",
      label: "Overdue deliverables",
      value: String(summary.attention.overdueDeliverables),
      href: summary.attention.overdueHref,
      severity: "red",
    });
  }

  if (summary.attention.pendingPayoutCount > 0) {
    attentionItems.push({
      key: "payouts",
      label: "Pending payouts",
      value:
        summary.attention.pendingPayoutAmount !== null
          ? inr(summary.attention.pendingPayoutAmount)
          : `${summary.attention.pendingPayoutCount} ${summary.attention.pendingPayoutCount === 1 ? "deal" : "deals"}`,
      href: "/campaigns",
      severity: "amber",
    });
  }

  if (summary.attention.campaignsAwaitingClosure > 0) {
    attentionItems.push({
      key: "closure",
      label: "Campaigns awaiting closure",
      value: String(summary.attention.campaignsAwaitingClosure),
      href: "/campaigns?status=pending_closure",
      severity: "amber",
    });
  }

  if ((summary.attention.overdueTasksCount ?? 0) > 0) {
    attentionItems.push({
      key: "tasks",
      label: "Overdue tasks",
      value: String(summary.attention.overdueTasksCount),
      href: "/calendar",
      severity: "red",
    });
  }

  if ((summary.attention.overduePaymentsCount ?? 0) > 0) {
    attentionItems.push({
      key: "overdue_payments",
      label: "Overdue payments",
      value: String(summary.attention.overduePaymentsCount),
      href: "/calendar",
      severity: "red",
    });
  }

  if ((summary.attention.pendingRemindersCount ?? 0) > 0) {
    attentionItems.push({
      key: "reminders",
      label: "Pending reminders",
      value: String(summary.attention.pendingRemindersCount),
      href: "/calendar",
      severity: "amber",
    });
  }

  const showFinancialCard =
    summary.financialOverview.enabled && summary.financialOverview.authorized;

  return (
    <div className="space-y-6">
      <DashboardGreeting
        firstName={firstName}
        initialGreeting={initialGreeting}
        initialDate={initialDate}
      />

      {/* Four Frosted White Glass Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-5">
        {metricCards.map((card) => (
          <Link
            key={card.label}
            href={card.href}
            className="flex flex-col justify-between rounded-[18px] border border-white/90 bg-white/80 p-5 shadow-[0_2px_12px_rgba(28,25,23,0.04)] backdrop-blur-xl transition duration-200 hover:border-[#FED7AA] hover:bg-white/95"
          >
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[#FFF7ED]">
                {card.icon}
              </span>
              <span className="text-xs font-medium text-[#78716C]">{card.label}</span>
            </div>
            <p className="mt-3 text-[30px] font-bold leading-none tracking-[-0.02em] tabular-nums text-[#1C1917]">
              {card.value}
            </p>
          </Link>
        ))}
      </div>

      {/* Campaign Overview & Financial Overview */}
      <div className={`grid grid-cols-1 gap-5 ${showFinancialCard ? "lg:grid-cols-2" : ""}`}>
        <DashboardCampaignOverview
          total={summary.campaignOverview.total}
          statuses={summary.campaignOverview.statuses}
          hasError={summary.partialErrors.campaigns}
        />

        {showFinancialCard && (
          <DashboardFinancialOverview
            data={summary.financialOverview.data}
            hasError={summary.partialErrors.financials}
          />
        )}
      </div>

      {/* Top Performing Reels & Upcoming Schedule */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-[18px] border border-[#E7E5E4] bg-[#FFFFFF] p-5">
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
            <p className="mt-4 text-xs text-[#78716C]">
              No campaign Reels with performance data yet.
            </p>
          ) : (
            <ul className="mt-3.5 divide-y divide-[#F5F5F4]">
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

        <section className="rounded-[18px] border border-[#E7E5E4] bg-[#FFFFFF] p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[#1C1917]">Upcoming Schedule</h2>
            <Link
              href="/calendar"
              className="text-xs font-medium text-[#F97316] hover:underline"
            >
              Open Calendar →
            </Link>
          </div>

          {upcomingSchedule.length === 0 ? (
            <p className="mt-4 text-xs text-[#78716C]">
              No upcoming campaign launches, deadlines, or tasks scheduled.
            </p>
          ) : (
            <ul className="mt-3.5 divide-y divide-[#F5F5F4]">
              {upcomingSchedule.map((ev) => (
                <li key={ev.id}>
                  <Link
                    href={ev.href}
                    className="flex items-center justify-between gap-3 py-2.5 text-xs transition-colors hover:text-[#F97316]"
                  >
                    <span className="min-w-0 truncate font-medium text-[#1C1917]">
                      {ev.title}
                    </span>
                    <span className="shrink-0 rounded-md bg-[#FAFAF9] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[#78716C]">
                      {formatShortDate(ev.date)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Needs Your Attention */}
      <section className="pt-1">
        <h2 className="text-base font-semibold text-[#1C1917]">Needs your attention</h2>

        {attentionItems.length === 0 ? (
          <div className="mt-3 flex items-center gap-2 text-sm text-[#78716C]">
            <svg className="h-4 w-4 shrink-0 text-[#15803D]" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m5 10.5 3.2 3.2L15 7" />
            </svg>
            <span>You&apos;re all caught up.</span>
          </div>
        ) : (
          <ul className="mt-3.5 flex flex-col gap-5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-9">
            {attentionItems.map((item, index) => {
              const isRed = item.severity === "red";
              return (
                <li
                  key={item.key}
                  className={
                    index > 0
                      ? "sm:border-l sm:border-[#E7E5E4] sm:pl-9"
                      : undefined
                  }
                >
                  <Link
                    href={item.href}
                    className="group inline-flex items-center gap-3 text-left transition-colors"
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] ${
                        isRed
                          ? "bg-red-500/10 text-[#DC2626]"
                          : "bg-[#FFF7ED] text-[#F97316]"
                      }`}
                      aria-hidden="true"
                    >
                      <svg className="h-4 w-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="10" cy="10" r="7" />
                        <path d="M10 6.75V10.5M10 13.25h.01" />
                      </svg>
                    </span>
                    <span className="flex flex-col">
                      <span className="text-xs font-medium text-[#78716C] transition-colors group-hover:text-[#1C1917]">
                        {item.label}
                      </span>
                      <span
                        className={`mt-0.5 text-lg font-bold leading-tight tabular-nums transition-colors group-hover:text-[#F97316] ${
                          isRed ? "text-[#DC2626]" : "text-[#1C1917]"
                        }`}
                      >
                        {item.value}
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className="ml-1 text-sm text-[#A8A29E] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#F97316]"
                    >
                      →
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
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
