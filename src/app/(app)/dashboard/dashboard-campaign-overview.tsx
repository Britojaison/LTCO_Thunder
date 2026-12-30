"use client";

import { useState } from "react";
import Link from "next/link";
import { CAMPAIGN_STATUS_COLORS } from "@/lib/campaign-status-colors";
import type { DashboardStatusSlice } from "@/lib/services/dashboard";
import { btnPrimary } from "@/components/ui";

const RADIUS = 58;
const STROKE_WIDTH = 16;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function DashboardCampaignOverview({
  total,
  statuses,
  hasError = false,
  variant = "default",
}: {
  total: number;
  statuses: DashboardStatusSlice[];
  hasError?: boolean;
  variant?: "default" | "mobile";
}) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  if (variant === "mobile") {
    const completedCount = statuses.find((s) => s.key === "completed")?.count ?? 0;
    const r = 30;
    const c = 2 * Math.PI * r;
    const nonZeroMobile = statuses.filter((s) => s.count > 0);
    const mobileSegments = nonZeroMobile.reduce<
      Array<DashboardStatusSlice & { length: number; offset: number }>
    >((acc, s) => {
      const prev = acc[acc.length - 1];
      const offset = prev ? prev.offset + prev.length : 0;
      const length = total > 0 ? (s.count / total) * c : 0;
      return [...acc, { ...s, length, offset }];
    }, []);

    const mobileOrder: Array<{ key: DashboardStatusSlice["key"]; label: string }> = [
      { key: "live", label: "Active campaigns" },
      { key: "planning", label: "Planning campaigns" },
      { key: "pending_closure", label: "Pending review" },
      { key: "completed", label: "Completed campaigns" },
    ];

    return (
      <section
        aria-label="Campaign overview"
        className="rounded-[24px] bg-[#FFE5CC] p-5 text-[#171717]"
      >
        <div className="flex items-center justify-between gap-4">
          {/* Left: Icon + Label + Total Count */}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[12px] font-medium text-[#6B7280]">
              <svg className="h-4 w-4 shrink-0 text-[#FB923C]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m3 11 18-8-6.5 18-3.2-7.3L3 11Z" />
              </svg>
              <span>Campaign overview</span>
            </div>
            <div className="mt-1.5 text-[36px] font-bold leading-none tracking-[-0.03em] tabular-nums text-[#171717]">
              {hasError ? "–" : total}
            </div>
          </div>

          {/* Right: Compact Circular Distribution Chart with Completed Count */}
          <div className="relative flex h-[78px] w-[78px] shrink-0 items-center justify-center">
            <svg viewBox="0 0 78 78" className="h-full w-full -rotate-90" aria-hidden="true">
              <circle
                cx="39"
                cy="39"
                r={r}
                fill="none"
                stroke="rgba(255,255,255,0.65)"
                strokeWidth="8"
              />
              {!hasError &&
                total > 0 &&
                mobileSegments.map((seg) => (
                  <circle
                    key={seg.key}
                    cx="39"
                    cy="39"
                    r={r}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={`${Math.max(2, seg.length - (mobileSegments.length > 1 ? 3 : 0))} ${c}`}
                    strokeDashoffset={-seg.offset}
                  />
                ))}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center leading-none">
              <span className="text-[16px] font-bold tabular-nums text-[#171717]">
                {hasError ? "–" : completedCount}
              </span>
              <span className="mt-0.5 text-[9px] font-medium text-[#6B7280]">Done</span>
            </div>
          </div>
        </div>

        {/* Below: 4 Status Counts */}
        {hasError ? (
          <p className="mt-3 text-xs text-[#6B7280]">Unable to load campaign overview.</p>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-2">
            {mobileOrder.map(({ key, label }) => {
              const slice = statuses.find((s) => s.key === key);
              const count = slice?.count ?? 0;
              const href = slice?.href ?? "/campaigns";
              const color = slice?.color ?? CAMPAIGN_STATUS_COLORS[key].color;
              return (
                <Link
                  key={key}
                  href={href}
                  className="flex min-h-[42px] min-w-0 items-center justify-between gap-2 rounded-2xl bg-white/75 px-3 py-2 transition active:bg-white"
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: color }}
                      aria-hidden="true"
                    />
                    <span className="truncate text-[11px] font-medium text-[#6B7280]">
                      {label}
                    </span>
                  </span>
                  <span className="shrink-0 text-[13px] font-bold tabular-nums text-[#171717]">
                    {count}
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    );
  }

  const nonZero = statuses.filter((s) => s.count > 0);
  const hovered = hoveredKey ? statuses.find((s) => s.key === hoveredKey) ?? null : null;

  const segments = nonZero.reduce<
    Array<DashboardStatusSlice & { length: number; offset: number; pct: number }>
  >((acc, s) => {
    const prev = acc[acc.length - 1];
    const offset = prev ? prev.offset + prev.length : 0;
    const fraction = total > 0 ? s.count / total : 0;
    const length = fraction * CIRCUMFERENCE;
    return [
      ...acc,
      { ...s, length, offset, pct: total > 0 ? Math.round(fraction * 100) : 0 },
    ];
  }, []);

  const gap = segments.length > 1 ? 6 : 0;

  return (
    <section className="flex flex-col rounded-[18px] border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-none">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-[#1C2430]">Campaign overview</h2>
        <Link
          href="/campaigns"
          className="text-xs font-medium text-[#526174] transition-colors hover:text-[#FF7A1A]"
        >
          View all →
        </Link>
      </div>

      {hasError ? (
        <div className="flex flex-1 items-center justify-center py-10 text-center">
          <p className="text-sm text-[#526174]">Unable to load campaign distribution right now.</p>
        </div>
      ) : total === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-10 text-center">
          <p className="text-sm text-[#526174]">No campaigns in this workspace yet.</p>
          <Link href="/campaigns/new" className={`${btnPrimary} h-9 px-4 text-xs`}>
            Create campaign
          </Link>
        </div>
      ) : (
        <div className="mt-5 flex flex-1 flex-col items-center gap-6 sm:flex-row sm:items-center">
          <div className="relative flex shrink-0 items-center justify-center">
            <svg
              viewBox="0 0 160 160"
              className="h-40 w-40 -rotate-90 lg:h-[172px] lg:w-[172px]"
              role="img"
              aria-label={`Campaign status distribution across ${total} campaigns`}
            >
              <circle
                cx="80"
                cy="80"
                r={RADIUS}
                fill="none"
                stroke="#EDF3F9"
                strokeWidth={STROKE_WIDTH}
              />
              {segments.map((seg) => {
                const visibleLen = Math.max(2, seg.length - gap);
                return (
                  <circle
                    key={seg.key}
                    cx="80"
                    cy="80"
                    r={RADIUS}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={hoveredKey === seg.key ? STROKE_WIDTH + 2 : STROKE_WIDTH}
                    strokeDasharray={`${visibleLen} ${CIRCUMFERENCE - visibleLen}`}
                    strokeDashoffset={-seg.offset}
                    strokeLinecap="round"
                    className="cursor-pointer transition-all duration-150"
                    style={{
                      opacity: hoveredKey && hoveredKey !== seg.key ? 0.35 : 1,
                    }}
                    onMouseEnter={() => setHoveredKey(seg.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                  />
                );
              })}
            </svg>

            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[28px] font-bold leading-none tabular-nums text-[#1C2430]">
                {hovered ? hovered.count : total}
              </span>
              <span className="mt-1 max-w-[92px] truncate text-[11px] font-medium text-[#526174]">
                {hovered ? hovered.label : total === 1 ? "Campaign" : "Campaigns"}
              </span>
            </div>

            {hovered && (
              <div
                role="status"
                className="pointer-events-none absolute -top-2 left-1/2 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border border-[#DCE5EF] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#1C2430] shadow-md"
              >
                {hovered.label}: {hovered.count} ({Math.round((hovered.count / total) * 100)}%)
              </div>
            )}
          </div>

          <ul className="w-full flex-1 space-y-3">
            {statuses.map((s) => {
              const barPct = total > 0 ? Math.round((s.count / total) * 100) : 0;
              const trackBg = CAMPAIGN_STATUS_COLORS[s.key]?.bg ?? "#F1F5F9";
              return (
                <li key={s.key}>
                  <Link
                    href={s.href}
                    onMouseEnter={() => setHoveredKey(s.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    className="group block space-y-1.5 text-sm transition-colors"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: s.color }}
                          aria-hidden="true"
                        />
                        <span
                          className="truncate text-xs font-medium transition-opacity group-hover:opacity-80"
                          style={{ color: s.color }}
                        >
                          {s.label}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs font-bold tabular-nums text-[#1C2430]">
                        {s.count}
                      </span>
                    </div>
                    <div
                      className="h-1.5 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: trackBg }}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-200"
                        style={{
                          width: `${barPct}%`,
                          backgroundColor: s.color,
                        }}
                      />
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
