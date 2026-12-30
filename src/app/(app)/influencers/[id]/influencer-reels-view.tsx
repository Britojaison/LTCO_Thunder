"use client";

import { useMemo, useState } from "react";
import { compact, pct } from "@/lib/format";
import { classifyAndRankReels, type ReelItem, type ReelQuadrant } from "@/lib/reels-ranking";
import { QuadrantSummaryInfoPopover, ReelsCardGrid } from "@/app/(app)/reels/reels-client";

type InfluencerReelSort = "score" | "views" | "likes" | "er" | "newest";

export function InfluencerReelsView({ reels }: { reels: ReelItem[] }) {
  const [sort, setSort] = useState<InfluencerReelSort>("score");
  const [quadrant, setQuadrant] = useState<ReelQuadrant | "">("");

  const { ranked, summaries } = useMemo(() => classifyAndRankReels(reels), [reels]);

  const sorted = useMemo(() => {
    const filtered = quadrant ? ranked.filter((r) => r.quadrant === quadrant) : ranked;
    const copy = [...filtered];
    switch (sort) {
      case "views":
        copy.sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
        break;
      case "likes":
        copy.sort((a, b) => (b.likes ?? -1) - (a.likes ?? -1));
        break;
      case "er":
        copy.sort((a, b) => (b.engagementRate ?? -1) - (a.engagementRate ?? -1));
        break;
      case "newest":
        copy.sort((a, b) => (b.postedAt ?? "").localeCompare(a.postedAt ?? ""));
        break;
      case "score":
      default:
        copy.sort((a, b) => a.rank - b.rank);
        break;
    }
    return copy;
  }, [ranked, quadrant, sort]);

  const stats = useMemo(() => {
    const totalViews = reels.reduce((acc, r) => acc + (r.views ?? 0), 0);
    const totalLikes = reels.reduce((acc, r) => acc + (r.likes ?? 0), 0);
    const erValues = reels
      .map((r) => r.engagementRate)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const avgEr =
      erValues.length > 0
        ? Math.round((erValues.reduce((a, b) => a + b, 0) / erValues.length) * 100) / 100
        : null;
    return { totalViews, totalLikes, avgEr };
  }, [reels]);

  if (reels.length === 0) {
    return (
      <div className="rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] p-10 text-center">
        <p className="text-sm font-medium text-[#18181B]">No reels recorded for this influencer yet.</p>
        <p className="mt-1 text-xs text-[#71717A]">
          Reels added inside campaign deals for this creator will appear here automatically.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] px-4 py-3">
          <div className="text-xs text-[#71717A]">Total reels</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-[#18181B]">{reels.length}</div>
        </div>
        <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] px-4 py-3">
          <div className="text-xs text-[#71717A]">Total views</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-[#18181B]">{compact(stats.totalViews)}</div>
        </div>
        <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] px-4 py-3">
          <div className="text-xs text-[#71717A]">Total likes</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-[#18181B]">{compact(stats.totalLikes)}</div>
        </div>
        <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] px-4 py-3">
          <div className="text-xs text-[#71717A]">Avg ER</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-[#18181B]">{pct(stats.avgEr)}</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 overflow-visible">
        <span className="text-xs text-[#71717A]">
          Showing {sorted.length} of {reels.length} reel{reels.length === 1 ? "" : "s"}
        </span>
        <div className="flex flex-wrap items-center gap-1.5 overflow-visible">
          <span className="mr-1 text-xs text-[#71717A]">Sort by:</span>
          {(
            [
              ["score", "Rank"],
              ["views", "Views"],
              ["likes", "Likes"],
              ["er", "Engagement %"],
              ["newest", "Newest"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSort(key)}
              className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                sort === key
                  ? "border-[#FA7929]/50 bg-[#FA7929]/15 text-[#FDBA74]"
                  : "border-[#E4E4E7] bg-[#F8F9FB] text-[#71717A] hover:border-[#E4E4E7] hover:text-[#18181B]"
              }`}
            >
              {label}
            </button>
          ))}

          <span className="ml-1">
            <QuadrantSummaryInfoPopover
              summaries={summaries}
              activeQuadrant={quadrant}
              onSelectQuadrant={(q) => setQuadrant(q ?? "")}
            />
          </span>
        </div>
      </div>

      <ReelsCardGrid
        reels={sorted}
        getInternalHref={(reel) => `/campaigns/${reel.campaignId}/reels?reel=${encodeURIComponent(reel.id)}`}
      />
    </div>
  );
}
