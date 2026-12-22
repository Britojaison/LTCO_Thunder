"use client";

import Form from "next/form";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { compact, pct } from "@/lib/format";
import { extractInstagramSearchHandle } from "@/lib/reel-links";
import type { ProfileLookup } from "@/lib/services/instagram";
import { lookupInstagramAction, quickAddInstagramAction } from "./actions";
import { creatorInitials } from "./creator-card";

type LookupResult = {
  handle: string;
  profile?: ProfileLookup;
  existing?: { id: string; name: string };
  error?: string;
};

export function CreatorSearchBar({
  defaultQuery = "",
  hiddenParams,
  igEnabled,
}: {
  defaultQuery?: string;
  hiddenParams: [string, string][];
  igEnabled: boolean;
}) {
  const router = useRouter();
  const boxRef = useRef<HTMLDivElement>(null);
  const reqIdRef = useRef(0);
  const [value, setValue] = useState(defaultQuery);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<LookupResult | null>(null);
  const [addedId, setAddedId] = useState<string | null>(null);
  const [addError, setAddError] = useState<string>();
  const [imgFailed, setImgFailed] = useState(false);
  const [adding, startAdd] = useTransition();

  const parsed = igEnabled ? extractInstagramSearchHandle(value) : null;

  const runLookup = async (handle: string) => {
    const id = ++reqIdRef.current;
    setLoading(true);
    setAddedId(null);
    setAddError(undefined);
    setImgFailed(false);
    const r = await lookupInstagramAction(handle, true);
    if (reqIdRef.current !== id) return;
    setLoading(false);
    setResult({ handle, profile: r.profile, existing: r.existing, error: r.error });
  };

  useEffect(() => {
    if (!open || !parsed || !parsed.explicit) return;
    if (result?.handle === parsed.handle) return;
    const timer = window.setTimeout(() => {
      void runLookup(parsed.handle);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [open, parsed, result?.handle]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const showDropdown = open && Boolean(parsed);
  const matchingResult = parsed && result?.handle === parsed.handle ? result : null;
  const displayName = matchingResult?.profile?.name?.trim() || (parsed ? `@${parsed.handle}` : "");

  const handleQuickAdd = (handle: string) => {
    setAddError(undefined);
    startAdd(async () => {
      const res = await quickAddInstagramAction(handle);
      if (res.error || !res.id) {
        setAddError(res.error ?? "Could not add influencer.");
        return;
      }
      setAddedId(res.id);
      router.refresh();
    });
  };

  return (
    <div ref={boxRef} className="relative w-full min-w-0 sm:w-96 sm:max-w-[420px]">
      <Form
        action="/influencers"
        role="search"
        aria-label="Search influencers"
        className="creator-search"
        onSubmit={() => setOpen(false)}
      >
        {hiddenParams.map(([name, val]) => (
          <input key={name} type="hidden" name={name} value={val} />
        ))}
        <input
          type="search"
          name="q"
          aria-label="Name, Instagram handle, or niche query"
          placeholder='Search name, @handle, or "100k followers in gaming India"'
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setOpen(true);
            setAddError(undefined);
          }}
          onFocus={() => setOpen(true)}
          maxLength={100}
          autoComplete="off"
        />
        <button type="submit" aria-label="Search">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
            <circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 4.5 4.5" />
          </svg>
        </button>
      </Form>

      {showDropdown && parsed && (
        <div
          role="region"
          aria-label="Instagram handle lookup"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 space-y-2 rounded-xl border border-white/15 bg-[#121118]/95 p-3 shadow-[0_18px_40px_rgba(0,0,0,0.6)] backdrop-blur-xl"
        >
          {loading ? (
            <p className="text-xs text-zinc-400">Looking up @{parsed.handle} on Instagram…</p>
          ) : matchingResult?.existing ? (
            <Link
              href={`/influencers/${matchingResult.existing.id}`}
              onClick={() => setOpen(false)}
              className="flex items-center justify-between gap-3 rounded-lg p-1.5 transition hover:bg-white/[0.06]"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-zinc-100">{matchingResult.existing.name}</p>
                <p className="text-xs text-zinc-400">@{parsed.handle} · Already in your databank</p>
              </div>
              <span className="shrink-0 text-xs font-medium text-[#FA7929]">Open →</span>
            </Link>
          ) : matchingResult?.profile ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/15 bg-white/10 text-xs font-semibold text-zinc-200">
                    {matchingResult.profile.instagram_cover_url && !imgFailed ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={matchingResult.profile.instagram_cover_url}
                        alt=""
                        referrerPolicy="no-referrer"
                        onError={() => setImgFailed(true)}
                        className="size-full object-cover"
                      />
                    ) : (
                      <span aria-hidden="true">{creatorInitials(displayName)}</span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-zinc-100">{displayName}</p>
                    <p className="truncate text-xs text-zinc-400 tabular-nums">
                      @{matchingResult.profile.handle} · {compact(matchingResult.profile.followers)} followers
                      {matchingResult.profile.engagement_rate !== null ? ` · ${pct(matchingResult.profile.engagement_rate)} ER` : ""}
                    </p>
                  </div>
                </div>
                {addedId ? (
                  <Link
                    href={`/influencers/${addedId}`}
                    onClick={() => setOpen(false)}
                    className="creator-control creator-primary !min-h-8 !px-3 !py-1 !text-xs"
                  >
                    Added · View →
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled={adding}
                    onClick={() => handleQuickAdd(matchingResult.profile!.handle)}
                    className="creator-control creator-primary !min-h-8 !px-3 !py-1 !text-xs"
                  >
                    {adding ? "Adding…" : "+ Add"}
                  </button>
                )}
              </div>
              {addError && <p role="alert" className="text-xs text-[#fda4af]">{addError}</p>}
            </div>
          ) : matchingResult?.error ? (
            <p className="text-xs text-zinc-400">{matchingResult.error}</p>
          ) : (
            <button
              type="button"
              onClick={() => void runLookup(parsed.handle)}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-zinc-200 transition hover:bg-white/[0.08]"
            >
              <span>
                Look up <strong className="font-semibold text-[#FA7929]">@{parsed.handle}</strong> on Instagram
              </span>
              <span className="text-zinc-400">Creator / Business ↗</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
