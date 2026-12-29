"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useMemo, useState, useTransition } from "react";
import { btnPrimary, btnSecondary, Card } from "@/components/ui";
import { RefreshPostsButton } from "@/components/instagram";
import { compact, inr } from "@/lib/format";
import {
  derive,
  getMetricDisplayAvailability,
  sumMetrics,
  type Metrics,
} from "@/lib/services/metrics";
import type {
  EditableCountMetricKey,
  OverrideMetricKey,
  PostMetricOverrideEdit,
  PostOverridesMap,
} from "@/lib/services/metric-overrides";
import {
  SUSPICIOUS_METRICS_WARNING,
  validateEffectiveMetricsCrossField,
  validateMetricFieldInput,
} from "@/lib/metric-validation";
import { saveCampaignMetricOverridesAction } from "../../deal-actions";
import { CampaignTabs } from "../../campaign-tabs";

const COUNT_COLS: readonly EditableCountMetricKey[] = [
  "views",
  "likes",
  "comments",
  "shares",
  "saves",
  "reposts",
  "reach",
];

const n = (v: number | null | undefined) =>
  v === null || v === undefined ? "–" : compact(v);
const money2 = (v: number | null) => (v === null ? "–" : `₹${v}`);

export type PerformancePostItem = {
  id: string;
  deal_id: string;
  url: string;
  format: string;
  posted_at: string | null;
  thumbnailUrl?: string | null;
  latest: (Metrics & { snapshot_point?: string; captured_at?: string }) | null;
  apiLatest: (Metrics & { snapshot_point?: string; captured_at?: string }) | null;
  overrides: PostOverridesMap;
  manualEngagementRate: number | null;
  overriddenKeys: OverrideMetricKey[];
};

function ReelRowThumbnail({
  thumbnailUrl,
  url,
}: {
  thumbnailUrl: string | null | undefined;
  url: string;
}) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(thumbnailUrl) && !failed;

  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      title={url}
      aria-label={`Open reel ${url} in a new tab`}
      className="relative flex h-[48px] w-[36px] shrink-0 items-center justify-center overflow-hidden rounded-[6px] border border-[#E4E4E7] bg-[#F4F4F5] text-[#71717A] transition hover:border-[#FA7929]"
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={thumbnailUrl!}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <svg
          className="h-4 w-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <polygon points="10 9 15 12 10 15 10 9" fill="currentColor" stroke="none" />
        </svg>
      )}
    </a>
  );
}

export type PerformanceRowItem = {
  deal: {
    id: string;
    product: string | null;
    client_price: number | null;
    payout: number | null;
    influencer?: { id: string; name: string; handle: string };
  };
  posts: PerformancePostItem[];
};

type DraftMap = Record<string, Partial<Record<OverrideMetricKey, string>>>;

function buildInitialDrafts(rows: PerformanceRowItem[]): DraftMap {
  const out: DraftMap = {};
  for (const r of rows) {
    for (const p of r.posts) {
      const entry: Partial<Record<OverrideMetricKey, string>> = {};
      for (const k of COUNT_COLS) {
        const ov = p.overrides[k]?.manualOverride;
        entry[k] = ov !== null && ov !== undefined ? String(ov) : "";
      }
      const erOv = p.overrides.engagement_rate?.manualOverride;
      entry.engagement_rate = erOv !== null && erOv !== undefined ? String(erOv) : "";
      out[p.id] = entry;
    }
  }
  return out;
}

function resolveDraftPost(
  post: PerformancePostItem,
  draft: Partial<Record<OverrideMetricKey, string>> | undefined,
): {
  effective: Metrics | null;
  manualEr: number | null;
  manualKeys: Set<OverrideMetricKey>;
  fieldErrors: Partial<Record<OverrideMetricKey, string>>;
  affectedFields: Set<OverrideMetricKey>;
  hasWarning: boolean;
} {
  const manualKeys = new Set<OverrideMetricKey>();
  const fieldErrors: Partial<Record<OverrideMetricKey, string>> = {};
  const out: Metrics = post.apiLatest ? { ...post.apiLatest } : {};
  let hasData = Boolean(post.apiLatest);

  for (const k of COUNT_COLS) {
    const raw = draft?.[k] ?? "";
    const parsed = validateMetricFieldInput(k, raw);
    if (!parsed.ok) {
      fieldErrors[k] = parsed.error;
    } else if (parsed.value !== null) {
      out[k] = parsed.value;
      manualKeys.add(k);
      hasData = true;
      continue;
    }
    const apiVal = post.apiLatest?.[k];
    out[k] = apiVal !== null && apiVal !== undefined ? Number(apiVal) : null;
  }

  let manualEr: number | null = null;
  const erRaw = draft?.engagement_rate ?? "";
  const erParsed = validateMetricFieldInput("engagement_rate", erRaw);
  if (!erParsed.ok) {
    fieldErrors.engagement_rate = erParsed.error;
  } else if (erParsed.value !== null) {
    manualEr = erParsed.value;
    manualKeys.add("engagement_rate");
  }

  const effective = hasData || manualEr !== null ? out : null;
  const cross = validateEffectiveMetricsCrossField(effective, manualEr);

  return {
    effective,
    manualEr,
    manualKeys,
    fieldErrors,
    affectedFields: new Set<OverrideMetricKey>(cross.affectedFields),
    hasWarning: cross.hasWarning,
  };
}

export function PerformanceWorkspace({
  campaignId,
  campaignName,
  brandId,
  brandName,
  basis,
  rows,
}: {
  campaignId: string;
  campaignName: string;
  brandId: string;
  brandName?: string;
  basis: "client" | "payout";
  rows: PerformanceRowItem[];
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [expandedDeals, setExpandedDeals] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<DraftMap>(() => buildInitialDrafts(rows));
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmedSuspicious, setConfirmedSuspicious] = useState(false);
  const [pendingSaveConfirm, setPendingSaveConfirm] = useState(false);
  const [saving, startSaving] = useTransition();

  const toggleDeal = (dealId: string) => {
    setExpandedDeals((prev) => ({ ...prev, [dealId]: !prev[dealId] }));
  };

  const enterEditMode = () => {
    setDrafts(buildInitialDrafts(rows));
    setError(null);
    setStatusMsg(null);
    setConfirmedSuspicious(false);
    setPendingSaveConfirm(false);
    const allExpanded: Record<string, boolean> = {};
    for (const r of rows) {
      if (r.posts.length > 0) allExpanded[r.deal.id] = true;
    }
    setExpandedDeals(allExpanded);
    setEditing(true);
  };

  const cancelEditMode = () => {
    setDrafts(buildInitialDrafts(rows));
    setError(null);
    setConfirmedSuspicious(false);
    setPendingSaveConfirm(false);
    setEditing(false);
  };

  const updateCell = (postId: string, key: OverrideMetricKey, val: string) => {
    setError(null);
    setConfirmedSuspicious(false);
    setPendingSaveConfirm(false);
    setDrafts((prev) => ({
      ...prev,
      [postId]: { ...(prev[postId] ?? {}), [key]: val },
    }));
  };

  const resetPostToApi = (postId: string) => {
    setError(null);
    setConfirmedSuspicious(false);
    setPendingSaveConfirm(false);
    setDrafts((prev) => ({
      ...prev,
      [postId]: {
        views: "",
        likes: "",
        comments: "",
        shares: "",
        saves: "",
        reposts: "",
        reach: "",
        engagement_rate: "",
      },
    }));
  };

  const submitEdits = (allowSuspiciousMetrics: boolean) => {
    setError(null);
    setStatusMsg(null);
    const edits: PostMetricOverrideEdit[] = [];
    for (const r of rows) {
      for (const p of r.posts) {
        const d = drafts[p.id];
        if (!d) continue;
        edits.push({
          postId: p.id,
          values: {
            views: d.views ?? "",
            likes: d.likes ?? "",
            comments: d.comments ?? "",
            shares: d.shares ?? "",
            saves: d.saves ?? "",
            reposts: d.reposts ?? "",
            reach: d.reach ?? "",
            engagement_rate: d.engagement_rate ?? "",
          },
        });
      }
    }

    startSaving(async () => {
      const res = await saveCampaignMetricOverridesAction(campaignId, edits, {
        allowSuspiciousMetrics,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      setEditing(false);
      setConfirmedSuspicious(false);
      setPendingSaveConfirm(false);
      setStatusMsg(res.ok ?? "Saved metric changes.");
      router.refresh();
    });
  };

  const { lines, withData, total, td, firstFieldError, hasAnyCrossFieldWarning } = useMemo(() => {
    const computedLines = rows.map(({ deal, posts }) => {
      const resolvedPosts = posts.map((p) => {
        const resolved = editing
          ? resolveDraftPost(p, drafts[p.id])
          : {
              effective: p.latest,
              manualEr: p.manualEngagementRate,
              manualKeys: new Set<OverrideMetricKey>(p.overriddenKeys),
              fieldErrors: {} as Partial<Record<OverrideMetricKey, string>>,
              affectedFields: new Set<OverrideMetricKey>(),
              hasWarning: false,
            };
        return {
          post: p,
          effective: resolved.effective,
          manualEr: resolved.manualEr,
          manualKeys: resolved.manualKeys,
          fieldErrors: resolved.fieldErrors,
          affectedFields: resolved.affectedFields,
          hasWarning: resolved.hasWarning,
          derived: resolved.effective ? derive(resolved.effective, null) : null,
        };
      });

      const effList = resolvedPosts
        .map((rp) => rp.effective)
        .filter(Boolean) as Metrics[];
      const m = sumMetrics(effList);
      const price = basis === "payout" ? deal.payout : deal.client_price;
      const dealManualKeys = new Set<OverrideMetricKey>();
      for (const rp of resolvedPosts) {
        for (const k of rp.manualKeys) dealManualKeys.add(k);
      }
      return {
        deal,
        posts: resolvedPosts,
        m,
        d: derive(m, price),
        price,
        dealManualKeys,
      };
    });

    const foundFieldError =
      computedLines
        .flatMap((l) => l.posts)
        .flatMap((p) => Object.values(p.fieldErrors))
        .find((msg): msg is string => Boolean(msg)) ?? null;
    const anyWarning = computedLines.some((l) => l.posts.some((p) => p.hasWarning));
    const wd = computedLines.filter((l) => l.posts.some((p) => p.effective));
    const tot = sumMetrics(wd.map((l) => l.m));
    const totPrice = wd.reduce((t, l) => t + (l.price ?? 0), 0);
    return {
      lines: computedLines,
      withData: wd,
      total: tot,
      td: derive(tot, totPrice || null),
      firstFieldError: foundFieldError,
      hasAnyCrossFieldWarning: anyWarning,
    };
  }, [rows, editing, drafts, basis]);

  const handleSave = () => {
    setError(null);
    setStatusMsg(null);
    if (firstFieldError) {
      setError(firstFieldError);
      return;
    }
    if (hasAnyCrossFieldWarning && !confirmedSuspicious) {
      setPendingSaveConfirm(true);
      return;
    }
    submitEdits(confirmedSuspicious);
  };

  return (
    <section className="space-y-6">
      {/* Row 1: Export CSV + Refresh posts + Edit Metrics (left) · Campaign title (center) · Brand (right) */}
      <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-3 md:items-end">
        <div className="flex flex-wrap items-center gap-2.5 md:justify-self-start">
          <a href={`/campaigns/${campaignId}/deals/export`} className={btnPrimary}>
            Export CSV
          </a>
          <RefreshPostsButton campaignId={campaignId} label="Refresh posts" compact />
          {!editing ? (
            <button
              type="button"
              onClick={enterEditMode}
              disabled={rows.every((r) => r.posts.length === 0)}
              className="inline-flex h-[42px] items-center gap-1.5 rounded-[12px] border border-[#FED7AA] bg-[#FFF7ED] px-4 text-sm font-medium text-[#C2410C] transition hover:border-[#FB923C] hover:bg-[#FFEDD5] disabled:opacity-50"
            >
              <svg
                className="h-4 w-4 text-[#F97316]"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
              <span>Edit Metrics</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="inline-flex h-[42px] items-center justify-center rounded-[12px] bg-[#FB923C] px-4 text-sm font-medium text-white transition hover:bg-[#F97316] disabled:opacity-50"
              >
                {saving ? "Saving..." : "Save changes"}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={cancelEditMode}
                className={btnSecondary}
              >
                Cancel
              </button>
            </>
          )}
        </div>

        <h1 className="text-center text-3xl font-medium leading-none tracking-normal text-[#18181B] sm:text-[36px] md:justify-self-center">
          {campaignName}
        </h1>

        <div className="flex items-center gap-2.5 md:justify-self-end">
          <Link
            href={`/brands/${brandId}`}
            className="text-sm font-medium leading-none text-[#18181B] transition hover:text-[#FA7929] sm:text-base"
          >
            {brandName}
          </Link>
        </div>
      </div>

      {(error || (editing && firstFieldError)) && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
          {error ?? firstFieldError}
        </p>
      )}
      {editing && hasAnyCrossFieldWarning && !confirmedSuspicious && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900"
        >
          <span>{SUSPICIOUS_METRICS_WARNING}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPendingSaveConfirm(false);
                setConfirmedSuspicious(false);
              }}
              className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 transition hover:bg-amber-100"
            >
              Correct Values
            </button>
            <button
              type="button"
              disabled={saving || Boolean(firstFieldError)}
              onClick={() => {
                setConfirmedSuspicious(true);
                if (pendingSaveConfirm) {
                  submitEdits(true);
                }
              }}
              className="rounded-lg bg-amber-600 px-2.5 py-1 text-xs font-medium text-white transition hover:bg-amber-700 disabled:opacity-50"
            >
              Continue with Entered Values
            </button>
          </div>
        </div>
      )}
      {statusMsg && (
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {statusMsg}
        </p>
      )}

      {/* Row 2: Tabs */}
      <CampaignTabs id={campaignId} active="performance" compact />

      {/* Row 3: 5 KPI glass cards */}
      <dl className="grid grid-cols-2 gap-4 md:grid-cols-5">
        {[
          ["Views", n(total.views)],
          ["Engagements", n(td.engagements)],
          ["Reach", n(total.reach)],
          ["Engagement rate", td.engagementRate === null ? "–" : `${td.engagementRate}%`],
          [`Cost per view (${basis === "payout" ? "payout" : "client"})`, money2(td.costPerView)],
        ].map(([label, value]) => (
          <div key={label} className="glass-card rounded-[20px] px-5 py-5">
            <dt className="text-xs font-normal text-[#64748B]">{label}</dt>
            <dd className="kpi-number mt-1.5 tabular-nums text-[#18181B]">{value}</dd>
          </div>
        ))}
      </dl>

      {/* Row 4: Costs based on segmented control */}
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <span className="text-[#64748B]">Costs based on:</span>
        <div className="inline-flex items-center rounded-xl border border-[#E4E4E7] bg-[#F8F9FB] p-0.5 backdrop-blur-md">
          <Link
            href={`/campaigns/${campaignId}/performance`}
            className={`rounded-[10px] px-3.5 py-1.5 text-xs transition ${
              basis === "client"
                ? "bg-[radial-gradient(142.61%_59.77%_at_50%_50%,#FC7312_0%,#F1A522_100%)] font-medium text-white shadow-[0_4px_12px_rgba(252,115,18,0.28),inset_0_1px_0_rgba(255,255,255,0.35)]"
                : "text-[#475569] hover:text-[#18181B]"
            }`}
          >
            Client cost
          </Link>
          <Link
            href={`/campaigns/${campaignId}/performance?basis=payout`}
            className={`rounded-[10px] px-3.5 py-1.5 text-xs transition ${
              basis === "payout"
                ? "bg-[radial-gradient(142.61%_59.77%_at_50%_50%,#FC7312_0%,#F1A522_100%)] font-medium text-white shadow-[0_4px_12px_rgba(252,115,18,0.28),inset_0_1px_0_rgba(255,255,255,0.35)]"
                : "text-[#475569] hover:text-[#18181B]"
            }`}
          >
            Our cost
          </Link>
        </div>
      </div>

      {/* Row 5: Performance table */}
      <div className="glass-card overflow-x-auto rounded-[20px]">
        <table className="w-full text-sm text-[#18181B]">
          <thead className="border-b border-[#E4E4E7] bg-[#F8F9FB] text-left text-xs text-[#64748B]">
            <tr>
              <th className="p-3">Influencer</th>
              <th className="p-3 text-right">Posts</th>
              {COUNT_COLS.map((c) => (
                <th key={c} className="p-3 text-right capitalize">
                  {c}
                </th>
              ))}
              <th className="p-3 text-right">ER</th>
              <th className="p-3 text-right">₹/view</th>
              <th className="p-3 text-right">₹/engagement</th>
            </tr>
          </thead>
          <tbody>
            {lines.map(({ deal, posts, m, d, price, dealManualKeys }) => {
              const isExpanded = Boolean(expandedDeals[deal.id]);
              return (
                <Fragment key={deal.id}>
                  <tr className="border-b border-[#E4E4E7]">
                    <td className="p-3">
                      <div className="flex items-start gap-2">
                        {posts.length > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleDeal(deal.id)}
                            aria-label={isExpanded ? "Collapse Reels" : "Expand Reels"}
                            className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border border-[#E4E4E7] bg-white text-[11px] text-[#64748B] hover:border-[#FA7929] hover:text-[#FA7929]"
                          >
                            {isExpanded ? "▾" : "▸"}
                          </button>
                        )}
                        <div className="min-w-0">
                          <Link
                            href={`/campaigns/${campaignId}/deals/${deal.id}`}
                            className="font-medium text-[#FA7929] hover:underline"
                          >
                            {deal.influencer?.name}
                          </Link>
                          <div className="text-xs text-[#64748B]">
                            {[deal.product, price !== null ? inr(price) : "no price"]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="p-3 text-right tabular-nums">
                      {posts.length || <span className="text-zinc-500">0</span>}
                    </td>
                    {COUNT_COLS.map((c) => {
                      const hasSnap = posts.some((p) => Boolean(p.effective));
                      const avail = getMetricDisplayAvailability(c, m, { hasSnapshot: hasSnap });
                      const isManual = dealManualKeys.has(c);
                      return (
                        <td key={c} title={avail.label} className="p-3 text-right tabular-nums">
                          {avail.state === "hidden" ? (
                            <span className="text-xs text-[#64748B]">Hidden</span>
                          ) : (
                            <span>{n(m[c])}</span>
                          )}
                          {isManual && (
                            <span className="ml-1 inline-block rounded bg-[#FFF7ED] px-1 py-0.5 text-[10px] font-medium text-[#C2410C]">
                              Manual
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td
                      className="p-3 text-right tabular-nums"
                      title={
                        d.isPartialEr ? "Partial: calculated without missing/hidden likes" : undefined
                      }
                    >
                      {d.engagementRate === null ? "–" : `${d.engagementRate}%`}
                      {d.isPartialEr && <span className="ml-0.5 text-[10px] text-amber-700">*</span>}
                    </td>
                    <td className="p-3 text-right tabular-nums">{money2(d.costPerView)}</td>
                    <td
                      className="p-3 text-right tabular-nums"
                      title={
                        d.isPartialCpe ? "Partial: calculated without missing/hidden likes" : undefined
                      }
                    >
                      {money2(d.costPerEngagement)}
                      {d.isPartialCpe && <span className="ml-0.5 text-[10px] text-amber-700">*</span>}
                    </td>
                  </tr>

                  {isExpanded &&
                    posts.map(({ post, effective, manualEr, manualKeys, fieldErrors, affectedFields, derived }) => {
                      const postDraft = drafts[post.id] ?? {};
                      const effectiveEr = manualEr !== null ? manualEr : derived?.engagementRate ?? null;
                      const hasAnyOverride = manualKeys.size > 0;
                      return (
                        <tr key={post.id} className="border-b border-[#E4E4E7] bg-[#FAFAFA] text-xs">
                          <td className="py-2 pl-10 pr-3" colSpan={2}>
                            <div className="flex items-center justify-between gap-2.5">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <ReelRowThumbnail thumbnailUrl={post.thumbnailUrl} url={post.url} />
                                <a
                                  href={post.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="max-w-[200px] truncate font-medium text-[#2563EB] hover:underline"
                                  title={post.url}
                                >
                                  {post.url.replace(/^https?:\/\/(www\.)?/, "")}
                                </a>
                              </div>
                              {editing && hasAnyOverride && (
                                <button
                                  type="button"
                                  onClick={() => resetPostToApi(post.id)}
                                  className="shrink-0 rounded border border-[#E4E4E7] bg-white px-2 py-0.5 text-[11px] font-medium text-[#475569] hover:border-[#FA7929] hover:text-[#C2410C]"
                                >
                                  Reset to API
                                </button>
                              )}
                            </div>
                          </td>

                          {COUNT_COLS.map((k) => {
                            const apiVal = post.apiLatest?.[k];
                            const isManual = manualKeys.has(k);
                            const hasFieldErr = Boolean(fieldErrors[k]);
                            const isAmberWarn = !hasFieldErr && affectedFields.has(k) && !confirmedSuspicious;
                            return (
                              <td key={k} className="p-2 text-right tabular-nums">
                                {editing ? (
                                  <div className="flex flex-col items-end gap-1">
                                    <div className="flex items-center gap-1">
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        aria-label={`${k} for ${post.url}`}
                                        aria-invalid={hasFieldErr || undefined}
                                        title={fieldErrors[k] ?? undefined}
                                        placeholder={
                                          apiVal !== null && apiVal !== undefined
                                            ? String(apiVal)
                                            : "—"
                                        }
                                        value={postDraft[k] ?? ""}
                                        onChange={(e) => updateCell(post.id, k, e.target.value)}
                                        className={`h-7 w-20 rounded border px-1.5 text-right text-xs text-[#18181B] focus:outline-none ${
                                          hasFieldErr
                                            ? "border-rose-400 bg-rose-50/40 focus:border-rose-500"
                                            : isAmberWarn
                                              ? "border-amber-400 bg-amber-50/40 focus:border-amber-500"
                                              : "border-[#D4D4D8] bg-white focus:border-[#FA7929]"
                                        }`}
                                      />
                                      {isManual && (
                                        <button
                                          type="button"
                                          title="Reset to API value"
                                          onClick={() => updateCell(post.id, k, "")}
                                          className="text-[11px] text-[#64748B] hover:text-[#C2410C]"
                                        >
                                          ↺
                                        </button>
                                      )}
                                    </div>
                                    {isManual && (
                                      <span className="rounded bg-[#FFF7ED] px-1 text-[10px] font-medium text-[#C2410C]">
                                        Manual
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <div>
                                    <span>{n(effective?.[k])}</span>
                                    {isManual && (
                                      <span className="ml-1 rounded bg-[#FFF7ED] px-1 text-[10px] font-medium text-[#C2410C]">
                                        Manual
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>
                            );
                          })}

                          <td className="p-2 text-right tabular-nums">
                            {editing ? (
                              <div className="flex flex-col items-end gap-1">
                                <div className="flex items-center gap-1">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    aria-label={`engagement_rate for ${post.url}`}
                                    aria-invalid={Boolean(fieldErrors.engagement_rate) || undefined}
                                    title={fieldErrors.engagement_rate ?? undefined}
                                    placeholder={
                                      derived?.engagementRate !== null &&
                                      derived?.engagementRate !== undefined
                                        ? `${derived.engagementRate}`
                                        : "Auto"
                                    }
                                    value={postDraft.engagement_rate ?? ""}
                                    onChange={(e) =>
                                      updateCell(post.id, "engagement_rate", e.target.value)
                                    }
                                    className={`h-7 w-16 rounded border px-1.5 text-right text-xs text-[#18181B] focus:outline-none ${
                                      fieldErrors.engagement_rate
                                        ? "border-rose-400 bg-rose-50/40 focus:border-rose-500"
                                        : affectedFields.has("engagement_rate") && !confirmedSuspicious
                                          ? "border-amber-400 bg-amber-50/40 focus:border-amber-500"
                                          : "border-[#D4D4D8] bg-white focus:border-[#FA7929]"
                                    }`}
                                  />
                                  {manualKeys.has("engagement_rate") && (
                                    <button
                                      type="button"
                                      title="Reset ER to calculated"
                                      onClick={() => updateCell(post.id, "engagement_rate", "")}
                                      className="text-[11px] text-[#64748B] hover:text-[#C2410C]"
                                    >
                                      ↺
                                    </button>
                                  )}
                                </div>
                                {manualKeys.has("engagement_rate") && (
                                  <span className="rounded bg-[#FFF7ED] px-1 text-[10px] font-medium text-[#C2410C]">
                                    Manual
                                  </span>
                                )}
                              </div>
                            ) : (
                              <div>
                                <span>{effectiveEr === null ? "–" : `${effectiveEr}%`}</span>
                                {manualKeys.has("engagement_rate") && (
                                  <span className="ml-1 rounded bg-[#FFF7ED] px-1 text-[10px] font-medium text-[#C2410C]">
                                    Manual
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="p-2 text-right text-[#64748B]">–</td>
                          <td className="p-2 text-right text-[#64748B]">–</td>
                        </tr>
                      );
                    })}
                </Fragment>
              );
            })}
          </tbody>
          {withData.length > 0 && (
            <tfoot className="bg-[#F8F9FB] font-medium text-[#18181B]">
              <tr>
                <td className="p-3">Total ({withData.length} with data)</td>
                <td className="p-3 text-right tabular-nums">
                  {lines.reduce((t, l) => t + l.posts.length, 0)}
                </td>
                {COUNT_COLS.map((c) => (
                  <td key={c} className="p-3 text-right tabular-nums">
                    {n(total[c])}
                  </td>
                ))}
                <td className="p-3 text-right tabular-nums">
                  {td.engagementRate === null ? "–" : `${td.engagementRate}%`}
                </td>
                <td className="p-3 text-right tabular-nums">{money2(td.costPerView)}</td>
                <td className="p-3 text-right tabular-nums">{money2(td.costPerEngagement)}</td>
              </tr>
            </tfoot>
          )}
        </table>
        {lines.length === 0 && (
          <p className="p-4 text-sm text-[#64748B]">No influencers in this campaign yet.</p>
        )}
      </div>

      <Card>
        <p className="text-xs text-[#64748B]">
          Uses each post’s effective metrics (manual overrides take precedence over Instagram API values). Engagements = likes + comments + shares + saves + reposts. Engagement rate is per reach, or per views when reach isn’t entered. Totals and costs only count influencers who have numbers.
        </p>
      </Card>
    </section>
  );
}
