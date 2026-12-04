"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import type { CreatorCardImages, SearchRow } from "@/lib/services/influencers";
import { cap, compact, inr, pct } from "@/lib/format";

export function creatorInitials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0] ?? "").join("").toUpperCase();
}

export function CreatorImage({ images, name }: { images: CreatorCardImages | undefined; name: string }) {
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const source = [images?.portrait, images?.instagram].find((url) => url && !failed.has(url));
  if (!source) return <span className="creator-monogram" aria-hidden="true">{creatorInitials(name)}</span>;
  return (
    <Image
      key={source}
      src={source}
      alt=""
      unoptimized
      fill
      sizes="(max-width: 559px) 100vw, (max-width: 999px) 50vw, (max-width: 1319px) 33vw, 25vw"
      className="creator-cover-image"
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
  const score = row.fit_score === null ? null : Math.round(Number(row.fit_score));
  const location = [row.city, row.state].filter(Boolean).map(cap).join(", ");
  const metrics = [
    { label: "Followers", value: compact(row.followers), full: row.followers?.toLocaleString("en-IN") },
    { label: "Engagement", value: pct(row.engagement_rate) },
    { label: `${cap(rateFormat)} rate`, value: rate === null ? "–" : `₹${compact(rate)}`, full: inr(rate) },
  ];

  return (
    <article className="creator-card" data-selected={checked || undefined}>
      <div className="creator-cover" data-tone={index % 4}>
        <CreatorImage images={images} name={row.name} />
        <label className="creator-card-check">
          <input type="checkbox" aria-label={`Select ${row.name}`} checked={checked} onChange={onToggle} />
        </label>
        {score !== null && (
          <span className="creator-fit" aria-label={`Fit score: ${score} out of 100`}>
            <strong>{score}<small>%</small></strong><span aria-hidden="true">Fit</span>
          </span>
        )}
        <div className="creator-cover-caption">
          <h2 className="creator-card-name">{row.name}</h2>
          {row.niche_tags[0] && <span className="creator-niche">{cap(row.niche_tags[0])}</span>}
        </div>
      </div>
      <div className="creator-card-details">
        <p className="creator-card-identity">
          <strong>{row.handle ? `@${row.handle}` : "Handle pending"}</strong>
          {location && <span>{location}</span>}
        </p>
        {(row.is_blacklisted || row.worked_before) && (
          <div className="creator-card-flags">
            {row.worked_before && <span>Worked with us</span>}
            {row.is_blacklisted && <span className="creator-blacklisted">Blacklisted</span>}
          </div>
        )}
        <dl className="creator-card-metrics">
          {metrics.map(({ label, value, full }) => (
            <div key={label}><dd title={full}>{value}</dd><dt>{label}</dt></div>
          ))}
        </dl>
        <Link href={`/influencers/${row.id}`} className="creator-control creator-profile-link"
          aria-label={`View profile for ${row.name}`}>
          View profile <span aria-hidden="true">→</span>
        </Link>
      </div>
    </article>
  );
}
