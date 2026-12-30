"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { GlobalSearchResultItem } from "@/app/api/dashboard/search/route";
import { getTimeOfDayGreeting } from "@/lib/greeting";
import type { RecentViewItem } from "@/lib/services/productivity";
import type {
  DashboardScheduleItem,
  FinancialPerformancePeriod,
  FinancialPerformancePeriodData,
} from "@/lib/services/dashboard";
import { DashboardFinancialPerformance } from "./dashboard-financial-performance";
import { formatDateBlock, SCHEDULE_KIND_META } from "./schedule-utils";

const emptySubscribe = () => () => {};

function subscribeMediaQuery(query: string) {
  return (callback: () => void) => {
    if (typeof window === "undefined") return () => {};
    const mq = window.matchMedia(query);
    mq.addEventListener("change", callback);
    return () => mq.removeEventListener("change", callback);
  };
}

const subscribeMobile = subscribeMediaQuery("(max-width: 1023px)");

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
  upcomingSchedule = [],
  showFinancialPerformance = false,
  financialPerformanceData = null,
  hasFinancialError = false,
}: {
  firstName: string;
  initialGreeting: string;
  initialDate: string;
  upcomingSchedule?: DashboardScheduleItem[];
  showFinancialPerformance?: boolean;
  financialPerformanceData?: Record<
    FinancialPerformancePeriod,
    FinancialPerformancePeriodData
  > | null;
  hasFinancialError?: boolean;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GlobalSearchResultItem[]>([]);
  const [recentViews, setRecentViews] = useState<RecentViewItem[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(false);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);

  const fetchRecentViews = async () => {
    setLoadingRecent(true);
    try {
      const res = await fetch("/api/recent-views");
      const body = (await res.json().catch(() => ({}))) as { items?: RecentViewItem[] };
      if (res.ok && Array.isArray(body.items)) {
        setRecentViews(body.items);
      }
    } finally {
      setLoadingRecent(false);
    }
  };

  const handleClearRecent = async () => {
    setRecentViews([]);
    await fetch("/api/recent-views", { method: "DELETE" }).catch(() => undefined);
  };

  const snapshot = useSyncExternalStore(
    emptySubscribe,
    () => {
      const now = new Date();
      return `${getTimeOfDayGreeting(now.getHours())}, ${firstName}||${formatLocalDate(now)}`;
    },
    () => `${initialGreeting}||${initialDate}`,
  );

  const [heading, dateLabel] = snapshot.split("||");
  const isMobile = useSyncExternalStore(
    subscribeMobile,
    () => window.matchMedia("(max-width: 1023px)").matches,
    () => false,
  );

  const slot = useSyncExternalStore(
    emptySubscribe,
    () => document.getElementById("dashboard-greeting-slot"),
    () => null,
  );

  // Escape / outside click
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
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

  const showSearchDropdown = open && query.trim().length >= 2;
  const showRecentDropdown = open && query.trim().length < 2;

  const prefersReducedMotion = useReducedMotion();
  const scheduleItems = upcomingSchedule.slice(0, 3);
  const hasUpcomingSchedule = scheduleItems.length > 0;
  const hasRightPanels = showFinancialPerformance || hasUpcomingSchedule;
  const isThreeColumnHero = showFinancialPerformance && hasUpcomingSchedule;

  const content = (
    <header
      className={
        isThreeColumnHero
          ? "grid grid-cols-1 items-center gap-6 transition-all duration-200 ease-out xl:min-h-[320px] xl:grid-cols-[minmax(360px,0.82fr)_minmax(0,1.38fr)] xl:gap-8"
          : hasRightPanels
            ? "grid grid-cols-1 items-center gap-6 transition-all duration-200 ease-out lg:min-h-[310px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-10"
            : "mx-auto flex max-w-2xl flex-col items-start transition-all duration-200 ease-out lg:min-h-[260px] lg:justify-center"
      }
    >
      {/* Left: Greeting, Global Search & Quick Actions */}
      <div className="flex w-full min-w-0 flex-col items-start text-left">
        <h1
          suppressHydrationWarning
          className="text-[24px] font-bold leading-[1.18] tracking-[-0.025em] text-[#1C1917] break-words sm:text-[28px] lg:text-[34px] lg:leading-tight"
        >
          {heading}
        </h1>
        <p
          suppressHydrationWarning
          className="mt-0.5 text-[12.5px] font-normal text-[#526174] lg:mt-1 lg:text-sm lg:text-[#78716C]"
        >
          {dateLabel}
        </p>

        {/* Global Smart Search */}
        <div ref={searchBoxRef} className="relative mt-3.5 w-full max-w-xl text-left lg:mt-5">
          <div className="flex h-11 min-w-0 items-center gap-2.5 rounded-[14px] border border-[#E5E7EB] bg-[#FFFFFF] px-3.5 shadow-none transition focus-within:border-[#FB923C] focus-within:ring-2 focus-within:ring-[#FB923C]/20 lg:h-12 lg:gap-3 lg:rounded-2xl lg:px-4">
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
              id="global-search-input"
              ref={inputRef}
              type="search"
              value={query}
              onFocus={() => {
                setOpen(true);
                if (query.trim().length < 2) void fetchRecentViews();
              }}
              onChange={(e) => {
                const nextVal = e.target.value;
                setQuery(nextVal);
                setOpen(true);
                if (nextVal.trim().length < 2) {
                  setResults([]);
                  setSearching(false);
                }
              }}
              placeholder={isMobile ? "Search anything..." : "Search campaigns, influencers, brands, Reels..."}
              aria-label="Global workspace search"
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-[#1C1917] placeholder:text-ellipsis placeholder:text-[#78716C] focus:outline-none"
            />
          </div>

          {/* Mobile Quick Actions */}
          <div className="mt-2.5 grid grid-cols-2 gap-2.5 lg:hidden">
            <Link
              href="/quick-add"
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-[12px] border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-sm font-medium text-[#18181B] transition active:scale-[0.98]"
            >
              <svg
                className="h-[18px] w-[18px] shrink-0 text-[#FB923C]"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M12 8v8M8 12h8" />
              </svg>
              <span>Quick Add</span>
            </Link>
            <Link
              href="/reports"
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-[12px] border border-[#E5E7EB] bg-[#FFFFFF] px-3 text-sm font-medium text-[#18181B] transition active:scale-[0.98]"
            >
              <svg
                className="h-[18px] w-[18px] shrink-0 text-[#FB923C]"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 3v18h18" />
                <path d="m19 9-5 5-4-4-3 3" />
              </svg>
              <span>Reports</span>
            </Link>
          </div>

          {showRecentDropdown && (loadingRecent || recentViews.length > 0) && (
            <div className="absolute inset-x-0 top-full z-50 mt-2 max-h-80 overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-2 shadow-none">
              <div className="flex items-center justify-between px-2.5 py-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                  Recently viewed
                </span>
                {recentViews.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearRecent}
                    className="text-[11px] font-medium text-[#FB923C] hover:underline"
                  >
                    Clear history
                  </button>
                )}
              </div>
              {loadingRecent && recentViews.length === 0 ? (
                <p className="px-3 py-3 text-center text-xs text-[#78716C]">Loading recent records...</p>
              ) : (
                <ul className="space-y-0.5">
                  {recentViews.map((item) => (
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
                          <span className="shrink-0 text-[11px] text-[#78716C]">{item.subtitle}</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {showSearchDropdown && (
            <div className="absolute inset-x-0 top-full z-50 mt-2 max-h-80 overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-2 shadow-none">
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

        {/* Quick Actions: Mobile (Quick Add + Reports) */}
        <div className="mt-2.5 grid w-full grid-cols-2 gap-2.5 lg:hidden">
          <Link
            href="/quick-add"
            className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-2xl bg-[#FB923C] px-3 text-[13px] font-semibold text-white transition hover:bg-[#F97316] active:scale-[0.99]"
          >
            <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M8 3.25v9.5M3.25 8h9.5" />
            </svg>
            <span>Quick Add</span>
          </Link>
          <Link
            href="/reports"
            className="inline-flex min-h-[42px] w-full items-center justify-center whitespace-nowrap rounded-2xl bg-[#FFFFFF] px-3 text-[13px] font-medium text-[#171717] transition hover:bg-[#FFF7ED] active:scale-[0.99]"
          >
            Reports
          </Link>
        </div>

        {/* Quick Actions: Desktop (unchanged) */}
        <div className="mt-4 hidden flex-wrap items-center gap-2.5 lg:flex">
          <Link
            href="/campaigns/new"
            className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-[#FB923C] px-4 text-xs font-semibold text-white shadow-none transition hover:bg-[#F97316]"
          >
            <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M8 3.25v9.5M3.25 8h9.5" />
            </svg>
            <span>New campaign</span>
          </Link>
          <Link
            href="/influencers/new"
            className="inline-flex h-9 items-center justify-center whitespace-nowrap rounded-xl border border-[#E5E7EB] bg-[#FFFFFF] px-3.5 text-xs font-medium text-[#1C1917] shadow-none transition hover:border-[#FED7AA] hover:bg-[#FFF7ED]"
          >
            Add influencer
          </Link>
        </div>
      </div>

      {/* Right: Financial Performance + Conditional Upcoming Schedule (desktop only; mobile renders these in sections 5 & 7) */}
      {hasRightPanels && (
        <div
          className={
            isThreeColumnHero
              ? "hidden w-full grid-cols-1 items-stretch gap-4 transition-all duration-200 ease-out md:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)] lg:grid"
              : "hidden w-full transition-all duration-200 ease-out lg:block"
          }
        >
          {showFinancialPerformance && (
            <motion.div
              layout={!prefersReducedMotion}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="flex w-full"
            >
              <DashboardFinancialPerformance
                data={financialPerformanceData}
                hasError={hasFinancialError}
              />
            </motion.div>
          )}

          {/* Upcoming Schedule Card (hidden when no upcoming events exist) */}
          <AnimatePresence initial={false}>
            {hasUpcomingSchedule && (
              <motion.section
                key="upcoming-schedule-card"
                layout={!prefersReducedMotion}
                initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.2, ease: "easeOut" }}
                className="flex w-full flex-col rounded-[18px] border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-none"
              >
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-[15px] font-semibold text-[#1C1917]">Upcoming Schedule</h2>
                  <Link
                    href="/calendar"
                    className="text-xs font-medium text-[#F97316] transition-colors hover:underline"
                  >
                    View calendar →
                  </Link>
                </div>

                <ul className="mt-3 divide-y divide-[#F3F4F6]">
                  {scheduleItems.map((ev) => {
                    const { day, month } = formatDateBlock(ev.date);
                    const meta = SCHEDULE_KIND_META[ev.kind];
                    return (
                      <li key={ev.id}>
                        <Link
                          href={ev.href}
                          className="group flex items-center gap-3.5 py-2.5 transition-colors first:pt-1 last:pb-1"
                        >
                          <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-[10px] border border-[#E5E7EB] bg-[#F9FBFA] leading-none">
                            <span className="text-[15px] font-semibold tabular-nums text-[#1C1917]">
                              {day}
                            </span>
                            {month && (
                              <span className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#78716C]">
                                {month}
                              </span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[13.5px] font-medium text-[#1C1917] transition-colors group-hover:text-[#F97316]">
                              {ev.title}
                            </p>
                            <div className="mt-0.5 flex items-center gap-2 text-[11.5px] text-[#78716C]">
                              <span className="inline-flex shrink-0 items-center gap-1.5">
                                <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                                <span>{meta.label}</span>
                              </span>
                              {ev.campaignName && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate">{ev.campaignName}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <span
                            aria-hidden="true"
                            className="shrink-0 text-sm text-[#A8A29E] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#F97316]"
                          >
                            →
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </motion.section>
            )}
          </AnimatePresence>
        </div>
      )}
    </header>
  );

  return slot ? createPortal(content, slot) : content;
}
