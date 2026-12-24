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
}: {
  total: number;
  statuses: DashboardStatusSlice[];
  hasError?: boolean;
}) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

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
    <section
      style={{
        border: "1px solid rgba(203, 213, 225, 0.45)",
        boxShadow:
          "0 2px 4px rgba(28, 36, 48, 0.03), 0 8px 24px rgba(28, 36, 48, 0.04)",
      }}
      className="flex flex-col rounded-[18px] bg-[#FFFFFF] p-5"
    >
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
