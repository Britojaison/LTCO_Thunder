"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { cap, compact, inr, pct } from "@/lib/format";
import type { CreatorCardImages, SearchRow } from "@/lib/services/influencers";
import { CreatorImage } from "./creator-card";
import { FavouriteButton } from "./favourite-button";

export function MobileInfluencerCard({
  row,
  images,
  index,
  checked,
  selectionMode,
  favourited,
  rate,
  rateFormat,
  onToggleSelect,
  onToggleFavourite,
  onLongPress,
}: {
  row: SearchRow;
  images?: CreatorCardImages;
  index: number;
  checked: boolean;
  selectionMode: boolean;
  favourited: boolean;
  rate: number | null;
  rateFormat: string;
  onToggleSelect: () => void;
  onToggleFavourite: (next: boolean) => void;
  onLongPress: () => void;
}) {
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);

  const clearTimer = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => clearTimer, []);

  return (
    <article
      data-selected={checked || undefined}
      onPointerDown={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest("button")) return;

        longPressTriggeredRef.current = false;
        pointerStartRef.current = { x: e.clientX, y: e.clientY };
        clearTimer();
        longPressTimerRef.current = setTimeout(() => {
          longPressTriggeredRef.current = true;
          if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
            navigator.vibrate(12);
          }
          onLongPress();
        }, 500);
      }}
      onPointerMove={(e) => {
        if (!pointerStartRef.current || !longPressTimerRef.current) return;
        const dist = Math.hypot(
          e.clientX - pointerStartRef.current.x,
          e.clientY - pointerStartRef.current.y,
        );
        if (dist > 8) {
          clearTimer();
          pointerStartRef.current = null;
        }
      }}
      onPointerUp={() => {
        clearTimer();
        pointerStartRef.current = null;
      }}
      onPointerCancel={() => {
        clearTimer();
        pointerStartRef.current = null;
      }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
          e.preventDefault();
          onLongPress();
        }
      }}
      className={`relative flex h-full min-w-0 select-none flex-col overflow-hidden rounded-[14px] border bg-white font-sans shadow-[0_1px_3px_rgba(15,23,42,0.05)] transition-colors [-webkit-touch-callout:none] ${
        checked ? "border-[#FB923C] ring-2 ring-[#FB923C]/50" : "border-[#E5E7EB]"
      }`}
    >
      {/* 4:3 Cover Image */}
      <div className="creator-cover !aspect-[4/3] !p-0" data-tone={index % 4}>
        <CreatorImage
          id={row.id}
          handle={row.handle}
          images={images}
          name={row.name}
          className="object-cover"
        />

        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          aria-label={`Select ${row.name}`}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onToggleSelect();
          }}
          className={`absolute left-2 top-2 z-20 flex h-7 w-7 items-center justify-center rounded-full border backdrop-blur-sm transition ${
            checked
              ? "border-[#FB923C] bg-[#FB923C] text-white"
              : "border-[#E4E4E7] bg-white/90 text-[#18181B]"
          }`}
        >
          {checked ? (
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          ) : (
            <span className="h-3 w-3 rounded-full border border-[#71717A]" aria-hidden="true" />
          )}
        </button>

        <FavouriteButton
          influencerId={row.id}
          initialFavourited={favourited}
          onToggle={onToggleFavourite}
          className="absolute right-2 top-2 z-20 h-7 w-7 backdrop-blur-sm"
        />
      </div>

      {/* Compact Card Details */}
      <div className="flex flex-1 flex-col justify-between gap-2 p-2.5">
        <div className="min-w-0">
          <h2 className="truncate text-[13px] font-semibold leading-snug text-[#18181B]">
            <Link
              href={`/influencers/${row.id}`}
              onClick={(e) => {
                if (longPressTriggeredRef.current) {
                  e.preventDefault();
                  e.stopPropagation();
                  longPressTriggeredRef.current = false;
                  return;
                }
                if (selectionMode) {
                  e.preventDefault();
                  onToggleSelect();
                }
              }}
              className="after:absolute after:inset-0 after:z-10"
            >
              {row.name}
            </Link>
          </h2>
          <p className="truncate text-[11px] text-[#64748B]">
            {row.handle ? `@${row.handle}` : "Handle pending"}
          </p>
        </div>

        <div className="space-y-1.5">
          {/* Followers & Engagement side by side with subtle vertical divider */}
          <div className="flex items-center rounded-lg border border-[#F1F5F9] bg-[#F9FBFA] px-2 py-1.5">
            <div className="min-w-0 flex-1 pr-1.5">
              <div className="text-[10px] font-medium text-[#64748B]">Followers</div>
              <div className="truncate text-xs font-semibold tabular-nums text-[#18181B]">
                {compact(row.followers)}
              </div>
            </div>
            <div className="h-6 w-px shrink-0 bg-[#E5E7EB]" aria-hidden="true" />
            <div className="min-w-0 flex-1 pl-2">
              <div className="text-[10px] font-medium text-[#64748B]">Engagement</div>
              <div className="truncate text-xs font-semibold tabular-nums text-[#18181B]">
                {pct(row.engagement_rate)}
              </div>
            </div>
          </div>

          {/* Reel Rate compact row */}
          <div className="flex items-center justify-between gap-2 px-0.5 text-[11px]">
            <span className="truncate text-[#64748B]">{cap(rateFormat)} rate</span>
            <span className="shrink-0 font-semibold tabular-nums text-[#18181B]">
              {rate === null ? "–" : inr(rate)}
            </span>
          </div>
        </div>
      </div>
    </article>
  );
}
