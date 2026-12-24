"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AUDIENCE_METRIC_META,
  summarizeAudienceOverview,
  type AudienceConnectionStatus,
  type AudienceMetricType,
  type DemographicBucket,
  type InfluencerAudienceView,
} from "@/lib/audience-insights-types";
import { compact } from "@/lib/format";

const CONNECTION_BADGE: Record<
  AudienceConnectionStatus,
  { label: string; cls: string; dot: string }
> = {
  not_connected: {
    label: "Not connected",
    cls: "border-[#DCE5EF] bg-[#F8FAFC] text-[#526174]",
    dot: "bg-[#94A3B8]",
  },
  awaiting_authorization: {
    label: "Awaiting authorization",
    cls: "border-amber-200 bg-amber-50 text-amber-800",
    dot: "bg-[#D97706]",
  },
  connected: {
    label: "Connected",
    cls: "border-emerald-200 bg-emerald-50 text-emerald-800",
    dot: "bg-[#15803D]",
  },
  syncing: {
    label: "Syncing",
    cls: "border-blue-200 bg-blue-50 text-blue-800",
    dot: "bg-[#2563EB]",
  },
  insights_unavailable: {
    label: "Insights unavailable",
    cls: "border-amber-200 bg-amber-50 text-amber-800",
    dot: "bg-[#D97706]",
  },
  rate_limited: {
    label: "Rate limited",
    cls: "border-amber-200 bg-amber-50 text-amber-800",
    dot: "bg-[#D97706]",
  },
  authorization_expired: {
    label: "Authorization expired",
    cls: "border-rose-200 bg-rose-50 text-rose-800",
    dot: "bg-[#DC2626]",
  },
  disconnected: {
    label: "Disconnected",
    cls: "border-[#DCE5EF] bg-[#F8FAFC] text-[#526174]",
    dot: "bg-[#94A3B8]",
  },
};

const GENDER_COLORS: Record<string, string> = {
  F: "#FF7A1A",
  M: "#2563EB",
  U: "#94A3B8",
};

function formatSyncDate(iso: string | null): string {
  if (!iso) return "Not yet synced";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Not yet synced";
  return d.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}

function LocationBarList({
  title,
  items,
}: {
  title: string;
  items: DemographicBucket[];
}) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? items : items.slice(0, 5);
  const maxPct = Math.max(1, ...items.map((i) => i.percentage ?? 0));

  return (
    <div className="rounded-[18px] border border-[#DCE5EF] bg-[#FFFFFF] p-5 shadow-[0_2px_4px_rgba(28,36,48,0.03)]">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#1C2430]">{title}</h3>
        {items.length > 5 && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="text-xs font-medium text-[#FF7A1A] hover:underline"
          >
            {expanded ? "Show top 5" : `View More (${items.length})`}
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <p className="mt-4 text-xs text-[#526174]">Not available</p>
      ) : (
        <ol className="mt-3.5 space-y-2.5">
          {visible.map((item, idx) => {
            const widthPct =
              item.percentage !== null ? Math.max(4, Math.round((item.percentage / maxPct) * 100)) : 4;
            return (
              <li key={item.key} className="space-y-1">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="truncate font-medium text-[#1C2430]">
                    <span className="mr-1.5 text-[#526174] tabular-nums">{idx + 1}.</span>
                    {item.label}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums text-[#1C2430]">
                    {item.percentage !== null ? `${item.percentage}%` : compact(item.count)}
                    {item.percentage !== null && (
                      <span className="ml-1.5 font-normal text-[#526174]">
                        ({compact(item.count)})
                      </span>
                    )}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EDF3F9]">
                  <div
                    className="h-full rounded-full bg-[#FF7A1A]"
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function GenderDonut({ items }: { items: DemographicBucket[] }) {
  const total = items.reduce((s, i) => s + i.count, 0);
  const size = 148;
  const strokeWidth = 18;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const gap = items.length > 1 ? 4 : 0;

  const segments = items.reduce<
    Array<{ item: DemographicBucket; len: number; offset: number; color: string }>
  >((acc, item) => {
    const prev = acc[acc.length - 1];
    const startOffset = prev ? prev.offset + prev.len + gap : 0;
    const share = total > 0 ? item.count / total : 0;
    const rawLen = share * circumference;
    acc.push({
      item,
      len: Math.max(0, rawLen - gap),
      offset: startOffset,
      color: GENDER_COLORS[item.key.toUpperCase()] ?? "#64748B",
    });
    return acc;
  }, []);

  return (
    <div className="rounded-[18px] border border-[#DCE5EF] bg-[#FFFFFF] p-5 shadow-[0_2px_4px_rgba(28,36,48,0.03)]">
      <h3 className="text-sm font-semibold text-[#1C2430]">Gender Distribution</h3>
      {items.length === 0 || total === 0 ? (
        <p className="mt-4 text-xs text-[#526174]">Not available</p>
      ) : (
        <div className="mt-4 flex flex-col items-center gap-5 sm:flex-row">
          <div className="relative h-[148px] w-[148px] shrink-0">
            <svg viewBox={`0 0 ${size} ${size}`} className="h-full w-full -rotate-90" role="img" aria-label="Gender distribution">
              <circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke="#EDF3F9"
                strokeWidth={strokeWidth}
              />
              {segments.map((seg) => (
                <circle
                  key={seg.item.key}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={strokeWidth}
                  strokeLinecap="round"
                  strokeDasharray={`${seg.len} ${circumference}`}
                  strokeDashoffset={-seg.offset}
                />
              ))}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-lg font-bold tabular-nums text-[#1C2430]">
                {compact(total)}
              </span>
              <span className="text-[10px] font-medium text-[#526174]">Sampled</span>
            </div>
          </div>

          <ul className="w-full flex-1 space-y-2.5 text-xs">
            {segments.map(({ item, color }) => (
              <li key={item.key} className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 font-medium text-[#1C2430]">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
                  {item.label}
                </span>
                <span className="font-semibold tabular-nums text-[#1C2430]">
                  {item.percentage !== null ? `${item.percentage}%` : compact(item.count)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function AgeDistributionBars({ items }: { items: DemographicBucket[] }) {
  const maxPct = Math.max(1, ...items.map((i) => i.percentage ?? 0));

  return (
    <div className="rounded-[18px] border border-[#DCE5EF] bg-[#FFFFFF] p-5 shadow-[0_2px_4px_rgba(28,36,48,0.03)]">
      <h3 className="text-sm font-semibold text-[#1C2430]">Age Distribution</h3>
      {items.length === 0 ? (
        <p className="mt-4 text-xs text-[#526174]">Not available</p>
      ) : (
        <ul className="mt-3.5 space-y-2.5">
          {items.map((item) => {
            const widthPct =
              item.percentage !== null ? Math.max(4, Math.round((item.percentage / maxPct) * 100)) : 4;
            return (
              <li key={item.key} className="space-y-1">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-medium text-[#1C2430]">{item.label}</span>
                  <span className="font-semibold tabular-nums text-[#1C2430]">
                    {item.percentage !== null ? `${item.percentage}%` : compact(item.count)}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#EDF3F9]">
                  <div
                    className="h-full rounded-full bg-[#2563EB]"
                    style={{ width: `${widthPct}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function AudienceInsightsTab({
  initialView,
  influencerName,
  influencerHandle,
  readOnly,
}: {
  initialView: InfluencerAudienceView;
  influencerName: string;
  influencerHandle: string | null;
  readOnly?: boolean;
}) {
  const router = useRouter();
  const [view, setView] = useState(initialView);
  const [metric, setMetric] = useState<AudienceMetricType>("follower_demographics");
  const [connectUrl, setConnectUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<"connect" | "disconnect" | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const statusMeta = CONNECTION_BADGE[view.connectionStatus];
  const isConnected =
    view.connectionStatus === "connected" ||
    view.connectionStatus === "syncing" ||
    view.connectionStatus === "insights_unavailable" ||
    view.connectionStatus === "rate_limited";

  const activeDataset = view.insights[metric];
  const overview = summarizeAudienceOverview(activeDataset);

  const handleGenerateLink = async () => {
    setBusy("connect");
    setErrorMsg(null);
    setCopied(false);
    try {
      const res = await fetch(`/api/influencers/${view.influencerId}/audience/connect`, {
        method: "POST",
      });
      const body = (await res.json().catch(() => ({}))) as {
        url?: string;
        expiresAt?: string;
        error?: string;
      };
      if (!res.ok || !body.url) {
        setErrorMsg(body.error || "Unable to generate connection link.");
        return;
      }
      setConnectUrl(body.url);
      setView((prev) => ({
        ...prev,
        connectionStatus: "awaiting_authorization",
        pendingConnectExpiresAt: body.expiresAt ?? null,
      }));
      router.refresh();
    } catch {
      setErrorMsg("Unable to reach server. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const handleCopy = async () => {
    if (!connectUrl) return;
    try {
      await navigator.clipboard.writeText(connectUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy("disconnect");
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/influencers/${view.influencerId}/audience/disconnect`, {
        method: "POST",
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setErrorMsg(body.error || "Unable to disconnect account.");
        return;
      }
      setConnectUrl(null);
      setView((prev) => ({
        ...prev,
        connectionStatus: "disconnected",
        igAccountId: null,
        igUsername: null,
        insights: {},
        nextSyncAt: null,
        lastError: null,
      }));
      router.refresh();
    } catch {
      setErrorMsg("Unable to reach server. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Connection & Source Header Card */}
      <div className="rounded-[18px] border border-[#DCE5EF] bg-[#FFFFFF] p-5 shadow-[0_2px_4px_rgba(28,36,48,0.03)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base font-semibold text-[#1C2430]">Instagram Audience Insights</h2>
              <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusMeta.cls}`}>
                <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} />
                {statusMeta.label}
              </span>
            </div>
            <p className="text-xs text-[#526174]">
              Source: Meta Instagram Insights
              {view.igUsername ? ` · @${view.igUsername}` : ""}
              {view.lastSyncedAt ? ` · Last updated ${formatSyncDate(view.lastSyncedAt)}` : ""}
              {view.nextSyncAt && isConnected ? ` · Next weekly sync ${formatSyncDate(view.nextSyncAt)}` : ""}
            </p>
          </div>

          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              {(!isConnected || view.connectionStatus === "authorization_expired") && (
                <button
                  type="button"
                  disabled={busy !== null || !view.oauthConfigured}
                  onClick={() => void handleGenerateLink()}
                  className="h-9 rounded-lg bg-[#FF7A1A] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#F06B0C] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy === "connect"
                    ? "Generating..."
                    : view.connectionStatus === "authorization_expired"
                      ? "Reconnect Instagram"
                      : "Generate connection link"}
                </button>
              )}
              {isConnected && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void handleDisconnect()}
                  className="h-9 rounded-lg border border-[#DCE5EF] bg-white px-3 text-xs font-medium text-[#526174] hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                >
                  {busy === "disconnect" ? "Disconnecting..." : "Disconnect"}
                </button>
              )}
            </div>
          )}
        </div>

        {!view.oauthConfigured && !isConnected ? (
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900">
            Instagram authorization is not configured for this environment yet. Contact your workspace administrator.
          </p>
        ) : errorMsg ? (
          <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {errorMsg}
          </p>
        ) : null}

        {view.lastError && isConnected && (
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {view.lastError}
          </p>
        )}

        {connectUrl && (
          <div className="mt-4 rounded-xl border border-[#DCE5EF] bg-[#F8FAFC] p-3.5">
            <p className="text-xs font-medium text-[#1C2430]">
              Share this single-use authorization link with {influencerName}
              {influencerHandle ? ` (@${influencerHandle})` : ""}:
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                type="text"
                readOnly
                value={connectUrl}
                aria-label="Instagram authorization link"
                className="h-9 min-w-[240px] flex-1 rounded-lg border border-[#DCE5EF] bg-white px-3 text-xs text-[#1C2430]"
              />
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="h-9 rounded-lg border border-[#DCE5EF] bg-white px-3 text-xs font-medium text-[#1C2430] hover:bg-[#F1F5F9]"
              >
                {copied ? "Copied" : "Copy connection link"}
              </button>
            </div>
            <p className="mt-1.5 text-[11px] text-[#526174]">
              Expires in 48 hours · Single-use · No Thunder account or Instagram password required.
            </p>
          </div>
        )}

        {!isConnected && !connectUrl && (
          <p className="mt-3 text-xs text-[#526174]">
            {view.connectionStatus === "awaiting_authorization"
              ? "Waiting for the influencer to authorize their Instagram Professional account using the generated link."
              : "Authorize this influencer's Instagram Professional account to view verified country, city, age, and gender demographics."}
          </p>
        )}
      </div>

      {/* Audience Data Views (shown when authorized) */}
      {isConnected && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Audience type"
              className="inline-flex flex-wrap items-center gap-0.5 rounded-xl border border-[#DCE5EF] bg-[#F8FAFC] p-0.5"
            >
              {(Object.keys(AUDIENCE_METRIC_META) as AudienceMetricType[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={metric === key}
                  onClick={() => setMetric(key)}
                  className={`h-8 rounded-[9px] px-3 text-xs font-medium transition-all ${
                    metric === key
                      ? "bg-white text-[#1C2430] shadow-[0_1px_3px_rgba(28,36,48,0.10)]"
                      : "text-[#526174] hover:text-[#1C2430]"
                  }`}
                >
                  {AUDIENCE_METRIC_META[key].label}
                </button>
              ))}
            </div>

            <span className="text-xs text-[#526174]">
              Reporting period:{" "}
              <strong className="font-medium text-[#1C2430]">
                {activeDataset?.periodLabel ?? AUDIENCE_METRIC_META[metric].periodLabel}
              </strong>
            </span>
          </div>

          {activeDataset?.unavailableReason ? (
            <div className="rounded-[18px] border border-[#DCE5EF] bg-[#FFFFFF] p-6 text-center text-xs text-[#526174]">
              {activeDataset.unavailableReason} for {AUDIENCE_METRIC_META[metric].label.toLowerCase()}.
            </div>
          ) : (
            <>
              {/* Overview Cards */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    label: "Highest audience country",
                    val: overview.topCountry
                      ? `${overview.topCountry.label}${overview.topCountry.percentage !== null ? ` (${overview.topCountry.percentage}%)` : ""}`
                      : "Not available",
                  },
                  {
                    label: "Highest audience city",
                    val: overview.topCity
                      ? `${overview.topCity.label}${overview.topCity.percentage !== null ? ` (${overview.topCity.percentage}%)` : ""}`
                      : "Not available",
                  },
                  {
                    label: "Largest age group",
                    val: overview.topAge
                      ? `${overview.topAge.label}${overview.topAge.percentage !== null ? ` (${overview.topAge.percentage}%)` : ""}`
                      : "Not available",
                  },
                  {
                    label: "Dominant gender",
                    val: overview.topGender
                      ? `${overview.topGender.label}${overview.topGender.percentage !== null ? ` (${overview.topGender.percentage}%)` : ""}`
                      : "Not available",
                  },
                ].map((c) => (
                  <div
                    key={c.label}
                    className="rounded-[18px] border border-[#DCE5EF] bg-[#FFFFFF] p-4 shadow-[0_2px_4px_rgba(28,36,48,0.03)]"
                  >
                    <p className="text-xs font-medium text-[#526174]">{c.label}</p>
                    <p className="mt-1.5 truncate text-base font-bold tabular-nums text-[#1C2430]">
                      {c.val}
                    </p>
                  </div>
                ))}
              </div>

              {/* Geography */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <LocationBarList
                  title="Top Audience Countries"
                  items={activeDataset?.breakdowns.country ?? []}
                />
                <LocationBarList
                  title="Top Audience Cities"
                  items={activeDataset?.breakdowns.city ?? []}
                />
              </div>

              {/* Age & Gender */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <GenderDonut items={activeDataset?.breakdowns.gender ?? []} />
                <AgeDistributionBars items={activeDataset?.breakdowns.age ?? []} />
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
