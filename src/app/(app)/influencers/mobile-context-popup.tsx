"use client";

import Link from "next/link";
import { MobileContextPopupShell } from "@/components/ui/mobile-context-popup";
import type { CreatorCardImages, SearchRow } from "@/lib/services/influencers";
import { CreatorImage } from "./creator-card";

export function MobileInfluencerContextPopup({
  row,
  images,
  favourited,
  favouritePending,
  onClose,
  onToggleFavourite,
  onRequestDelete,
}: {
  row: SearchRow | null;
  images?: CreatorCardImages;
  favourited: boolean;
  favouritePending: boolean;
  onClose: () => void;
  onToggleFavourite: (influencerId: string) => void;
  onRequestDelete: (influencerId: string) => void;
}) {
  return (
    <MobileContextPopupShell
      open={Boolean(row)}
      ariaLabel={row ? `Actions for ${row.name}` : "Influencer actions"}
      contentKey={row?.id ?? "none"}
      onClose={onClose}
    >
      {row && (
        <>
          {/* Header: Actual Profile Photo + Name + Username + Close */}
          <div className="relative flex items-center gap-3 px-5 pb-4 pt-5">
            <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full border border-[#E5E7EB] bg-[#F4F4F5]">
              <CreatorImage
                id={row.id}
                handle={row.handle}
                images={images}
                name={row.name}
                className="h-full w-full object-cover object-top"
              />
            </div>

            <div className="min-w-0 flex-1 pr-8">
              <h2 className="truncate text-[16px] font-semibold leading-snug text-[#18181B]">
                {row.name}
              </h2>
              <p className="mt-0.5 truncate text-[13px] text-[#64748B]">
                {row.handle ? `@${row.handle}` : "Handle pending"}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close actions popup"
              className="absolute right-3.5 top-3.5 flex h-9 w-9 items-center justify-center rounded-full text-[#64748B] transition hover:bg-black/5 hover:text-[#18181B]"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </div>

          {/* Three Contextual Actions */}
          <div className="divide-y divide-black/[0.06] border-t border-black/[0.06]">
            <Link
              href={`/influencers/${row.id}/edit`}
              onClick={onClose}
              className="flex min-h-[50px] w-full items-center gap-3 px-5 text-sm font-medium text-[#18181B] transition hover:bg-black/[0.03] active:bg-black/[0.06]"
            >
              <svg className="h-4 w-4 shrink-0 text-[#FB923C]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
              <span>Edit influencer</span>
            </Link>

            <button
              type="button"
              disabled={favouritePending}
              onClick={() => onToggleFavourite(row.id)}
              className="flex min-h-[50px] w-full items-center gap-3 px-5 text-left text-sm font-medium text-[#18181B] transition hover:bg-black/[0.03] active:bg-black/[0.06] disabled:opacity-60"
            >
              <svg
                className={`h-4 w-4 shrink-0 ${favourited ? "text-[#FB923C]" : "text-[#64748B]"}`}
                viewBox="0 0 24 24"
                fill={favourited ? "currentColor" : "none"}
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
              </svg>
              <span>{favourited ? "Remove from favourites" : "Add to favourites"}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const targetId = row.id;
                onClose();
                onRequestDelete(targetId);
              }}
              className="flex min-h-[50px] w-full items-center gap-3 px-5 text-left text-sm font-medium text-[#DC2626] transition hover:bg-red-50/70 active:bg-red-100/70"
            >
              <svg className="h-4 w-4 shrink-0 text-[#DC2626]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 6h18" />
                <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
              </svg>
              <span>Delete influencer</span>
            </button>
          </div>
        </>
      )}
    </MobileContextPopupShell>
  );
}
