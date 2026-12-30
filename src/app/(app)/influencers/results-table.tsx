"use client";

import { PendingButton } from "@/components/ui/pending-button";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { CreatorCardImages, SearchRow } from "@/lib/services/influencers";
import { addToCampaignAction, toggleFavouriteInfluencerAction } from "./actions";
import { useInfluencersDirectory } from "./bulk-instagram-refresh";
import { Badge, FitScore } from "@/components/ui";
import { cap, compact, inr, pct } from "@/lib/format";
import { CopyButton } from "@/components/ui/copy-button";
import { CreatorCard, creatorInitials } from "./creator-card";
import { FavouriteButton } from "./favourite-button";
import { MobileInfluencerContextPopup } from "./mobile-context-popup";
import { MobileInfluencerCard } from "./mobile-influencer-card";

type Campaign = { id: string; name: string; brand: string };
const fitCell = "px-2 py-3 text-center tabular-nums";
const metricCell = "whitespace-nowrap px-3 py-3 text-right tabular-nums";

export function ResultsTable({
  rows,
  campaigns,
  rateFormat,
  view,
  images,
  favouriteIds = [],
}: {
  rows: SearchRow[];
  campaigns: Campaign[];
  rateFormat: string;
  view: "grid" | "list";
  images: Record<string, CreatorCardImages>;
  favouriteIds?: string[];
}) {
  const router = useRouter();
  const [prevFavIds, setPrevFavIds] = useState(favouriteIds);
  const [localFavs, setLocalFavs] = useState(() => new Set(favouriteIds));
  if (prevFavIds !== favouriteIds) {
    setPrevFavIds(favouriteIds);
    setLocalFavs(new Set(favouriteIds));
  }
  const [contextRow, setContextRow] = useState<SearchRow | null>(null);
  const [favPending, startFavTransition] = useTransition();

  const handlePopupToggleFavourite = (influencerId: string) => {
    const prev = localFavs.has(influencerId);
    const next = !prev;
    setLocalFavs((cur) => {
      const copy = new Set(cur);
      if (next) copy.add(influencerId);
      else copy.delete(influencerId);
      return copy;
    });
    startFavTransition(async () => {
      const res = await toggleFavouriteInfluencerAction(influencerId);
      if (res.error) {
        setLocalFavs((cur) => {
          const copy = new Set(cur);
          if (prev) copy.add(influencerId);
          else copy.delete(influencerId);
          return copy;
        });
        return;
      }
      if (typeof res.favourited === "boolean") {
        const confirmed = res.favourited;
        setLocalFavs((cur) => {
          const copy = new Set(cur);
          if (confirmed) copy.add(influencerId);
          else copy.delete(influencerId);
          return copy;
        });
      }
      router.refresh();
    });
  };
  const {
    selected,
    setSelected,
    toggleSelected: toggle,
    selectionMode,
    deletedIds,
    deleting,
    openDeleteModal,
  } = useInfluencersDirectory();
  const [campaignChoice, setCampaignChoice] = useState("");
  const [result, setResult] = useState<{ ok?: string; error?: string }>({});
  const [pending, start] = useTransition();

  const visibleRows = rows.filter((row) => !deletedIds.has(row.id));
  const selectedIds = visibleRows.filter((row) => selected.has(row.id)).map((row) => row.id);
  const allOn = visibleRows.length > 0 && selectedIds.length === visibleRows.length;
  const campaignId = campaigns.find((campaign) => campaign.id === campaignChoice)?.id ?? campaigns[0]?.id ?? "";
  const rateOf = (r: SearchRow) =>
    ({ reel: r.rate_reel, story: r.rate_story, carousel: r.rate_carousel, collab: r.rate_collab } as Record<string, number | null>)[rateFormat];

  return (
    <div>
      {selectedIds.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E4E7] bg-[#F8F9FB] px-4 py-2.5 backdrop-blur-md">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-semibold text-[#18181B] tabular-nums">
              {selectedIds.length} selected
            </span>
            <button
              type="button"
              disabled={pending || deleting}
              onClick={() =>
                setSelected(allOn ? new Set() : new Set(visibleRows.map((r) => r.id)))
              }
              className="rounded-lg border border-[#E4E4E7] bg-[#F4F4F5] px-2.5 py-1 text-xs font-medium text-[#18181B] transition-colors hover:bg-[#E4E4E7] hover:text-[#18181B]"
            >
              {allOn ? "Clear" : "Select all"}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {campaigns.length ? (
              <>
                <select
                  aria-label="Campaign"
                  value={campaignId}
                  onChange={(e) => setCampaignChoice(e.target.value)}
                  className="creator-bulk-select !min-h-9 !w-auto max-w-[220px] !px-3"
                  disabled={pending || deleting}
                >
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.brand ? `${c.brand} · ` : ""}
                      {c.name}
                    </option>
                  ))}
                </select>
                <PendingButton
                  pending={pending}
                  disabled={!selectedIds.length || deleting}
                  className="creator-control creator-primary !min-h-9 !px-3.5 !text-xs"
                  onClick={() =>
                    start(async () => {
                      setResult({});
                      const res = await addToCampaignAction(campaignId, selectedIds);
                      setResult(res);
                      if (res.ok) setSelected(new Set());
                    })
                  }
                >
                  <span aria-hidden="true" className="mr-1.5 text-base leading-none">+</span>
                  Add to campaign
                </PendingButton>
              </>
            ) : (
              <Link href="/campaigns/new" className="creator-text-link text-xs">
                Create a campaign to add influencers
              </Link>
            )}

            <button
              type="button"
              disabled={pending || deleting}
              onClick={() => void openDeleteModal(selectedIds)}
              className="rounded-lg border border-rose-500/30 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-[#DC2626] transition-colors hover:bg-rose-500/25 disabled:opacity-50"
            >
              Delete
            </button>
          </div>
        </div>
      )}

      {(result.ok || result.error) && (
        <p
          role={result.error ? "alert" : "status"}
          className={`creator-selection-message ${result.error ? "text-[#DC2626]" : "text-[#15803D]"}`}
        >
          {result.error ?? result.ok}
        </p>
      )}

      {view === "grid" ? (
        <>
          <div className="grid auto-rows-fr grid-cols-2 gap-3 pb-[calc(88px+env(safe-area-inset-bottom))] md:hidden">
            {visibleRows.map((row, index) => (
              <MobileInfluencerCard
                key={row.id}
                row={row}
                index={index}
                images={images[row.id]}
                checked={selected.has(row.id)}
                selectionMode={selectionMode}
                favourited={localFavs.has(row.id)}
                rate={rateOf(row)}
                rateFormat={rateFormat}
                onToggleSelect={() => toggle(row.id)}
                onToggleFavourite={(next) => {
                  setLocalFavs((cur) => {
                    const copy = new Set(cur);
                    if (next) copy.add(row.id);
                    else copy.delete(row.id);
                    return copy;
                  });
                }}
                onLongPress={() => setContextRow(row)}
              />
            ))}
          </div>

          <div className="creator-grid hidden md:grid">
            {visibleRows.map((row, index) => (
              <CreatorCard
                key={row.id}
                row={row}
                index={index}
                checked={selected.has(row.id)}
                selectionMode={selectionMode}
                onToggle={() => toggle(row.id)}
                images={images[row.id]}
                rate={rateOf(row)}
                rateFormat={rateFormat}
                favourited={localFavs.has(row.id)}
                onLongPress={() => setContextRow(row)}
              />
            ))}
          </div>
        </>
      ) : (
        <div className="creator-table overflow-x-auto">
          <table className="w-full min-w-[52rem] table-fixed text-sm text-slate-800">
            <thead className="border-b border-stone-300 bg-[#eee8df] text-left text-xs font-semibold text-stone-800">
              <tr>
                <th className="w-10 px-2 py-3 text-center align-middle">
                  <input
                    type="checkbox"
                    aria-label="Select all"
                    checked={allOn}
                    onChange={() =>
                      setSelected(allOn ? new Set() : new Set(visibleRows.map((r) => r.id)))
                    }
                  />
                </th>
                <th className={`w-16 ${fitCell}`}>Fit</th>
                <th className="w-[24%] p-2">Influencer</th>
                <th className="p-2">Location</th>
                <th className="p-2">Niches</th>
                <th className={metricCell}>Followers</th>
                <th className={`w-16 ${metricCell}`}>ER</th>
                <th className={metricCell}>Avg views</th>
                <th className={metricCell} title="Latest amount paid, or quoted rate if no deals yet">
                  {cap(rateFormat)} rate
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((r) => (
                <tr
                  key={r.id}
                  className={`border-b border-stone-200 last:border-0 ${
                    selected.has(r.id) ? "bg-orange-100" : "hover:bg-orange-50/60"
                  }`}
                >
                  <td className="px-2 py-3 text-center">
                    <input
                      type="checkbox"
                      aria-label={`Select ${r.name}`}
                      checked={selected.has(r.id)}
                      onChange={() => toggle(r.id)}
                    />
                  </td>
                  <td className={fitCell}><FitScore score={r.fit_score} /></td>
                  <td className="p-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-orange-100 text-xs font-bold text-orange-950"
                      >
                        {creatorInitials(r.name)}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Link href={`/influencers/${r.id}`} className="font-semibold text-slate-900 hover:underline">
                            {r.name}
                          </Link>
                          <FavouriteButton influencerId={r.id} initialFavourited={localFavs.has(r.id)} className="h-6 w-6" />
                        </div>
                        <div className="flex flex-wrap items-center gap-1 text-xs text-slate-500">
                          <span>{r.handle ? `@${r.handle}` : "Handle pending"}</span>
                          {r.handle && <CopyButton value={`@${r.handle}`} label="Copy username" />}
                          {r.worked_before && (
                            <Badge tone="green">
                              <svg className="mr-1 h-3 w-3" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="m3 8 3.2 3.2L13 4.8" />
                              </svg>
                              Worked with us
                            </Badge>
                          )}
                          {r.is_blacklisted && <Badge tone="red">Blacklisted</Badge>}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="p-2 text-slate-700">{[r.city, r.state].filter(Boolean).map(cap).join(", ") || "–"}</td>
                  <td className="p-2 text-slate-700">{r.niche_tags.slice(0, 3).map(cap).join(", ") || "–"}</td>
                  <td className={`${metricCell} text-slate-800`}>{compact(r.followers)}</td>
                  <td className={`${metricCell} text-slate-800`}>{pct(r.engagement_rate)}</td>
                  <td className={`${metricCell} text-slate-800`}>{compact(r.avg_reel_views)}</td>
                  <td className={`${metricCell} text-slate-800`}>{inr(rateOf(r))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <MobileInfluencerContextPopup
        row={contextRow}
        images={contextRow ? images[contextRow.id] : undefined}
        favourited={contextRow ? localFavs.has(contextRow.id) : false}
        favouritePending={favPending}
        onClose={() => setContextRow(null)}
        onToggleFavourite={handlePopupToggleFavourite}
        onRequestDelete={(id) => void openDeleteModal([id])}
      />
    </div>
  );
}
