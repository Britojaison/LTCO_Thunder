"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toggleFavouriteInfluencerAction } from "./actions";

export function FavouriteButton({
  influencerId,
  initialFavourited,
  className = "",
  onToggle,
}: {
  influencerId: string;
  initialFavourited: boolean;
  className?: string;
  onToggle?: (next: boolean) => void;
}) {
  const router = useRouter();
  const [prevInitial, setPrevInitial] = useState(initialFavourited);
  const [favourited, setFavourited] = useState(initialFavourited);
  if (prevInitial !== initialFavourited) {
    setPrevInitial(initialFavourited);
    setFavourited(initialFavourited);
  }
  const [pending, startTransition] = useTransition();

  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const prev = favourited;
    const next = !prev;
    setFavourited(next);
    onToggle?.(next);
    startTransition(async () => {
      const res = await toggleFavouriteInfluencerAction(influencerId);
      if (res.error) {
        setFavourited(prev);
        onToggle?.(prev);
        return;
      }
      if (typeof res.favourited === "boolean") {
        setFavourited(res.favourited);
        onToggle?.(res.favourited);
      }
      router.refresh();
    });
  };

  return (
    <button
      type="button"
      disabled={pending}
      aria-pressed={favourited}
      aria-label={favourited ? "Remove from favourites" : "Add to favourites"}
      title={favourited ? "Remove from favourites" : "Add to favourites"}
      onClick={handleClick}
      className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border transition ${
        favourited
          ? "border-[#FB923C]/40 bg-[#FFF0E3] text-[#FB923C]"
          : "border-[#E4E4E7] bg-[#FFFFFF]/90 text-[#71717A] hover:border-[#FB923C] hover:text-[#FB923C]"
      } ${className}`}
    >
      <svg
        className="h-3.5 w-3.5"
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
    </button>
  );
}
