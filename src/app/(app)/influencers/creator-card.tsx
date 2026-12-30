"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { CreatorCardImages, SearchRow } from "@/lib/services/influencers";
import { cap, compact, inr, pct } from "@/lib/format";
import { CopyButton } from "@/components/ui/copy-button";
import { FavouriteButton } from "./favourite-button";

export function creatorInitials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0] ?? "").join("").toUpperCase();
}

export function CreatorImage({
  id, handle, images, name, className = "",
}: {
  id?: string; handle?: string | null; images: CreatorCardImages | undefined; name: string; className?: string;
}) {
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const coverEndpoint = id && handle
    ? `/api/influencers/${id}/cover${images?.instagram && failed.has(images.instagram) ? "?stale=1" : ""}`
    : undefined;
  const source = [images?.portrait, images?.instagram, coverEndpoint].find((url) => url && !failed.has(url));
  if (!source) return <span className="creator-monogram" aria-hidden="true">{creatorInitials(name)}</span>;
  return (
    <Image
      key={source}
      src={source}
      alt=""
      unoptimized
      fill
      sizes="(max-width: 559px) 100vw, (max-width: 859px) 50vw, (max-width: 1199px) 25vw, 20vw"
      className={`creator-cover-image ${className}`}
      referrerPolicy={source.startsWith("http") ? "no-referrer" : undefined}
      onError={() => setFailed((previous) => new Set(previous).add(source))}
    />
  );
}

export function CreatorCard({
  row, images, index, checked, selectionMode = false, onToggle, rate, rateFormat, favourited = false, onLongPress,
}: {
  row: SearchRow; images?: CreatorCardImages; index: number; checked: boolean; selectionMode?: boolean;
  onToggle: () => void; rate: number | null; rateFormat: string; favourited?: boolean; onLongPress?: () => void;
}) {
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => clearLongPressTimer, []);

  const location = [row.city, row.state].filter(Boolean).map(cap).join(", ");
  const metrics = [
    { label: "Followers", value: compact(row.followers), full: row.followers?.toLocaleString("en-IN") },
    { label: "Engagement", value: pct(row.engagement_rate) },
    { label: `${cap(rateFormat)} rate`, value: rate === null ? "–" : `₹${compact(rate)}`, full: inr(rate) },
  ];

  return (
    <article
      className="creator-card group relative select-none [-webkit-touch-callout:none] md:select-auto md:[-webkit-touch-callout:default]"
      data-selected={checked || undefined}
      onPointerDown={(e) => {
        if (!onLongPress) return;
        const isTouchOrMobile =
          e.pointerType === "touch" ||
          e.pointerType === "pen" ||
          (typeof window !== "undefined" && window.innerWidth < 768);
        if (!isTouchOrMobile) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest("button")) return;

        longPressTriggeredRef.current = false;
        pointerStartRef.current = { x: e.clientX, y: e.clientY };
        clearLongPressTimer();
        longPressTimerRef.current = setTimeout(() => {
          longPressTriggeredRef.current = true;
          if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
            navigator.vibrate(12);
          }
          onLongPress();
        }, 450);
      }}
      onPointerMove={(e) => {
        if (!pointerStartRef.current || !longPressTimerRef.current) return;
        const dist = Math.hypot(
          e.clientX - pointerStartRef.current.x,
          e.clientY - pointerStartRef.current.y,
        );
        if (dist > 8) {
          clearLongPressTimer();
          pointerStartRef.current = null;
        }
      }}
      onPointerUp={() => {
        clearLongPressTimer();
        pointerStartRef.current = null;
      }}
      onPointerCancel={() => {
        clearLongPressTimer();
        pointerStartRef.current = null;
      }}
      onContextMenu={(e) => {
        if (onLongPress && typeof window !== "undefined" && window.innerWidth < 768) {
          e.preventDefault();
        }
      }}
      onKeyDown={(e) => {
        if (onLongPress && (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) {
          e.preventDefault();
          onLongPress();
        }
      }}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={`Select ${row.name}`}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onToggle();
        }}
        className={`pointer-events-auto absolute top-2.5 left-2.5 z-30 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border backdrop-blur-sm transition-all duration-150 ${
          checked
            ? "border-[#FF7A1A] bg-[#FF7A1A] text-white opacity-100 shadow-xs"
            : selectionMode
              ? "border-[#E4E4E7] bg-[#FFFFFF]/90 text-[#18181B] opacity-100 shadow-xs hover:border-[#FF7A1A]"
              : "border-[#E4E4E7] bg-[#FFFFFF]/90 text-[#18181B] opacity-0 shadow-xs group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 hover:border-[#FF7A1A]"
        }`}
      >
        {checked ? (
          <svg
            className="h-3.5 w-3.5 text-white"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
        ) : (
          <span className="h-3 w-3 rounded-full border border-[#71717A]" aria-hidden="true" />
        )}
      </button>

      <FavouriteButton
        influencerId={row.id}
        initialFavourited={favourited}
        className={`pointer-events-auto absolute top-2.5 right-2.5 z-30 backdrop-blur-sm transition-opacity duration-150 ${
          favourited ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
        }`}
      />

      <div className="creator-cover" data-tone={index % 4}>
        <CreatorImage id={row.id} handle={row.handle} images={images} name={row.name} />
        <span className="creator-handle-pill z-20 inline-flex items-center gap-1">
          <span>{row.handle ? `@${row.handle}` : "Handle pending"}</span>
          {row.handle && (
            <CopyButton
              value={`@${row.handle}`}
              label="Copy username"
              className="pointer-events-auto"
            />
          )}
        </span>
      </div>

      <div className="creator-card-details">
        <div className="flex items-center justify-between gap-2">
          <h2 className="min-w-0 truncate text-sm font-semibold text-[#18181B]" title={row.name}>
            <Link
              href={`/influencers/${row.id}`}
              onClick={(e) => {
                if (longPressTriggeredRef.current) {
                  e.preventDefault();
                  e.stopPropagation();
                  longPressTriggeredRef.current = false;
                }
              }}
              className="transition-colors after:absolute after:inset-0 after:z-10 group-hover:text-[#FF7A1A]"
            >
              {row.name}
            </Link>
          </h2>
          {onLongPress && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onLongPress();
              }}
              aria-label={`More actions for ${row.name}`}
              className="sr-only focus:not-sr-only focus:relative focus:z-30 focus:rounded focus:bg-white focus:px-1.5 focus:py-0.5 focus:text-[11px] focus:font-medium focus:text-[#FB923C]"
            >
              Actions
            </button>
          )}
          {row.is_blacklisted ? (
            <span className="shrink-0 rounded-full bg-[#ffe0d5] px-2 py-0.5 text-[10px] font-semibold text-[#8c2911]">
              Blacklisted
            </span>
          ) : location ? (
            <span className="shrink-0 truncate max-w-28 text-[11px] font-normal text-[#64748B]" title={location}>
              {location}
            </span>
          ) : null}
        </div>

        <dl className="creator-card-metrics">
          {metrics.map(({ label, value, full }) => (
            <div key={label}><dd title={full}>{value}</dd><dt>{label}</dt></div>
          ))}
        </dl>
      </div>
    </article>
  );
}
