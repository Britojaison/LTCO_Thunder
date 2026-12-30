"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useReminders } from "@/components/reminders/reminders-provider";
import { CopyButton } from "@/components/ui/copy-button";
import { SubmitButton } from "@/components/ui/submit-button";
import type { InfluencerAudienceView } from "@/lib/audience-insights-types";
import { cap, compact, dateIN, inr, pct } from "@/lib/format";
import { classifyAndRankReels, type ReelItem } from "@/lib/reels-ranking";
import type { CreatorCardImages } from "@/lib/services/influencers";
import {
  blacklistAction,
  deleteInfluencerAction,
  refreshInfluencerIgAction,
  removePromoAction,
  restoreInfluencerAction,
  type FormState,
} from "../actions";
import { CreatorImage } from "../creator-card";
import { FavouriteButton } from "../favourite-button";
import { AudienceInsightsTab } from "./audience-insights-tab";
import { AddPromoForm } from "./profile-actions";

type MobileTab = "profile" | "reels" | "audience";

type HistoryDeal = {
  id: string;
  posting_date: string | null;
  payout: number | null;
  campaign?: { id: string; name: string; brand?: { name: string } | { name: string }[] } | { id: string; name: string; brand?: { name: string } | { name: string }[] }[] | null;
  stage?: { name: string } | { name: string }[] | null;
};

type HistoryRate = {
  id: string;
  format: string;
  effective_date: string;
  amount: number;
};

type HistoryPromo = {
  id: string;
  brand_name: string;
  promoted_on: string;
  post_url: string | null;
};

const one = <T,>(v: T | T[] | null | undefined): T | undefined =>
  Array.isArray(v) ? v[0] : v ?? undefined;

function AccordionCard({
  title,
  summary,
  icon,
  defaultOpen = false,
  children,
}: {
  title: string;
  summary?: string | null;
  icon: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const prefersReducedMotion = useReducedMotion();

  return (
    <section className="overflow-hidden rounded-[18px] border border-[#E5E7EB]/80 bg-[#FFFFFF] shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors active:bg-[#F7F8F9]"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FFF3E6] text-[#FB923C]">
            {icon}
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-[14px] font-semibold text-[#171717]">{title}</h2>
            {!open && summary && (
              <p className="truncate text-[11.5px] text-[#6B7280]">{summary}</p>
            )}
          </div>
        </div>
        <svg
          className={`h-4 w-4 shrink-0 text-[#6B7280] transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={prefersReducedMotion ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={prefersReducedMotion ? undefined : { height: 0, opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: "easeOut" }}
            className="overflow-hidden border-t border-[#F1F5F9]"
          >
            <div className="px-4 py-3">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-[#F1F5F9] py-2 text-[13px] last:border-0">
      <span className="shrink-0 text-[#6B7280]">{label}</span>
      <span className="min-w-0 text-right font-medium text-[#171717] break-words">
        {children || "–"}
      </span>
    </div>
  );
}

export function MobileInfluencerProfile({
  id,
  inf,
  images,
  isFavourited,
  deleted,
  initialTab,
  reels,
  audienceView,
  history,
  samplePosts,
}: {
  id: string;
  inf: {
    name: string;
    handle: string | null;
    profile_url: string;
    niche_tags: string[];
    fit_base_score: number | null;
    is_blacklisted: boolean;
    blacklist_reason: string | null;
    followers: number | null;
    avg_reel_views: number | null;
    engagement_rate: number | null;
    followers_updated_at: string | null;
    updated_at: string;
    rate_reel: number | null;
    rate_story: number | null;
    rate_carousel: number | null;
    rate_collab: number | null;
    rate_stats?: Record<string, { latest?: number; latest_payout?: number; on: string; deals: number }>;
    open_to_barter: boolean;
    gst_registered: boolean | null;
    city: string | null;
    state: string | null;
    phone: string | null;
    whatsapp: string | null;
    email: string | null;
    manager_contact: string | null;
    languages: string[];
    content_styles: string[];
    formats: string[];
    on_camera: boolean | null;
    gender: string | null;
    age_group: string | null;
    rating_reliability: number | null;
    rating_quality: number | null;
    rating_ease: number | null;
    negotiation_notes: string | null;
  };
  images?: CreatorCardImages;
  isFavourited: boolean;
  deleted: boolean;
  initialTab: MobileTab;
  reels: ReelItem[];
  audienceView: InfluencerAudienceView;
  history: {
    deals: HistoryDeal[];
    rates: HistoryRate[];
    promos: HistoryPromo[];
  };
  samplePosts: string[];
}) {
  const router = useRouter();
  const { openNewReminder } = useReminders();
  const [tab, setTab] = useState<MobileTab>(initialTab);
  const [menuOpen, setMenuOpen] = useState(false);
  const [blacklistModalOpen, setBlacklistModalOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [syncPending, startSync] = useTransition();
  const [syncMsg, setSyncMsg] = useState<{ ok?: string; error?: string }>({});
  const [deletePending, startDelete] = useTransition();
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [blacklistState, blacklistFormAction, blacklistPending] = useActionState<FormState, FormData>(
    async (prev, fd) => {
      const res = await blacklistAction(id, prev, fd);
      if (!res.error) {
        setBlacklistModalOpen(false);
        router.refresh();
      }
      return res;
    },
    {},
  );
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [menuOpen]);

  const rankedReels = useMemo(() => classifyAndRankReels(reels).ranked, [reels]);
  const fitScore = inf.fit_base_score !== null ? Math.round(Number(inf.fit_base_score)) : null;
  const locationSummary = [inf.city, inf.state].filter(Boolean).join(", ");
  const reelRateSummary = inf.rate_stats?.reel?.latest
    ? `${inr(inf.rate_stats.reel.latest)} paid`
    : inf.rate_reel !== null
      ? `${inr(inf.rate_reel)} quoted`
      : null;

  return (
    <div className="space-y-3.5 pb-[calc(88px+env(safe-area-inset-bottom))] font-sans md:hidden">
      {/* 1. Compact Profile Header */}
      <section className="rounded-[20px] border border-[#E5E7EB]/80 bg-[#FFFFFF] p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
        <div className="flex items-start gap-3.5">
          {/* Circular 80px Portrait */}
          <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-full border border-[#E5E7EB] bg-[#F7F8F9]">
            <CreatorImage
              id={id}
              handle={inf.handle}
              images={images}
              name={inf.name}
              className="h-full w-full object-cover object-top"
            />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h1 className="break-words text-[18px] font-semibold leading-tight text-[#171717]">
                  {inf.name}
                </h1>
                {inf.handle ? (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <a
                      href={inf.profile_url}
                      target="_blank"
                      rel="noreferrer"
                      className="truncate text-[13px] font-medium text-[#6B7280] hover:underline"
                    >
                      @{inf.handle} ↗
                    </a>
                    <CopyButton value={`@${inf.handle}`} label="Copy username" />
                    <CopyButton value={inf.profile_url} label="Copy profile URL" />
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-[#6B7280]">Instagram handle pending</p>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {!deleted && (
                  <FavouriteButton influencerId={id} initialFavourited={isFavourited} />
                )}

                {/* Secondary Actions Menu (Blacklist / Delete) */}
                <div ref={menuRef} className="relative">
                  <button
                    type="button"
                    aria-label="More profile actions"
                    aria-expanded={menuOpen}
                    onClick={() => setMenuOpen((v) => !v)}
                    className="flex h-8 w-8 items-center justify-center rounded-full border border-[#E5E7EB] bg-white text-[#6B7280]"
                  >
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <circle cx="12" cy="5" r="1.8" />
                      <circle cx="12" cy="12" r="1.8" />
                      <circle cx="12" cy="19" r="1.8" />
                    </svg>
                  </button>

                  {menuOpen && (
                    <div
                      role="menu"
                      className="absolute right-0 top-9 z-30 w-48 rounded-xl border border-[#E5E7EB] bg-white p-1 shadow-lg"
                    >
                      {!deleted && (
                        inf.is_blacklisted ? (
                          <form action={blacklistFormAction}>
                            <input type="hidden" name="blacklisted" value="false" />
                            <button
                              type="submit"
                              disabled={blacklistPending}
                              className="flex min-h-[40px] w-full items-center rounded-lg px-3 text-left text-xs font-medium text-[#171717] hover:bg-[#F7F8F9]"
                            >
                              Remove from blacklist
                            </button>
                          </form>
                        ) : (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setMenuOpen(false);
                              setBlacklistModalOpen(true);
                            }}
                            className="flex min-h-[40px] w-full items-center rounded-lg px-3 text-left text-xs font-medium text-[#171717] hover:bg-[#F7F8F9]"
                          >
                            Blacklist influencer
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setDeleteModalOpen(true);
                        }}
                        className="flex min-h-[40px] w-full items-center rounded-lg px-3 text-left text-xs font-medium text-[#DC2626] hover:bg-red-50"
                      >
                        {deleted ? "Restore influencer" : "Delete influencer"}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {fitScore !== null && (
                <span className="inline-flex items-center rounded-full bg-[#FFF3E6] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#C2410C]">
                  Fit {fitScore}
                </span>
              )}
              {inf.niche_tags.slice(0, 3).map((t) => (
                <span
                  key={t}
                  className="rounded-full border border-[#E5E7EB] bg-[#F7F8F9] px-2.5 py-0.5 text-[11px] font-medium text-[#475569]"
                >
                  {cap(t)}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* 3. Three Quick Action Buttons */}
        {!deleted && (
          <div className="mt-4 grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={syncPending}
              onClick={() =>
                startSync(async () => {
                  setSyncMsg(await refreshInfluencerIgAction(id));
                })
              }
              className="flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-2xl border border-[#E5E7EB] bg-[#F7F8F9] px-2 py-2 text-[11px] font-medium text-[#171717] transition active:bg-[#FFF3E6] disabled:opacity-50"
            >
              <svg className={`h-4 w-4 text-[#FB923C] ${syncPending ? "animate-spin" : ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                <path d="M21 3v5h-5" />
              </svg>
              <span>{syncPending ? "Syncing…" : "Sync IG"}</span>
            </button>

            <Link
              href={`/influencers/${id}/edit`}
              className="flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-2xl border border-[#E5E7EB] bg-[#F7F8F9] px-2 py-2 text-[11px] font-medium text-[#171717] transition active:bg-[#FFF3E6]"
            >
              <svg className="h-4 w-4 text-[#FB923C]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
              <span>Edit Profile</span>
            </Link>

            <button
              type="button"
              onClick={() =>
                openNewReminder({
                  influencerId: id,
                  defaultTitle: `Contact ${inf.name}`,
                  defaultPreset: "in_2_days",
                })
              }
              className="flex min-h-[44px] flex-col items-center justify-center gap-1 rounded-2xl border border-[#E5E7EB] bg-[#F7F8F9] px-2 py-2 text-[11px] font-medium text-[#171717] transition active:bg-[#FFF3E6]"
            >
              <svg className="h-4 w-4 text-[#FB923C]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
              </svg>
              <span>Set Reminder</span>
            </button>
          </div>
        )}

        {(syncMsg.ok || syncMsg.error) && (
          <p
            role={syncMsg.error ? "alert" : "status"}
            className={`mt-2.5 text-center text-xs ${syncMsg.error ? "text-[#DC2626]" : "text-[#15803D]"}`}
          >
            {syncMsg.error ?? syncMsg.ok}
          </p>
        )}
      </section>

      {/* 2. Audience Metrics (Single Row, 3 Compact Cards) */}
      <section aria-label="Audience metrics" className="space-y-1.5">
        <div className="grid grid-cols-3 gap-2.5">
          <div className="rounded-[18px] border border-[#E5E7EB]/80 bg-[#FFFFFF] p-3 text-center shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="text-[18px] font-bold leading-tight tabular-nums text-[#171717]">
              {compact(inf.followers)}
            </div>
            <div className="mt-1 text-[11px] font-medium text-[#6B7280]">Followers</div>
          </div>
          <div className="rounded-[18px] border border-[#E5E7EB]/80 bg-[#FFFFFF] p-3 text-center shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="text-[18px] font-bold leading-tight tabular-nums text-[#171717]">
              {compact(inf.avg_reel_views)}
            </div>
            <div className="mt-1 text-[11px] font-medium text-[#6B7280]">Avg Views</div>
          </div>
          <div className="rounded-[18px] border border-[#E5E7EB]/80 bg-[#FFFFFF] p-3 text-center shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            <div className="text-[18px] font-bold leading-tight tabular-nums text-[#171717]">
              {pct(inf.engagement_rate)}
            </div>
            <div className="mt-1 text-[11px] font-medium text-[#6B7280]">Eng. Rate</div>
          </div>
        </div>
        <p className="px-1 text-right text-[11px] text-[#6B7280]">
          Updated {dateIN(inf.followers_updated_at ?? inf.updated_at)}
        </p>
      </section>

      {/* 4. Compact Segmented Tab Navigation */}
      <nav
        aria-label="Influencer profile tabs"
        className="grid grid-cols-3 gap-1 rounded-2xl border border-[#E5E7EB]/80 bg-[#FFFFFF] p-1"
      >
        {(
          [
            { key: "profile" as const, label: "Profile" },
            { key: "reels" as const, label: `Reels (${reels.length})` },
            { key: "audience" as const, label: "Audience" },
          ]
        ).map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => setTab(item.key)}
              className={`min-h-[40px] rounded-xl px-2 text-xs font-medium transition-colors ${
                active
                  ? "bg-[#FFE5CC] font-semibold text-[#C2410C]"
                  : "text-[#6B7280] hover:text-[#171717]"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* 5. Profile Accordion Content */}
      {tab === "profile" && (
        <div className="space-y-2.5">
          <AccordionCard
            title="Rates & Pricing"
            summary={reelRateSummary ?? "No rates set"}
            defaultOpen
            icon={
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3a4.5 4.5 0 0 0 0-9" />
              </svg>
            }
          >
            {(["reel", "story", "carousel", "collab"] as const).map((f) => {
              const st = (inf.rate_stats ?? {})[f] as { latest: number; on: string; deals: number } | undefined;
              const v = inf[`rate_${f}` as const];
              return (
                <DetailRow key={f} label={f === "collab" ? "Collab post" : cap(f)}>
                  {st ? (
                    <>
                      {inr(st.latest)}{" "}
                      <span className="text-xs font-normal text-[#6B7280]">paid {dateIN(st.on)}</span>
                    </>
                  ) : v !== null ? (
                    <>
                      {inr(v)}{" "}
                      <span className="text-xs font-normal text-[#6B7280]">quoted</span>
                    </>
                  ) : (
                    "–"
                  )}
                </DetailRow>
              );
            })}
            <DetailRow label="Last payout">
              {inf.rate_stats?.all?.latest_payout !== undefined
                ? `${inr(inf.rate_stats.all.latest_payout)} · ${dateIN(inf.rate_stats.all.on)}`
                : "–"}
            </DetailRow>
            <DetailRow label="Open to barter">{inf.open_to_barter ? "Yes" : "No"}</DetailRow>
            <DetailRow label="GST registered">
              {inf.gst_registered === null ? "Unknown" : inf.gst_registered ? "Yes" : "No"}
            </DetailRow>
          </AccordionCard>

          <AccordionCard
            title="Contact Information"
            summary={locationSummary || inf.phone || inf.email || "No contact details"}
            icon={
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92Z" />
              </svg>
            }
          >
            <DetailRow label="Location">{locationSummary}</DetailRow>
            <DetailRow label="Phone">{inf.phone}</DetailRow>
            <DetailRow label="WhatsApp">{inf.whatsapp}</DetailRow>
            <DetailRow label="Email">{inf.email}</DetailRow>
            <DetailRow label="Manager">{inf.manager_contact}</DetailRow>
            <DetailRow label="Languages">{inf.languages.map(cap).join(", ")}</DetailRow>
          </AccordionCard>

          <AccordionCard
            title="Content Preferences"
            summary={inf.formats.length ? inf.formats.map(cap).join(", ") : "Formats & styles"}
            icon={
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="4" />
                <polygon points="10 8.5 16 12 10 15.5 10 8.5" />
              </svg>
            }
          >
            <DetailRow label="Styles">{inf.content_styles.map(cap).join(", ")}</DetailRow>
            <DetailRow label="Formats">{inf.formats.map(cap).join(", ")}</DetailRow>
            <DetailRow label="On camera">
              {inf.on_camera === null ? "–" : inf.on_camera ? "Yes" : "No"}
            </DetailRow>
            <DetailRow label="Gender / age">
              {[cap(inf.gender), inf.age_group].filter(Boolean).join(" · ")}
            </DetailRow>
            {samplePosts.length > 0 && (
              <div className="pt-2">
                <div className="mb-1 text-xs font-medium text-[#6B7280]">Sample posts</div>
                <ul className="space-y-1 text-xs">
                  {samplePosts.map((u) => (
                    <li key={u}>
                      <a href={u} target="_blank" rel="noreferrer" className="break-all text-[#FB923C] underline">
                        {u}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </AccordionCard>

          <AccordionCard
            title="Team Ratings"
            summary={
              inf.rating_reliability || inf.rating_quality || inf.rating_ease
                ? `Reliability ${inf.rating_reliability ?? "–"}/5`
                : "Not rated yet"
            }
            icon={
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
            }
          >
            <DetailRow label="Reliability">{inf.rating_reliability ? `${inf.rating_reliability} / 5` : ""}</DetailRow>
            <DetailRow label="Content quality">{inf.rating_quality ? `${inf.rating_quality} / 5` : ""}</DetailRow>
            <DetailRow label="Ease of working">{inf.rating_ease ? `${inf.rating_ease} / 5` : ""}</DetailRow>
            {inf.negotiation_notes && (
              <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-[#475569]">
                {inf.negotiation_notes}
              </p>
            )}
          </AccordionCard>

          <AccordionCard
            title="Campaign History"
            summary={`${history.deals.length} ${history.deals.length === 1 ? "campaign" : "campaigns"}`}
            icon={
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m3 11 18-8-6.5 18-3.2-7.3L3 11Z" />
              </svg>
            }
          >
            {history.deals.length === 0 ? (
              <p className="text-xs text-[#6B7280]">Not in any campaign yet.</p>
            ) : (
              <div className="divide-y divide-[#F1F5F9]">
                {history.deals.map((d) => {
                  const c = one(d.campaign);
                  const brandName = one(c?.brand)?.name;
                  const stageName = one(d.stage)?.name ?? "–";
                  return (
                    <div key={d.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-[#171717]">
                          {brandName ? `${brandName} · ` : ""}
                          {c?.name}
                        </div>
                        <div className="mt-0.5 text-[#6B7280]">
                          {stageName} · {dateIN(d.posting_date)}
                        </div>
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums text-[#171717]">
                        {inr(d.payout)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </AccordionCard>

          <AccordionCard
            title="Rate History"
            summary={`${history.rates.length} ${history.rates.length === 1 ? "entry" : "entries"}`}
            icon={
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
                <path d="M12 7v5l4 2" />
              </svg>
            }
          >
            {history.rates.length === 0 ? (
              <p className="text-xs text-[#6B7280]">Filled automatically from agreed deals.</p>
            ) : (
              history.rates.map((r) => (
                <DetailRow key={r.id} label={`${cap(r.format)} · ${dateIN(r.effective_date)}`}>
                  {inr(r.amount)}
                </DetailRow>
              ))
            )}
          </AccordionCard>

          <AccordionCard
            title="Competitor Brands Promoted"
            summary={`${history.promos.length} recorded`}
            icon={
              <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
              </svg>
            }
          >
            {history.promos.length === 0 ? (
              <p className="text-xs text-[#6B7280]">
                None recorded. These feed the “no competitor promotion” search filter.
              </p>
            ) : (
              <ul className="divide-y divide-[#F1F5F9]">
                {history.promos.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                    <div className="min-w-0">
                      <span className="font-medium text-[#171717]">{p.brand_name}</span>
                      <span className="text-[#6B7280]"> · {dateIN(p.promoted_on)}</span>
                      {p.post_url && (
                        <a href={p.post_url} target="_blank" rel="noreferrer" className="ml-1.5 text-[#FB923C] underline">
                          post ↗
                        </a>
                      )}
                    </div>
                    <form action={removePromoAction}>
                      <input type="hidden" name="id" value={p.id} />
                      <SubmitButton className="text-xs text-[#DC2626]">Remove</SubmitButton>
                    </form>
                  </li>
                ))}
              </ul>
            )}
            {!deleted && <AddPromoForm influencerId={id} />}
          </AccordionCard>
        </div>
      )}

      {/* 6. Reels Tab (2-Column 9:16 Grid) */}
      {tab === "reels" && (
        rankedReels.length === 0 ? (
          <div className="rounded-[20px] border border-[#E5E7EB]/80 bg-[#FFFFFF] p-8 text-center">
            <p className="text-sm font-medium text-[#171717]">No reels recorded yet.</p>
            <p className="mt-1 text-xs text-[#6B7280]">
              Reels added inside campaign deals will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {rankedReels.map((reel) => (
              <article
                key={reel.id}
                className="relative flex flex-col overflow-hidden rounded-[18px] border border-[#E5E7EB]/80 bg-[#FFFFFF] shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
              >
                <div className="relative aspect-[9/16] w-full overflow-hidden bg-[#F1F5F9]">
                  {reel.thumbnailUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={reel.thumbnailUrl}
                      alt={reel.campaignName}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-xs text-[#6B7280]">
                      Reel
                    </div>
                  )}

                  {/* Top-Right Performance Score Badge */}
                  <span className="absolute right-2 top-2 z-10 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-bold tabular-nums text-white backdrop-blur-sm">
                    {reel.score}
                  </span>

                  {/* Bottom-Right Instagram Reel External Link */}
                  <a
                    href={reel.url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="Open Reel on Instagram"
                    onClick={(e) => e.stopPropagation()}
                    className="absolute bottom-2 right-2 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur-sm transition hover:bg-black/85"
                  >
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="3" y="3" width="18" height="18" rx="4" />
                      <path d="M3 9h18" />
                      <path d="m9 3 3 6" />
                      <path d="m15 3 3 6" />
                      <polygon points="10 12 15 15 10 18 10 12" fill="currentColor" stroke="none" />
                    </svg>
                  </a>
                </div>

                <Link
                  href={`/campaigns/${reel.campaignId}/reels`}
                  className="flex flex-col gap-1 p-2.5 after:absolute after:inset-0 after:z-10"
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] tabular-nums">
                    <span className="text-[#6B7280]">Views</span>
                    <span className="font-semibold text-[#171717]">{compact(reel.views)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-1 text-[11px] tabular-nums">
                    <span className="text-[#6B7280]">Likes</span>
                    <span className="font-semibold text-[#171717]">{compact(reel.likes)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-1 text-[11px] tabular-nums">
                    <span className="text-[#6B7280]">Eng. Rate</span>
                    <span className="font-semibold text-[#FB923C]">{pct(reel.engagementRate)}</span>
                  </div>
                </Link>
              </article>
            ))}
          </div>
        )
      )}

      {/* 7. Audience Insights Tab */}
      {tab === "audience" && (
        <AudienceInsightsTab
          initialView={audienceView}
          influencerName={inf.name}
          influencerHandle={inf.handle}
          readOnly={deleted}
        />
      )}

      {/* Blacklist Modal */}
      {blacklistModalOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
            onClick={() => setBlacklistModalOpen(false)}
          >
            <form
              action={blacklistFormAction}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm space-y-3 rounded-[20px] border border-[#E5E7EB] bg-white p-5 shadow-xl"
            >
              <input type="hidden" name="blacklisted" value="true" />
              <h3 className="text-base font-semibold text-[#171717]">Blacklist {inf.name}?</h3>
              <input
                name="reason"
                required
                placeholder="Reason (internal)"
                className="h-10 w-full rounded-xl border border-[#E5E7EB] bg-[#F7F8F9] px-3 text-sm text-[#171717] focus:border-[#FB923C] focus:outline-none"
              />
              {blacklistState.error && (
                <p className="text-xs text-[#DC2626]">{blacklistState.error}</p>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setBlacklistModalOpen(false)}
                  className="inline-flex min-h-[40px] items-center rounded-xl border border-[#E5E7EB] px-4 text-xs font-medium text-[#171717]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={blacklistPending}
                  className="inline-flex min-h-[40px] items-center rounded-xl bg-[#DC2626] px-4 text-xs font-semibold text-white"
                >
                  {blacklistPending ? "Saving…" : "Confirm Blacklist"}
                </button>
              </div>
            </form>
          </div>,
          document.body,
        )}

      {/* Delete / Restore Confirmation Modal */}
      {deleteModalOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/35 p-4 backdrop-blur-[2px]"
            onClick={() => setDeleteModalOpen(false)}
          >
            <div
              role="alertdialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-[20px] border border-[#E5E7EB] bg-white p-5 shadow-xl"
            >
              <h3 className="text-base font-semibold text-[#171717]">
                {deleted ? `Restore ${inf.name}?` : `Delete ${inf.name}?`}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[#6B7280]">
                {deleted
                  ? "This will restore the creator profile to your active directory."
                  : "This profile will be moved to trash and can be restored within 30 days."}
              </p>
              {deleteError && <p className="mt-2 text-xs text-[#DC2626]">{deleteError}</p>}
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteModalOpen(false)}
                  className="inline-flex min-h-[40px] items-center rounded-xl border border-[#E5E7EB] px-4 text-xs font-medium text-[#171717]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletePending}
                  onClick={() =>
                    startDelete(async () => {
                      setDeleteError(null);
                      if (deleted) {
                        const res = await restoreInfluencerAction(id);
                        if (res.error) setDeleteError(res.error);
                        else {
                          setDeleteModalOpen(false);
                          router.refresh();
                        }
                      } else {
                        await deleteInfluencerAction(id);
                        setDeleteModalOpen(false);
                        router.push("/influencers");
                      }
                    })
                  }
                  className={`inline-flex min-h-[40px] items-center rounded-xl px-4 text-xs font-semibold text-white ${
                    deleted ? "bg-[#FB923C]" : "bg-[#DC2626]"
                  }`}
                >
                  {deletePending ? "Processing…" : deleted ? "Restore" : "Delete"}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
