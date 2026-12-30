"use client";

import { useMemo, useState } from "react";
import { Card } from "@/components/ui";
import type { CampaignInfluencerItem, listCampaigns, PipelineMix } from "@/lib/services/campaigns";
import { CampaignCard } from "./campaign-cards";
import { CampaignTable } from "./campaign-table";
import { isCampaignAwaitingClosure } from "./status-badge";

type Row = Awaited<ReturnType<typeof listCampaigns>>[number];

const SECTIONS = [
  ["live", "Active & Ongoing"],
  ["pending_closure", "Pending Closure / Review"],
  ["planning", "Planning"],
  ["completed", "Completed"],
  ["archived", "Archived"],
] as const;

export function CampaignsBrowser({
  campaigns,
  mixEntries,
  influencerEntries,
  pinnedIds = [],
  view,
  today,
}: {
  campaigns: Row[];
  mixEntries: Array<[string, PipelineMix]>;
  influencerEntries: Array<[string, CampaignInfluencerItem[]]>;
  pinnedIds?: string[];
  view: "cards" | "table";
  today: string;
}) {
  const [query, setQuery] = useState("");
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

  const mixMap = useMemo(() => new Map(mixEntries), [mixEntries]);
  const infMap = useMemo(() => new Map(influencerEntries), [influencerEntries]);

  const trimmed = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    return trimmed
      ? campaigns.filter((c) => c.name.toLowerCase().includes(trimmed))
      : campaigns;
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

  const sectionOf = (c: Row) =>
    isCampaignAwaitingClosure(c.status, c.end_date, today) ? "pending_closure" : c.status;

  return (
    <div className="space-y-5">
      {/* Compact Left-Aligned Campaign Search */}
      <div className="flex w-full sm:w-[390px]">
        <div className="flex h-10 w-full items-center gap-2.5 rounded-xl border border-[#E7E5E4] bg-[#FFFFFF] px-3 shadow-xs transition focus-within:border-[#FB923C] focus-within:ring-2 focus-within:ring-[#FB923C]/20">
          <svg
            className="h-4 w-4 shrink-0 text-[#78716C]"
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
            placeholder="Search campaigns..."
            aria-label="Search campaigns"
            className="h-full w-full bg-transparent text-xs text-[#1C1917] placeholder:text-[#78716C] focus:outline-none sm:text-sm"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear campaign search"
              className="rounded-md px-1 text-sm leading-none text-[#78716C] hover:bg-[#F5F5F4] hover:text-[#1C1917]"
            >
              ×
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-[#475569]">
              {trimmed
                ? `No campaigns match "${query.trim()}".`
                : "No campaigns here yet."}
            </p>
            {trimmed && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="text-xs font-medium text-[#C2410C] hover:underline"
              >
                Clear search
              </button>
            )}
          </div>
        </Card>
      ) : view === "table" ? (
        <div className="space-y-6">
          {pinnedCampaigns.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-base font-semibold text-[#18181B]">
                Pinned campaigns <span className="font-normal text-[#64748B]">({pinnedCampaigns.length})</span>
              </h2>
              <CampaignTable
                campaigns={pinnedCampaigns}
                today={today}
                pinnedIds={pinnedSet}
                onPinChange={handlePinChange}
              />
            </section>
          )}
          {unpinnedCampaigns.length > 0 && (
            <CampaignTable
              campaigns={unpinnedCampaigns}
              today={today}
              pinnedIds={pinnedSet}
              onPinChange={handlePinChange}
            />
          )}
        </div>
      ) : (
        (() => {
          let cardIdx = 0;
          return (
            <>
              {pinnedCampaigns.length > 0 && (
                <section className="space-y-3">
                  <h2 className="text-base font-semibold text-[#18181B]">
                    Pinned campaigns <span className="font-normal text-[#64748B]">({pinnedCampaigns.length})</span>
                  </h2>
                  <div className="grid auto-rows-fr grid-cols-1 gap-4 md:grid-cols-2">
                    {pinnedCampaigns.map((c) => {
                      const colorIndex = cardIdx++;
                      return (
                        <CampaignCard
                          key={c.id}
                          c={c}
                          today={today}
                          colorIndex={colorIndex}
                          mix={mixMap.get(c.id) ?? { total: 0, working: 0, confirmed: 0, done: 0, dropped: 0 }}
                          influencers={infMap.get(c.id)}
                          pinned={true}
                          onPinChange={(next) => handlePinChange(c.id, next)}
                        />
                      );
                    })}
                  </div>
                </section>
              )}
              {SECTIONS.map(([key, label]) => {
                const list = unpinnedCampaigns.filter((c) => sectionOf(c) === key);
                if (!list.length) return null;
                return (
                  <section key={key} className="space-y-3">
                    <h2 className="text-base font-semibold text-[#18181B]">
                      {label} <span className="font-normal text-[#64748B]">({list.length})</span>
                    </h2>
                    <div className="grid auto-rows-fr grid-cols-1 gap-4 md:grid-cols-2">
                      {list.map((c) => {
                        const colorIndex = cardIdx++;
                        return (
                          <CampaignCard
                            key={c.id}
                            c={c}
                            today={today}
                            colorIndex={colorIndex}
                            mix={mixMap.get(c.id) ?? { total: 0, working: 0, confirmed: 0, done: 0, dropped: 0 }}
                            influencers={infMap.get(c.id)}
                            pinned={false}
                            onPinChange={(next) => handlePinChange(c.id, next)}
                          />
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </>
          );
        })()
      )}
    </div>
  );
}
