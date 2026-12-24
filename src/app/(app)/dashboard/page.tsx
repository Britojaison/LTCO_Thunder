import { Suspense } from "react";
import Link from "next/link";
import { ThunderLoadingBoundary } from "@/components/ui/thunder-loading-boundary";
import { requireWorkspace } from "@/lib/auth";
import { inr } from "@/lib/format";
import { getTimeOfDayGreeting, resolveGreetingName } from "@/lib/greeting";
import { loadDashboardSummary } from "@/lib/services/dashboard";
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

  const summary = await loadDashboardSummary(db, workspace.id, user.id, today);

  const metricCards = [
    {
      label: "Active campaigns",
      value: summary.metrics.activeCampaigns === null ? "–" : String(summary.metrics.activeCampaigns),
      href: "/campaigns?status=live",
      icon: (
        <svg className="h-5 w-5 shrink-0 text-[#B9540C]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
        <svg className="h-5 w-5 shrink-0 text-[#2563EB]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
        <svg className="h-5 w-5 shrink-0 text-[#15803D]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z" />
          <path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" />
          <path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" />
          <path d="M10 6h4" />
          <path d="M10 10h4" />
          <path d="M10 14h4" />
          <path d="M10 18h4" />
        </svg>
      ),
    },
    {
      label: "Published reels",
      value: summary.metrics.publishedReels === null ? "–" : summary.metrics.publishedReels.toLocaleString("en-IN"),
      href: "/reels",
      icon: (
        <svg className="h-5 w-5 shrink-0 text-[#7C3AED]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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

  const showFinancialCard =
    summary.financialOverview.enabled && summary.financialOverview.authorized;

  return (
    <div className="space-y-6">
      <DashboardGreeting
        firstName={firstName}
        initialGreeting={initialGreeting}
        initialDate={initialDate}
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-5">
        {metricCards.map((card) => (
          <Link
            key={card.label}
            href={card.href}
            className="dashboard-kpi-glass flex flex-col justify-between p-5 sm:p-[22px]"
          >
            <div className="flex items-center gap-2">
              {card.icon}
              <span className="text-xs font-medium text-[#1C2430]">{card.label}</span>
            </div>
            <p className="mt-3 text-[30px] font-bold leading-none tracking-[-0.02em] tabular-nums text-[#1C2430]">
              {card.value}
            </p>
          </Link>
        ))}
      </div>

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

      <section className="pt-1">
        <h2 className="text-base font-semibold text-[#1C2430]">Needs your attention</h2>

        {attentionItems.length === 0 ? (
          <div className="mt-3 flex items-center gap-2 text-sm text-[#526174]">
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
                      ? "sm:border-l sm:border-[#CBD5E1]/65 sm:pl-9"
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
                          : "bg-amber-500/12 text-[#B45309]"
                      }`}
                      aria-hidden="true"
                    >
                      {item.key === "payouts" ? (
                        <svg className="h-4 w-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="2.75" y="5" width="14.5" height="10.5" rx="2" />
                          <path d="M13 10.25h4.25" />
                          <circle cx="13.5" cy="10.25" r="0.75" fill="currentColor" stroke="none" />
                        </svg>
                      ) : item.key === "closure" ? (
                        <svg className="h-4 w-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M6.5 3.75h7a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5h-7a1.5 1.5 0 0 1-1.5-1.5v-10a1.5 1.5 0 0 1 1.5-1.5Z" />
                          <path d="m7.75 10.25 1.6 1.6 3-3.1" />
                        </svg>
                      ) : (
                        <svg className="h-4 w-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="10" cy="10" r="7" />
                          <path d="M10 6.75V10.5M10 13.25h.01" />
                        </svg>
                      )}
                    </span>
                    <span className="flex flex-col">
                      <span className="text-xs font-medium text-[#526174] transition-colors group-hover:text-[#1C2430]">
                        {item.label}
                      </span>
                      <span
                        className={`mt-0.5 text-lg font-bold leading-tight tabular-nums transition-colors group-hover:text-[#FF7A1A] ${
                          isRed ? "text-[#DC2626]" : "text-[#1C2430]"
                        }`}
                      >
                        {item.value}
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className="ml-1 text-sm text-[#94A3B8] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#FF7A1A]"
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
          <div key={i} className="h-[106px] rounded-[16px] border border-[#DCE5EF] bg-white/90 p-5" />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="h-[248px] rounded-[16px] border border-[#DCE5EF] bg-white/90 p-5" />
        <div className="h-[248px] rounded-[16px] border border-[#DCE5EF] bg-white/90 p-5" />
      </div>
    </div>
  );
}
