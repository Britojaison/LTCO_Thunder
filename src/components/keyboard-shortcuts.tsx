"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import type { GlobalSearchResultItem } from "@/app/api/dashboard/search/route";
import type { RecentViewItem } from "@/lib/services/productivity";

const MODULE_LABELS: Record<GlobalSearchResultItem["module"], string> = {
  campaigns: "Campaigns",
  influencers: "Influencers",
  brands: "Brands",
  reels: "Reels",
  reports: "Reports",
  tasks: "Tasks & Reminders",
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"]'));
}

export function KeyboardShortcuts() {
  const router = useRouter();
  const [searchOpen, setSearchOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GlobalSearchResultItem[]>([]);
  const [recentViews, setRecentViews] = useState<RecentViewItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [loadingRecent, setLoadingRecent] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const loadRecent = async () => {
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

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setHelpOpen(false);
        const dashboardInput = document.getElementById("global-search-input") as HTMLInputElement | null;
        if (dashboardInput) {
          dashboardInput.focus();
          dashboardInput.select();
          return;
        }
        setSearchOpen((prev) => {
          const next = !prev;
          if (next) void loadRecent();
          return next;
        });
        return;
      }

      if (e.key === "Escape") {
        if (searchOpen) setSearchOpen(false);
        if (helpOpen) setHelpOpen(false);
        return;
      }

      if (e.key === "?" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        setSearchOpen(false);
        setHelpOpen((prev) => !prev);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [searchOpen, helpOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    const t = window.setTimeout(() => inputRef.current?.focus(), 10);
    return () => window.clearTimeout(t);
  }, [searchOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/dashboard/search?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        const body = (await res.json().catch(() => ({}))) as { results?: GlobalSearchResultItem[] };
        if (res.ok && Array.isArray(body.results)) setResults(body.results);
      } catch (err) {
        if ((err as Error).name !== "AbortError") setResults([]);
      } finally {
        setSearching(false);
      }
    }, 180);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [searchOpen, query]);

  const groupedResults = useMemo(() => {
    const map = new Map<GlobalSearchResultItem["module"], GlobalSearchResultItem[]>();
    for (const item of results) {
      const list = map.get(item.module) ?? [];
      list.push(item);
      map.set(item.module, list);
    }
    return [...map.entries()];
  }, [results]);

  const handleClearHistory = async () => {
    setRecentViews([]);
    await fetch("/api/recent-views", { method: "DELETE" }).catch(() => undefined);
  };

  if (typeof document === "undefined") return null;

  return (
    <>
      {searchOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[1300] flex items-start justify-center bg-black/35 px-4 pt-20 backdrop-blur-[1px]"
            role="dialog"
            aria-modal="true"
            aria-label="Global search"
            onClick={(e) => {
              if (e.target === e.currentTarget) setSearchOpen(false);
            }}
          >
            <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] shadow-sm">
              <div className="flex items-center gap-3 border-b border-[#E5E7EB] px-4 py-3">
                <svg className="h-4 w-4 shrink-0 text-[#78716C]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                <input
                  ref={inputRef}
                  type="search"
                  value={query}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setQuery(nextVal);
                    if (nextVal.trim().length < 2) {
                      setResults([]);
                      setSearching(false);
                    }
                  }}
                  placeholder="Search campaigns, influencers, brands, Reels..."
                  className="w-full bg-transparent text-sm text-[#1C1917] placeholder:text-[#78716C] focus:outline-none"
                />
                <kbd className="rounded border border-[#E5E7EB] bg-[#F9FBFA] px-1.5 py-0.5 text-[10px] font-medium text-[#78716C]">
                  Esc
                </kbd>
              </div>
              <div className="max-h-80 overflow-y-auto p-2">
                {query.trim().length < 2 ? (
                  <div>
                    <div className="flex items-center justify-between px-2.5 py-1">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                        Recently viewed
                      </span>
                      {recentViews.length > 0 && (
                        <button
                          type="button"
                          onClick={handleClearHistory}
                          className="text-[11px] font-medium text-[#FB923C] hover:underline"
                        >
                          Clear history
                        </button>
                      )}
                    </div>
                    {loadingRecent && recentViews.length === 0 ? (
                      <p className="px-3 py-4 text-center text-xs text-[#78716C]">Loading recent records...</p>
                    ) : recentViews.length === 0 ? (
                      <p className="px-3 py-4 text-center text-xs text-[#78716C]">
                        No recently viewed records yet. Type at least 2 characters to search.
                      </p>
                    ) : (
                      <ul className="space-y-0.5">
                        {recentViews.map((item) => (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => {
                                setSearchOpen(false);
                                setQuery("");
                                router.push(item.href);
                              }}
                              className="flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-[#F9FBFA]"
                            >
                              <span className="truncate text-sm font-medium text-[#1C1917]">{item.title}</span>
                              {item.subtitle && (
                                <span className="shrink-0 text-xs text-[#78716C]">{item.subtitle}</span>
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : searching && results.length === 0 ? (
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
                                  setSearchOpen(false);
                                  setQuery("");
                                  router.push(item.href);
                                }}
                                className="flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-[#F9FBFA]"
                              >
                                <span className="truncate text-sm font-medium text-[#1C1917]">{item.title}</span>
                                {item.subtitle && (
                                  <span className="shrink-0 text-xs text-[#78716C]">{item.subtitle}</span>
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
            </div>
          </div>,
          document.body,
        )}

      {helpOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[1px]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="keyboard-shortcuts-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setHelpOpen(false);
            }}
          >
            <div className="w-full max-w-sm space-y-3 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <h2 id="keyboard-shortcuts-title" className="text-base font-semibold text-[#1C1917]">
                  Keyboard shortcuts
                </h2>
                <button
                  type="button"
                  onClick={() => setHelpOpen(false)}
                  aria-label="Close shortcuts"
                  className="rounded-lg px-2 py-1 text-sm text-[#78716C] hover:bg-[#F4F4F5] hover:text-[#1C1917]"
                >
                  ×
                </button>
              </div>
              <dl className="divide-y divide-[#E5E7EB] text-xs">
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#475569]">Open global search</dt>
                  <dd className="flex items-center gap-1">
                    <kbd className="rounded border border-[#E5E7EB] bg-[#F9FBFA] px-1.5 py-0.5 font-medium text-[#1C1917]">Ctrl / Cmd</kbd>
                    <span>+</span>
                    <kbd className="rounded border border-[#E5E7EB] bg-[#F9FBFA] px-1.5 py-0.5 font-medium text-[#1C1917]">K</kbd>
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#475569]">Close active dialog or search</dt>
                  <dd>
                    <kbd className="rounded border border-[#E5E7EB] bg-[#F9FBFA] px-1.5 py-0.5 font-medium text-[#1C1917]">Esc</kbd>
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#475569]">Open keyboard shortcuts</dt>
                  <dd>
                    <kbd className="rounded border border-[#E5E7EB] bg-[#F9FBFA] px-1.5 py-0.5 font-medium text-[#1C1917]">?</kbd>
                  </dd>
                </div>
              </dl>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
