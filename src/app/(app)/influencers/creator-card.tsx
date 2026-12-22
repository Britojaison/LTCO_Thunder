"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import type { CreatorCardImages, SearchRow } from "@/lib/services/influencers";
import { cap, compact, inr, pct } from "@/lib/format";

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
  row, images, index, checked, onToggle, rate, rateFormat,
}: {
  row: SearchRow; images?: CreatorCardImages; index: number; checked: boolean; selectionMode?: boolean;
  onToggle: () => void; rate: number | null; rateFormat: string;
}) {
  const location = [row.city, row.state].filter(Boolean).map(cap).join(", ");
  const metrics = [
    { label: "Followers", value: compact(row.followers), full: row.followers?.toLocaleString("en-IN") },
    { label: "Engagement", value: pct(row.engagement_rate) },
    { label: `${cap(rateFormat)} rate`, value: rate === null ? "–" : `₹${compact(rate)}`, full: inr(rate) },
  ];

  return (
    <article
      className={`creator-card group relative transition hover:border-white/25 ${
        checked ? "ring-2 ring-rose-500" : ""
      }`}
      data-selected={checked || undefined}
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
        className={`pointer-events-auto absolute top-2.5 left-2.5 z-30 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border backdrop-blur-sm transition-colors ${
          checked
            ? "border-rose-500 bg-rose-500 text-white shadow-sm"
            : "border-white/40 bg-zinc-950/75 text-white hover:border-rose-400"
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
          <span className="h-3 w-3 rounded-full border border-white/70" aria-hidden="true" />
        )}
      </button>

      <div className="creator-cover" data-tone={index % 4}>
        <CreatorImage id={row.id} handle={row.handle} images={images} name={row.name} />
        <span className="creator-handle-pill">
          {row.handle ? `@${row.handle}` : "Handle pending"}
        </span>
      </div>

      <div className="creator-card-details">
        <div className="flex items-center justify-between gap-2">
          <h2 className="min-w-0 truncate text-sm font-medium text-zinc-100">
            <Link
              href={`/influencers/${row.id}`}
              className="transition-colors after:absolute after:inset-0 after:z-10 group-hover:text-[#FA7929]"
            >
              {row.name}
            </Link>
          </h2>
          {row.is_blacklisted ? (
            <span className="shrink-0 rounded-full bg-[#ffe0d5] px-2 py-0.5 text-[10px] font-semibold text-[#8c2911]">
              Blacklisted
            </span>
          ) : location ? (
            <span className="shrink-0 truncate max-w-28 text-[11px] text-zinc-400" title={location}>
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
