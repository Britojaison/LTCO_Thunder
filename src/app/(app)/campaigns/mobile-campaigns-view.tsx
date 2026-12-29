"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { CampaignInfluencerItem, listCampaigns, PipelineMix } from "@/lib/services/campaigns";
import { isCampaignAwaitingClosure } from "./status-badge";
import { inr } from "@/lib/format";

type Row = Awaited<ReturnType<typeof listCampaigns>>[number];

type StatusKey = "" | "pending_closure" | "planning" | "live" | "completed";

const STATUS_PILLS: ReadonlyArray<{ key: StatusKey; label: string }> = [
  { key: "", label: "All" },
  { key: "pending_closure", label: "Pending Review" },
  { key: "planning", label: "Planning" },
  { key: "live", label: "Active" },
  { key: "completed", label: "Completed" },
];

function getMobileStatusBadge(status: string, awaitingClosure: boolean) {
  if (awaitingClosure) {
    return {
      label: "Pending Review",
      cls: "border-pink-200 bg-pink-50 text-pink-700",
    };
  }
  switch (status) {
    case "planning":
      return {
        label: "Planning",
        cls: "border-blue-200 bg-blue-50 text-blue-700",
      };
    case "live":
      return {
        label: "Active",
        cls: "border-orange-200 bg-orange-50 text-[#C2410C]",
      };
    case "completed":
      return {
        label: "Completed",
        cls: "border-emerald-200 bg-emerald-50 text-emerald-700",
      };
    default:
      return {
        label: status,
        cls: "border-zinc-200 bg-zinc-100 text-zinc-700",
      };
  }
}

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
        className="h-[34px] w-[34px] shrink-0 rounded-full border-2 border-white bg-[#F4F4F5] object-cover object-top"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full border-2 border-white bg-[#F4F4F5] text-[11px] font-semibold text-[#18181B]"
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
  today,
  canViewFinancials,
}: {
  campaigns: Row[];
  statusCounts: Record<StatusKey, number>;
  activeStatus: string;
  activePoc: string;
  pocOptions: Array<[string, string]>;
  mixEntries: Array<[string, PipelineMix]>;
  influencerEntries: Array<[string, CampaignInfluencerItem[]]>;
  reelCountEntries: Array<[string, number]>;
  today: string;
  canViewFinancials: boolean;
}) {
  const [query, setQuery] = useState("");
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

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

  const buildHref = (nextStatus: string, nextPoc: string) => {
    const params = new URLSearchParams();
    if (nextStatus) params.set("status", nextStatus);
    if (nextPoc) params.set("poc", nextPoc);
    const qs = params.toString();
    return `/campaigns${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="space-y-3.5 md:hidden">
      {/* 1. Campaigns Heading + Orange + New Button */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-[22px] font-semibold leading-tight tracking-tight text-[#18181B]">
          Campaigns
        </h1>
        <Link
          href="/campaigns/new"
          className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-full bg-[#FA7929] px-4 text-sm font-medium text-white transition active:scale-[0.98]"
        >
          <span>+ New</span>
        </Link>
      </div>

      {/* 2. Search Field + Separate Filter Button */}
      <div className="flex items-center gap-2">
        <div className="flex min-h-[44px] flex-1 items-center gap-2 rounded-xl border border-[#E5E7EB] bg-white px-3 focus-within:border-[#FA7929]">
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
            className="h-full w-full bg-transparent text-sm text-[#18181B] placeholder:text-[#94A3B8] focus:outline-none"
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
          aria-label="More campaign filters"
          className={`inline-flex min-h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border transition ${
            activePoc
              ? "border-[#FA7929] bg-[#FFF7ED] text-[#FA7929]"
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

      {/* Horizontally Scrollable Status Filter Pills */}
      <div className="no-scrollbar -mx-4 !mb-4 flex flex-nowrap items-center gap-2 overflow-x-auto px-4 [touch-action:pan-x] [-webkit-overflow-scrolling:touch]">
        {STATUS_PILLS.map((pill) => {
          const isActive = activeStatus === pill.key;
          const count = statusCounts[pill.key] ?? 0;
          return (
            <Link
              key={pill.key || "all"}
              href={buildHref(pill.key, activePoc)}
              className={`inline-flex min-h-[38px] flex-none shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-medium transition ${
                isActive
                  ? "border-[#FA7929] bg-[#FA7929] text-white"
                  : "border-[#E5E7EB] bg-white text-[#475569]"
              }`}
            >
              <span>{pill.label}</span>
              <span
                className={`tabular-nums ${
                  isActive ? "text-white/90" : "text-[#94A3B8]"
                }`}
              >
                {count}
              </span>
            </Link>
          );
        })}
      </div>

      {/* 3. Compact White Campaign Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-[16px] border border-[#E5E7EB] bg-white p-5 text-center">
          <p className="text-sm text-[#64748B]">
            {trimmed
              ? `No campaigns match "${query.trim()}".`
              : "No campaigns found for this filter."}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((c) => {
            const awaitingClosure = isCampaignAwaitingClosure(c.status, c.end_date, today);
            const badge = getMobileStatusBadge(c.status, awaitingClosure);
            const influencers = infMap.get(c.id) ?? [];
            const visibleAvatars = influencers.slice(0, 3);
            const extraCount = Math.max(0, influencers.length - 3);
            const mix = mixMap.get(c.id) ?? {
              total: 0,
              working: 0,
              confirmed: 0,
              done: 0,
              dropped: 0,
            };
            const plannedDeliverables = Math.max(0, mix.total - mix.dropped);
            const postedReels = reelCountMap.get(c.id) ?? 0;
            const progressPct =
              plannedDeliverables > 0
                ? Math.min(100, Math.round((postedReels / plannedDeliverables) * 100))
                : postedReels > 0
                  ? 100
                  : 0;
            const f = c.fin;
            const allMissingPayout =
              f.influencer_count > 0 && f.missing_payout === f.influencer_count;

            return (
              <article
                key={c.id}
                className="relative flex flex-col gap-3 rounded-[16px] border border-[#E5E7EB] bg-white p-4 transition active:scale-[0.995]"
              >
                {/* Top: Title + Brand + Status Badge */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-[16px] font-semibold leading-snug text-[#18181B]">
                      <Link
                        href={`/campaigns/${c.id}`}
                        className="after:absolute after:inset-0"
                      >
                        {c.name}
                      </Link>
                    </h2>
                    <p className="mt-0.5 truncate text-[13px] font-normal text-[#64748B]">
                      {c.brand ?? "No brand"}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-medium leading-none ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                </div>

                {/* Influencer Avatars */}
                <div className="flex items-center gap-2.5">
                  {influencers.length > 0 ? (
                    <>
                      <div className="flex items-center -space-x-2">
                        {visibleAvatars.map((inf) => (
                          <MobileAvatar key={inf.id} id={inf.id} name={inf.name} />
                        ))}
                      </div>
                      <span className="text-xs font-medium text-[#475569]">
                        {extraCount > 0
                          ? `+${extraCount} influencer${extraCount === 1 ? "" : "s"}`
                          : `${influencers.length} influencer${influencers.length === 1 ? "" : "s"}`}
                      </span>
                    </>
                  ) : (
                    <span className="text-xs text-[#94A3B8]">No influencers yet</span>
                  )}
                </div>

                {/* Reel Publication Progress */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[#475569]">
                      {plannedDeliverables === 0 && postedReels === 0
                        ? "No Reels planned"
                        : `${postedReels}/${plannedDeliverables} Reels posted`}
                    </span>
                    <span className="font-semibold tabular-nums text-[#18181B]">
                      {progressPct}%
                    </span>
                  </div>
                  <div className="h-[5px] w-full overflow-hidden rounded-full bg-[#F1F5F9]">
                    <div
                      className="h-full rounded-full bg-[#FA7929] transition-all"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>

                {/* Divider + Bottom Row */}
                <div className="flex items-center justify-between gap-2 border-t border-[#F1F5F9] pt-2.5 text-xs">
                  <div className="min-w-0">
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
                        </span>
                      )
                    ) : (
                      <span className="text-[#64748B]">
                        {plannedDeliverables} deliverable{plannedDeliverables === 1 ? "" : "s"}
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 font-medium text-[#FA7929]">
                    View campaign →
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Additional Filters Bottom Sheet */}
      {filterSheetOpen && (
        <div
          className="fixed inset-0 z-[1100] bg-black/35 backdrop-blur-[2px]"
          onClick={() => setFilterSheetOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Campaign filters"
            onClick={(e) => e.stopPropagation()}
            className="fixed inset-x-0 bottom-0 max-h-[80dvh] overflow-y-auto rounded-t-[24px] border-t border-[#E5E7EB] bg-white px-4 pb-[max(24px,env(safe-area-inset-bottom))] pt-3 shadow-2xl"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#D4D4D8]" />
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#18181B]">Campaign Filters</h2>
              <button
                type="button"
                onClick={() => setFilterSheetOpen(false)}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-xs font-medium text-[#64748B]"
              >
                Close
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <p className="mb-2 text-xs font-medium text-[#64748B]">Owner (POC)</p>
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
                            ? "border-[#FA7929] bg-[#FFF7ED] text-[#C2410C]"
                            : "border-[#E5E7EB] bg-[#FAFAFA] text-[#18181B]"
                        }`}
                      >
                        <span className="truncate">{label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-[#F1F5F9] pt-3">
                <Link
                  href="/import"
                  onClick={() => setFilterSheetOpen(false)}
                  className="flex min-h-[44px] w-full items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#FAFAFA] text-sm font-medium text-[#18181B]"
                >
                  Import campaigns from spreadsheet
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
