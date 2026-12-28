"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { compact, pct } from "@/lib/format";
import type { DiscoveredCreator } from "@/lib/services/creator-discovery";
import type { ProfileLookup } from "@/lib/services/instagram";
import { quickAddInstagramAction } from "./actions";
import { creatorInitials } from "./creator-card";

export function InstagramDiscoveryCard({
  profile,
  extraNiche,
  badgeLabel = "Found on Instagram · Creator / Business",
}: {
  profile: ProfileLookup | DiscoveredCreator;
  extraNiche?: string;
  badgeLabel?: string;
}) {
  const router = useRouter();
  const [imgFailed, setImgFailed] = useState(false);
  const [pending, start] = useTransition();
  const [added, setAdded] = useState<{ id: string; name: string } | null>(null);
  const [error, setError] = useState<string>();

  const displayName = profile.name?.trim() || `@${profile.handle}`;
  const showImg = Boolean(profile.instagram_cover_url && !imgFailed);

  const onAdd = () => {
    setError(undefined);
    start(async () => {
      const res = await quickAddInstagramAction(profile.handle, extraNiche);
      if (res.error || !res.id) {
        setError(res.error ?? "Could not add influencer.");
        return;
      }
      setAdded({ id: res.id, name: res.name ?? displayName });
      router.refresh();
    });
  };

  return (
    <div className="glass-card flex flex-wrap items-center justify-between gap-4 border border-[#FA7929]/35 bg-[#F8F9FB] p-4 sm:p-5">
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <div className="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E4E4E7] bg-[#F4F4F5] text-base font-semibold text-[#18181B]">
          {showImg ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={profile.instagram_cover_url}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="size-full object-cover"
            />
          ) : (
            <span aria-hidden="true">{creatorInitials(displayName)}</span>
          )}
        </div>
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-[#FA7929]/15 px-2.5 py-0.5 text-[11px] font-medium text-[#FA7929]">
              {badgeLabel}
            </span>
            <a
              href={`https://www.instagram.com/${profile.handle}/`}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-[#64748B] hover:text-[#18181B] hover:underline"
            >
              @{profile.handle} ↗
            </a>
          </div>
          <p className="truncate text-base font-semibold text-[#18181B]">{displayName}</p>
          {profile.bio && <p className="line-clamp-1 text-xs text-[#64748B]">{profile.bio}</p>}
          <p className="text-xs text-[#475569] tabular-nums">
            {profile.followers !== null ? `${compact(profile.followers)} followers` : "Live metrics fetched on add"}
            {profile.engagement_rate !== null ? ` · ${pct(profile.engagement_rate)} engagement` : ""}
            {profile.avg_reel_views !== null ? ` · ${compact(profile.avg_reel_views)} avg reel views` : ""}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-1.5">
        {added ? (
          <Link href={`/influencers/${added.id}`} className="creator-control creator-primary">
            Added · View profile →
          </Link>
        ) : (
          <button type="button" onClick={onAdd} disabled={pending} className="creator-control creator-primary">
            {pending ? "Adding..." : "+ Add to Influencers"}
          </button>
        )}
        {error && <p role="alert" className="text-xs text-[#fda4af]">{error}</p>}
      </div>
    </div>
  );
}
