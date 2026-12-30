"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { MobileContextPopupShell } from "@/components/ui/mobile-context-popup";
import { getCampaignStatusStyle } from "@/lib/campaign-status-colors";
import { inr } from "@/lib/format";
import type { CampaignInfluencerItem, listCampaigns, PipelineMix } from "@/lib/services/campaigns";
import {
  deleteCampaignAction,
  setStatusAction,
  togglePinCampaignAction,
} from "./actions";
import { DuplicateCampaignDialog, PinBadgeIcon } from "./campaign-card-menu";
import { isCampaignAwaitingClosure } from "./status-badge";

type Row = Awaited<ReturnType<typeof listCampaigns>>[number];
type StatusKey = "" | "pending_closure" | "planning" | "live" | "completed";

function MobileAvatar({ id, name }: { id: string; name: string }) {
  const [failed, setFailed] = useState(false);
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => Array.from(part)[0] ?? "")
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
        className="h-7 w-7 shrink-0 rounded-full border-2 border-white bg-[#F4F4F5] object-cover object-top"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 border-white bg-[#F4F4F5] text-[10px] font-semibold text-[#18181B]"
    >
      {initials}
    </span>
  );
}

export function MobileCampaignsView({
  campaigns,
  statusCounts,
  activeStatus,
  activePoc,
  pocOptions,
  mixEntries,
  influencerEntries,
  reelCountEntries,
  pinnedIds = [],
  today,
  canViewFinancials,
  canManage,
}: {
  campaigns: Row[];
  statusCounts: Record<StatusKey, number>;
  activeStatus: string;
  activePoc: string;
  pocOptions: Array<[string, string]>;
  mixEntries: Array<[string, PipelineMix]>;
  influencerEntries: Array<[string, CampaignInfluencerItem[]]>;
  reelCountEntries: Array<[string, number]>;
  pinnedIds?: string[];
  today: string;
  canViewFinancials: boolean;
  canManage: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [viewMode, setViewMode] = useState<"cards" | "list">("cards");
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  // Contextual popup + action modal state
  const [contextCampaign, setContextCampaign] = useState<Row | null>(null);
  const [dupTarget, setDupTarget] = useState<Row | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    campaign: Row;
    mode: "archive" | "delete";
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Long-press gesture refs (500ms)
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredIdRef = useRef<string | null>(null);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => clearLongPressTimer, []);

  const [prevPinnedIds, setPrevPinnedIds] = useState<string[]>(pinnedIds);
  const [localPinned, setLocalPinned] = useState<string[]>(pinnedIds);
  if (prevPinnedIds !== pinnedIds) {
    setPrevPinnedIds(pinnedIds);
    setLocalPinned(pinnedIds);
  }

  const pinnedSet = useMemo(() => new Set(localPinned), [localPinned]);
  const pinnedOrder = useMemo(
    () => new Map(localPinned.map((id, idx) => [id, idx])),
    [localPinned],
  );

  const handlePinChange = (campaignId: string, nextPinned: boolean) => {
    setLocalPinned((prev) => {
      const rest = prev.filter((id) => id !== campaignId);
      return nextPinned ? [campaignId, ...rest] : rest;
    });
  };

  const handleTogglePin = (campaign: Row) => {
    const prev = pinnedSet.has(campaign.id);
    setActionError(null);
    setContextCampaign(null);
    handlePinChange(campaign.id, !prev);
    startTransition(async () => {
      const res = await togglePinCampaignAction(campaign.id);
      if (res.error) {
        handlePinChange(campaign.id, prev);
        setActionError(res.error);
        return;
      }
      if (typeof res.pinned === "boolean") {
        handlePinChange(campaign.id, res.pinned);
      }
    });
  };

  const handleConfirmArchiveOrDelete = () => {
    if (!confirmAction) return;
    const { campaign, mode } = confirmAction;
    setConfirmAction(null);
    setActionError(null);
    startTransition(async () => {
      if (mode === "archive") {
        const fd = new FormData();
        fd.set("status", "archived");
        await setStatusAction(campaign.id, fd);
        router.refresh();
      } else {
        const res = await deleteCampaignAction(campaign.id);
        if (res.error) {
          setActionError(res.error);
          return;
        }
        router.refresh();
      }
    });
  };

  const mixMap = useMemo(() => new Map(mixEntries), [mixEntries]);
  const infMap = useMemo(() => new Map(influencerEntries), [influencerEntries]);
  const reelCountMap = useMemo(() => new Map(reelCountEntries), [reelCountEntries]);

  const trimmed = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!trimmed) return campaigns;
    return campaigns.filter(
      (c) =>
        c.name.toLowerCase().includes(trimmed) ||
        (c.brand ?? "").toLowerCase().includes(trimmed),
    );
  }, [campaigns, trimmed]);

  const pinnedCampaigns = useMemo(() => {
    if (pinnedOrder.size === 0) return [] as Row[];
    return filtered
      .filter((c) => pinnedSet.has(c.id))
      .sort((a, b) => (pinnedOrder.get(a.id) ?? 0) - (pinnedOrder.get(b.id) ?? 0));
  }, [filtered, pinnedSet, pinnedOrder]);

  const unpinnedCampaigns = useMemo(() => {
    if (pinnedSet.size === 0) return filtered;
    return filtered.filter((c) => !pinnedSet.has(c.id));
  }, [filtered, pinnedSet]);

  const buildHref = (nextStatus: string, nextPoc: string) => {
    const params = new URLSearchParams();
    if (nextStatus) params.set("status", nextStatus);
    if (nextPoc) params.set("poc", nextPoc);
    const qs = params.toString();
    return `/campaigns${qs ? `?${qs}` : ""}`;
  };

  const getLongPressProps = (c: Row) => ({
    onPointerDown: (e: React.PointerEvent) => {
      const isTouchOrMobile =
        e.pointerType === "touch" ||
        e.pointerType === "pen" ||
        (typeof window !== "undefined" && window.innerWidth < 768);
      if (!isTouchOrMobile) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("button")) return;

      longPressTriggeredIdRef.current = null;
      pointerStartRef.current = { x: e.clientX, y: e.clientY };
      clearLongPressTimer();
      longPressTimerRef.current = setTimeout(() => {
        longPressTriggeredIdRef.current = c.id;
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          navigator.vibrate(12);
        }
        setContextCampaign(c);
      }, 500);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (!pointerStartRef.current || !longPressTimerRef.current) return;
      const dist = Math.hypot(
        e.clientX - pointerStartRef.current.x,
        e.clientY - pointerStartRef.current.y,
      );
      if (dist > 8) {
        clearLongPressTimer();
        pointerStartRef.current = null;
      }
    },
    onPointerUp: () => {
      clearLongPressTimer();
      pointerStartRef.current = null;
    },
    onPointerCancel: () => {
      clearLongPressTimer();
      pointerStartRef.current = null;
    },
    onContextMenu: (e: React.MouseEvent) => {
      if (typeof window !== "undefined" && window.innerWidth < 768) {
        e.preventDefault();
      }
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
        e.preventDefault();
        setContextCampaign(c);
      }
    },
  });

  const getStatusMeta = (c: Row) => {
    const awaitingClosure = isCampaignAwaitingClosure(c.status, c.end_date, today);
    const statusStyle = getCampaignStatusStyle(c.status, awaitingClosure);
    const statusLabel = awaitingClosure
      ? "Pending Review"
      : c.status === "live"
        ? "Active"
        : statusStyle.label;
    return { statusStyle, statusLabel };
  };

  const renderCampaignCard = (c: Row, isPinned: boolean) => {
    const { statusStyle, statusLabel } = getStatusMeta(c);
    const influencers = infMap.get(c.id) ?? [];
    const visibleAvatars = influencers.slice(0, 3);
    const mix = mixMap.get(c.id) ?? { total: 0, working: 0, confirmed: 0, done: 0, dropped: 0 };
    const plannedReels = Math.max(0, mix.total - mix.dropped);
    const postedReels = reelCountMap.get(c.id) ?? 0;
    const rawPct = plannedReels > 0 ? Math.round((postedReels / plannedReels) * 100) : 0;
    const barPct = Math.min(100, rawPct);
    const extraReels = plannedReels > 0 && postedReels > plannedReels ? postedReels - plannedReels : 0;
    const isDeliveryComplete = plannedReels > 0 && postedReels >= plannedReels;

    const f = c.fin;
    const allMissingPayout = f.influencer_count > 0 && f.missing_payout === f.influencer_count;
    const gestureProps = getLongPressProps(c);

    const handleCardLinkClick = (e: React.MouseEvent) => {
      if (longPressTriggeredIdRef.current === c.id) {
        e.preventDefault();
        e.stopPropagation();
        longPressTriggeredIdRef.current = null;
      }
    };

    if (viewMode === "list") {
      return (
        <article
          key={c.id}
          {...gestureProps}
          className="relative flex min-w-0 select-none [-webkit-touch-callout:none] items-center justify-between gap-2.5 rounded-[16px] border border-[#E5E7EB] bg-white px-3.5 py-3 transition active:scale-[0.995]"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              {isPinned && <PinBadgeIcon className="h-3.5 w-3.5 shrink-0" />}
              <h3 className="min-w-0 break-words text-[15px] font-semibold leading-snug text-[#18181B]">
                <Link
                  href={`/campaigns/${c.id}`}
                  onClick={handleCardLinkClick}
                  className="after:absolute after:inset-0"
                >
                  {c.name}
                </Link>
              </h3>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#64748B]">
              <span className="truncate">{c.brand ?? "No brand"}</span>
              <span>·</span>
              <span className="tabular-nums">
                {influencers.length} {influencers.length === 1 ? "creator" : "creators"}
              </span>
              {plannedReels > 0 && (
                <>
                  <span>·</span>
                  <span className="tabular-nums">
                    {postedReels}/{plannedReels} Reels
                  </span>
                </>
              )}
              {canViewFinancials && f.influencer_count > 0 && !allMissingPayout && (
                <>
                  <span>·</span>
                  <span className="font-medium tabular-nums text-[#18181B]">
                    {inr(f.profit)}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setContextCampaign(c);
              }}
              aria-label={`More actions for ${c.name}`}
              className="sr-only focus:not-sr-only focus:relative focus:z-30 focus:rounded focus:bg-white focus:px-1.5 focus:py-0.5 focus:text-[11px] focus:font-medium focus:text-[#FB923C]"
            >
              Actions
            </button>
            <span
              style={{ backgroundColor: statusStyle.bg, color: statusStyle.color }}
              className="rounded-full px-2 py-0.5 text-[11px] font-medium leading-none"
            >
              {statusLabel}
            </span>
            <svg className="h-4 w-4 text-[#94A3B8]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </div>
        </article>
      );
    }

    return (
      <article
        key={c.id}
        {...gestureProps}
        className="relative flex min-w-0 select-none [-webkit-touch-callout:none] flex-col gap-2.5 rounded-[16px] border border-[#E5E7EB] bg-white p-4 transition active:scale-[0.995]"
      >
        {/* Top Row: Campaign Name + Brand + Status Badge */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-1.5">
              {isPinned && <PinBadgeIcon className="mt-1 h-3.5 w-3.5 shrink-0" />}
              <h3 className="min-w-0 break-words text-[15px] font-semibold leading-snug text-[#18181B]">
                <Link
                  href={`/campaigns/${c.id}`}
                  onClick={handleCardLinkClick}
                  className="after:absolute after:inset-0"
                >
                  {c.name}
                </Link>
              </h3>
            </div>
            <p className="mt-0.5 truncate text-[13px] text-[#64748B]">
              {c.brand ?? "No brand"}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setContextCampaign(c);
              }}
              aria-label={`More actions for ${c.name}`}
              className="sr-only focus:not-sr-only focus:relative focus:z-30 focus:rounded focus:bg-white focus:px-1.5 focus:py-0.5 focus:text-[11px] focus:font-medium focus:text-[#FB923C]"
            >
              Actions
            </button>
            <span
              style={{ backgroundColor: statusStyle.bg, color: statusStyle.color }}
              className="rounded-full px-2.5 py-1 text-[11px] font-medium leading-none"
            >
              {statusLabel}
            </span>
          </div>
        </div>

        {/* Middle Row: Avatars + Influencer Count + Posted / Planned Reels */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
          <div className="flex items-center gap-2">
            {influencers.length > 0 ? (
              <>
                <div className="flex items-center -space-x-2">
                  {visibleAvatars.map((inf) => (
                    <MobileAvatar key={inf.id} id={inf.id} name={inf.name} />
                  ))}
                </div>
                <span className="font-medium tabular-nums">
                  {influencers.length} {influencers.length === 1 ? "influencer" : "influencers"}
                </span>
              </>
            ) : (
              <span className="text-[#94A3B8]">No influencers</span>
            )}
          </div>

          <span className="font-medium tabular-nums text-[#475569]">
            {plannedReels > 0
              ? `${postedReels}/${plannedReels} Reels${extraReels > 0 ? ` (+${extraReels} extra)` : ""}`
              : postedReels > 0
                ? `${postedReels} Reels posted`
                : "No deliverables"}
          </span>
        </div>

        {/* Progress Bar (hidden when no deliverables are planned) */}
        {plannedReels > 0 && (
          <div className="flex items-center gap-2.5">
            <div className="h-[4px] flex-1 overflow-hidden rounded-full bg-[#F1F5F9]">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${barPct}%`,
                  backgroundColor: isDeliveryComplete ? "#16A34A" : "#FB923C",
                }}
              />
            </div>
            <span className="shrink-0 text-[11px] font-semibold tabular-nums text-[#18181B]">
              {rawPct}%
            </span>
          </div>
        )}

        {/* Bottom Row: Financials + Navigation Chevron */}
        <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
          <div className="min-w-0 truncate">
            {canViewFinancials ? (
              f.influencer_count === 0 ? (
                <span className="text-[#94A3B8]">No financials yet</span>
              ) : allMissingPayout ? (
                <span className="font-medium text-[#DC2626]">Payouts missing</span>
              ) : (
                <span className="text-[#64748B]">
                  Profit{" "}
                  <span
                    className={`font-semibold tabular-nums ${
                      f.profit < 0
                        ? "text-[#DC2626]"
                        : f.profit > 0
                          ? "text-[#047857]"
                          : "text-[#18181B]"
                    }`}
                  >
                    {inr(f.profit)}
                  </span>
                  {f.cost_to_client > 0 && (
                    <span className="text-[#94A3B8]"> · Client {inr(f.cost_to_client)}</span>
                  )}
                </span>
              )
            ) : (
              <span className="text-[#64748B]">
                {plannedReels} {plannedReels === 1 ? "deliverable" : "deliverables"}
              </span>
            )}
          </div>
          <svg
            className="h-4 w-4 shrink-0 text-[#94A3B8]"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m9 18 6-6-6-6" />
          </svg>
        </div>
      </article>
    );
  };

  const contextMeta = contextCampaign ? getStatusMeta(contextCampaign) : null;
  const contextPinned = contextCampaign ? pinnedSet.has(contextCampaign.id) : false;

  return (
    <div className="min-w-0 space-y-3 overflow-x-hidden pb-[calc(88px+env(safe-area-inset-bottom))] md:hidden">
      {/* 1. Mobile Page Header */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-[#18181B]">
          Campaigns
        </h1>
        <Link
          href="/campaigns/new"
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full bg-[#FB923C] px-4 text-sm font-medium text-white transition hover:bg-[#F97316] active:scale-[0.98]"
        >
          + New
        </Link>
      </div>

      {actionError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
          {actionError}
        </div>
      )}

      {/* 2. Search Field + Filter Icon Button */}
      <div className="flex items-center gap-2">
        <div className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-xl border border-[#E5E7EB] bg-white px-3 focus-within:border-[#FB923C]">
          <svg
            className="h-4 w-4 shrink-0 text-[#64748B]"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search campaigns or brands..."
            aria-label="Search campaigns"
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-[#18181B] placeholder:text-[#94A3B8] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="rounded px-1 text-base leading-none text-[#64748B]"
            >
              ×
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setFilterSheetOpen(true)}
          aria-label="Filter by owner"
          className={`inline-flex min-h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border transition ${
            activePoc
              ? "border-[#FB923C] bg-[#FFF7ED] text-[#FB923C]"
              : "border-[#E5E7EB] bg-white text-[#475569]"
          }`}
        >
          <svg
            className="h-4 w-4"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
          </svg>
        </button>
      </div>

      {/* 3. Compact Status Dropdown + Card/List View Toggle */}
      <div className="flex items-center justify-between gap-2">
        <select
          aria-label="Filter by campaign status"
          value={activeStatus}
          onChange={(e) => router.push(buildHref(e.target.value, activePoc))}
          className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-[#E5E7EB] bg-white px-3 text-sm font-medium text-[#18181B] focus:border-[#FB923C] focus:outline-none"
        >
          <option value="">All campaigns ({statusCounts[""] ?? 0})</option>
          <option value="pending_closure">Pending Review ({statusCounts.pending_closure ?? 0})</option>
          <option value="planning">Planning ({statusCounts.planning ?? 0})</option>
          <option value="live">Active ({statusCounts.live ?? 0})</option>
          <option value="completed">Completed ({statusCounts.completed ?? 0})</option>
        </select>

        <div
          role="group"
          aria-label="View mode"
          className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-[#E5E7EB] bg-white p-1"
        >
          <button
            type="button"
            aria-label="Card view"
            aria-pressed={viewMode === "cards"}
            onClick={() => setViewMode("cards")}
            className={`grid h-8 w-8 place-items-center rounded-lg transition ${
              viewMode === "cards"
                ? "bg-[#FB923C]/15 text-[#FB923C]"
                : "text-[#64748B]"
            }`}
          >
            <svg className="h-4 w-4" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M2 2h5v5H2zM9 2h5v5H9zM2 9h5v5H2zM9 9h5v5H9z" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="List view"
            aria-pressed={viewMode === "list"}
            onClick={() => setViewMode("list")}
            className={`grid h-8 w-8 place-items-center rounded-lg transition ${
              viewMode === "list"
                ? "bg-[#FB923C]/15 text-[#FB923C]"
                : "text-[#64748B]"
            }`}
          >
            <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
              <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
            </svg>
          </button>
        </div>
      </div>

      {/* 4. Campaign Lists (Pinned + All/Filtered) */}
      {filtered.length === 0 ? (
        <div className="rounded-[16px] border border-[#E5E7EB] bg-white p-5 text-center">
          <p className="text-sm text-[#64748B]">
            {trimmed
              ? `No campaigns match "${query.trim()}".`
              : "No campaigns found for this filter."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {pinnedCampaigns.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center gap-1.5 px-0.5">
                <PinBadgeIcon className="h-3.5 w-3.5 shrink-0" />
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                  Pinned ({pinnedCampaigns.length})
                </h2>
              </div>
              <div className="flex flex-col gap-3">
                {pinnedCampaigns.map((c) => renderCampaignCard(c, true))}
              </div>
            </section>
          )}

          {unpinnedCampaigns.length > 0 && (
            <section className="space-y-2.5">
              {pinnedCampaigns.length > 0 && (
                <h2 className="px-0.5 text-xs font-semibold uppercase tracking-wider text-[#64748B]">
                  All campaigns ({unpinnedCampaigns.length})
                </h2>
              )}
              <div className="flex flex-col gap-3">
                {unpinnedCampaigns.map((c) => renderCampaignCard(c, false))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Centered Frosted-Glass Long-Press Contextual Popup */}
      <MobileContextPopupShell
        open={Boolean(contextCampaign)}
        ariaLabel={contextCampaign ? `Actions for ${contextCampaign.name}` : "Campaign actions"}
        contentKey={contextCampaign?.id ?? "none"}
        onClose={() => setContextCampaign(null)}
      >
        {contextCampaign && contextMeta && (
          <>
            {/* Popup Header: Campaign Icon + Name + Brand + Status Badge + Close */}
            <div className="relative flex items-start gap-3 px-5 pb-4 pt-5">
              <span
                aria-hidden="true"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FFF7ED] text-[#FB923C]"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m3 11 18-5v12L3 14v-3Z" />
                  <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
                </svg>
              </span>

              <div className="min-w-0 flex-1 pr-8">
                <h2 className="break-words text-[16px] font-semibold leading-snug text-[#18181B]">
                  {contextCampaign.name}
                </h2>
                <p className="mt-0.5 truncate text-[13px] text-[#64748B]">
                  {contextCampaign.brand ?? "No brand"}
                </p>
                <span
                  style={{
                    backgroundColor: contextMeta.statusStyle.bg,
                    color: contextMeta.statusStyle.color,
                  }}
                  className="mt-2 inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium leading-none"
                >
                  {contextMeta.statusLabel}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setContextCampaign(null)}
                aria-label="Close actions popup"
                className="absolute right-3.5 top-3.5 flex h-9 w-9 items-center justify-center rounded-full text-[#64748B] transition hover:bg-black/5 hover:text-[#18181B]"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            </div>

            {/* Contextual Actions */}
            <div className="divide-y divide-black/[0.06] border-t border-black/[0.06]">
              <button
                type="button"
                disabled={pending}
                onClick={() => handleTogglePin(contextCampaign)}
                className="flex min-h-[50px] w-full items-center gap-3 px-5 text-left text-sm font-medium text-[#18181B] transition hover:bg-black/[0.03] active:bg-black/[0.06] disabled:opacity-60"
              >
                <PinBadgeIcon className="h-4 w-4 shrink-0" />
                <span>{contextPinned ? "Unpin campaign" : "Pin campaign"}</span>
              </button>

              {canManage && (
                <>
                  <Link
                    href={`/campaigns/${contextCampaign.id}/edit`}
                    onClick={() => setContextCampaign(null)}
                    className="flex min-h-[50px] w-full items-center gap-3 px-5 text-sm font-medium text-[#18181B] transition hover:bg-black/[0.03] active:bg-black/[0.06]"
                  >
                    <svg className="h-4 w-4 shrink-0 text-[#FB923C]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 20h9" />
                      <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
                    </svg>
                    <span>Edit campaign</span>
                  </Link>

                  <button
                    type="button"
                    onClick={() => {
                      const target = contextCampaign;
                      setContextCampaign(null);
                      setDupTarget(target);
                    }}
                    className="flex min-h-[50px] w-full items-center gap-3 px-5 text-left text-sm font-medium text-[#18181B] transition hover:bg-black/[0.03] active:bg-black/[0.06]"
                  >
                    <svg className="h-4 w-4 shrink-0 text-[#64748B]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
                      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
                    </svg>
                    <span>Duplicate campaign</span>
                  </button>

                  {contextCampaign.status !== "archived" && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = contextCampaign;
                        setContextCampaign(null);
                        setConfirmAction({ campaign: target, mode: "archive" });
                      }}
                      className="flex min-h-[50px] w-full items-center gap-3 px-5 text-left text-sm font-medium text-[#18181B] transition hover:bg-black/[0.03] active:bg-black/[0.06]"
                    >
                      <svg className="h-4 w-4 shrink-0 text-[#64748B]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <rect width="20" height="5" x="2" y="3" rx="1" />
                        <path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" />
                        <path d="M10 12h4" />
                      </svg>
                      <span>Archive campaign</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const target = contextCampaign;
                      setContextCampaign(null);
                      setConfirmAction({ campaign: target, mode: "delete" });
                    }}
                    className="flex min-h-[50px] w-full items-center gap-3 px-5 text-left text-sm font-medium text-[#DC2626] transition hover:bg-red-50/70 active:bg-red-100/70"
                  >
                    <svg className="h-4 w-4 shrink-0 text-[#DC2626]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M3 6h18" />
                      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                    </svg>
                    <span>Delete campaign</span>
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </MobileContextPopupShell>

      {/* Duplicate Campaign Dialog */}
      <DuplicateCampaignDialog
        open={Boolean(dupTarget)}
        onClose={() => setDupTarget(null)}
        campaignId={dupTarget?.id ?? ""}
        campaignName={dupTarget?.name ?? ""}
      />

      {/* Archive / Delete Confirmation Dialog */}
      {confirmAction &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
            onClick={() => setConfirmAction(null)}
          >
            <div
              role="alertdialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-[20px] border border-[#E5E7EB] bg-white p-5 shadow-lg"
            >
              <h3 className="text-base font-semibold text-[#18181B]">
                {confirmAction.mode === "archive" ? "Archive campaign?" : "Delete campaign?"}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#64748B]">
                {confirmAction.mode === "archive"
                  ? `Move "${confirmAction.campaign.name}" to Archived campaigns?`
                  : `Move "${confirmAction.campaign.name}" to trash? You can restore it from database recovery within 30 days.`}
              </p>
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmAction(null)}
                  className="inline-flex min-h-[40px] items-center rounded-xl border border-[#E5E7EB] bg-white px-4 text-xs font-medium text-[#18181B]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmArchiveOrDelete}
                  className={`inline-flex min-h-[40px] items-center rounded-xl px-4 text-xs font-semibold text-white ${
                    confirmAction.mode === "delete" ? "bg-[#DC2626]" : "bg-[#FB923C]"
                  }`}
                >
                  {confirmAction.mode === "archive" ? "Archive" : "Delete"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Owner (POC) Filter Bottom Sheet */}
      {filterSheetOpen && (
        <div
          className="fixed inset-0 z-[1100] bg-black/35 backdrop-blur-[2px]"
          onClick={() => setFilterSheetOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Campaign owner filter"
            onClick={(e) => e.stopPropagation()}
            className="fixed inset-x-0 bottom-0 max-h-[80dvh] overflow-y-auto rounded-t-[24px] border-t border-[#E5E7EB] bg-white px-4 pb-[max(24px,env(safe-area-inset-bottom))] pt-3 shadow-2xl"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#D4D4D8]" />
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#18181B]">Filter by Owner</h2>
              <button
                type="button"
                onClick={() => setFilterSheetOpen(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-xs font-medium text-[#64748B]"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {pocOptions.map(([key, label]) => {
                const active = activePoc === key;
                return (
                  <Link
                    key={key || "all"}
                    href={buildHref(activeStatus, key)}
                    onClick={() => setFilterSheetOpen(false)}
                    className={`flex min-h-[44px] items-center justify-center rounded-xl border px-3 text-xs font-medium ${
                      active
                        ? "border-[#FB923C] bg-[#FFF7ED] text-[#C2410C]"
                        : "border-[#E5E7EB] bg-[#FAFAFA] text-[#18181B]"
                    }`}
                  >
                    <span className="truncate">{label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
