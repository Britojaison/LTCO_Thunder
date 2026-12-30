"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CopyButton } from "@/components/ui/copy-button";
import { compact, pct } from "@/lib/format";
import {
  classifyAndRankReels,
  QUADRANT_META,
  QUADRANT_ORDER,
  type QuadrantSummary,
  type RankedReel,
  type ReelQuadrant,
  type ReelSortKey,
} from "@/lib/reels-ranking";
import {
  defaultWorkspaceReelSyncState,
  formatIstScheduleLabel,
  type WorkspaceReelSyncState,
} from "@/lib/reels-sync-schedule";
import type { ReelsDirectoryData } from "@/lib/services/reels";
import { MobileReelsView } from "./mobile-reels-view";

function ReelThumbnail({
  thumbnailUrl,
  influencerId,
  name,
}: {
  thumbnailUrl: string | null;
  influencerId: string;
  name: string;
}) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => Array.from(part)[0] ?? "")
      .join("")
      .toUpperCase() || "?";

  const src =
    thumbnailUrl && !thumbFailed
      ? thumbnailUrl
      : !avatarFailed
        ? `/api/influencers/${influencerId}/cover`
        : null;

  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        onError={() => {
          if (thumbnailUrl && !thumbFailed) setThumbFailed(true);
          else setAvatarFailed(true);
        }}
        className="h-12 w-10 shrink-0 rounded-lg border border-[#E4E4E7] object-cover"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-12 w-10 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-xs font-semibold text-amber-800"
    >
      {initials}
    </span>
  );
}

function scoreBadgeCls(score: number): string {
  if (score >= 75) return "border-emerald-200 bg-emerald-50 text-emerald-800";
  if (score >= 50) return "border-amber-200 bg-amber-50 text-amber-800";
  if (score >= 25) return "border-[#E4E4E7] bg-[#F4F4F5] text-[#3F3F46]";
  return "border-rose-200 bg-rose-50 text-rose-800";
}

function QuadrantScatterMatrix({
  reels,
  viewsThresholds,
  likesThresholds,
}: {
  reels: RankedReel[];
  viewsThresholds: { low: number | null; high: number | null };
  likesThresholds: { low: number | null; high: number | null };
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const plottable = reels.filter((r) => r.views !== null && r.likes !== null);
  if (plottable.length === 0) {
    return (
      <div className="rounded-xl border border-[#E4E4E7] bg-[#F8F9FB] p-6 text-center text-xs text-[#71717A]">
        No reels with both views and likes metrics in this selection to plot.
      </div>
    );
  }

  const width = 760;
  const height = 270;
  const padL = 56;
  const padR = 24;
  const padT = 20;
  const padB = 38;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const maxViews = Math.max(1, ...plottable.map((r) => r.views ?? 0));
  const maxLikes = Math.max(1, ...plottable.map((r) => r.likes ?? 0));

  const xOf = (v: number) => padL + (v / maxViews) * innerW;
  const yOf = (l: number) => padT + innerH - (l / maxLikes) * innerH;

  const hovered = plottable.find((r) => r.id === hoveredId) ?? null;

  return (
    <div className="rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#18181B]">Views vs. Likes Quadrant Matrix</h3>
          <p className="text-xs text-[#71717A]">
            Showing {plottable.length} reel{plottable.length === 1 ? "" : "s"} · Hover a point for details
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#3F3F46]">
          {QUADRANT_ORDER.map((q) => (
            <span key={q} className="inline-flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${QUADRANT_META[q].dotCls}`} />
              {QUADRANT_META[q].label}
            </span>
          ))}
        </div>
      </div>

      <div className="relative w-full overflow-hidden">
        <svg viewBox={`0 0 ${width} ${height}`} className="h-64 w-full" role="img" aria-label="Reels views vs likes scatter plot">
          {/* Axes */}
          <line x1={padL} y1={padT + innerH} x2={padL + innerW} y2={padT + innerH} stroke="rgba(255,255,255,0.14)" />
          <line x1={padL} y1={padT} x2={padL} y2={padT + innerH} stroke="rgba(255,255,255,0.14)" />

          {/* Threshold lines */}
          {viewsThresholds.high !== null && viewsThresholds.high > 0 && (
            <line
              x1={xOf(viewsThresholds.high)}
              y1={padT}
              x2={xOf(viewsThresholds.high)}
              y2={padT + innerH}
              stroke="rgba(255,255,255,0.16)"
              strokeDasharray="4 4"
            />
          )}
          {viewsThresholds.low !== null &&
            viewsThresholds.low !== viewsThresholds.high &&
            viewsThresholds.low > 0 && (
              <line
                x1={xOf(viewsThresholds.low)}
                y1={padT}
                x2={xOf(viewsThresholds.low)}
                y2={padT + innerH}
                stroke="rgba(255,255,255,0.12)"
                strokeDasharray="4 4"
              />
            )}
          {likesThresholds.high !== null && likesThresholds.high > 0 && (
            <line
              x1={padL}
              y1={yOf(likesThresholds.high)}
              x2={padL + innerW}
              y2={yOf(likesThresholds.high)}
              stroke="rgba(255,255,255,0.16)"
              strokeDasharray="4 4"
            />
          )}
          {likesThresholds.low !== null &&
            likesThresholds.low !== likesThresholds.high &&
            likesThresholds.low > 0 && (
              <line
                x1={padL}
                y1={yOf(likesThresholds.low)}
                x2={padL + innerW}
                y2={yOf(likesThresholds.low)}
                stroke="rgba(255,255,255,0.12)"
                strokeDasharray="4 4"
              />
            )}

          {/* Axis labels */}
          <text x={padL + innerW / 2} y={height - 8} textAnchor="middle" fill="#a1a1aa" fontSize="11">
            Views (max {compact(maxViews)})
          </text>
          <text
            x={14}
            y={padT + innerH / 2}
            textAnchor="middle"
            fill="#a1a1aa"
            fontSize="11"
            transform={`rotate(-90 14 ${padT + innerH / 2})`}
          >
            Likes (max {compact(maxLikes)})
          </text>

          {/* Points */}
          {plottable.map((r) => {
            const cx = xOf(r.views ?? 0);
            const cy = yOf(r.likes ?? 0);
            const isHovered = r.id === hoveredId;
            return (
              <circle
                key={r.id}
                cx={cx}
                cy={cy}
                r={isHovered ? 7 : 5}
                fill={QUADRANT_META[r.quadrant].colorHex}
                fillOpacity={isHovered ? 1 : 0.82}
                stroke={isHovered ? "#ffffff" : "#111216"}
                strokeWidth={isHovered ? 2 : 1.2}
                className="cursor-pointer transition-all"
                onMouseEnter={() => setHoveredId(r.id)}
                onMouseLeave={() => setHoveredId(null)}
              />
            );
          })}
        </svg>

        {hovered && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-3 py-2 text-xs text-[#18181B]">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-[#18181B]">
                {hovered.handle ? `@${hovered.handle}` : hovered.influencerName}
              </span>
              <span className="text-[#71717A]">· {hovered.campaignName}</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 tabular-nums">
              <span>Views: <strong>{compact(hovered.views)}</strong></span>
              <span>Likes: <strong>{compact(hovered.likes)}</strong></span>
              <span>Score: <strong>{hovered.score}</strong></span>
              <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${QUADRANT_META[hovered.quadrant].badgeCls}`}>
                {QUADRANT_META[hovered.quadrant].label}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function QuadrantSummaryInfoPopover({
  summaries,
  activeQuadrant,
  onSelectQuadrant,
}: {
  summaries: QuadrantSummary[];
  activeQuadrant?: ReelQuadrant | "";
  onSelectQuadrant?: (q: ReelQuadrant | null) => void;
}) {
  return (
    <div className="group relative inline-flex items-center">
      <button
        type="button"
        aria-label="Quadrant summary breakdown"
        title="Quadrant summary breakdown"
        className={`inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors ${
          activeQuadrant
            ? "bg-[#FA7929]/20 text-[#FDBA74]"
            : "text-[#71717A] hover:bg-[#F4F4F5] hover:text-[#18181B]"
        }`}
      >
        <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <path d="M12 16v-4M12 8h.01" />
        </svg>
      </button>

      <div className="pointer-events-none absolute right-0 top-full z-50 mt-2 w-[340px] rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-3 opacity-0 shadow-2xl backdrop-blur-md transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 sm:w-[420px]">
        <div className="mb-2 flex items-center justify-between px-1 text-[11px] font-semibold uppercase tracking-wider text-[#71717A]">
          <span>Quadrant Summary</span>
          {activeQuadrant && onSelectQuadrant && (
            <button
              type="button"
              onClick={() => onSelectQuadrant(null)}
              className="text-[#FA7929] normal-case tracking-normal hover:underline"
            >
              Show all
            </button>
          )}
        </div>
        <div className="divide-y divide-[#E4E4E7]">
          {summaries.map((s) => {
            const active = activeQuadrant === s.quadrant;
            const meta = QUADRANT_META[s.quadrant];
            return (
              <button
                key={s.quadrant}
                type="button"
                onClick={() => onSelectQuadrant?.(active ? null : s.quadrant)}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-left transition-colors ${
                  active ? "bg-[#FA7929]/12" : "hover:bg-[#F8F9FB]"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#18181B]">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${meta.dotCls}`} />
                    <span>{s.label}</span>
                  </div>
                  <p className="mt-0.5 pl-4 text-[11px] text-[#71717A]">{s.description}</p>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <span className="inline-flex rounded-full bg-[#F4F4F5] px-2 py-0.5 text-[11px] font-semibold text-[#18181B]">
                    {s.count}
                  </span>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-[#71717A]">
                    <span>Views: <strong className="text-[#18181B]">{compact(s.avgViews)}</strong></span>
                    <span>Likes: <strong className="text-[#18181B]">{compact(s.avgLikes)}</strong></span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const controlCls =
  "h-9 rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-3 text-xs font-medium text-[#18181B] focus:border-[#FA7929] focus:outline-none";

const REELS_VIEW_STORAGE_KEY = "thunder:reels-view";
type ReelsViewMode = "list" | "cards";

function subscribeReelsView(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener("thunder:reels-view", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("thunder:reels-view", callback);
  };
}

function getReelsViewSnapshot(): ReelsViewMode {
  try {
    const saved = window.localStorage.getItem(REELS_VIEW_STORAGE_KEY);
    return saved === "cards" ? "cards" : "list";
  } catch {
    return "list";
  }
}

function getReelsViewServerSnapshot(): ReelsViewMode {
  return "list";
}

const SYNC_STATUS_LABELS: Record<WorkspaceReelSyncState["status"], string> = {
  scheduled: "Scheduled",
  syncing: "Synchronizing",
  up_to_date: "Up to date",
  partially_synced: "Partially synced",
  rate_limited: "Rate limited",
  retry_pending: "Retry pending",
  failed: "Sync failed",
  sync_overdue: "Sync overdue",
};

function AutoSyncStatusBadge({
  syncState,
  isClosedCampaign,
  finalSyncPending,
  lastSyncedIso,
  open,
  onOpen,
  onScheduleClose,
  onToggle,
}: {
  syncState: WorkspaceReelSyncState;
  isClosedCampaign?: boolean;
  finalSyncPending?: boolean;
  lastSyncedIso: string | null;
  open: boolean;
  onOpen: () => void;
  onScheduleClose: () => void;
  onToggle: () => void;
}) {
  const effectiveStatus = isClosedCampaign
    ? finalSyncPending
      ? "retry_pending"
      : "up_to_date"
    : syncState.paused
      ? "rate_limited"
      : syncState.status;

  const dotCls =
    effectiveStatus === "syncing"
      ? "bg-[#2563EB]"
      : effectiveStatus === "rate_limited" ||
          effectiveStatus === "retry_pending" ||
          effectiveStatus === "partially_synced"
        ? "bg-[#D97706]"
        : effectiveStatus === "failed" || effectiveStatus === "sync_overdue"
          ? "bg-[#DC2626]"
          : "bg-[#15803D]";

  const badgeCls =
    effectiveStatus === "syncing"
      ? "border-blue-200 bg-blue-50/90 text-blue-800"
      : effectiveStatus === "rate_limited" ||
          effectiveStatus === "retry_pending" ||
          effectiveStatus === "partially_synced"
        ? "border-amber-200 bg-amber-50/90 text-amber-800"
        : effectiveStatus === "failed" || effectiveStatus === "sync_overdue"
          ? "border-rose-200 bg-rose-50/90 text-rose-800"
          : "border-emerald-200 bg-emerald-50/90 text-emerald-800";

  const statusLabel = isClosedCampaign
    ? finalSyncPending
      ? "Final sync pending"
      : "Sync completed"
    : syncState.paused
      ? "Paused"
      : SYNC_STATUS_LABELS[syncState.status];

  const awaiting = syncState.pendingCount + syncState.failedCount;
  const pctDone =
    syncState.totalEligible > 0
      ? Math.round((syncState.processedCount / syncState.totalEligible) * 100)
      : 0;

  return (
    <div
      className="relative inline-flex"
      onMouseEnter={onOpen}
      onMouseLeave={onScheduleClose}
      onFocus={onOpen}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          onScheduleClose();
        }
      }}
    >
      <button
        type="button"
        aria-label="Automatic Reels synchronization status"
        aria-expanded={open}
        onClick={onToggle}
        className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-xs font-medium ${badgeCls}`}
      >
        <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${dotCls}`} />
        <span>
          {isClosedCampaign
            ? finalSyncPending
              ? "Final sync pending"
              : "Sync completed"
            : "Auto Sync"}
        </span>
      </button>

      <div
        role="region"
        aria-label="Auto Sync details"
        className={`absolute right-0 top-full z-50 mt-2 w-[310px] max-w-[calc(100vw-2rem)] origin-top-right rounded-xl border border-[#DCE5EF] bg-[#FFFFFF] p-3.5 text-xs text-[#1C2430] shadow-xl transition-all duration-150 ease-out ${
          open
            ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
            : "pointer-events-none -translate-y-1 scale-[0.98] opacity-0"
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-[#EDF3F9] pb-2">
          <span className="font-semibold text-[#1C2430]">Synchronization Status</span>
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${badgeCls}`}>
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${dotCls}`} />
            {statusLabel}
          </span>
        </div>

        <dl className="mt-2.5 space-y-1.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#526174]">Last successful sync</dt>
            <dd className="font-medium text-[#1C2430]">{formatIstScheduleLabel(lastSyncedIso)}</dd>
          </div>
          {!isClosedCampaign && (
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[#526174]">Next scheduled sync</dt>
              <dd className="font-medium text-[#1C2430]">
                {syncState.paused ? "Paused" : formatIstScheduleLabel(syncState.nextRunAt)}
              </dd>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[#526174]">Progress</dt>
            <dd className="font-medium text-[#1C2430]">
              {getSyncSummaryMessage(syncState, isClosedCampaign, finalSyncPending)}
            </dd>
          </div>
        </dl>

        {syncState.status === "syncing" && syncState.totalEligible > 0 && (
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#EDF3F9]">
            <div
              className="h-full rounded-full bg-[#2563EB] transition-all duration-150"
              style={{ width: `${pctDone}%` }}
            />
          </div>
        )}

        {(awaiting > 0 || syncState.rateLimitUntil) && (
          <div className="mt-2.5 border-t border-[#EDF3F9] pt-2 text-[11px] text-[#526174]">
            {syncState.rateLimitUntil && (
              <p>
                Cooldown active until{" "}
                <strong className="font-medium text-[#1C2430]">
                  {formatIstScheduleLabel(syncState.rateLimitUntil)}
                </strong>
                .
              </p>
            )}
            {awaiting > 0 && (
              <p className="mt-0.5">
                {syncState.pendingCount} pending · {syncState.failedCount} failed (automatic retry queued).
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function getSyncSummaryMessage(
  syncState: WorkspaceReelSyncState,
  isClosedCampaign?: boolean,
  finalSyncPending?: boolean,
): string {
  if (isClosedCampaign) {
    return finalSyncPending ? "Final sync pending" : "Sync completed";
  }
  if (syncState.paused) {
    return "Sync paused by administrator";
  }
  if (syncState.status === "syncing") {
    return `Syncing ${syncState.processedCount} of ${syncState.totalEligible} eligible Reels`;
  }
  if (syncState.status === "sync_overdue") {
    return "Scheduled 9:00 AM IST sync overdue · Recovery pending";
  }
  if (syncState.status === "rate_limited") {
    return "Sync paused · Automatic retry scheduled";
  }
  const awaiting = syncState.pendingCount + syncState.failedCount;
  if (
    awaiting > 0 ||
    syncState.status === "partially_synced" ||
    syncState.status === "retry_pending" ||
    syncState.status === "failed"
  ) {
    return `${syncState.updatedCount} updated · ${awaiting} awaiting retry`;
  }
  if (syncState.status === "scheduled" && !syncState.lastSuccessAt) {
    return "Scheduled for 9:00 AM IST";
  }
  return "All Reels up to date";
}

export function ReelsClient({
  data,
  lockedCampaignId,
  campaignStatus,
  emptyStateMessage,
}: {
  data: ReelsDirectoryData;
  lockedCampaignId?: string;
  campaignStatus?: string;
  emptyStateMessage?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const brandId = lockedCampaignId ? "" : (searchParams.get("brand") ?? "");
  const campaignId = lockedCampaignId ?? (searchParams.get("campaign") ?? "");
  const influencerId = searchParams.get("influencer") ?? "";
  const quadrantParam = (searchParams.get("quadrant") ?? "") as ReelQuadrant | "";
  const sortParam = (searchParams.get("sort") ?? "score_desc") as ReelSortKey;
  const showMatrix = searchParams.get("matrix") === "1";
  const urlView = searchParams.get("view");

  const [openPopover, setOpenPopover] = useState<"autosync" | "methodology" | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const toolbarActionsRef = useRef<HTMLDivElement | null>(null);

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const openHoverPopover = (which: "autosync" | "methodology") => {
    clearCloseTimer();
    setOpenPopover(which);
  };

  const scheduleClosePopover = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpenPopover(null);
    }, 120);
  };

  useEffect(() => {
    if (!openPopover) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenPopover(null);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (toolbarActionsRef.current && !toolbarActionsRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, [openPopover]);

  useEffect(() => () => clearCloseTimer(), []);

  const syncState = data.syncState ?? defaultWorkspaceReelSyncState();
  const lastSyncedIso = syncState.lastSuccessAt ?? data.lastSyncedAt ?? null;
  const isClosedCampaign =
    campaignStatus === "completed" || campaignStatus === "archived";
  const finalSyncPending = Boolean(isClosedCampaign && data.finalSyncPending);

  const storedView = useSyncExternalStore(
    subscribeReelsView,
    getReelsViewSnapshot,
    getReelsViewServerSnapshot,
  );
  const viewMode: ReelsViewMode =
    urlView === "cards" || urlView === "list" ? urlView : storedView;

  const updateParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (!v) next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const handleViewChange = (nextView: ReelsViewMode) => {
    try {
      window.localStorage.setItem(REELS_VIEW_STORAGE_KEY, nextView);
      window.dispatchEvent(new Event("thunder:reels-view"));
    } catch {
      // Ignore storage access errors
    }
    updateParams({ view: nextView === "cards" ? "cards" : null });
  };

  const availableCampaigns = useMemo(() => {
    if (!brandId) return data.campaigns;
    return data.campaigns.filter((c) => c.brandId === brandId);
  }, [data.campaigns, brandId]);

  const effectiveCampaignId = useMemo(() => {
    if (!campaignId) return "";
    return availableCampaigns.some((c) => c.id === campaignId) ? campaignId : "";
  }, [availableCampaigns, campaignId]);

  // Step 1: Scope dataset by Brand / Campaign / IG Profile
  const scopedReels = useMemo(() => {
    return data.reels.filter((r) => {
      if (brandId && r.brandId !== brandId) return false;
      if (effectiveCampaignId && r.campaignId !== effectiveCampaignId) return false;
      if (influencerId && r.influencerId !== influencerId) return false;
      return true;
    });
  }, [data.reels, brandId, effectiveCampaignId, influencerId]);

  // Step 2: Classify & score relative to the active scoped dataset
  const { ranked, summaries, viewsThresholds, likesThresholds } = useMemo(
    () => classifyAndRankReels(scopedReels),
    [scopedReels],
  );

  // Step 3: Filter by Quadrant and apply Sort
  const validQuadrant = QUADRANT_ORDER.includes(quadrantParam as ReelQuadrant)
    ? (quadrantParam as ReelQuadrant)
    : "";

  const displayedReels = useMemo(() => {
    const filtered = validQuadrant ? ranked.filter((r) => r.quadrant === validQuadrant) : ranked;
    const copy = [...filtered];
    switch (sortParam) {
      case "score_asc":
        copy.sort((a, b) => a.score - b.score || (a.views ?? 0) - (b.views ?? 0));
        break;
      case "views":
        copy.sort((a, b) => (b.views ?? -1) - (a.views ?? -1) || b.score - a.score);
        break;
      case "likes":
        copy.sort((a, b) => (b.likes ?? -1) - (a.likes ?? -1) || b.score - a.score);
        break;
      case "er":
        copy.sort((a, b) => (b.engagementRate ?? -1) - (a.engagementRate ?? -1) || b.score - a.score);
        break;
      case "score_desc":
      default:
        copy.sort((a, b) => a.rank - b.rank);
        break;
    }
    return copy;
  }, [ranked, validQuadrant, sortParam]);

  const hasFilters = Boolean((!lockedCampaignId && (brandId || effectiveCampaignId)) || influencerId || validQuadrant);

  return (
    <>
      <MobileReelsView
        data={data}
        displayedReels={displayedReels}
        lockedCampaignId={lockedCampaignId}
        brandId={brandId}
        campaignId={effectiveCampaignId}
        influencerId={influencerId}
        quadrant={validQuadrant}
        sortParam={sortParam}
        viewMode={viewMode}
        showMatrix={showMatrix}
        syncState={syncState}
        isClosedCampaign={isClosedCampaign}
        finalSyncPending={finalSyncPending}
        lastSyncedIso={lastSyncedIso}
        syncSummaryMessage={getSyncSummaryMessage(syncState, isClosedCampaign, finalSyncPending)}
        viewsMethod={viewsThresholds.method}
        onUpdateParams={updateParams}
        onViewChange={handleViewChange}
        matrixSlot={
          <QuadrantScatterMatrix
            reels={displayedReels}
            viewsThresholds={viewsThresholds}
            likesThresholds={likesThresholds}
          />
        }
      />

      <div className="hidden space-y-4 md:block">
      {/* Top Control Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-3.5 shadow-none">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          {!lockedCampaignId && (
            <>
              <select
                aria-label="Filter by brand"
                value={brandId}
                onChange={(e) => {
                  const nextBrand = e.target.value || null;
                  updateParams({ brand: nextBrand, campaign: null });
                }}
                className={`${controlCls} min-w-[140px] max-w-[190px]`}
              >
                <option value="">All Brands</option>
                {data.brands.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>

              <select
                aria-label="Filter by campaign"
                value={effectiveCampaignId}
                onChange={(e) => updateParams({ campaign: e.target.value || null })}
                className={`${controlCls} min-w-[160px] max-w-[220px]`}
              >
                <option value="">All Campaigns</option>
                {availableCampaigns.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </>
          )}

          <select
            aria-label="Filter by Instagram profile"
            value={influencerId}
            onChange={(e) => updateParams({ influencer: e.target.value || null })}
            className={`${controlCls} min-w-[160px] max-w-[210px]`}
          >
            <option value="">All Profiles</option>
            {data.influencers.map((inf) => (
              <option key={inf.id} value={inf.id}>
                {inf.handle ? `@${inf.handle}` : inf.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by performance quadrant"
            value={validQuadrant}
            onChange={(e) => updateParams({ quadrant: e.target.value || null })}
            className={`${controlCls} min-w-[165px] max-w-[205px]`}
          >
            <option value="">All Quadrants</option>
            {QUADRANT_ORDER.map((q) => (
              <option key={q} value={q}>{QUADRANT_META[q].label}</option>
            ))}
          </select>

          <select
            aria-label="Sort reels by"
            value={sortParam}
            onChange={(e) => updateParams({ sort: e.target.value === "score_desc" ? null : e.target.value })}
            className={`${controlCls} min-w-[190px] max-w-[240px]`}
          >
            <option value="score_desc">Performance Score: High → Low</option>
            <option value="score_asc">Performance Score: Low → High</option>
            <option value="views">Views: High → Low</option>
            <option value="likes">Likes: High → Low</option>
            <option value="er">Engagement Rate: High → Low</option>
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() => updateParams({ brand: null, campaign: null, influencer: null, quadrant: null })}
              className="text-xs font-medium text-[#FA7929] underline underline-offset-2 hover:opacity-80"
            >
              Clear filters
            </button>
          )}
        </div>

        <div ref={toolbarActionsRef} className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Reels view mode"
            className="inline-flex h-9 items-center gap-0.5 rounded-xl border border-[#DCE5EF] bg-[#F8FAFC] p-0.5 shadow-[inset_0_1px_1px_rgba(255,255,255,0.85)]"
          >
            <button
              type="button"
              aria-pressed={viewMode === "list"}
              onClick={() => handleViewChange("list")}
              className={`inline-flex h-7.5 items-center gap-1.5 rounded-[9px] px-2.5 text-xs font-medium transition-all ${
                viewMode === "list"
                  ? "bg-white text-[#1C2430] shadow-[0_1px_3px_rgba(28,36,48,0.10),inset_0_1px_0_rgba(255,255,255,0.9)]"
                  : "text-[#526174] hover:text-[#1C2430]"
              }`}
            >
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
              </svg>
              <span>List</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "cards"}
              onClick={() => handleViewChange("cards")}
              className={`inline-flex h-7.5 items-center gap-1.5 rounded-[9px] px-2.5 text-xs font-medium transition-all ${
                viewMode === "cards"
                  ? "bg-white text-[#1C2430] shadow-[0_1px_3px_rgba(28,36,48,0.10),inset_0_1px_0_rgba(255,255,255,0.9)]"
                  : "text-[#526174] hover:text-[#1C2430]"
              }`}
            >
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect width="7" height="7" x="3" y="3" rx="1" />
                <rect width="7" height="7" x="14" y="3" rx="1" />
                <rect width="7" height="7" x="14" y="14" rx="1" />
                <rect width="7" height="7" x="3" y="14" rx="1" />
              </svg>
              <span>Cards</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => updateParams({ matrix: showMatrix ? null : "1" })}
            className={`h-9 rounded-lg border px-3 text-xs font-medium transition-colors ${
              showMatrix
                ? "border-[#FF7A1A]/40 bg-[#FFF3E8] text-[#F06B0C]"
                : "border-[#E4E4E7] bg-[#F8F9FB] text-[#18181B] hover:bg-[#F4F4F5]"
            }`}
          >
            {showMatrix ? "Hide Quadrant Matrix" : "Quadrant Matrix"}
          </button>

          <AutoSyncStatusBadge
            syncState={syncState}
            isClosedCampaign={isClosedCampaign}
            finalSyncPending={finalSyncPending}
            lastSyncedIso={lastSyncedIso}
            open={openPopover === "autosync"}
            onOpen={() => openHoverPopover("autosync")}
            onScheduleClose={scheduleClosePopover}
            onToggle={() => {
              clearCloseTimer();
              setOpenPopover((prev) => (prev === "autosync" ? null : "autosync"));
            }}
          />

          <div
            className="relative inline-flex"
            onMouseEnter={() => openHoverPopover("methodology")}
            onMouseLeave={scheduleClosePopover}
            onFocus={() => openHoverPopover("methodology")}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                scheduleClosePopover();
              }
            }}
          >
            <button
              type="button"
              onClick={() => {
                clearCloseTimer();
                setOpenPopover((prev) => (prev === "methodology" ? null : "methodology"));
              }}
              aria-expanded={openPopover === "methodology"}
              title="How scoring & quadrants work"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-3 text-xs font-medium text-[#3F3F46] transition-colors hover:bg-[#F4F4F5] hover:text-[#18181B]"
            >
              Methodology
            </button>

            <div
              role="region"
              aria-label="Scoring and quadrant methodology"
              className={`absolute right-0 top-full z-50 mt-2 w-[340px] max-w-[calc(100vw-2rem)] origin-top-right rounded-xl border border-[#DCE5EF] bg-[#FFFFFF] p-3.5 text-xs leading-relaxed text-[#3F3F46] shadow-xl transition-all duration-150 ease-out sm:w-[390px] ${
                openPopover === "methodology"
                  ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
                  : "pointer-events-none -translate-y-1 scale-[0.98] opacity-0"
              }`}
            >
              <strong className="text-[#18181B]">Adaptive Classification:</strong>{" "}
              Performance Scores (0–100) combine weighted percentiles of <strong>Views (45%)</strong>,{" "}
              <strong>Likes (35%)</strong>, and <strong>Engagement Rate (20%)</strong>. Quadrant thresholds adapt to the
              currently selected brand/campaign/profile dataset using{" "}
              {viewsThresholds.method === "median"
                ? "median splits (small sample fallback for fewer than 6 reels)"
                : "top and bottom tertiles (P33 / P67)"}
              .
            </div>
          </div>

          <QuadrantSummaryInfoPopover
            summaries={summaries}
            activeQuadrant={validQuadrant}
            onSelectQuadrant={(q) => updateParams({ quadrant: q })}
          />
        </div>

        <div className="flex w-full flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-2.5 text-[11px] text-[#526174]">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Last synced:{" "}
              <strong className="font-medium text-[#1C2430]">
                {formatIstScheduleLabel(lastSyncedIso)}
              </strong>
            </span>
            {!isClosedCampaign && (
              <span>
                Next sync:{" "}
                <strong className="font-medium text-[#1C2430]">
                  {formatIstScheduleLabel(syncState.nextRunAt)}
                </strong>
              </span>
            )}
          </div>
          <span className="font-medium text-[#1C2430]">
            {getSyncSummaryMessage(syncState, isClosedCampaign, finalSyncPending)}
          </span>
        </div>
      </div>

      {/* Optional Scatter Matrix */}
      {showMatrix && (
        <QuadrantScatterMatrix
          reels={displayedReels}
          viewsThresholds={viewsThresholds}
          likesThresholds={likesThresholds}
        />
      )}

      {/* Ranked Reels View (List or Card Gallery) */}
      {displayedReels.length === 0 ? (
        <div className="rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] p-10 text-center">
          <p className="text-sm font-medium text-[#18181B]">
            {data.reels.length === 0 && emptyStateMessage
              ? emptyStateMessage
              : "No campaign reels match the current filters."}
          </p>
          <p className="mt-1 text-xs text-[#71717A]">
            {data.reels.length === 0
              ? "Add reel links and metric snapshots inside a campaign deal to see ranked performance here."
              : "Try clearing one or more filters to view all reels."}
          </p>
        </div>
      ) : viewMode === "cards" ? (
        <ReelsCardGrid reels={displayedReels} hideBrandCampaign={Boolean(lockedCampaignId)} />
      ) : (
        <ReelsRankedTable reels={displayedReels} hideBrandCampaign={Boolean(lockedCampaignId)} />
      )}
      </div>
    </>
  );
}

export function ReelCard({
  reel,
  hideBrandCampaign = false,
  internalHref,
}: {
  reel: RankedReel;
  hideBrandCampaign?: boolean;
  internalHref?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const meta = QUADRANT_META[reel.quadrant];
  const hasCover = Boolean(reel.thumbnailUrl && !imgFailed);

  const thumbnailContent = (
    <>
      {hasCover ? (
        <>
          {!imgLoaded && (
            <div
              aria-hidden="true"
              className="absolute inset-0 animate-pulse bg-gradient-to-br from-[#F1F5F9] via-[#E8EEF5] to-[#DCE5EF]"
            />
          )}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={reel.thumbnailUrl!}
            alt={reel.handle ? `Reel by @${reel.handle}` : `Reel by ${reel.influencerName}`}
            loading="lazy"
            decoding="async"
            onLoad={() => setImgLoaded(true)}
            onError={() => setImgFailed(true)}
            className={`h-full w-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.02] ${
              imgLoaded ? "opacity-100" : "opacity-0"
            }`}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#1C2430]/55 via-[#1C2430]/15 to-transparent"
          />
        </>
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#F8FAFC] via-[#F1F5F9] to-[#E8EEF5] px-3 text-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-full border border-[#DCE5EF] bg-white/90 text-[#526174]">
            <svg className="h-4.5 w-4.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z" />
              <path d="m6.2 5.3 3.1 3.9" />
              <path d="m12.4 3.4 3.1 4" />
              <path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
            </svg>
          </span>
          <span className="text-[11px] font-medium text-[#526174]">No Reel preview</span>
        </div>
      )}

      {/* Top-left Rank Badge */}
      <span className="absolute left-2.5 top-2.5 inline-flex items-center rounded-full bg-[#1C2430]/80 px-2 py-0.5 text-[11px] font-bold tabular-nums text-white backdrop-blur-sm">
        #{reel.rank}
      </span>

      {/* Top-right Performance Score Badge */}
      <span
        title="Normalized Performance Score (0-100)"
        className={`absolute right-2.5 top-2.5 inline-flex min-w-[2rem] justify-center rounded-full border px-2 py-0.5 text-[11px] font-bold tabular-nums backdrop-blur-sm ${scoreBadgeCls(reel.score)}`}
      >
        {reel.score}
      </span>
    </>
  );

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-[16px] border border-[#E5E7EB] bg-[#FFFFFF] shadow-none transition-colors duration-200 hover:border-[#D1D5DB] active:scale-[0.99]">
      {/* Vertical 9:16 Cover Area */}
      {internalHref ? (
        <div className="relative block aspect-[9/16] w-full overflow-hidden bg-[#F1F5F9]">
          {thumbnailContent}
          <a
            href={reel.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            aria-label={`Open Instagram Reel by ${reel.handle ? `@${reel.handle}` : reel.influencerName}`}
            title="Open on Instagram"
            className="absolute bottom-2.5 right-2.5 z-20 inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/30 bg-[#171717]/65 text-white shadow-sm backdrop-blur-sm transition hover:bg-[#FB923C] active:scale-95"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="4" />
              <path d="M3 9h18" />
              <path d="M9 3l2.5 6M15 3l2.5 6" />
              <polygon points="10.5 12.5 15.5 15.2 10.5 18 10.5 12.5" fill="currentColor" stroke="none" />
            </svg>
          </a>
        </div>
      ) : (
        <a
          href={reel.url}
          target="_blank"
          rel="noreferrer"
          title={`Open Reel by ${reel.handle ? `@${reel.handle}` : reel.influencerName}`}
          className="relative block aspect-[9/16] w-full overflow-hidden bg-[#F1F5F9]"
        >
          {thumbnailContent}

          {/* Subtle Open Reel Affordance */}
          <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-[#1C2430]/75 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm transition-colors group-hover:bg-[#FF7A1A]">
            <span>Open Reel</span>
            <span aria-hidden="true">↗</span>
          </span>
        </a>
      )}

      {/* Information & Metrics Area */}
      <div className="flex flex-1 flex-col p-3.5">
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-1.5 min-w-0">
            {internalHref ? (
              <Link
                href={internalHref}
                className="min-w-0 flex-1 truncate text-sm font-semibold text-[#1C2430] transition-colors after:absolute after:inset-0 after:z-10 group-hover:text-[#FF7A1A]"
              >
                {reel.handle ? `@${reel.handle}` : reel.influencerName}
              </Link>
            ) : (
              <Link
                href={`/influencers/${reel.influencerId}`}
                className="min-w-0 flex-1 truncate text-sm font-semibold text-[#1C2430] transition-colors hover:text-[#FF7A1A]"
              >
                {reel.handle ? `@${reel.handle}` : reel.influencerName}
              </Link>
            )}
            <div className="relative z-20 flex shrink-0 items-center gap-0.5">
              {reel.handle && <CopyButton value={`@${reel.handle}`} label="Copy username" />}
              <CopyButton value={reel.url} label="Copy Reel link" />
            </div>
          </div>

          {!hideBrandCampaign && (
            <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-[#526174]">
              {reel.brandName && (
                <span className="truncate font-medium text-[#1C2430]">{reel.brandName}</span>
              )}
              {reel.brandName && <span aria-hidden="true">·</span>}
              <Link
                href={`/campaigns/${reel.campaignId}`}
                title={reel.campaignName}
                className="relative z-20 truncate hover:text-[#FF7A1A] hover:underline"
              >
                {reel.campaignName}
              </Link>
            </div>
          )}
        </div>

        {/* 3-Column Metrics */}
        <dl className="mt-3 grid grid-cols-3 gap-2 border-t border-[#EDF3F9] pt-2.5 text-left">
          <div title={reel.hasSnapshot === false ? "Sync pending" : reel.views === null ? "Unavailable" : "Available"}>
            <dt className="text-[10px] font-medium uppercase tracking-wide text-[#526174]">Views</dt>
            <dd className="mt-0.5 text-xs font-bold tabular-nums text-[#1C2430]">{compact(reel.views)}</dd>
          </div>
          <div
            title={
              reel.hasSnapshot === false
                ? "Sync pending"
                : reel.likes === null && reel.views !== null
                  ? "Hidden on Instagram"
                  : reel.likes === null
                    ? "Unavailable"
                    : "Available"
            }
          >
            <dt className="text-[10px] font-medium uppercase tracking-wide text-[#526174]">Likes</dt>
            <dd className="mt-0.5 text-xs font-bold tabular-nums text-[#1C2430]">
              {reel.likes === null && reel.hasSnapshot !== false && reel.views !== null ? "Hidden" : compact(reel.likes)}
            </dd>
          </div>
          <div title={reel.isPartialEr ? "Partial: calculated without hidden/unavailable likes" : undefined}>
            <dt className="text-[10px] font-medium uppercase tracking-wide text-[#526174]">ER</dt>
            <dd className="mt-0.5 text-xs font-bold tabular-nums text-[#1C2430]">
              {pct(reel.engagementRate)}
              {reel.isPartialEr && <span className="ml-0.5 text-[10px] text-amber-700">*</span>}
            </dd>
          </div>
        </dl>

        {/* Quadrant Badge */}
        <div className="mt-auto pt-2.5">
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${meta.badgeCls}`}>
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${meta.dotCls}`} />
            {meta.label}
          </span>
        </div>
      </div>
    </article>
  );
}

export function ReelsCardGrid({
  reels,
  hideBrandCampaign = false,
  getInternalHref,
}: {
  reels: RankedReel[];
  hideBrandCampaign?: boolean;
  getInternalHref?: (reel: RankedReel) => string;
}) {
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 xl:gap-5">
      {reels.map((reel) => (
        <ReelCard
          key={reel.id}
          reel={reel}
          hideBrandCampaign={hideBrandCampaign}
          internalHref={getInternalHref?.(reel)}
        />
      ))}
    </div>
  );
}

export function ReelsRankedTable({
  reels,
  hideBrandCampaign = false,
}: {
  reels: RankedReel[];
  hideBrandCampaign?: boolean;
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-none">
      <table className="w-full min-w-[780px] text-xs xl:text-sm">
        <colgroup>
          <col className="w-[64px]" />
          <col className={hideBrandCampaign ? "w-[40%]" : "w-[28%]"} />
          {!hideBrandCampaign && <col className="w-[22%]" />}
          <col className="w-[96px]" />
          <col className="w-[96px]" />
          <col className="w-[84px]" />
          <col className="w-[82px]" />
          <col className="w-[155px]" />
        </colgroup>
        <thead className="border-b border-[#E4E4E7] bg-[#F8F9FB] text-left text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
          <tr>
            <th className="px-3 py-2.5 align-middle">Rank</th>
            <th className="px-3 py-2.5 align-middle">Creator &amp; Reel</th>
            {!hideBrandCampaign && <th className="px-3 py-2.5 align-middle">Brand &amp; Campaign</th>}
            <th className="px-3 py-2.5 text-right align-middle">Views</th>
            <th className="px-3 py-2.5 text-right align-middle">Likes</th>
            <th className="px-3 py-2.5 text-right align-middle">ER</th>
            <th className="px-3 py-2.5 text-center align-middle">Score</th>
            <th className="px-3 py-2.5 text-right align-middle">Quadrant</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#E4E4E7]">
          {reels.map((r) => {
            const meta = QUADRANT_META[r.quadrant];
            return (
              <tr key={r.id} className="transition-colors hover:bg-[#F8F9FB]">
                <td className="px-3 py-2.5 align-middle whitespace-nowrap">
                  <span className="text-xs font-semibold tabular-nums text-[#64748B]">
                    #{r.rank}
                  </span>
                </td>
                <td className="px-3 py-2.5 align-middle">
                  <div className="flex min-w-0 items-center gap-3">
                    <ReelThumbnail
                      thumbnailUrl={r.thumbnailUrl}
                      influencerId={r.influencerId}
                      name={r.influencerName}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/influencers/${r.influencerId}`}
                          className="truncate font-semibold text-[#18181B] hover:text-[#FF7A1A] hover:underline"
                        >
                          {r.handle ? `@${r.handle}` : r.influencerName}
                        </Link>
                        {r.handle && <CopyButton value={`@${r.handle}`} label="Copy username" />}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2">
                        <a
                          href={r.url}
                          target="_blank"
                          rel="noreferrer"
                          title={r.url}
                          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[#FF7A1A] hover:underline"
                        >
                          <span>Open Reel</span>
                          <span aria-hidden="true">↗</span>
                        </a>
                        <CopyButton value={r.url} label="Copy Reel link" />
                        {r.caption && (
                          <span className="truncate text-xs text-[#64748B]" title={r.caption}>
                            · {r.caption}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </td>
                {!hideBrandCampaign && (
                  <td className="px-3 py-2.5 align-middle">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {r.brandName && (
                        <span className="max-w-full truncate rounded-md border border-[#E4E4E7] bg-[#F4F4F5] px-2 py-0.5 text-xs font-medium text-[#18181B]">
                          {r.brandName}
                        </span>
                      )}
                      <Link
                        href={`/campaigns/${r.campaignId}`}
                        title={r.campaignName}
                        className="max-w-full truncate rounded-md border border-[#E4E4E7] bg-[#F8F9FB] px-2 py-0.5 text-xs text-[#475569] hover:text-[#18181B]"
                      >
                        {r.campaignName}
                      </Link>
                    </div>
                  </td>
                )}
                <td className="px-3 py-2.5 text-right align-middle font-bold tabular-nums text-[#18181B]">
                  {compact(r.views)}
                </td>
                <td className="px-3 py-2.5 text-right align-middle font-bold tabular-nums text-[#18181B]">
                  {compact(r.likes)}
                </td>
                <td className="px-3 py-2.5 text-right align-middle font-bold tabular-nums text-[#18181B]">
                  {pct(r.engagementRate)}
                </td>
                <td className="px-3 py-2.5 text-center align-middle whitespace-nowrap">
                  <span
                    className={`inline-flex min-w-[2.25rem] justify-center rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums ${scoreBadgeCls(r.score)}`}
                    title="Normalized Performance Score (0-100)"
                  >
                    {r.score}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right align-middle whitespace-nowrap">
                  <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.badgeCls}`}>
                    <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${meta.dotCls}`} />
                    {meta.label}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
