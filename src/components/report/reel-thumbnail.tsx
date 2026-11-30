"use client";

import { useState } from "react";

type Props = {
  src?: string; reelUrl?: string; creator: string; handle: string; className?: string;
  variant?: "default" | "table" | "scorecard";
};

export function ReelThumbnail({ src, reelUrl, creator, handle, className = "", variant = "default" }: Props) {
  const cover = <ThumbnailImage key={src} src={src} creator={creator} handle={handle} variant={variant} />;
  return (
    <div className={`flex shrink-0 flex-col items-center gap-1.5 ${className}`}>
      {reelUrl ? (
        <a data-reel-link href={reelUrl} target="_blank" rel="noreferrer"
          aria-label={variant === "default" ? undefined : `Open ${creator || handle || "creator"}’s Instagram Reel`}
          className={variant === "default"
            ? "w-full space-y-1 text-center text-xs font-semibold text-[color:var(--report-link,#9a3412)] underline-offset-2 hover:underline"
            : "block w-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8f1d2c]"}>
          {cover}
          {variant === "default" && <span className="block whitespace-nowrap underline">View Reel</span>}
        </a>
      ) : cover}
    </div>
  );
}

function ThumbnailImage({ src, creator, handle, variant }: Pick<Props, "src" | "creator" | "handle" | "variant">) {
  const [status, setStatus] = useState<"loading" | "loaded" | "failed">("loading");
  const initials = creator.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase()
    || handle.slice(0, 2).toUpperCase() || "IG";
  const frame = variant === "table" ? "h-[58px] w-[44px] rounded-md bg-[#f8e5e5] text-[#8f1d2c]"
    : variant === "scorecard" ? "aspect-[7/5] w-full bg-linear-to-br from-[#fff0e2] via-[#fce4e7] to-[#ecc0c7] text-[#8f1d2c]"
      : "aspect-[4/5] w-full rounded-lg bg-[var(--report-placeholder,#fff7ed)] text-[color:var(--report-placeholder-ink,#7c2d12)]";
  return (
    <div className={`relative overflow-hidden ${frame}`}>
      <div className={`flex h-full flex-col items-center justify-center gap-1 px-1 text-center ${status === "loaded" ? "invisible" : ""}`}>
        <span className={variant === "scorecard" ? "text-4xl font-bold tracking-tight" : "text-lg font-bold"}>{initials}</span>
        {handle && variant !== "table" && <span className={`max-w-full truncate ${variant === "scorecard" ? "text-xs" : "text-[9px]"}`}>@{handle}</span>}
      </div>
      {src && status !== "failed" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={`Reel cover by ${creator || handle}`} referrerPolicy="no-referrer"
          onLoad={() => setStatus("loaded")} onError={() => setStatus("failed")}
          ref={(image) => {
            if (image?.complete) {
              const next = image.naturalWidth ? "loaded" : "failed";
              setStatus((prev) => (prev === next ? prev : next));
            }
          }}
          className={`absolute inset-0 h-full w-full object-cover ${status === "loading" ? "invisible" : ""}`} />
      )}
    </div>
  );
}
