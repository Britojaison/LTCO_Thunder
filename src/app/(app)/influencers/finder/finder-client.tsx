"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, useTransition } from "react";
import { btnPrimary, btnSecondary } from "@/components/ui";
import { compact, dateIN, pct } from "@/lib/format";
import type { DiscoveredProfileRow, DiscoveryJobRow } from "@/lib/services/discovery-jobs";
import type { EligibilityStatus } from "@/lib/smart-finder-matching";
import { saveDiscoveredProfilesAction } from "./actions";

const NICHE_OPTIONS = [
  "food",
  "fashion",
  "travel",
  "technology",
  "lifestyle",
  "beauty",
  "fitness",
  "comedy",
  "finance",
  "education",
] as const;

type SortBy = "score" | "followers" | "er" | "views";
type EligibilityFilter = "all" | EligibilityStatus;

const ELIGIBILITY_BADGE: Record<EligibilityStatus, { label: string; cls: string }> = {
  eligible: { label: "Eligible", cls: "border-emerald-500/35 bg-emerald-500/15 text-[#15803D]" },
  unverified: { label: "Location unverified", cls: "border-amber-500/35 bg-amber-500/15 text-[#B45309]" },
  rejected: { label: "Rejected", cls: "border-rose-500/35 bg-rose-500/15 text-[#DC2626]" },
};

const VERIFICATION_BADGE: Record<string, { label: string; cls: string }> = {
  verified: { label: "Verified", cls: "border-emerald-500/35 bg-emerald-500/15 text-[#15803D]" },
  unverified: { label: "Unverified", cls: "border-amber-500/35 bg-amber-500/15 text-[#B45309]" },
  rejected: { label: "Rejected", cls: "border-rose-500/35 bg-rose-500/15 text-[#DC2626]" },
  ineligible: { label: "Ineligible", cls: "border-rose-500/35 bg-rose-500/15 text-[#DC2626]" },
};

const inputDarkCls =
  "h-10 w-full rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-3 text-sm text-[#18181B] placeholder:text-[#71717A] focus:border-[#FA7929] focus:outline-none";

export function SmartFinderClient({
  initialJob,
  initialProfiles,
  igEnabled,
  migrationMissing = false,
}: {
  initialJob: DiscoveryJobRow | null;
  initialProfiles: DiscoveredProfileRow[];
  igEnabled: boolean;
  migrationMissing?: boolean;
}) {
  const [activeJob, setActiveJob] = useState<DiscoveryJobRow | null>(initialJob);
  const [profiles, setProfiles] = useState<DiscoveredProfileRow[]>(initialProfiles);
  const [pollingJobId, setPollingJobId] = useState<string | null>(
    initialJob && (initialJob.status === "queued" || initialJob.status === "running") ? initialJob.id : null,
  );

  // Criteria Filters
  const [selectedNiches, setSelectedNiches] = useState<string[]>(["food"]);
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [keywords, setKeywords] = useState("");
  const [hashtagsText, setHashtagsText] = useState("");
  const [minFollowers, setMinFollowers] = useState("");
  const [maxFollowers, setMaxFollowers] = useState("");
  const [minEr, setMinEr] = useState("");
  const [minViews, setMinViews] = useState("");
  const [limit, setLimit] = useState("12");

  // Results Controls
  const [sortBy, setSortBy] = useState<SortBy>("score");
  const [eligibilityFilter, setEligibilityFilter] = useState<EligibilityFilter>("all");
  const [filterLoc, setFilterLoc] = useState("");
  const [filterNiche, setFilterNiche] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  const [submitting, setSubmitting] = useState(false);
  const [savingBulk, startBulkSave] = useTransition();
  const [statusMsg, setStatusMsg] = useState<{
    tone?: "ok" | "warn" | "error";
    text?: string;
  }>({});

  const isRunning = submitting || pollingJobId !== null;

  useEffect(() => {
    if (!pollingJobId) return;
    let cancelled = false;

    const pollOnce = async () => {
      try {
        const res = await fetch(`/api/influencers/discovery-jobs/${pollingJobId}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          job: DiscoveryJobRow;
          profiles: DiscoveredProfileRow[];
        };
        if (cancelled) return;
        setActiveJob(data.job);
        setProfiles(data.profiles);

        if (data.job.status === "completed") {
          setPollingJobId(null);
          const eligibleCount = data.profiles.filter((p) => p.eligibility_status === "eligible").length;
          setStatusMsg({
            tone: eligibleCount > 0 ? "ok" : "warn",
            text:
              eligibleCount > 0
                ? `Discovery completed: ${eligibleCount} eligible profile${eligibleCount === 1 ? "" : "s"} out of ${data.profiles.length} checked.`
                : "Discovery completed with 0 eligible profiles matching all mandatory filters. Check diagnostics below.",
          });
        } else if (data.job.status === "failed") {
          setPollingJobId(null);
          setStatusMsg({
            tone: "error",
            text: data.job.error_message || "Discovery job failed.",
          });
        }
      } catch {
        // Keep polling on transient network errors
      }
    };

    const timer = setInterval(() => {
      void pollOnce();
    }, 1200);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [pollingJobId]);

  const toggleNiche = (n: string) => {
    setSelectedNiches((prev) => (prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n]));
  };

  const clearFilters = () => {
    setSelectedNiches([]);
    setCity("");
    setStateName("");
    setKeywords("");
    setHashtagsText("");
    setMinFollowers("");
    setMaxFollowers("");
    setMinEr("");
    setMinViews("");
    setLimit("12");
    setFilterLoc("");
    setFilterNiche("");
    setEligibilityFilter("all");
    setStatusMsg({});
  };

  const handleFind = async () => {
    setStatusMsg({});
    const hashtags = [
      ...new Set(
        hashtagsText
          .split(/[\s,]+/)
          .map((h) => h.trim().replace(/^#+/, "").toLowerCase())
          .filter(Boolean),
      ),
    ];

    setSubmitting(true);
    try {
      const res = await fetch("/api/influencers/discovery-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          niches: selectedNiches,
          city: city.trim() || undefined,
          state: stateName.trim() || undefined,
          keywords: keywords.trim() || undefined,
          hashtags,
          minFollowers: minFollowers ? Number(minFollowers) : undefined,
          maxFollowers: maxFollowers ? Number(maxFollowers) : undefined,
          minEngagementRate: minEr ? Number(minEr) : undefined,
          minAvgReelViews: minViews ? Number(minViews) : undefined,
          limit: Number(limit) || 12,
        }),
      });
      const data = (await res.json()) as { job?: DiscoveryJobRow; error?: string };
      if (!res.ok || !data.job) {
        setStatusMsg({ tone: "error", text: data.error || "Failed to start discovery job." });
        return;
      }

      setActiveJob(data.job);
      setProfiles([]);
      setSelectedIds(new Set());
      setPollingJobId(data.job.id);
    } catch {
      setStatusMsg({ tone: "error", text: "Network error while starting discovery job." });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveIds = (ids: string[]) => {
    if (ids.length === 0) return;
    setStatusMsg({});
    startBulkSave(async () => {
      const res = await saveDiscoveredProfilesAction(ids);
      if (res.error) {
        setStatusMsg({ tone: "error", text: res.error });
        return;
      }
      setProfiles((prev) =>
        prev.map((r) => (ids.includes(r.id) ? { ...r, saved_influencer_id: r.saved_influencer_id ?? "saved" } : r)),
      );
      setSelectedIds(new Set());
      setStatusMsg({
        tone: "ok",
        text: `Saved ${res.saved ?? 0} new influencer${res.saved === 1 ? "" : "s"}${
          res.updated ? ` · updated missing fields on ${res.updated} existing` : ""
        }.`,
      });
    });
  };

  const counts = useMemo(() => {
    let eligible = 0;
    let unverified = 0;
    let rejected = 0;
    for (const p of profiles) {
      if (p.eligibility_status === "eligible") eligible += 1;
      else if (p.eligibility_status === "rejected") rejected += 1;
      else unverified += 1;
    }
    return { all: profiles.length, eligible, unverified, rejected };
  }, [profiles]);

  const displayed = useMemo(() => {
    const locQ = filterLoc.trim().toLowerCase();
    const nicheQ = filterNiche.trim().toLowerCase();
    const filtered = profiles.filter((r) => {
      if (eligibilityFilter !== "all") {
        const eff = r.eligibility_status ?? "unverified";
        if (eff !== eligibilityFilter) return false;
      }
      if (locQ) {
        const loc = `${r.city ?? ""} ${r.state ?? ""} ${r.bio ?? ""}`.toLowerCase();
        if (!loc.includes(locQ)) return false;
      }
      if (nicheQ && !r.niche_tags.some((t) => t.toLowerCase().includes(nicheQ))) return false;
      return true;
    });

    const copy = [...filtered];
    copy.sort((a, b) => {
      if (sortBy === "followers") return (b.followers_count ?? -1) - (a.followers_count ?? -1);
      if (sortBy === "er") return (b.engagement_rate ?? -1) - (a.engagement_rate ?? -1);
      if (sortBy === "views") return (b.avg_reel_views ?? -1) - (a.avg_reel_views ?? -1);
      return b.relevance_score - a.relevance_score;
    });
    return copy;
  }, [profiles, eligibilityFilter, filterLoc, filterNiche, sortBy]);

  const hashtagMedia = activeJob?.diagnostics?.hashtagMedia ?? [];
  const hashtagDiags = activeJob?.diagnostics?.hashtagDiagnostics ?? [];
  const searchDiag = activeJob?.diagnostics?.searchProvider;
  const rejectionReasons = activeJob?.diagnostics?.rejectionReasons ?? [];

  const progressPct =
    activeJob && activeJob.total_candidates > 0
      ? Math.min(100, Math.round((activeJob.processed_candidates / activeJob.total_candidates) * 100))
      : activeJob?.status === "completed"
        ? 100
        : 15;

  return (
    <div className="space-y-6">
      {migrationMissing && (
        <div role="alert" className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-[#DC2626]">
          Database tables for Discovery Jobs are not applied yet. Run{" "}
          <code>supabase/migrations/20261222000030_discovery_jobs.sql</code> in your Supabase project (or{" "}
          <code>npx supabase db push</code>) and reload this page.
        </div>
      )}
      {!igEnabled && (
        <div role="alert" className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm text-[#B45309]">
          Meta Instagram credentials (<code>META_ACCESS_TOKEN</code> and <code>META_IG_USER_ID</code>) are not configured.
        </div>
      )}

      {/* Search Criteria Card */}
      <div className="rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] p-5 space-y-4">
        <div>
          <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-[#71717A]">
            Target Niches (Mandatory)
          </span>
          <div className="flex flex-wrap gap-1.5">
            {NICHE_OPTIONS.map((n) => {
              const active = selectedNiches.includes(n);
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => toggleNiche(n)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium capitalize transition-colors ${
                    active
                      ? "border-[#FA7929]/50 bg-[#FA7929]/15 text-[#FDBA74]"
                      : "border-[#E4E4E7] bg-[#F8F9FB] text-[#3F3F46] hover:border-[#E4E4E7]"
                  }`}
                >
                  {n}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs text-[#71717A]">City (Mandatory if set)</label>
            <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Chennai" className={inputDarkCls} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#71717A]">State</label>
            <input value={stateName} onChange={(e) => setStateName(e.target.value)} placeholder="e.g. Tamil Nadu" className={inputDarkCls} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#71717A]">Keywords</label>
            <input
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              placeholder="e.g. biryani, street food, cafe"
              className={inputDarkCls}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#71717A]">Instagram Hashtags</label>
            <input
              value={hashtagsText}
              onChange={(e) => setHashtagsText(e.target.value)}
              placeholder="#chennaifoodie, #chennaiblogger"
              className={inputDarkCls}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#71717A]">Min Followers</label>
            <input type="number" min={0} value={minFollowers} onChange={(e) => setMinFollowers(e.target.value)} placeholder="10000" className={inputDarkCls} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#71717A]">Max Followers</label>
            <input type="number" min={0} value={maxFollowers} onChange={(e) => setMaxFollowers(e.target.value)} placeholder="100000" className={inputDarkCls} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#71717A]">Min Engagement Rate (%)</label>
            <input type="number" min={0} step="0.1" value={minEr} onChange={(e) => setMinEr(e.target.value)} placeholder="2.0" className={inputDarkCls} />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[#71717A]">Min Avg Reel Views</label>
            <input type="number" min={0} value={minViews} onChange={(e) => setMinViews(e.target.value)} placeholder="5000" className={inputDarkCls} />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E4E4E7] pt-3">
          <div className="flex items-center gap-2">
            <label htmlFor="finder-limit" className="text-xs text-[#71717A]">Discover up to</label>
            <select
              id="finder-limit"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              className="h-9 rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-2.5 text-xs text-[#18181B]"
            >
              <option value="6">6 influencers</option>
              <option value="12">12 influencers</option>
              <option value="20">20 influencers</option>
              <option value="30">30 influencers</option>
              <option value="50">50 influencers</option>
            </select>
          </div>
          <div className="flex items-center gap-2.5">
            <button type="button" onClick={clearFilters} disabled={isRunning} className={btnSecondary}>
              Clear Filters
            </button>
            <button type="button" onClick={() => void handleFind()} disabled={isRunning} className={btnPrimary}>
              {isRunning ? "Running Discovery Job…" : "Find Influencers"}
            </button>
          </div>
        </div>
      </div>

      {/* Live Job Progress */}
      {activeJob && (activeJob.status === "queued" || activeJob.status === "running") && (
        <div className="rounded-xl border border-[#FA7929]/30 bg-[#FFFBEB] p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-[#18181B]">
            <span className="font-medium">
              Background Discovery Job ({activeJob.status === "queued" ? "Queued" : "Processing candidates"})
            </span>
            <span className="tabular-nums text-[#3F3F46]">
              {activeJob.processed_candidates} / {activeJob.total_candidates || "?"} checked · {activeJob.eligible_count} eligible
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#F4F4F5]">
            <div
              className="h-full bg-[#FA7929] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Diagnostic / Outcome Banner */}
      {(statusMsg.text || activeJob) && (
        <div
          role={statusMsg.tone === "error" ? "alert" : "status"}
          className={`rounded-xl border px-4 py-3 text-sm space-y-2 ${
            statusMsg.tone === "error"
              ? "border-rose-500/35 bg-rose-500/10 text-[#DC2626]"
              : statusMsg.tone === "warn"
                ? "border-amber-500/35 bg-amber-500/10 text-[#B45309]"
                : "border-[#E4E4E7] bg-[#F8F9FB] text-[#18181B]"
          }`}
        >
          {statusMsg.text && <p>{statusMsg.text}</p>}

          <div className="flex flex-wrap gap-2 text-[11px]">
            {searchDiag && (
              <span className="rounded-md border border-[#E4E4E7] bg-[#F8F9FB] px-2 py-0.5 text-[#3F3F46]">
                Search Provider ({searchDiag.provider}): {searchDiag.available ? `${searchDiag.count} results` : "Not configured"}
                {searchDiag.note ? ` · ${searchDiag.note}` : ""}
              </span>
            )}
            {hashtagDiags.map((d) => (
              <span key={d.hashtag} className="rounded-md border border-[#E4E4E7] bg-[#F8F9FB] px-2 py-0.5 text-[#3F3F46]">
                #{d.hashtag}: {d.mediaReturned} media · {d.usernamesExtracted} usernames · HTTP {d.httpStatus ?? "err"} · {d.outcome}
              </span>
            ))}
          </div>

          {rejectionReasons.length > 0 && (
            <details className="text-xs text-[#B45309]">
              <summary className="cursor-pointer font-medium">
                Exclusion diagnostics ({rejectionReasons.length})
              </summary>
              <ul className="mt-1.5 list-disc pl-4 space-y-0.5">
                {rejectionReasons.slice(0, 10).map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {/* Hashtag Public Media Section */}
      {hashtagMedia.length > 0 && (
        <div className="rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#18181B]">
              Hashtag Public Media ({hashtagMedia.length})
            </h2>
            <span className="text-xs text-[#71717A]">Public posts returned by Meta Hashtag Search API</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {hashtagMedia.map((m) => (
              <div key={m.id} className="rounded-xl border border-[#E4E4E7] bg-[#F8F9FB] p-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded bg-[#F4F4F5] px-1.5 py-0.5 text-[10px] font-medium text-[#3F3F46]">
                    #{m.hashtag} · {m.mediaType ?? "MEDIA"}
                    {m.username ? ` · @${m.username}` : ""}
                  </span>
                  {m.timestamp && <span className="text-[11px] text-[#71717A]">{dateIN(m.timestamp)}</span>}
                </div>
                <p className="line-clamp-3 text-[#3F3F46]">{m.caption || "No caption"}</p>
                <div className="flex items-center justify-between pt-1 text-[11px] text-[#71717A]">
                  <span>
                    {m.likeCount !== null ? `${compact(m.likeCount)} likes` : "Likes N/A"}
                    {m.commentsCount !== null ? ` · ${compact(m.commentsCount)} comments` : ""}
                  </span>
                  {m.permalink && (
                    <a href={m.permalink} target="_blank" rel="noreferrer" className="text-[#FA7929] hover:underline">
                      Open Post ↗
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Results Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {(["all", "eligible", "unverified", "rejected"] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setEligibilityFilter(status)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                eligibilityFilter === status
                  ? "border-[#FA7929]/50 bg-[#FA7929]/15 text-[#FDBA74]"
                  : "border-[#E4E4E7] bg-[#F8F9FB] text-[#71717A] hover:text-[#18181B]"
              }`}
            >
              {status} ({counts[status]})
            </button>
          ))}
          <input
            value={filterLoc}
            onChange={(e) => setFilterLoc(e.target.value)}
            placeholder="Filter location…"
            className="h-8 w-36 rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-2.5 text-xs text-[#18181B] placeholder:text-[#71717A]"
          />
          <input
            value={filterNiche}
            onChange={(e) => setFilterNiche(e.target.value)}
            placeholder="Filter niche…"
            className="h-8 w-32 rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-2.5 text-xs text-[#18181B] placeholder:text-[#71717A]"
          />
          <select
            aria-label="Sort results"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortBy)}
            className="h-8 rounded-lg border border-[#E4E4E7] bg-[#F8F9FB] px-2.5 text-xs text-[#18181B]"
          >
            <option value="score">Sort: Relevance score</option>
            <option value="followers">Sort: Followers</option>
            <option value="er">Sort: Engagement rate</option>
            <option value="views">Sort: Reel views</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          {selectedIds.size > 0 && (
            <button
              type="button"
              disabled={savingBulk}
              onClick={() => handleSaveIds(Array.from(selectedIds))}
              className={btnPrimary}
            >
              {savingBulk ? "Saving…" : `Save Selected (${selectedIds.size})`}
            </button>
          )}
          <span className="text-xs text-[#71717A] tabular-nums">{displayed.length} shown</span>
        </div>
      </div>

      {/* Results List */}
      {displayed.length === 0 ? (
        <div className="rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] p-10 text-center">
          <p className="text-sm font-medium text-[#18181B]">No discovered profiles match this view.</p>
          <p className="mt-1 text-xs text-[#71717A]">
            Enter niche, location, keywords, or hashtags above and click Find Influencers to start a discovery job.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {displayed.map((r) => {
            const eligMeta = ELIGIBILITY_BADGE[r.eligibility_status ?? "unverified"];
            const verMeta = VERIFICATION_BADGE[r.verification_status] ?? VERIFICATION_BADGE.unverified;
            const isSelected = selectedIds.has(r.id);

            return (
              <div
                key={r.id}
                className={`rounded-2xl border bg-[#FFFFFF] p-4 transition-colors ${
                  isSelected ? "border-[#FA7929]/60" : "border-[#E4E4E7]"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <input
                      type="checkbox"
                      aria-label={`Select @${r.instagram_username}`}
                      checked={isSelected}
                      onChange={() =>
                        setSelectedIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(r.id)) next.delete(r.id);
                          else next.add(r.id);
                          return next;
                        })
                      }
                      className="mt-1.5 h-4 w-4 accent-[#FA7929]"
                    />
                    {r.profile_image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={r.profile_image_url}
                        alt={r.full_name ?? r.instagram_username}
                        referrerPolicy="no-referrer"
                        className="h-12 w-12 shrink-0 rounded-full border border-[#E4E4E7] object-cover"
                      />
                    ) : (
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#E4E4E7] bg-[#F4F4F5] text-xs font-semibold text-[#18181B]">
                        {(r.full_name || r.instagram_username).slice(0, 2).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#18181B]">{r.full_name || `@${r.instagram_username}`}</span>
                        <a
                          href={r.profile_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-[#FA7929] hover:underline"
                        >
                          @{r.instagram_username} ↗
                        </a>
                        <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-xs font-semibold tabular-nums text-[#15803D]">
                          {r.relevance_score}% score
                        </span>
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${eligMeta.cls}`}>
                          {eligMeta.label}
                        </span>
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${verMeta.cls}`}>
                          {verMeta.label}
                        </span>
                      </div>
                      {r.bio && <p className="line-clamp-2 text-xs text-[#71717A]">{r.bio}</p>}
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#71717A]">
                        <span>
                          IG ID:{" "}
                          <strong className="font-mono text-[#18181B]">
                            {r.instagram_account_id ?? "Unavailable"}
                          </strong>
                        </span>
                        <span>·</span>
                        <span>
                          Location:{" "}
                          <strong className="text-[#18181B]">
                            {[r.city, r.state].filter(Boolean).join(", ") || "Unverified"}
                          </strong>
                        </span>
                        <span>·</span>
                        <span>
                          Niches: <strong className="text-[#18181B]">{r.niche_tags.join(", ") || "None"}</strong>
                        </span>
                        <span>·</span>
                        <span>Source: {r.discovery_source}</span>
                        <span>·</span>
                        <span>Fetched {dateIN(r.last_fetched_at)}</span>
                      </div>
                      {r.rejection_reason && (
                        <p className="text-[11px] text-[#DC2626]">Excluded: {r.rejection_reason}</p>
                      )}
                      {r.match_reasons.length > 0 && (
                        <p className="text-[11px] text-[#15803D]">Matches: {r.match_reasons.join(" · ")}</p>
                      )}
                      {r.missing_fields.length > 0 && (
                        <p className="text-[11px] text-[#B45309]">Unavailable: {r.missing_fields.join(", ")}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-3">
                    <div className="flex items-center gap-4 text-right text-xs tabular-nums">
                      <div>
                        <div className="font-semibold text-[#18181B]">{compact(r.followers_count)}</div>
                        <div className="text-[10px] text-[#71717A]">Followers</div>
                      </div>
                      <div>
                        <div className="font-semibold text-[#18181B]">{pct(r.engagement_rate)}</div>
                        <div className="text-[10px] text-[#71717A]">Engagement</div>
                      </div>
                      <div>
                        <div className="font-semibold text-[#18181B]">{compact(r.avg_reel_views)}</div>
                        <div className="text-[10px] text-[#71717A]">Avg Reels</div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {r.saved_influencer_id && r.saved_influencer_id !== "saved" ? (
                        <Link
                          href={`/influencers/${r.saved_influencer_id}`}
                          className="rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-[#15803D] hover:bg-emerald-500/25"
                        >
                          View Details ↗
                        </Link>
                      ) : r.saved_influencer_id === "saved" ? (
                        <span className="rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 text-xs font-medium text-[#15803D]">
                          Saved
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={savingBulk}
                          onClick={() => handleSaveIds([r.id])}
                          className="rounded-lg border border-[#FA7929]/40 bg-[#FA7929]/15 px-2.5 py-1 text-xs font-medium text-[#FDBA74] hover:bg-[#FA7929]/25 disabled:opacity-50"
                        >
                          Save to Databank
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
