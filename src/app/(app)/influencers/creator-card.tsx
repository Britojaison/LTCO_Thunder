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
  id, handle, images, name,
}: {
  id?: string; handle?: string | null; images: CreatorCardImages | undefined; name: string;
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
      className="creator-cover-image"
      referrerPolicy={source.startsWith("http") ? "no-referrer" : undefined}
      onError={() => setFailed((previous) => new Set(previous).add(source))}
    />
  );
}

export function CreatorCard({
  row, images, index, checked, onToggle, rate, rateFormat,
}: {
  row: SearchRow; images?: CreatorCardImages; index: number; checked: boolean;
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
      className="creator-card group relative transition hover:border-white/25"
      data-selected={checked || undefined}
    >
      <div className="creator-cover" data-tone={index % 4}>
        <CreatorImage id={row.id} handle={row.handle} images={images} name={row.name} />
        <label
          className={`creator-card-check z-20 transition-opacity ${
            checked ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
          }`}
        >
          <input type="checkbox" aria-label={`Select ${row.name}`} checked={checked} onChange={onToggle} />
        </label>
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
