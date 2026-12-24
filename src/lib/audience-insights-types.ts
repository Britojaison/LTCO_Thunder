export type AudienceConnectionStatus =
  | "not_connected"
  | "awaiting_authorization"
  | "connected"
  | "syncing"
  | "insights_unavailable"
  | "rate_limited"
  | "authorization_expired"
  | "disconnected";

export type AudienceMetricType =
  | "follower_demographics"
  | "engaged_audience_demographics"
  | "reached_audience_demographics";

export type DemographicBreakdownKey = "country" | "city" | "age" | "gender";

export type DemographicBucket = {
  key: string;
  label: string;
  count: number;
  percentage: number | null;
};

export type AudienceMetricDataset = {
  metric: AudienceMetricType;
  period: "lifetime";
  timeframe: "lifetime" | "this_month";
  periodLabel: string;
  syncedAt: string | null;
  unavailableReason: string | null;
  breakdowns: Record<DemographicBreakdownKey, DemographicBucket[]>;
};

export type CachedAudienceInsightsPayload = Partial<
  Record<AudienceMetricType, AudienceMetricDataset>
>;

export type InfluencerAudienceView = {
  influencerId: string;
  connectionStatus: AudienceConnectionStatus;
  syncStatus: string;
  igAccountId: string | null;
  igUsername: string | null;
  lastSyncedAt: string | null;
  nextSyncAt: string | null;
  lastError: string | null;
  pendingConnectExpiresAt: string | null;
  insights: CachedAudienceInsightsPayload;
  oauthConfigured: boolean;
};

export const AUDIENCE_METRIC_META: Record<
  AudienceMetricType,
  { label: string; periodLabel: string }
> = {
  follower_demographics: {
    label: "Followers",
    periodLabel: "Lifetime followers",
  },
  engaged_audience_demographics: {
    label: "Engaged audience",
    periodLabel: "This month",
  },
  reached_audience_demographics: {
    label: "Reached audience",
    periodLabel: "This month",
  },
};

export function formatGenderLabel(code: string): string {
  const upper = code.trim().toUpperCase();
  if (upper === "F") return "Female";
  if (upper === "M") return "Male";
  if (upper === "U") return "Unspecified";
  return code || "Unspecified";
}

export function formatCountryLabel(code: string): string {
  const upper = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper)) return code;
  try {
    const names = new Intl.DisplayNames(["en"], { type: "region" });
    return names.of(upper) || upper;
  } catch {
    return upper;
  }
}

export function buildDemographicBuckets(
  rawResults: Array<{ dimension_values?: string[]; value?: number }>,
  breakdown: DemographicBreakdownKey,
): DemographicBucket[] {
  const items: Array<{ key: string; label: string; count: number }> = [];
  for (const r of rawResults) {
    const rawKey = String(r.dimension_values?.[0] ?? "").trim();
    const count = typeof r.value === "number" && Number.isFinite(r.value) ? r.value : 0;
    if (!rawKey || count < 0) continue;
    const label =
      breakdown === "gender"
        ? formatGenderLabel(rawKey)
        : breakdown === "country"
          ? formatCountryLabel(rawKey)
          : rawKey;
    items.push({ key: rawKey, label, count });
  }

  const total = items.reduce((sum, item) => sum + item.count, 0);
  const buckets: DemographicBucket[] = items.map((item) => ({
    ...item,
    percentage: total > 0 ? Math.round((item.count / total) * 1000) / 10 : null,
  }));

  if (breakdown === "age") {
    buckets.sort((a, b) => {
      const aNum = Number.parseInt(a.key, 10) || 999;
      const bNum = Number.parseInt(b.key, 10) || 999;
      return aNum - bNum;
    });
  } else {
    buckets.sort((a, b) => b.count - a.count);
  }

  return buckets;
}

export function summarizeAudienceOverview(dataset: AudienceMetricDataset | undefined) {
  if (!dataset || dataset.unavailableReason) {
    return {
      topCountry: null,
      topCity: null,
      topAge: null,
      topGender: null,
    };
  }
  const top = (list: DemographicBucket[]) => (list.length > 0 ? list[0] : null);
  return {
    topCountry: top(dataset.breakdowns.country),
    topCity: top(dataset.breakdowns.city),
    topAge: top(dataset.breakdowns.age),
    topGender: top(dataset.breakdowns.gender),
  };
}
