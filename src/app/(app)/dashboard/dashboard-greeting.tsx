"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { GlobalSearchResultItem } from "@/app/api/dashboard/search/route";
import { getTimeOfDayGreeting } from "@/lib/greeting";

const emptySubscribe = () => () => {};

function formatLocalDate(d: Date): string {
  return d.toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

const MODULE_LABELS: Record<GlobalSearchResultItem["module"], string> = {
  campaigns: "Campaigns",
  influencers: "Influencers",
  brands: "Brands",
  reels: "Reels",
  reports: "Reports",
  tasks: "Tasks & Reminders",
};

export function DashboardGreeting({
  firstName,
  initialGreeting,
  initialDate,
}: {
  firstName: string;
  initialGreeting: string;
  initialDate: string;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GlobalSearchResultItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);

  const snapshot = useSyncExternalStore(
    emptySubscribe,
    () => {
      const now = new Date();
      return `${getTimeOfDayGreeting(now.getHours())}, ${firstName}||${formatLocalDate(now)}`;
    },
    () => `${initialGreeting}||${initialDate}`,
  );

  const [heading, dateLabel] = snapshot.split("||");

  const slot = useSyncExternalStore(
    emptySubscribe,
    () => document.getElementById("dashboard-greeting-slot"),
    () => null,
  );

  // Ctrl+K / Cmd+K shortcut + Escape / outside click
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      } else if (e.key === "Escape") {
        setOpen(false);
        inputRef.current?.blur();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  // Debounced workspace search
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(
          `/api/dashboard/search?q=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal },
        );
        const body = (await res.json().catch(() => ({}))) as {
          results?: GlobalSearchResultItem[];
        };
        if (res.ok && Array.isArray(body.results)) {
          setResults(body.results);
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setResults([]);
        }
      } finally {
        setSearching(false);
      }
    }, 200);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  const groupedResults = useMemo(() => {
    const map = new Map<GlobalSearchResultItem["module"], GlobalSearchResultItem[]>();
    for (const item of results) {
      const list = map.get(item.module) ?? [];
      list.push(item);
      map.set(item.module, list);
    }
    return [...map.entries()];
  }, [results]);

  const showDropdown = open && query.trim().length >= 2;

  const content = (
    <header className="mx-auto flex max-w-3xl flex-col items-center text-center">
      <h1
        suppressHydrationWarning
        className="text-[28px] font-bold leading-tight tracking-[-0.025em] text-[#1C1917] sm:text-[34px]"
      >
        {heading}
      </h1>
      <p suppressHydrationWarning className="mt-1 text-sm font-normal text-[#78716C]">
        {dateLabel}
      </p>

      {/* Global Smart Search */}
      <div ref={searchBoxRef} className="relative mt-5 w-full max-w-2xl text-left">
        <div className="flex h-12 items-center gap-3 rounded-2xl border border-[#E7E5E4] bg-[#FFFFFF]/95 px-4 shadow-[0_6px_24px_rgba(28,25,23,0.06)] backdrop-blur-md transition focus-within:border-[#FB923C] focus-within:ring-2 focus-within:ring-[#FB923C]/20">
          <svg
            className="h-4 w-4 shrink-0 text-[#78716C]"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              const nextVal = e.target.value;
              setQuery(nextVal);
              setOpen(true);
              if (nextVal.trim().length < 2) {
                setResults([]);
                setSearching(false);
              }
            }}
            placeholder="Search campaigns, influencers, brands, Reels..."
            aria-label="Global workspace search"
            className="h-full w-full bg-transparent text-sm text-[#1C1917] placeholder:text-[#78716C] focus:outline-none"
          />
          <kbd className="hidden shrink-0 rounded-md border border-[#E7E5E4] bg-[#FAFAF9] px-1.5 py-0.5 text-[11px] font-medium text-[#78716C] sm:inline-block">
            Ctrl K
          </kbd>
        </div>

        {showDropdown && (
          <div className="absolute inset-x-0 top-full z-50 mt-2 max-h-80 overflow-y-auto rounded-2xl border border-[#E7E5E4] bg-[#FFFFFF] p-2 shadow-xl">
            {searching && results.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-[#78716C]">Searching workspace...</p>
            ) : groupedResults.length === 0 ? (
              <p className="px-3 py-4 text-center text-xs text-[#78716C]">
                No matches found for &ldquo;{query.trim()}&rdquo;.
              </p>
            ) : (
              <div className="space-y-2">
                {groupedResults.map(([mod, items]) => (
                  <div key={mod}>
                    <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                      {MODULE_LABELS[mod]}
                    </p>
                    <ul className="space-y-0.5">
                      {items.map((item) => (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              router.push(item.href);
                            }}
                            className="flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left text-xs transition-colors hover:bg-[#FFF7ED]"
                          >
                            <span className="truncate font-medium text-[#1C1917]">{item.title}</span>
                            {item.subtitle && (
                              <span className="shrink-0 text-[11px] text-[#78716C]">
                                {item.subtitle}
                              </span>
                            )}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Quick Actions */}
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
        <Link
          href="/campaigns/new"
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#FB923C] px-4 text-xs font-semibold text-white shadow-[0_2px_10px_rgba(249,115,22,0.25)] transition hover:bg-[#F97316]"
        >
          <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M8 3.25v9.5M3.25 8h9.5" />
          </svg>
          <span>New campaign</span>
        </Link>
        <Link
          href="/influencers/new"
          className="inline-flex h-9 items-center rounded-xl border border-[#E7E5E4] bg-white/85 px-3.5 text-xs font-medium text-[#1C1917] backdrop-blur-md transition hover:border-[#FED7AA] hover:bg-[#FFF7ED]"
        >
          Add influencer
        </Link>
      </div>
    </header>
  );

  return slot ? createPortal(content, slot) : content;
}
