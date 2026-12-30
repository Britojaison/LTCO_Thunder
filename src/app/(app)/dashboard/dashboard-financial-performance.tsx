"use client";

import { useId, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { inr } from "@/lib/format";
import type {
  FinancialPerformancePeriod,
  FinancialPerformancePeriodData,
  FinancialPerformancePoint,
} from "@/lib/services/dashboard";

const PERIODS: Array<{ key: FinancialPerformancePeriod; label: string }> = [
  { key: "this_month", label: "This Month" },
  { key: "last_3_months", label: "Last 3 Months" },
  { key: "last_6_months", label: "Last 6 Months" },
  { key: "all_time", label: "All Time" },
];

function formatInrAxis(value: number): string {
  if (value === 0) return "₹0";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(abs >= 1e8 ? 0 : 1).replace(/\.0$/, "")}Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(abs >= 1e6 ? 0 : 1).replace(/\.0$/, "")}L`;
  if (abs >= 1e3) return `${sign}₹${(abs / 1e3).toFixed(abs >= 1e4 ? 0 : 1).replace(/\.0$/, "")}K`;
  return `${sign}₹${Math.round(abs)}`;
}

type Coord = { x: number; y: number };

/**
 * Builds smooth cubic Bezier segments across contiguous non-null points,
 * plus dashed bridge segments across missing (null) months when 2+ valid
 * historical points exist—never fabricating intermediate values.
 */
function buildSmoothSegments(
  points: Array<Coord | null>,
  baselineY: number,
): {
  segments: Array<{ linePath: string; areaPath: string; single: Coord | null }>;
  bridges: Array<{ linePath: string; areaPath: string }>;
} {
  const segments: Array<Coord[]> = [];
  let current: Coord[] = [];

  for (const pt of points) {
    if (pt) {
      current.push(pt);
    } else if (current.length > 0) {
      segments.push(current);
      current = [];
    }
  }
  if (current.length > 0) segments.push(current);

  const builtSegments = segments.map((seg) => {
    if (seg.length === 1) {
      return { linePath: "", areaPath: "", single: seg[0] };
    }

    let line = `M ${seg[0].x.toFixed(2)} ${seg[0].y.toFixed(2)}`;
    for (let i = 0; i < seg.length - 1; i++) {
      const p0 = seg[i];
      const p1 = seg[i + 1];
      const dx = (p1.x - p0.x) * 0.42;
      const c1x = p0.x + dx;
      const c2x = p1.x - dx;
      line += ` C ${c1x.toFixed(2)} ${p0.y.toFixed(2)}, ${c2x.toFixed(2)} ${p1.y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
    }

    const last = seg[seg.length - 1];
    const first = seg[0];
    const area = `${line} L ${last.x.toFixed(2)} ${baselineY.toFixed(2)} L ${first.x.toFixed(2)} ${baselineY.toFixed(2)} Z`;

    return { linePath: line, areaPath: area, single: null };
  });

  const bridges: Array<{ linePath: string; areaPath: string }> = [];
  for (let i = 0; i < segments.length - 1; i++) {
    const p0 = segments[i][segments[i].length - 1];
    const p1 = segments[i + 1][0];
    const dx = (p1.x - p0.x) * 0.42;
    const linePath = `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)} C ${(p0.x + dx).toFixed(2)} ${p0.y.toFixed(2)}, ${(p1.x - dx).toFixed(2)} ${p1.y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
    const areaPath = `${linePath} L ${p1.x.toFixed(2)} ${baselineY.toFixed(2)} L ${p0.x.toFixed(2)} ${baselineY.toFixed(2)} Z`;
    bridges.push({ linePath, areaPath });
  }

  return { segments: builtSegments, bridges };
}

export function DashboardFinancialPerformance({
  data,
  hasError = false,
  mobileCompact = false,
}: {
  data: Record<FinancialPerformancePeriod, FinancialPerformancePeriodData> | null;
  hasError?: boolean;
  mobileCompact?: boolean;
}) {
  const uid = useId().replace(/:/g, "");
  const prefersReducedMotion = useReducedMotion();
  const [period, setPeriod] = useState<FinancialPerformancePeriod>("all_time");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [showIncompleteDetails, setShowIncompleteDetails] = useState(false);
  const [chartExpanded, setChartExpanded] = useState(false);

  const periodData = data?.[period];
  const summary = periodData?.summary;
  const series = useMemo(() => periodData?.series ?? [], [periodData]);

  // SVG coordinate space
  const W = 520;
  const H = 148;
  const padL = 52;
  const padR = 14;
  const padT = 12;
  const padB = 24;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baselineY = padT + plotH;

  const { yTicks, maxVal, clientCoords, agencyCoords } = useMemo(() => {
    let rawMax = 0;
    for (const pt of series) {
      if (pt.costToClient !== null && pt.costToClient > rawMax) rawMax = pt.costToClient;
      if (pt.costToAgency !== null && pt.costToAgency > rawMax) rawMax = pt.costToAgency;
    }
    const safeMax = rawMax > 0 ? rawMax * 1.15 : 1000;
    const ticks = [0, 0.333, 0.666, 1].map((r) => ({
      value: safeMax * r,
      y: baselineY - plotH * r,
    }));

    const xFor = (i: number) => {
      if (series.length <= 1) return padL + plotW / 2;
      return padL + (i / (series.length - 1)) * plotW;
    };
    const yFor = (val: number) => baselineY - (Math.max(0, val) / safeMax) * plotH;

    return {
      yTicks: ticks,
      maxVal: safeMax,
      clientCoords: series.map((pt, i) =>
        pt.costToClient === null ? null : { x: xFor(i), y: yFor(pt.costToClient) },
      ),
      agencyCoords: series.map((pt, i) =>
        pt.costToAgency === null ? null : { x: xFor(i), y: yFor(pt.costToAgency) },
      ),
    };
  }, [series, baselineY, plotH, plotW]);

  const clientSeries = useMemo(
    () => buildSmoothSegments(clientCoords, baselineY),
    [clientCoords, baselineY],
  );
  const agencySeries = useMemo(
    () => buildSmoothSegments(agencyCoords, baselineY),
    [agencyCoords, baselineY],
  );
  const validClientCount = useMemo(
    () => clientCoords.filter(Boolean).length,
    [clientCoords],
  );
  const validAgencyCount = useMemo(
    () => agencyCoords.filter(Boolean).length,
    [agencyCoords],
  );

  const activeIndex = hoveredIdx !== null && hoveredIdx < series.length ? hoveredIdx : null;
  const activePoint: FinancialPerformancePoint | null =
    activeIndex !== null ? series[activeIndex] : null;
  const activeX =
    activeIndex !== null
      ? series.length <= 1
        ? padL + plotW / 2
        : padL + (activeIndex / (series.length - 1)) * plotW
      : null;

  const renderBody = () => {
    if (hasError || !summary) {
      return (
        <div className="flex flex-1 items-center justify-center py-10 text-center">
          <p className="text-xs text-[#78716C]">Unable to load financial performance right now.</p>
        </div>
      );
    }

    if (summary.dealCount === 0) {
      return (
        <div className="mt-4 flex flex-1 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#F9FBFA] px-4 py-8 text-center">
          <p className="text-xs text-[#78716C]">
            No active campaign deals recorded for this period.
          </p>
        </div>
      );
    }

    const allClientMissing = summary.missingClientPrice === summary.dealCount;
    const allPayoutsMissing = summary.missingPayout === summary.dealCount;
    const partialClient = summary.missingClientPrice > 0 && !allClientMissing;
    const partialPayouts = summary.missingPayout > 0 && !allPayoutsMissing;
    const isIncomplete = summary.missingPayout > 0 || summary.missingClientPrice > 0;
    const hasComparableProfit = summary.profit !== null;

    const profitColor = !hasComparableProfit
      ? "text-[#1C1917]"
      : (summary.profit ?? 0) < 0
        ? "text-[#DC2626]"
        : "text-[#15803D]";

    const marginColor =
      !hasComparableProfit || summary.profitPct === null
        ? "text-[#1C1917]"
        : summary.profitPct < 0
          ? "text-[#DC2626]"
          : "text-[#15803D]";

    // Decide which X-axis labels to show without crowding
    const maxLabels = mobileCompact ? 4 : 6;
    const labelStep = series.length > maxLabels ? Math.ceil(series.length / maxLabels) : 1;

    const chartBlock = series.length > 0 && (
      <div className="relative w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-[144px] w-full overflow-visible select-none"
          role="img"
          aria-label="Cost to Client and Cost to Agency monthly trend chart"
          onMouseLeave={() => setHoveredIdx(null)}
        >
              <defs>
                <linearGradient id={`client-fill-${uid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#24966A" stopOpacity="0.20" />
                  <stop offset="100%" stopColor="#24966A" stopOpacity="0.0" />
                </linearGradient>
                <linearGradient id={`agency-fill-${uid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FF8A35" stopOpacity="0.20" />
                  <stop offset="100%" stopColor="#FF8A35" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Dashed Horizontal Grid Lines & Y-axis Labels */}
              {yTicks.map((tick, idx) => (
                <g key={idx}>
                  <line
                    x1={padL}
                    x2={W - padR}
                    y1={tick.y}
                    y2={tick.y}
                    stroke="#E5E7EB"
                    strokeWidth="1"
                    strokeDasharray={idx === 0 ? undefined : "3 3"}
                  />
                  <text
                    x={padL - 8}
                    y={tick.y + 3.5}
                    textAnchor="end"
                    className="fill-[#78716C] text-[10px] font-medium tabular-nums"
                  >
                    {maxVal > 0 ? formatInrAxis(tick.value) : "₹0"}
                  </text>
                </g>
              ))}

              {/* Area Fills */}
              {clientSeries.segments.map((seg, i) =>
                seg.areaPath ? (
                  <path key={`ca-${i}`} d={seg.areaPath} fill={`url(#client-fill-${uid})`} />
                ) : null,
              )}
              {clientSeries.bridges.map((b, i) => (
                <path key={`cab-${i}`} d={b.areaPath} fill={`url(#client-fill-${uid})`} fillOpacity="0.6" />
              ))}
              {agencySeries.segments.map((seg, i) =>
                seg.areaPath ? (
                  <path key={`aa-${i}`} d={seg.areaPath} fill={`url(#agency-fill-${uid})`} />
                ) : null,
              )}
              {agencySeries.bridges.map((b, i) => (
                <path key={`aab-${i}`} d={b.areaPath} fill={`url(#agency-fill-${uid})`} fillOpacity="0.6" />
              ))}

              {/* Lines */}
              {clientSeries.segments.map((seg, i) =>
                seg.linePath ? (
                  <path
                    key={`cl-${i}`}
                    d={seg.linePath}
                    fill="none"
                    stroke="#24966A"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                ) : seg.single ? (
                  <circle
                    key={`cs-${i}`}
                    cx={seg.single.x}
                    cy={seg.single.y}
                    r="4"
                    fill="#24966A"
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />
                ) : null,
              )}
              {clientSeries.bridges.map((b, i) => (
                <path
                  key={`clb-${i}`}
                  d={b.linePath}
                  fill="none"
                  stroke="#24966A"
                  strokeWidth="1.75"
                  strokeDasharray="4 4"
                  strokeOpacity="0.65"
                  strokeLinecap="round"
                />
              ))}
              {agencySeries.segments.map((seg, i) =>
                seg.linePath ? (
                  <path
                    key={`al-${i}`}
                    d={seg.linePath}
                    fill="none"
                    stroke="#FF8A35"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                ) : seg.single ? (
                  <circle
                    key={`as-${i}`}
                    cx={seg.single.x}
                    cy={seg.single.y}
                    r="4"
                    fill="#FF8A35"
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />
                ) : null,
              )}
              {agencySeries.bridges.map((b, i) => (
                <path
                  key={`alb-${i}`}
                  d={b.linePath}
                  fill="none"
                  stroke="#FF8A35"
                  strokeWidth="1.75"
                  strokeDasharray="4 4"
                  strokeOpacity="0.65"
                  strokeLinecap="round"
                />
              ))}

              {/* Hover Crosshair & Active Dots */}
              {activeIndex !== null && activeX !== null && (
                <g>
                  <line
                    x1={activeX}
                    x2={activeX}
                    y1={padT}
                    y2={baselineY}
                    stroke="#D1D5DB"
                    strokeWidth="1"
                    strokeDasharray="2 2"
                  />
                  {clientCoords[activeIndex] && (
                    <circle
                      cx={clientCoords[activeIndex]!.x}
                      cy={clientCoords[activeIndex]!.y}
                      r="4.5"
                      fill="#24966A"
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                  )}
                  {agencyCoords[activeIndex] && (
                    <circle
                      cx={agencyCoords[activeIndex]!.x}
                      cy={agencyCoords[activeIndex]!.y}
                      r="4.5"
                      fill="#FF8A35"
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                  )}
                </g>
              )}

              {/* X-axis Month Labels */}
              {series.map((pt, i) => {
                const show = i === 0 || i === series.length - 1 || i % labelStep === 0;
                if (!show) return null;
                const x =
                  series.length <= 1
                    ? padL + plotW / 2
                    : padL + (i / (series.length - 1)) * plotW;
                return (
                  <text
                    key={pt.monthKey}
                    x={x}
                    y={H - 5}
                    textAnchor={
                      series.length > 1 && i === 0
                        ? "start"
                        : series.length > 1 && i === series.length - 1
                          ? "end"
                          : "middle"
                    }
                    className="fill-[#78716C] text-[10px] font-medium"
                  >
                    {pt.label}
                  </text>
                );
              })}

              {/* Interactive Hover Hit Columns */}
              {series.map((pt, i) => {
                const sliceW = series.length <= 1 ? plotW : plotW / series.length;
                const xCenter =
                  series.length <= 1
                    ? padL + plotW / 2
                    : padL + (i / (series.length - 1)) * plotW;
                const hitX = series.length <= 1 ? padL : Math.max(padL, xCenter - sliceW / 2);
                const hitW =
                  series.length <= 1
                    ? plotW
                    : Math.min(W - padR - hitX, sliceW);
                return (
                  <rect
                    key={`hit-${pt.monthKey}`}
                    x={hitX}
                    y={padT}
                    width={Math.max(8, hitW)}
                    height={plotH}
                    fill="transparent"
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredIdx(i)}
                    onFocus={() => setHoveredIdx(i)}
                  />
                );
              })}
            </svg>

            {/* Floating Hover Tooltip */}
            {activePoint && activeX !== null && (
              <div
                style={{
                  left: `${Math.min(82, Math.max(18, (activeX / W) * 100))}%`,
                }}
                className="pointer-events-none absolute top-0 z-20 -translate-x-1/2 rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] px-3 py-2 text-[11px] shadow-none"
              >
                <p className="font-semibold text-[#1C1917]">{activePoint.label}</p>
                <div className="mt-1 space-y-0.5 tabular-nums">
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-1.5 text-[#78716C]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#24966A]" />
                      Client
                    </span>
                    <span className="font-semibold text-[#1C1917]">
                      {activePoint.costToClient === null ? "Not entered" : inr(activePoint.costToClient)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-1.5 text-[#78716C]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#FF8A35]" />
                      Agency
                    </span>
                    <span className="font-semibold text-[#1C1917]">
                      {activePoint.costToAgency === null ? "Not entered" : inr(activePoint.costToAgency)}
                    </span>
                  </div>
                </div>
                {(validAgencyCount === 1 && activePoint.costToAgency !== null) ||
                (validClientCount === 1 && activePoint.costToClient !== null) ? (
                  <p className="mt-1.5 max-w-[190px] border-t border-[#F3F4F6] pt-1 text-[10px] leading-snug text-[#78716C]">
                    {validAgencyCount === 1 && activePoint.costToAgency !== null
                      ? "Limited history: agency cost recorded in 1 month only."
                      : "Limited history: client cost recorded in 1 month only."}
                  </p>
                ) : null}
              </div>
            )}
          </div>
    );

    const incompleteWarning = isIncomplete && (
      <div className="border-t border-[#F3F4F6] pt-2.5 text-[11.5px] text-[#78716C]">
        <div className="flex items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-1.5 font-medium text-[#1C1917]">
            <svg
              className="h-3.5 w-3.5 shrink-0 text-[#A16207]"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <circle cx="8" cy="8" r="6.25" />
              <path d="M8 5.25v3.25M8 10.75h.01" />
            </svg>
            <span className="truncate">Financial data is incomplete</span>
          </span>
          <button
            type="button"
            onClick={() => setShowIncompleteDetails((v) => !v)}
            aria-expanded={showIncompleteDetails}
            className="shrink-0 font-medium text-[#78716C] underline-offset-2 hover:text-[#FB923C] hover:underline"
          >
            {showIncompleteDetails ? "Hide details" : "Details"}
          </button>
        </div>
        {showIncompleteDetails && (
          <p className="mt-1.5 leading-relaxed text-[#78716C]">
            {summary.missingPayout > 0 && (
              <span>
                {summary.missingPayout} {summary.missingPayout === 1 ? "deal" : "deals"} missing agency payout.{" "}
              </span>
            )}
            {summary.missingClientPrice > 0 && (
              <span>
                {summary.missingClientPrice} {summary.missingClientPrice === 1 ? "deal" : "deals"} missing client pricing.{" "}
              </span>
            )}
            Estimated profit and margin are calculated only from {summary.comparableDealCount}{" "}
            {summary.comparableDealCount === 1 ? "deal" : "deals"} with both figures entered.
          </p>
        )}
      </div>
    );

    if (mobileCompact) {
      return (
        <div className="mt-3.5 flex flex-1 flex-col gap-3.5">
          {/* 2. Profit and Margin Highlight */}
          <div className="grid grid-cols-2 divide-x divide-[#F3D5B5] rounded-[14px] bg-[#FFF2E6] p-4">
            <div className="min-w-0 pr-3">
              <p className="text-[11.5px] font-medium leading-tight text-[#526174]">
                {isIncomplete && hasComparableProfit
                  ? "Estimated comparable profit"
                  : "Estimated profit"}
              </p>
              <p
                className={`mt-1.5 break-words text-[22px] font-semibold leading-tight tracking-[-0.02em] tabular-nums ${profitColor}`}
              >
                {!hasComparableProfit
                  ? allPayoutsMissing
                    ? "Payouts missing"
                    : "Client fees missing"
                  : inr(summary.profit)}
              </p>
            </div>

            <div className="min-w-0 pl-3.5">
              <p className="text-[11.5px] font-medium leading-tight text-[#526174]">
                {isIncomplete && hasComparableProfit ? "Comparable margin" : "Profit margin"}
              </p>
              <p
                className={`mt-1.5 text-[22px] font-semibold leading-tight tracking-[-0.02em] tabular-nums ${marginColor}`}
              >
                {!hasComparableProfit || summary.profitPct === null ? "—" : `${summary.profitPct}%`}
              </p>
            </div>
          </div>

          {/* 3. Client and Agency Cost (two equal columns, no nested cards) */}
          <div className="grid grid-cols-2 divide-x divide-[#E5E7EB] bg-[#FFFFFF] py-1">
            <div className="min-w-0 pr-3">
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#526174]">
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-[#24966A]" />
                <span className="truncate">
                  {partialClient ? "Client cost (partial)" : "Client cost"}
                </span>
              </div>
              <p className="mt-1 break-words text-[17px] font-semibold tracking-[-0.015em] tabular-nums text-[#171717]">
                {allClientMissing ? "Not entered" : inr(summary.costToClient)}
              </p>
            </div>

            <div className="min-w-0 pl-3.5">
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#526174]">
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-[#FB923C]" />
                <span className="truncate">
                  {partialPayouts ? "Agency cost (partial)" : "Agency cost"}
                </span>
              </div>
              <p className="mt-1 break-words text-[17px] font-semibold tracking-[-0.015em] tabular-nums text-[#171717]">
                {allPayoutsMissing ? "Not entered" : inr(summary.costToAgency)}
              </p>
            </div>
          </div>

          {/* 4. Financial Data Warning */}
          {isIncomplete && (
            <div className="rounded-[8px] bg-[#FFFBEB] px-3 py-2 text-[11.5px]">
              <div className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-1.5 font-medium text-[#92400E]">
                  <svg
                    className="h-3.5 w-3.5 shrink-0 text-[#D97706]"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                    <path d="M12 9v4" />
                    <path d="M12 17h.01" />
                  </svg>
                  <span className="truncate">Financial data is incomplete</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowIncompleteDetails((v) => !v)}
                  aria-expanded={showIncompleteDetails}
                  className="shrink-0 font-semibold text-[#B45309] hover:underline"
                >
                  {showIncompleteDetails ? "Hide" : "Details"}
                </button>
              </div>
              {showIncompleteDetails && (
                <p className="mt-1.5 leading-relaxed text-[#78350F]">
                  {summary.missingPayout > 0 && (
                    <span>
                      {summary.missingPayout} {summary.missingPayout === 1 ? "deal" : "deals"} missing agency payout.{" "}
                    </span>
                  )}
                  {summary.missingClientPrice > 0 && (
                    <span>
                      {summary.missingClientPrice} {summary.missingClientPrice === 1 ? "deal" : "deals"} missing client pricing.{" "}
                    </span>
                  )}
                  Estimated profit and margin are calculated only from {summary.comparableDealCount}{" "}
                  {summary.comparableDealCount === 1 ? "deal" : "deals"} with both figures entered.
                </p>
              )}
            </div>
          )}

          {/* 5. Expandable Financial Details */}
          {series.length > 0 && (
            <div className="border-t border-[#F3F4F6] pt-1">
              <button
                type="button"
                onClick={() => {
                  setChartExpanded((v) => !v);
                  setHoveredIdx(null);
                }}
                aria-expanded={chartExpanded}
                className="flex min-h-[40px] w-full items-center justify-between gap-2 rounded-lg px-1 text-xs font-semibold text-[#FB923C] transition-colors active:bg-[#FFF7ED]"
              >
                <span>
                  {chartExpanded ? "Hide financial details" : "View financial details"}
                </span>
                <svg
                  className={`h-4 w-4 shrink-0 text-[#FB923C] transition-transform duration-200 ${
                    chartExpanded ? "rotate-180" : ""
                  }`}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>

              <AnimatePresence initial={false}>
                {chartExpanded && (
                  <motion.div
                    key="mobile-financial-chart"
                    initial={prefersReducedMotion ? { opacity: 1 } : { height: 0, opacity: 0 }}
                    animate={
                      prefersReducedMotion
                        ? { opacity: 1 }
                        : { height: "auto", opacity: 1 }
                    }
                    exit={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                    transition={{
                      duration: prefersReducedMotion ? 0 : 0.22,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className="overflow-hidden"
                  >
                    <div className="pt-2">{chartBlock}</div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="mt-3.5 flex flex-1 flex-col justify-between gap-3">
        {/* Top Prominent Amounts */}
        <div className="grid grid-cols-2 gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#78716C]">
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-[#24966A]" />
              <span className="truncate">
                {partialClient ? "Cost to Client (partial)" : "Cost to Client"}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xl font-semibold tracking-[-0.02em] tabular-nums text-[#1C1917] sm:text-[22px]">
              {allClientMissing ? "Not entered" : inr(summary.costToClient)}
            </p>
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#78716C]">
              <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-[#FF8A35]" />
              <span className="truncate">
                {partialPayouts ? "Cost to Agency (partial)" : "Cost to Agency"}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xl font-semibold tracking-[-0.02em] tabular-nums text-[#1C1917] sm:text-[22px]">
              {allPayoutsMissing ? "Not entered" : inr(summary.costToAgency)}
            </p>
          </div>
        </div>

        {/* Dual-Line Area Chart */}
        {chartBlock}

        {/* Comparable Profit & Margin Footer */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#E5E7EB] pt-3">
          <div>
            <p className="text-[11px] font-medium text-[#78716C]">
              {isIncomplete && hasComparableProfit
                ? "Estimated comparable profit"
                : "Estimated profit"}
            </p>
            <p className={`mt-0.5 text-sm font-semibold tabular-nums ${profitColor}`}>
              {!hasComparableProfit
                ? allPayoutsMissing
                  ? "Payouts missing"
                  : "Client fees missing"
                : inr(summary.profit)}
            </p>
          </div>

          <div className="text-right">
            <p className="text-[11px] font-medium text-[#78716C]">
              {isIncomplete && hasComparableProfit ? "Comparable margin" : "Profit margin"}
            </p>
            <p className={`mt-0.5 text-sm font-semibold tabular-nums ${marginColor}`}>
              {!hasComparableProfit || summary.profitPct === null ? "—" : `${summary.profitPct}%`}
            </p>
          </div>
        </div>

        {/* Incomplete Financial Data Warning */}
        {incompleteWarning}
      </div>
    );
  };

  return (
    <section
      className={
        mobileCompact
          ? "flex w-full flex-col rounded-[16px] border border-[#E5E7EB] bg-[#FFFFFF] p-4 font-sans shadow-none"
          : "flex w-full flex-col rounded-[18px] border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-none"
      }
    >
      {mobileCompact ? (
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[16px] font-semibold text-[#171717]">
            Financial overview
          </h2>
          <select
            aria-label="Financial overview period"
            value={period}
            onChange={(e) => {
              setPeriod(e.target.value as FinancialPerformancePeriod);
              setHoveredIdx(null);
            }}
            className="min-h-[36px] max-w-[140px] shrink-0 rounded-[10px] border border-[#E5E7EB] bg-[#FFFFFF] px-2.5 text-xs font-medium text-[#171717] focus:border-[#FB923C] focus:outline-none"
          >
            {PERIODS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-[#1C1917]">
            Financial Performance
          </h2>
          <div
            role="group"
            aria-label="Financial performance period"
            className="inline-flex flex-wrap rounded-[10px] border border-[#E5E7EB] bg-[#F9FBFA] p-0.5"
          >
            {PERIODS.map((p) => {
              const active = period === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => {
                    setPeriod(p.key);
                    setHoveredIdx(null);
                  }}
                  aria-pressed={active}
                  className={`rounded-[8px] px-2 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? "bg-[#FFFFFF] text-[#1C1917]"
                      : "text-[#78716C] hover:text-[#1C1917]"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {renderBody()}
    </section>
  );
}
