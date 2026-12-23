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
        className="h-9 w-9 shrink-0 rounded-full object-cover object-top ring-1 ring-black/10"
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/80 text-xs font-semibold text-[#18181B] ring-1 ring-black/10"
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
  const remaining = Math.max(0, total - 4);
  const hasMore = remaining > 0;
  const visible = expanded ? influencers : influencers.slice(0, 4);

  return (
    <div
      className="relative z-10 mt-2 border-t border-[#E9E3D9] pt-2.5"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-1.5">
          <span className="text-xs font-medium text-[#475569]">Influencers</span>
          <span className="text-xs font-medium tabular-nums text-[#64748B]">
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
            className="group/view inline-flex items-center gap-1 text-xs font-medium text-[#475569] transition-colors duration-150 hover:text-[#18181B]"
          >
            <span>{expanded ? "Show less" : "View all"}</span>
            <svg
              className="h-3 w-3 transition-transform duration-150 group-hover/view:translate-x-0.5"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3.5 8h9" />
              <path d="m8.5 4 4 4-4 4" />
            </svg>
          </button>
        )}
      </div>

      {total === 0 ? (
        <p className="text-xs text-[#64748B]">No influencers added yet.</p>
      ) : (
        <>
          <div
            className={
              expanded
                ? "grid max-h-52 grid-cols-1 gap-x-4 gap-y-2 overflow-y-auto overscroll-contain pr-1 sm:grid-cols-2 [color-scheme:light]"
                : "grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2"
            }
          >
            {visible.map((inf) => (
              <Link
                key={inf.id}
                href={`/influencers/${inf.id}`}
                onClick={(e) => e.stopPropagation()}
                className="group/row -mx-1.5 flex min-w-0 items-center gap-2.5 rounded-lg px-1.5 py-1 transition-colors duration-150 hover:bg-white/45"
              >
                <InfluencerMiniAvatar id={inf.id} name={inf.name} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold leading-tight text-[#18181B]">
                    {inf.name}
                  </div>
                  {inf.handle && (
                    <div className="mt-0.5 truncate text-[11px] leading-tight text-[#64748B]">
                      @{inf.handle}
                    </div>
                  )}
                </div>
                <svg
                  className="h-3.5 w-3.5 shrink-0 -translate-x-1 text-[#64748B] opacity-0 transition-all duration-150 group-hover/row:translate-x-0 group-hover/row:opacity-100"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M5 11 11 5" />
                  <path d="M6 5h5v5" />
                </svg>
              </Link>
            ))}
          </div>

          {!expanded && hasMore && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setExpanded(true);
              }}
              className="mt-2 inline-flex items-center text-xs font-medium text-[#475569] transition-colors duration-150 hover:text-[#18181B]"
            >
              +{remaining} more influencer{remaining === 1 ? "" : "s"}
            </button>
          )}
        </>
      )}
    </div>
  );
}
