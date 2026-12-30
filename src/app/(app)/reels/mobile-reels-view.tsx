"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { compact, pct } from "@/lib/format";
import {
  QUADRANT_META,
  QUADRANT_ORDER,
  type RankedReel,
  type ReelQuadrant,
  type ReelSortKey,
} from "@/lib/reels-ranking";
import {
  formatIstScheduleLabel,
  type WorkspaceReelSyncState,
} from "@/lib/reels-sync-schedule";
import type { ReelsDirectoryData } from "@/lib/services/reels";

function scoreBadgeCls(score: number): string {
  if (score >= 75) return "border-emerald-200 bg-emerald-50 text-emerald-800";
  if (score >= 50) return "border-amber-200 bg-amber-50 text-amber-800";
  if (score >= 25) return "border-[#E4E4E7] bg-[#F4F4F5] text-[#3F3F46]";
  return "border-rose-200 bg-rose-50 text-rose-800";
}

function CreatorAvatar({ id, name }: { id: string; name: string }) {
  const [failed, setFailed] = useState(false);
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => Array.from(p)[0] ?? "")
      .join("")
      .toUpperCase() || "?";

  if (!failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`/api/influencers/${id}/cover`}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-6 w-6 shrink-0 rounded-full border border-[#E5E7EB] bg-[#F4F4F5] object-cover object-top"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#E5E7EB] bg-[#F4F4F5] text-[10px] font-semibold text-[#171717]"
    >
      {initials}
    </span>
  );
}

function MobileReelCard({
  reel,
  hideBrandCampaign,
}: {
  reel: RankedReel;
  hideBrandCampaign: boolean;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const meta = QUADRANT_META[reel.quadrant];
  const hasCover = Boolean(reel.thumbnailUrl && !imgFailed);

  return (
    <article className="flex min-w-0 flex-col overflow-hidden rounded-[13px] border border-[#E5E7EB] bg-[#FFFFFF]">
      {/* 9:16 Portrait Thumbnail */}
      <a
        href={reel.url}
        target="_blank"
        rel="noreferrer"
        aria-label={`Open Reel by ${reel.handle ? `@${reel.handle}` : reel.influencerName}`}
        className="relative block aspect-[9/16] w-full overflow-hidden bg-[#F1F5F9]"
      >
        {hasCover ? (
          <>
            {!imgLoaded && (
              <div
                aria-hidden="true"
                className="absolute inset-0 animate-pulse bg-[#F1F5F9]"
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
              className={`h-full w-full object-cover object-center transition-opacity duration-200 ${
                imgLoaded ? "opacity-100" : "opacity-0"
              }`}
            />
          </>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[#F4F4F5] px-2 text-center">
            <svg className="h-5 w-5 text-[#6B7280]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="4" />
              <polygon points="10 8.5 16 12 10 15.5 10 8.5" />
            </svg>
            <span className="text-[10px] font-medium text-[#6B7280]">No preview</span>
          </div>
        )}

        {/* Top-left Rank Badge */}
        <span className="absolute left-2 top-2 inline-flex items-center rounded-full bg-[#171717]/80 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-white backdrop-blur-sm">
          #{reel.rank}
        </span>

        {/* Top-right Performance Score Badge */}
        <span
          className={`absolute right-2 top-2 inline-flex min-w-[1.65rem] justify-center rounded-full border px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums backdrop-blur-sm ${scoreBadgeCls(reel.score)}`}
        >
          {reel.score}
        </span>

        {/* Small Reel Icon Overlay */}
        <span
          aria-hidden="true"
          className="absolute bottom-2 left-2 flex h-6 w-6 items-center justify-center rounded-full bg-[#171717]/70 text-white backdrop-blur-sm"
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="4" />
            <polygon points="10 8.5 16 12 10 15.5 10 8.5" fill="currentColor" stroke="none" />
          </svg>
        </span>
      </a>

      {/* Card Body */}
      <div className="flex flex-1 flex-col gap-1.5 p-2.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <CreatorAvatar id={reel.influencerId} name={reel.influencerName} />
          <Link
            href={`/influencers/${reel.influencerId}`}
            className="min-w-0 flex-1 truncate text-xs font-semibold text-[#171717] hover:text-[#FB923C]"
          >
            {reel.handle ? `@${reel.handle}` : reel.influencerName}
          </Link>
        </div>

        {!hideBrandCampaign && (
          <p className="truncate text-[10.5px] text-[#6B7280]">
            {[reel.brandName, reel.campaignName].filter(Boolean).join(" · ")}
          </p>
        )}

        <div>
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${meta.badgeCls}`}
          >
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${meta.dotCls}`} />
            <span className="truncate">{meta.label}</span>
          </span>
        </div>

        {/* Compact Metrics Row */}
        <dl className="mt-auto grid grid-cols-3 gap-1 border-t border-[#F3F4F6] pt-1.5 text-[10px]">
          <div className="min-w-0">
            <dt className="text-[#6B7280]">Views</dt>
            <dd className="truncate font-semibold tabular-nums text-[#171717]">
              {compact(reel.views)}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[#6B7280]">Likes</dt>
            <dd className="truncate font-semibold tabular-nums text-[#171717]">
              {reel.likes === null && reel.hasSnapshot !== false && reel.views !== null
                ? "Hidden"
                : compact(reel.likes)}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[#6B7280]">ER</dt>
            <dd className="truncate font-semibold tabular-nums text-[#171717]">
              {pct(reel.engagementRate)}
            </dd>
          </div>
        </dl>
      </div>
    </article>
  );
}

function MobileReelListItem({
  reel,
  hideBrandCampaign,
}: {
  reel: RankedReel;
  hideBrandCampaign: boolean;
}) {
  const [thumbFailed, setThumbFailed] = useState(false);
  const meta = QUADRANT_META[reel.quadrant];
  const src =
    reel.thumbnailUrl && !thumbFailed
      ? reel.thumbnailUrl
      : `/api/influencers/${reel.influencerId}/cover`;

  return (
    <article className="flex min-w-0 items-center gap-2.5 rounded-[12px] border border-[#E5E7EB] bg-[#FFFFFF] p-2.5">
      <a
        href={reel.url}
        target="_blank"
        rel="noreferrer"
        className="relative h-14 w-10 shrink-0 overflow-hidden rounded-lg bg-[#F1F5F9]"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt=""
          loading="lazy"
          onError={() => setThumbFailed(true)}
          className="h-full w-full object-cover"
        />
        <span className="absolute left-1 top-1 rounded bg-[#171717]/80 px-1 text-[9px] font-semibold text-white">
          #{reel.rank}
        </span>
      </a>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <Link
            href={`/influencers/${reel.influencerId}`}
            className="min-w-0 truncate text-xs font-semibold text-[#171717]"
          >
            {reel.handle ? `@${reel.handle}` : reel.influencerName}
          </Link>
          <span
            className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${scoreBadgeCls(reel.score)}`}
          >
            {reel.score}
          </span>
        </div>
        {!hideBrandCampaign && (
          <p className="mt-0.5 truncate text-[11px] text-[#6B7280]">
            {[reel.brandName, reel.campaignName].filter(Boolean).join(" · ")}
          </p>
        )}
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[#6B7280] tabular-nums">
          <span>
            <strong className="text-[#171717]">{compact(reel.views)}</strong> views
          </span>
          <span>
            <strong className="text-[#171717]">
              {reel.likes === null && reel.hasSnapshot !== false && reel.views !== null
                ? "Hidden"
                : compact(reel.likes)}
            </strong>{" "}
            likes
          </span>
          <span>
            <strong className="text-[#171717]">{pct(reel.engagementRate)}</strong> ER
          </span>
          <span className="text-[10px] font-medium" style={{ color: meta.colorHex }}>
            {meta.label}
          </span>
        </div>
      </div>
    </article>
  );
}

export function MobileReelsView({
  data,
  displayedReels,
  lockedCampaignId,
  brandId,
  campaignId,
  influencerId,
  quadrant,
  sortParam,
  viewMode,
  showMatrix,
  syncState,
  isClosedCampaign,
  finalSyncPending,
  lastSyncedIso,
  syncSummaryMessage,
  viewsMethod,
  onUpdateParams,
  onViewChange,
  matrixSlot,
}: {
  data: ReelsDirectoryData;
  displayedReels: RankedReel[];
  lockedCampaignId?: string;
  brandId: string;
  campaignId: string;
  influencerId: string;
  quadrant: ReelQuadrant | "";
  sortParam: ReelSortKey;
  viewMode: "list" | "cards";
  showMatrix: boolean;
  syncState: WorkspaceReelSyncState;
  isClosedCampaign: boolean;
  finalSyncPending: boolean;
  lastSyncedIso: string | null;
  syncSummaryMessage: string;
  viewsMethod: "none" | "median" | "tertiles";
  onUpdateParams: (patch: Record<string, string | null>) => void;
  onViewChange: (nextView: "list" | "cards") => void;
  matrixSlot: React.ReactNode;
}) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [methodologyOpen, setMethodologyOpen] = useState(false);

  const [draftBrand, setDraftBrand] = useState(brandId);
  const [draftCampaign, setDraftCampaign] = useState(campaignId);
  const [draftInfluencer, setDraftInfluencer] = useState(influencerId);
  const [draftQuadrant, setDraftQuadrant] = useState<ReelQuadrant | "">(quadrant);

  useEffect(() => {
    if (!filtersOpen && !syncOpen && !methodologyOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setFiltersOpen(false);
        setSyncOpen(false);
        setMethodologyOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [filtersOpen, syncOpen, methodologyOpen]);

  const activeFilterCount =
    (!lockedCampaignId && brandId ? 1 : 0) +
    (!lockedCampaignId && campaignId ? 1 : 0) +
    (influencerId ? 1 : 0) +
    (quadrant ? 1 : 0);

  const draftCampaigns = draftBrand
    ? data.campaigns.filter((c) => c.brandId === draftBrand)
    : data.campaigns;

  const effectiveStatus = isClosedCampaign
    ? finalSyncPending
      ? "retry_pending"
      : "up_to_date"
    : syncState.paused
      ? "rate_limited"
      : syncState.status;

  const syncPillCls =
    effectiveStatus === "syncing"
      ? "border-blue-200 bg-blue-50 text-blue-700"
      : effectiveStatus === "rate_limited" ||
          effectiveStatus === "retry_pending" ||
          effectiveStatus === "partially_synced"
        ? "border-amber-200 bg-amber-50 text-amber-700"
        : effectiveStatus === "failed" || effectiveStatus === "sync_overdue"
          ? "border-rose-200 bg-rose-50 text-rose-700"
          : "border-emerald-200 bg-emerald-50 text-emerald-700";

  const syncDotCls =
    effectiveStatus === "syncing"
      ? "bg-blue-600"
      : effectiveStatus === "rate_limited" ||
          effectiveStatus === "retry_pending" ||
          effectiveStatus === "partially_synced"
        ? "bg-amber-600"
        : effectiveStatus === "failed" || effectiveStatus === "sync_overdue"
          ? "bg-rose-600"
          : "bg-emerald-600";

  const syncPillText = isClosedCampaign
    ? finalSyncPending
      ? "Sync Pending"
      : "Synced"
    : syncState.paused
      ? "Paused"
      : effectiveStatus === "syncing"
        ? "Syncing"
        : effectiveStatus === "rate_limited"
          ? "Rate Limited"
          : effectiveStatus === "retry_pending" || effectiveStatus === "partially_synced"
            ? "Retry Pending"
            : effectiveStatus === "failed" || effectiveStatus === "sync_overdue"
              ? "Sync Issue"
              : "Auto Sync";

  return (
    <div className="min-w-0 space-y-2.5 overflow-x-hidden pb-[calc(88px+env(safe-area-inset-bottom))] font-sans md:hidden">
      {/* 1. Compact Header: Reels + Auto Sync Pill */}
      {!lockedCampaignId && (
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-[#171717]">
            Reels
          </h1>
          <button
            type="button"
            onClick={() => setSyncOpen(true)}
            aria-label="Synchronization details"
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition active:scale-[0.98] ${syncPillCls}`}
          >
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${syncDotCls}`} />
            <span>{syncPillText}</span>
          </button>
        </div>
      )}

      {/* 2. Compact Filter Row: Filters Button + Sort Dropdown */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            setDraftBrand(brandId);
            setDraftCampaign(campaignId);
            setDraftInfluencer(influencerId);
            setDraftQuadrant(quadrant);
            setFiltersOpen(true);
          }}
          className={`flex min-h-[40px] items-center justify-between gap-1.5 rounded-[10px] border px-3 text-xs font-medium transition ${
            activeFilterCount > 0
              ? "border-[#FB923C] bg-[#FFF7ED] text-[#C2410C]"
              : "border-[#E5E7EB] bg-white text-[#171717]"
          }`}
        >
          <span className="flex items-center gap-1.5 truncate">
            <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="4" x2="4" y1="21" y2="14" />
              <line x1="4" x2="4" y1="10" y2="3" />
              <line x1="12" x2="12" y1="21" y2="12" />
              <line x1="12" x2="12" y1="8" y2="3" />
              <line x1="20" x2="20" y1="21" y2="16" />
              <line x1="20" x2="20" y1="12" y2="3" />
              <line x1="2" x2="6" y1="14" y2="14" />
              <line x1="10" x2="14" y1="8" y2="8" />
              <line x1="18" x2="22" y1="16" y2="16" />
            </svg>
            <span>Filters</span>
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-[#FB923C] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white tabular-nums">
                {activeFilterCount}
              </span>
            )}
          </span>
          <svg className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>

        <div className="relative min-w-0">
          <svg className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m3 16 4 4 4-4" />
            <path d="M7 20V4" />
            <path d="m21 8-4-4-4 4" />
            <path d="M17 4v16" />
          </svg>
          <select
            aria-label="Sort reels"
            value={sortParam}
            onChange={(e) =>
              onUpdateParams({
                sort: e.target.value === "score_desc" ? null : e.target.value,
              })
            }
            className="min-h-[40px] w-full appearance-none truncate rounded-[10px] border border-[#E5E7EB] bg-white pl-8 pr-6 text-xs font-medium text-[#171717] focus:border-[#FB923C] focus:outline-none"
          >
            <option value="score_desc">Score: High → Low</option>
            <option value="score_asc">Score: Low → High</option>
            <option value="views">Views: High → Low</option>
            <option value="likes">Likes: High → Low</option>
            <option value="er">ER: High → Low</option>
          </select>
          <svg className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </div>
      </div>

      {/* 3. View Controls Row: List/Cards + Matrix + Methodology */}
      <div className="flex items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Reels view mode"
          className="inline-flex min-h-[38px] items-center gap-0.5 rounded-[10px] border border-[#E5E7EB] bg-white p-0.5"
        >
          <button
            type="button"
            aria-pressed={viewMode === "list"}
            onClick={() => onViewChange("list")}
            className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-[8px] px-3 text-xs font-medium transition ${
              viewMode === "list"
                ? "bg-[#FFE8D4] text-[#FB923C]"
                : "text-[#6B7280]"
            }`}
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
            </svg>
            <span>List</span>
          </button>
          <button
            type="button"
            aria-pressed={viewMode === "cards"}
            onClick={() => onViewChange("cards")}
            className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-[8px] px-3 text-xs font-medium transition ${
              viewMode === "cards"
                ? "bg-[#FFE8D4] text-[#FB923C]"
                : "text-[#6B7280]"
            }`}
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect width="7" height="7" x="3" y="3" rx="1" />
              <rect width="7" height="7" x="14" y="3" rx="1" />
              <rect width="7" height="7" x="14" y="14" rx="1" />
              <rect width="7" height="7" x="3" y="14" rx="1" />
            </svg>
            <span>Cards</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onUpdateParams({ matrix: showMatrix ? null : "1" })}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-[10px] border px-3 text-xs font-medium transition ${
              showMatrix
                ? "border-[#FB923C]/40 bg-[#FFE8D4] text-[#FB923C]"
                : "border-[#E5E7EB] bg-white text-[#6B7280]"
            }`}
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 3v18h18" />
              <circle cx="9" cy="14" r="1.5" fill="currentColor" />
              <circle cx="15" cy="9" r="1.5" fill="currentColor" />
              <circle cx="18" cy="15" r="1.5" fill="currentColor" />
            </svg>
            <span>Matrix</span>
          </button>

          <button
            type="button"
            onClick={() => setMethodologyOpen(true)}
            aria-label="Scoring methodology"
            title="Scoring methodology"
            className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-full border border-[#E5E7EB] bg-white text-[#6B7280] transition hover:text-[#171717]"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <path d="M12 16v-4M12 8h.01" />
            </svg>
          </button>
        </div>
      </div>

      {/* Optional Matrix */}
      {showMatrix && matrixSlot}

      {/* Reel Cards (2 per row) or List */}
      {displayedReels.length === 0 ? (
        <div className="rounded-[14px] border border-[#E5E7EB] bg-white p-6 text-center">
          <p className="text-sm font-medium text-[#171717]">No reels match these filters.</p>
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={() =>
                onUpdateParams({
                  brand: null,
                  campaign: null,
                  influencer: null,
                  quadrant: null,
                })
              }
              className="mt-2 text-xs font-medium text-[#FB923C] underline"
            >
              Reset filters
            </button>
          )}
        </div>
      ) : viewMode === "cards" ? (
        <div className="grid grid-cols-2 gap-2.5">
          {displayedReels.map((reel) => (
            <MobileReelCard
              key={reel.id}
              reel={reel}
              hideBrandCampaign={Boolean(lockedCampaignId)}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {displayedReels.map((reel) => (
            <MobileReelListItem
              key={reel.id}
              reel={reel}
              hideBrandCampaign={Boolean(lockedCampaignId)}
            />
          ))}
        </div>
      )}

      {/* Filter Bottom Sheet */}
      {filtersOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[1200] bg-black/35 backdrop-blur-[2px] md:hidden"
            onClick={() => setFiltersOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Filter reels"
              onClick={(e) => e.stopPropagation()}
              className="fixed inset-x-0 bottom-0 max-h-[82dvh] overflow-y-auto rounded-t-[24px] border-t border-[#E5E7EB] bg-white px-4 pb-[max(24px,env(safe-area-inset-bottom))] pt-3 shadow-2xl"
            >
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#D4D4D8]" />
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-base font-semibold text-[#171717]">Filter Reels</h2>
                <button
                  type="button"
                  onClick={() => setFiltersOpen(false)}
                  className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full text-xs font-medium text-[#6B7280]"
                >
                  Close
                </button>
              </div>

              <div className="space-y-3.5">
                {!lockedCampaignId && (
                  <>
                    <div>
                      <label htmlFor="m-reel-brand" className="mb-1 block text-xs font-medium text-[#6B7280]">
                        Brand
                      </label>
                      <select
                        id="m-reel-brand"
                        value={draftBrand}
                        onChange={(e) => {
                          setDraftBrand(e.target.value);
                          setDraftCampaign("");
                        }}
                        className="min-h-[44px] w-full rounded-xl border border-[#E5E7EB] bg-[#F9FBFA] px-3 text-sm text-[#171717]"
                      >
                        <option value="">All Brands</option>
                        {data.brands.map((b) => (
                          <option key={b.id} value={b.id}>{b.name}</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="m-reel-campaign" className="mb-1 block text-xs font-medium text-[#6B7280]">
                        Campaign
                      </label>
                      <select
                        id="m-reel-campaign"
                        value={draftCampaign}
                        onChange={(e) => setDraftCampaign(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl border border-[#E5E7EB] bg-[#F9FBFA] px-3 text-sm text-[#171717]"
                      >
                        <option value="">All Campaigns</option>
                        {draftCampaigns.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                  </>
                )}

                <div>
                  <label htmlFor="m-reel-influencer" className="mb-1 block text-xs font-medium text-[#6B7280]">
                    Influencer Profile
                  </label>
                  <select
                    id="m-reel-influencer"
                    value={draftInfluencer}
                    onChange={(e) => setDraftInfluencer(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#E5E7EB] bg-[#F9FBFA] px-3 text-sm text-[#171717]"
                  >
                    <option value="">All Profiles</option>
                    {data.influencers.map((inf) => (
                      <option key={inf.id} value={inf.id}>
                        {inf.handle ? `@${inf.handle}` : inf.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="m-reel-quadrant" className="mb-1 block text-xs font-medium text-[#6B7280]">
                    Quadrant
                  </label>
                  <select
                    id="m-reel-quadrant"
                    value={draftQuadrant}
                    onChange={(e) => setDraftQuadrant(e.target.value as ReelQuadrant | "")}
                    className="min-h-[44px] w-full rounded-xl border border-[#E5E7EB] bg-[#F9FBFA] px-3 text-sm text-[#171717]"
                  >
                    <option value="">All Quadrants</option>
                    {QUADRANT_ORDER.map((q) => (
                      <option key={q} value={q}>{QUADRANT_META[q].label}</option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDraftBrand("");
                      setDraftCampaign("");
                      setDraftInfluencer("");
                      setDraftQuadrant("");
                      onUpdateParams({
                        brand: null,
                        campaign: null,
                        influencer: null,
                        quadrant: null,
                      });
                      setFiltersOpen(false);
                    }}
                    className="min-h-[44px] rounded-xl border border-[#E5E7EB] bg-white text-xs font-semibold text-[#171717]"
                  >
                    Reset filters
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateParams({
                        brand: lockedCampaignId ? null : draftBrand || null,
                        campaign: lockedCampaignId ? null : draftCampaign || null,
                        influencer: draftInfluencer || null,
                        quadrant: draftQuadrant || null,
                      });
                      setFiltersOpen(false);
                    }}
                    className="min-h-[44px] rounded-xl bg-[#FB923C] text-xs font-semibold text-white"
                  >
                    Apply filters
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Auto Sync Details Popup */}
      {syncOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[1250] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px] md:hidden"
            onClick={() => setSyncOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Auto Sync status"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[340px] rounded-[20px] border border-[#E5E7EB] bg-white p-4 shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-[#F3F4F6] pb-2.5">
                <h2 className="text-sm font-semibold text-[#171717]">Auto Sync Status</h2>
                <button
                  type="button"
                  onClick={() => setSyncOpen(false)}
                  className="text-xs font-medium text-[#6B7280]"
                >
                  Close
                </button>
              </div>
              <dl className="mt-3 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#6B7280]">Status</dt>
                  <dd className="font-semibold text-[#171717]">{syncPillText}</dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#6B7280]">Last successful sync</dt>
                  <dd className="font-medium text-[#171717]">{formatIstScheduleLabel(lastSyncedIso)}</dd>
                </div>
                {!isClosedCampaign && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-[#6B7280]">Next scheduled sync</dt>
                    <dd className="font-medium text-[#171717]">
                      {syncState.paused ? "Paused" : formatIstScheduleLabel(syncState.nextRunAt)}
                    </dd>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#6B7280]">Progress</dt>
                  <dd className="text-right font-medium text-[#171717]">{syncSummaryMessage}</dd>
                </div>
              </dl>
            </div>
          </div>,
          document.body,
        )}

      {/* Methodology Popup */}
      {methodologyOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[1250] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px] md:hidden"
            onClick={() => setMethodologyOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Scoring methodology"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[340px] rounded-[20px] border border-[#E5E7EB] bg-white p-4 shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-[#F3F4F6] pb-2.5">
                <h2 className="text-sm font-semibold text-[#171717]">Scoring Methodology</h2>
                <button
                  type="button"
                  onClick={() => setMethodologyOpen(false)}
                  className="text-xs font-medium text-[#6B7280]"
                >
                  Close
                </button>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-[#6B7280]">
                <strong className="text-[#171717]">Adaptive Classification:</strong> Performance Scores (0–100) combine weighted percentiles of{" "}
                <strong className="text-[#171717]">Views (45%)</strong>,{" "}
                <strong className="text-[#171717]">Likes (35%)</strong>, and{" "}
                <strong className="text-[#171717]">Engagement Rate (20%)</strong>. Thresholds use{" "}
                {viewsMethod === "median"
                  ? "median splits (small sample fallback for fewer than 6 reels)"
                  : "top and bottom tertiles (P33 / P67)"}
                .
              </p>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
