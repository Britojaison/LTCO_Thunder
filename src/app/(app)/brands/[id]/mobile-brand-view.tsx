"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { MobileContextPopupShell } from "@/components/ui/mobile-context-popup";
import { resolveCampaignPalette } from "@/lib/campaign-colors";
import { getCampaignStatusStyle } from "@/lib/campaign-status-colors";
import { dateIN, inr } from "@/lib/format";
import type { Contact } from "@/lib/services/brands";
import type { listCampaigns } from "@/lib/services/campaigns";
import {
  deleteCampaignAction,
  setStatusAction,
  togglePinCampaignAction,
} from "../../campaigns/actions";
import { DuplicateCampaignDialog, PinBadgeIcon } from "../../campaigns/campaign-card-menu";
import { isCampaignAwaitingClosure } from "../../campaigns/status-badge";

type CampaignRow = Awaited<ReturnType<typeof listCampaigns>>[number];
type StatusFilter = "all" | "planning" | "live" | "pending_closure" | "completed" | "archived";

function brandInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "B"
  );
}

export function MobileBrandView({
  brand,
  logoUrl,
  campaigns,
  pinnedIds = [],
  today,
  canViewFinancials,
  canManage,
}: {
  brand: {
    id: string;
    name: string;
    category: string | null;
    client_contacts: Contact[];
    competitor_brands: string[];
  };
  logoUrl?: string;
  campaigns: CampaignRow[];
  pinnedIds?: string[];
  today: string;
  canViewFinancials: boolean;
  canManage: boolean;
}) {
  const router = useRouter();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [activeSheet, setActiveSheet] = useState<"contacts" | "competitors" | null>(null);
  const [showFinancials, setShowFinancials] = useState(false);

  // Long-press contextual popup state
  const [contextCampaign, setContextCampaign] = useState<CampaignRow | null>(null);
  const [dupTarget, setDupTarget] = useState<CampaignRow | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    campaign: CampaignRow;
    mode: "archive" | "delete";
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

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

  const handlePinChange = (campaignId: string, nextPinned: boolean) => {
    setLocalPinned((prev) => {
      const rest = prev.filter((id) => id !== campaignId);
      return nextPinned ? [campaignId, ...rest] : rest;
    });
  };

  const handleTogglePin = (campaign: CampaignRow) => {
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

  const getStatusKey = (c: CampaignRow): Exclude<StatusFilter, "all"> => {
    if (isCampaignAwaitingClosure(c.status, c.end_date, today)) return "pending_closure";
    return c.status;
  };

  const getStatusMeta = (c: CampaignRow) => {
    const awaitingClosure = isCampaignAwaitingClosure(c.status, c.end_date, today);
    const style = getCampaignStatusStyle(c.status, awaitingClosure);
    const label = awaitingClosure
      ? "Pending Review"
      : c.status === "live"
        ? "Active"
        : c.status === "completed"
          ? "Completed"
          : style.label;
    const pill =
      c.status === "completed" && !awaitingClosure
        ? { bg: "#ECFDF5", color: "#15803D" }
        : { bg: style.bg, color: style.color };
    return { label, pill };
  };

  const stats = useMemo(() => {
    let planning = 0;
    let completed = 0;
    for (const c of campaigns) {
      if (c.status === "planning") planning++;
      else if (c.status === "completed") completed++;
    }
    return { total: campaigns.length, planning, completed };
  }, [campaigns]);

  const filteredCampaigns = useMemo(() => {
    if (statusFilter === "all") return campaigns;
    return campaigns.filter((c) => getStatusKey(c) === statusFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaigns, statusFilter, today]);

  const financialTotals = useMemo(() => {
    let clientTotal = 0;
    let agencyTotal = 0;
    let profitTotal = 0;
    let comparableCount = 0;
    for (const c of campaigns) {
      clientTotal += c.fin.cost_to_client;
      agencyTotal += c.fin.cost_to_agency;
      profitTotal += c.fin.profit;
      if (c.fin.influencer_count > 0) comparableCount++;
    }
    return { clientTotal, agencyTotal, profitTotal, comparableCount };
  }, [campaigns]);

  const getLongPressProps = (c: CampaignRow) => ({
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

  const contextMeta = contextCampaign ? getStatusMeta(contextCampaign) : null;
  const contextPinned = contextCampaign ? pinnedSet.has(contextCampaign.id) : false;

  return (
    <div className="min-w-0 space-y-3 overflow-x-hidden pb-[calc(88px+env(safe-area-inset-bottom))] font-sans md:hidden">
      {/* 1. Brand Profile Header */}
      <header className="flex items-center justify-between gap-3 pt-1">
        <div className="flex min-w-0 items-center gap-3">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logoUrl}
              alt={brand.name}
              className="h-14 w-14 shrink-0 rounded-2xl border border-[#E5E7EB] bg-white object-contain p-1"
            />
          ) : (
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#E5E7EB] bg-white text-lg font-semibold text-[#171717]">
              {brandInitials(brand.name)}
            </span>
          )}
          <div className="min-w-0">
            <h1 className="truncate text-[20px] font-semibold leading-tight text-[#171717]">
              {brand.name}
            </h1>
            {brand.category && (
              <p className="mt-0.5 truncate text-[13px] text-[#6B7280]">{brand.category}</p>
            )}
          </div>
        </div>

        <Link
          href={`/brands/${brand.id}/edit`}
          aria-label="Edit brand"
          title="Edit brand"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#E5E7EB] bg-white text-[#171717] transition hover:border-[#FB923C] hover:text-[#FB923C]"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
          </svg>
        </Link>
      </header>

      {actionError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
          {actionError}
        </div>
      )}

      {/* 2. Brand Overview Statistics (3 compact cards in a single row) */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-[16px] border border-[#E5E7EB] bg-white px-3 py-2.5">
          <div className="text-[18px] font-semibold leading-tight tabular-nums text-[#171717]">
            {stats.total}
          </div>
          <div className="mt-0.5 truncate text-[11px] font-medium text-[#6B7280]">
            Total Campaigns
          </div>
        </div>
        <div className="rounded-[16px] border border-[#E5E7EB] bg-white px-3 py-2.5">
          <div className="text-[18px] font-semibold leading-tight tabular-nums text-[#171717]">
            {stats.planning}
          </div>
          <div className="mt-0.5 truncate text-[11px] font-medium text-[#6B7280]">
            Planning
          </div>
        </div>
        <div className="rounded-[16px] border border-[#E5E7EB] bg-white px-3 py-2.5">
          <div className="text-[18px] font-semibold leading-tight tabular-nums text-[#171717]">
            {stats.completed}
          </div>
          <div className="mt-0.5 truncate text-[11px] font-medium text-[#6B7280]">
            Completed
          </div>
        </div>
      </div>

      {/* 3. Quick Actions */}
      <div className="grid grid-cols-2 gap-2.5">
        <Link
          href={`/campaigns/new?brand=${brand.id}`}
          className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] bg-[#FB923C] px-3 text-sm font-medium text-white transition hover:bg-[#F97316] active:scale-[0.98]"
        >
          + New Campaign
        </Link>
        <Link
          href={`/brands/${brand.id}/report`}
          className="inline-flex min-h-[44px] items-center justify-center rounded-[12px] border border-[#E5E7EB] bg-white px-3 text-sm font-medium text-[#171717] transition hover:bg-[#F9FAFB] active:scale-[0.98]"
        >
          Client Report
        </Link>
      </div>

      {/* 4. Client Contacts & Competitor Brands (combined card) */}
      <section className="divide-y divide-[#F1F5F9] overflow-hidden rounded-[18px] border border-[#E5E7EB] bg-white">
        <button
          type="button"
          onClick={() => setActiveSheet("contacts")}
          className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition active:bg-[#F9FAFB]"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFF7ED] text-[#FB923C]">
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
            </span>
            <span className="truncate text-sm font-medium text-[#171717]">Client contacts</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="rounded-full bg-[#F4F4F5] px-2 py-0.5 text-xs font-medium tabular-nums text-[#6B7280]">
              {brand.client_contacts.length}
            </span>
            <svg className="h-4 w-4 text-[#94A3B8]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveSheet("competitors")}
          className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition active:bg-[#F9FAFB]"
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFF7ED] text-[#FB923C]">
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
              </svg>
            </span>
            <span className="truncate text-sm font-medium text-[#171717]">Competitor brands</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className="rounded-full bg-[#F4F4F5] px-2 py-0.5 text-xs font-medium tabular-nums text-[#6B7280]">
              {brand.competitor_brands.length}
            </span>
            <svg className="h-4 w-4 text-[#94A3B8]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </div>
        </button>
      </section>

      {/* Expandable Brand Financial Summary */}
      {canViewFinancials && campaigns.length > 0 && (
        <div className="rounded-[18px] border border-[#E5E7EB] bg-white px-4 py-2.5">
          <button
            type="button"
            onClick={() => setShowFinancials((v) => !v)}
            aria-expanded={showFinancials}
            className="flex min-h-[36px] w-full items-center justify-between text-xs font-medium text-[#171717]"
          >
            <span>Brand financial totals</span>
            <span className="text-[#FB923C]">
              {showFinancials ? "Hide" : "View"}
            </span>
          </button>
          {showFinancials && (
            <div className="mt-2 grid grid-cols-3 gap-2 border-t border-[#F1F5F9] pt-2.5 text-xs">
              <div>
                <div className="text-[11px] text-[#6B7280]">Client</div>
                <div className="mt-0.5 font-semibold tabular-nums text-[#171717]">
                  {inr(financialTotals.clientTotal)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#6B7280]">Agency</div>
                <div className="mt-0.5 font-semibold tabular-nums text-[#171717]">
                  {inr(financialTotals.agencyTotal)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#6B7280]">Profit</div>
                <div
                  className={`mt-0.5 font-semibold tabular-nums ${
                    financialTotals.profitTotal < 0
                      ? "text-[#DC2626]"
                      : financialTotals.profitTotal > 0
                        ? "text-[#15803D]"
                        : "text-[#171717]"
                  }`}
                >
                  {inr(financialTotals.profitTotal)}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5. Campaigns Section Header + Status Filter */}
      <div className="flex items-center justify-between gap-2 pt-1">
        <h2 className="text-[15px] font-semibold text-[#171717]">
          Campaigns <span className="font-normal text-[#6B7280]">({filteredCampaigns.length})</span>
        </h2>
        <select
          aria-label="Filter brand campaigns by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          className="min-h-[38px] max-w-[160px] rounded-[12px] border border-[#E5E7EB] bg-white px-2.5 text-xs font-medium text-[#171717] focus:border-[#FB923C] focus:outline-none"
        >
          <option value="all">All Campaigns</option>
          <option value="planning">Planning</option>
          <option value="live">Active</option>
          <option value="pending_closure">Pending Review</option>
          <option value="completed">Completed</option>
          <option value="archived">Archived</option>
        </select>
      </div>

      {/* 6. Campaign Cards */}
      {filteredCampaigns.length === 0 ? (
        <div className="rounded-[18px] border border-[#E5E7EB] bg-white p-5 text-center text-sm text-[#6B7280]">
          No campaigns match this filter.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filteredCampaigns.map((c, idx) => {
            const { label, pill } = getStatusMeta(c);
            const isPinned = pinnedSet.has(c.id);
            const palette = resolveCampaignPalette(c.card_color, idx);
            const isWhite = palette.deep === "#FFFFFF" && palette.mid === "#FFFFFF";
            const subtleTint = isWhite ? "#FFFFFF" : `${palette.mid}33`;
            const dateText = c.start_date
              ? `${dateIN(c.start_date)} – ${dateIN(c.end_date)}`
              : c.end_date
                ? `Ends ${dateIN(c.end_date)}`
                : "No dates set";

            return (
              <article
                key={c.id}
                {...getLongPressProps(c)}
                style={{ backgroundColor: subtleTint }}
                className="relative flex min-w-0 select-none [-webkit-touch-callout:none] flex-col gap-2 rounded-[18px] border border-[#E5E7EB] bg-white p-3.5 transition active:scale-[0.995]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-start gap-1.5">
                    {isPinned && <PinBadgeIcon className="mt-1 h-3.5 w-3.5 shrink-0" />}
                    <h3 className="min-w-0 break-words text-[15px] font-semibold leading-snug text-[#171717]">
                      <Link
                        href={`/campaigns/${c.id}`}
                        onClick={(e) => {
                          if (longPressTriggeredIdRef.current === c.id) {
                            e.preventDefault();
                            e.stopPropagation();
                            longPressTriggeredIdRef.current = null;
                          }
                        }}
                        className="after:absolute after:inset-0"
                      >
                        {c.name}
                      </Link>
                    </h3>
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
                      style={{ backgroundColor: pill.bg, color: pill.color }}
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-medium leading-none"
                    >
                      {label}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-xs text-[#6B7280]">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="inline-flex items-center gap-1 truncate">
                      <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <circle cx="12" cy="8" r="4" />
                        <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
                      </svg>
                      <span className="truncate">{c.poc ?? "No POC"}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 truncate">
                      <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <rect x="3" y="4" width="18" height="18" rx="2" />
                        <path d="M16 2v4M8 2v4M3 10h18" />
                      </svg>
                      <span className="truncate">{dateText}</span>
                    </span>
                  </div>
                  <svg className="h-4 w-4 shrink-0 text-[#94A3B8]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Contacts / Competitors Bottom Sheet */}
      {activeSheet && (
        <div
          className="fixed inset-0 z-[1100] bg-black/35 backdrop-blur-[2px]"
          onClick={() => setActiveSheet(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={activeSheet === "contacts" ? "Client contacts" : "Competitor brands"}
            onClick={(e) => e.stopPropagation()}
            className="fixed inset-x-0 bottom-0 max-h-[80dvh] overflow-y-auto rounded-t-[24px] border-t border-[#E5E7EB] bg-white px-4 pb-[max(24px,env(safe-area-inset-bottom))] pt-3 shadow-2xl"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#D4D4D8]" />
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#171717]">
                {activeSheet === "contacts" ? "Client contacts" : "Competitor brands"}
              </h2>
              <button
                type="button"
                onClick={() => setActiveSheet(null)}
                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full text-xs font-medium text-[#6B7280]"
              >
                Close
              </button>
            </div>

            {activeSheet === "contacts" ? (
              <div className="space-y-3">
                {brand.client_contacts.length === 0 ? (
                  <p className="text-sm text-[#6B7280]">No contacts yet.</p>
                ) : (
                  <ul className="divide-y divide-[#F1F5F9]">
                    {brand.client_contacts.map((c, i) => (
                      <li key={i} className="py-2.5 text-sm">
                        <div className="font-medium text-[#171717]">
                          {c.name || "–"}
                          {c.role && <span className="font-normal text-[#6B7280]"> · {c.role}</span>}
                        </div>
                        <div className="mt-0.5 text-xs text-[#6B7280]">
                          {[c.email, c.phone].filter(Boolean).join(" · ") || "No contact info"}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <Link
                  href={`/brands/${brand.id}/edit`}
                  onClick={() => setActiveSheet(null)}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[12px] border border-[#E5E7EB] bg-[#F9FAFB] text-sm font-medium text-[#171717]"
                >
                  Manage contacts in Edit Brand
                </Link>
              </div>
            ) : (
              <div className="space-y-3.5">
                {brand.competitor_brands.length === 0 ? (
                  <p className="text-sm text-[#6B7280]">None listed.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {brand.competitor_brands.map((comp) => (
                      <span
                        key={comp}
                        className="rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-1 text-xs font-medium text-[#171717]"
                      >
                        {comp}
                      </span>
                    ))}
                  </div>
                )}
                <Link
                  href={`/influencers?competitor_brand_id=${brand.id}&competitor_days=90`}
                  onClick={() => setActiveSheet(null)}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[12px] bg-[#FB923C] px-4 text-center text-xs font-medium text-white"
                >
                  Find influencers with no competitor promotion in 90 days
                </Link>
                <Link
                  href={`/brands/${brand.id}/edit`}
                  onClick={() => setActiveSheet(null)}
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[12px] border border-[#E5E7EB] bg-[#F9FAFB] text-sm font-medium text-[#171717]"
                >
                  Edit competitor brands
                </Link>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Centered Frosted-Glass Long-Press Contextual Popup (reused shell) */}
      <MobileContextPopupShell
        open={Boolean(contextCampaign)}
        ariaLabel={contextCampaign ? `Actions for ${contextCampaign.name}` : "Campaign actions"}
        contentKey={contextCampaign?.id ?? "none"}
        onClose={() => setContextCampaign(null)}
      >
        {contextCampaign && contextMeta && (
          <>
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
                  {brand.name}
                </p>
                <span
                  style={{ backgroundColor: contextMeta.pill.bg, color: contextMeta.pill.color }}
                  className="mt-2 inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-medium leading-none"
                >
                  {contextMeta.label}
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

      <DuplicateCampaignDialog
        open={Boolean(dupTarget)}
        onClose={() => setDupTarget(null)}
        campaignId={dupTarget?.id ?? ""}
        campaignName={dupTarget?.name ?? ""}
      />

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
              <p className="mt-1.5 text-xs leading-relaxed text-[#6B7280]">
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
    </div>
  );
}
