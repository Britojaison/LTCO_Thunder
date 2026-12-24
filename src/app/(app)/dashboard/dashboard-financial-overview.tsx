"use client";

import { useState } from "react";
import { inr } from "@/lib/format";
import type { DashboardFinancialBucket, DashboardFinancialPeriod } from "@/lib/services/dashboard";

const PERIODS: Array<{ key: DashboardFinancialPeriod; label: string }> = [
  { key: "this_month", label: "This month" },
  { key: "last_month", label: "Last month" },
  { key: "all_time", label: "All time" },
];

export function DashboardFinancialOverview({
  data,
  hasError = false,
}: {
  data: Record<DashboardFinancialPeriod, DashboardFinancialBucket> | null;
  hasError?: boolean;
}) {
  const [period, setPeriod] = useState<DashboardFinancialPeriod>("all_time");
  const [showIncompleteDetails, setShowIncompleteDetails] = useState(false);

  const bucket = data?.[period];

  const renderContent = () => {
    if (hasError || !bucket) {
      return (
        <div className="flex flex-1 items-center justify-center py-10 text-center">
          <p className="text-sm text-[#526174]">Unable to load financial summary right now.</p>
        </div>
      );
    }

    if (bucket.dealCount === 0) {
      return (
        <div className="flex flex-1 items-center justify-center py-10 text-center">
          <p className="text-sm text-[#526174]">No active campaign deals recorded for this period.</p>
        </div>
      );
    }

    const allClientMissing = bucket.missingClientPrice === bucket.dealCount;
    const allPayoutsMissing = bucket.missingPayout === bucket.dealCount;
    const partialPayouts = bucket.missingPayout > 0 && !allPayoutsMissing;
    const partialClient = bucket.missingClientPrice > 0 && !allClientMissing;
    const isIncomplete = bucket.missingPayout > 0 || bucket.missingClientPrice > 0;
    const hasComparableProfit = bucket.profit !== null;

    const profitColor = !hasComparableProfit
      ? "text-[#1C2430]"
      : (bucket.profit ?? 0) < 0
        ? "text-[#DC2626]"
        : "text-[#15803D]";

    const marginColor = !hasComparableProfit || bucket.profitPct === null
      ? "text-[#1C2430]"
      : bucket.profitPct < 0
        ? "text-[#DC2626]"
        : "text-[#15803D]";

    return (
      <div className="mt-5 flex flex-1 flex-col justify-between gap-4">
        <dl className="grid grid-cols-2 border-t border-[#DCE5EF]">
          <div className="border-b border-r border-[#DCE5EF] py-4 pr-4">
            <dt className="text-xs font-normal text-[#526174]">
              {partialClient ? "Cost to client (partial)" : "Cost to client"}
            </dt>
            <dd className="mt-1.5 text-2xl font-bold tabular-nums text-[#1C2430]">
              {allClientMissing ? "Not entered" : inr(bucket.costToClient)}
            </dd>
          </div>

          <div className="border-b border-[#DCE5EF] py-4 pl-4">
            <dt className="text-xs font-normal text-[#526174]">
              {partialPayouts ? "Cost to agency (partial)" : "Cost to agency"}
            </dt>
            <dd className="mt-1.5 text-2xl font-bold tabular-nums text-[#1C2430]">
              {allPayoutsMissing ? "Not entered" : inr(bucket.costToAgency)}
            </dd>
          </div>

          <div className="border-r border-[#DCE5EF] py-4 pr-4">
            <dt className="text-xs font-normal text-[#526174]">
              {isIncomplete && hasComparableProfit ? "Estimated profit (comparable)" : "Estimated profit"}
            </dt>
            <dd className={`mt-1.5 text-2xl font-bold tabular-nums ${profitColor}`}>
              {!hasComparableProfit
                ? allPayoutsMissing
                  ? "Payouts missing"
                  : "Client fees missing"
                : inr(bucket.profit)}
            </dd>
          </div>

          <div className="py-4 pl-4">
            <dt className="text-xs font-normal text-[#526174]">
              {isIncomplete && hasComparableProfit ? "Profit margin (comparable)" : "Profit margin"}
            </dt>
            <dd className={`mt-1.5 text-2xl font-bold tabular-nums ${marginColor}`}>
              {!hasComparableProfit || bucket.profitPct === null ? "—" : `${bucket.profitPct}%`}
            </dd>
          </div>
        </dl>

        {isIncomplete && (
          <div className="border-t border-[#DCE5EF] pt-3 text-xs text-[#526174]">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium text-[#1C2430]">
                <svg className="h-3.5 w-3.5 shrink-0 text-[#A16207]" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
                  <circle cx="8" cy="8" r="6.25" />
                  <path d="M8 5.25v3.25M8 10.75h.01" />
                </svg>
                <span>Financial data is incomplete</span>
              </span>
              <button
                type="button"
                onClick={() => setShowIncompleteDetails((v) => !v)}
                aria-expanded={showIncompleteDetails}
                className="font-medium text-[#526174] underline-offset-2 hover:text-[#FF7A1A] hover:underline"
              >
                {showIncompleteDetails ? "Hide details" : "Details"}
              </button>
            </div>
            {showIncompleteDetails && (
              <p className="mt-1.5 leading-relaxed text-[#526174]">
                {bucket.missingPayout > 0 && (
                  <span>
                    {bucket.missingPayout} {bucket.missingPayout === 1 ? "deal" : "deals"} missing agency payout.{" "}
                  </span>
                )}
                {bucket.missingClientPrice > 0 && (
                  <span>
                    {bucket.missingClientPrice} {bucket.missingClientPrice === 1 ? "deal" : "deals"} missing client pricing.{" "}
                  </span>
                )}
                Estimated profit and margin are calculated only from {bucket.comparableDealCount}{" "}
                {bucket.comparableDealCount === 1 ? "deal" : "deals"} with both figures entered.
              </p>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <section
      style={{
        border: "1px solid rgba(203, 213, 225, 0.45)",
        boxShadow:
          "0 2px 4px rgba(28, 36, 48, 0.03), 0 8px 24px rgba(28, 36, 48, 0.04)",
      }}
      className="flex flex-col rounded-[18px] bg-[#FFFFFF] p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-[#1C2430]">Financial overview</h2>
        <div
          role="group"
          aria-label="Financial period"
          className="inline-flex rounded-[10px] border border-[#DCE5EF] bg-[#F8FAFC] p-0.5"
        >
          {PERIODS.map((p) => {
            const active = period === p.key;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => setPeriod(p.key)}
                aria-pressed={active}
                className={`rounded-[8px] px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "bg-[#FFFFFF] text-[#1C2430] shadow-xs"
                    : "text-[#526174] hover:text-[#1C2430]"
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {renderContent()}
    </section>
  );
}
