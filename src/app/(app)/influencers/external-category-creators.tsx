"use client";

import { useEffect, useState } from "react";
import { cap, compact } from "@/lib/format";
import type { DiscoveredCreator, DiscoverySource } from "@/lib/services/creator-discovery";
import { InstagramDiscoveryCard } from "./instagram-discovery-card";

const SOURCE_LABELS: Record<DiscoverySource, string> = {
  apify: "Instagram Search (Apify) + Business Discovery",
  serper: "Web Discovery (Serper) + Instagram",
  wikimedia: "Free Discovery (Wikipedia/Wikidata) + Instagram",
};

export function ExternalCategoryCreators({
  niche,
  region,
  minFollowers,
  maxFollowers,
}: {
  niche: string;
  region?: string;
  minFollowers?: number;
  maxFollowers?: number;
}) {
  const [loading, setLoading] = useState(true);
  const [creators, setCreators] = useState<DiscoveredCreator[]>([]);
  const [source, setSource] = useState<DiscoverySource | null>(null);
  const [checkedCount, setCheckedCount] = useState(0);
  const [regionNote, setRegionNote] = useState<string | null>(null);
  const [error, setError] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    const sp = new URLSearchParams({ niche });
    if (region) sp.set("region", region);
    if (minFollowers !== undefined) sp.set("minFollowers", String(minFollowers));
    if (maxFollowers !== undefined) sp.set("maxFollowers", String(maxFollowers));

    fetch(`/api/influencers/discover?${sp.toString()}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (res) => {
        const body = (await res.json().catch(() => ({}))) as {
          creators?: DiscoveredCreator[];
          source?: DiscoverySource;
          checkedCount?: number;
          regionNote?: string | null;
          error?: string;
        };
        if (!res.ok) throw new Error(body.error || "Could not load external creators.");
        setCreators(body.creators ?? []);
        setSource(body.source ?? null);
        setCheckedCount(body.checkedCount ?? 0);
        setRegionNote(body.regionNote ?? null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Could not load external creators.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [niche, region, minFollowers, maxFollowers]);

  const scopeParts = [
    region ? cap(region) : "Global",
    minFollowers !== undefined && maxFollowers !== undefined
      ? `${compact(minFollowers)}–${compact(maxFollowers)} followers`
      : minFollowers !== undefined
        ? `${compact(minFollowers)}+ followers`
        : maxFollowers !== undefined
          ? `Up to ${compact(maxFollowers)} followers`
          : null,
  ].filter(Boolean);

  return (
    <section aria-label={`Discover ${cap(niche)} creators from Instagram`} className="space-y-3 pt-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-base font-medium text-zinc-100">
            Discover {cap(niche)} creators from Instagram ({scopeParts.join(" · ")})
          </h2>
          <p className="text-xs text-zinc-400">
            {loading
              ? `Finding ${cap(niche)} creators matching ${scopeParts.join(", ")}…`
              : source
                ? `Pulled via ${SOURCE_LABELS[source]}`
                : "External creator discovery"}
          </p>
          {!loading && regionNote && (
            <p className="mt-1 text-xs text-amber-300/90">{regionNote}</p>
          )}
        </div>
      </div>

      {loading ? (
        <div className="grid gap-3 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="glass-card h-28 animate-pulse border border-white/10 bg-white/[0.03] p-4"
            />
          ))}
        </div>
      ) : error ? (
        <p className="text-xs text-zinc-400">{error}</p>
      ) : creators.length === 0 ? (
        <p className="text-xs text-zinc-400">
          {checkedCount > 0
            ? `Checked ${checkedCount} external ${cap(niche)} creators, but none matched ${scopeParts.join(" · ")}. Try adjusting the region or follower range, or search an exact @handle.`
            : `No external ${cap(niche)} creators found for ${scopeParts.join(" · ")}. Try broadening the region or searching an exact @handle.`}
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {creators.map((creator) => (
            <InstagramDiscoveryCard
              key={creator.handle}
              profile={creator}
              extraNiche={niche}
              badgeLabel={`${cap(niche)} · Instagram`}
            />
          ))}
        </div>
      )}
    </section>
  );
}
