"use client";

import Link from "next/link";
import { useState } from "react";
import type { CampaignInfluencerItem } from "@/lib/services/campaigns";

function InfluencerMiniAvatar({ id, name }: { id: string; name: string }) {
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
        onError={() => setFailed(true)}
        className="h-6 w-6 shrink-0 rounded-full border border-white/10 object-cover"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-[10px] font-semibold text-zinc-200"
    >
      {initials}
    </span>
  );
}

export function CampaignInfluencersPreview({
  influencers = [],
}: {
  influencers?: CampaignInfluencerItem[];
}) {
  const [expanded, setExpanded] = useState(false);
  const total = influencers.length;
  const hasMore = total > 4;
  const visible = expanded ? influencers : hasMore ? influencers.slice(0, 3) : influencers;

  return (
    <div
      className="relative z-10 mt-3 border-t border-zinc-800/80 pt-3"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-zinc-300">Influencers</span>
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-xs font-medium tabular-nums text-zinc-300">
            {total}
          </span>
        </div>
        {hasMore && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((prev) => !prev);
            }}
            className="text-xs font-medium text-zinc-300 underline-offset-2 transition-colors hover:text-white hover:underline"
          >
            {expanded ? "Show less" : "View all"}
          </button>
        )}
      </div>

      {total === 0 ? (
        <p className="text-xs text-zinc-400">No influencers added yet.</p>
      ) : (
        <div
          className={
            expanded
              ? "max-h-48 space-y-1.5 overflow-y-auto overscroll-contain pr-1 [color-scheme:dark]"
              : "space-y-1.5"
          }
        >
          {visible.map((inf) => (
            <Link
              key={inf.id}
              href={`/influencers/${inf.id}`}
              onClick={(e) => e.stopPropagation()}
              className="flex min-w-0 items-center gap-2 rounded-lg px-1.5 py-1 transition-colors hover:bg-white/[0.06]"
            >
              <InfluencerMiniAvatar id={inf.id} name={inf.name} />
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-200">
                {inf.name}
              </span>
              {inf.handle && (
                <span className="max-w-[42%] shrink-0 truncate text-[11px] text-zinc-400">
                  @{inf.handle}
                </span>
              )}
            </Link>
          ))}

          {!expanded && hasMore && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExpanded(true);
              }}
              className="inline-flex items-center rounded-md border border-zinc-700/70 bg-zinc-800/70 px-2 py-0.5 text-[11px] font-medium text-zinc-300 transition-colors hover:bg-zinc-700 hover:text-white"
            >
              +{total - 3} more
            </button>
          )}
        </div>
      )}
    </div>
  );
}
