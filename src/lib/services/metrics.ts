/** Pure metric calculations, shared by deal pages, campaign performance and (later) client reports. */

export const METRIC_KEYS = ["views", "likes", "comments", "shares", "saves", "reposts", "reach", "profile_visits", "link_clicks"] as const;
export type MetricKey = (typeof METRIC_KEYS)[number];
export type Metrics = Partial<Record<MetricKey, number | null>>;

export const METRIC_LABELS: Record<MetricKey, string> = {
  views: "Views", likes: "Likes", comments: "Comments", shares: "Shares", saves: "Saves",
  reposts: "Reposts", reach: "Reach", profile_visits: "Profile visits", link_clicks: "Link clicks",
};

export const ENGAGEMENT_KEYS = ["likes", "comments", "shares", "saves", "reposts"] as const;

export function engagementDetails(m: Metrics): {
  total: number | null;
  presentCount: number;
  missingCoreKeys: ("likes" | "comments")[];
  isPartial: boolean;
} {
  const parts = ENGAGEMENT_KEYS.map((k) => m[k]);
  const presentCount = parts.filter((x) => x !== null && x !== undefined).length;
  if (presentCount === 0) {
    return {
      total: null,
      presentCount: 0,
      missingCoreKeys: ["likes", "comments"],
      isPartial: false,
    };
  }
  const missingCoreKeys: ("likes" | "comments")[] = [];
  if (m.likes === null || m.likes === undefined) missingCoreKeys.push("likes");
  if (m.comments === null || m.comments === undefined) missingCoreKeys.push("comments");
  const total = parts.reduce<number>((t, x) => t + (x ?? 0), 0);
  return {
    total,
    presentCount,
    missingCoreKeys,
    isPartial: missingCoreKeys.length > 0,
  };
}

/** Engagements = likes + comments + shares + saves + reposts (known metrics). */
export function engagements(m: Metrics) {
  return engagementDetails(m).total;
}

/** Adds metrics across posts. A metric stays null only if no post has it. */
export function sumMetrics(list: Metrics[]): Metrics {
  const out: Metrics = {};
  for (const k of METRIC_KEYS) {
    const vals = list.map((m) => m[k]).filter((v): v is number => v !== null && v !== undefined);
    out[k] = vals.length ? vals.reduce((a, b) => a + Number(b), 0) : null;
  }
  return out;
}

export type Derived = {
  engagements: number | null;
  engagementRate: number | null;      // % of reach, or of views when reach is missing
  erBase: "reach" | "views" | null;
  costPerView: number | null;
  costPerEngagement: number | null;
  costPer1kReach: number | null;
  isPartialEngagement: boolean;
  isPartialEr: boolean;
  isPartialCpe: boolean;
  missingMetrics: MetricKey[];
};

/** Rates for a set of metrics against a price (client price for clients, payout internally). */
export function derive(m: Metrics, price: number | null | undefined): Derived {
  const engInfo = engagementDetails(m);
  const eng = engInfo.total;
  const base = m.reach ? "reach" : m.views ? "views" : null;
  const denom = base === "reach" ? m.reach! : base === "views" ? m.views! : null;
  const p = price === null || price === undefined ? null : Number(price);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const engagementRate = eng !== null && denom ? r2((eng / denom) * 100) : null;
  const costPerEngagement = p !== null && eng ? r2(p / eng) : null;
  const missingMetrics = METRIC_KEYS.filter((k) => m[k] === null || m[k] === undefined);

  return {
    engagements: eng,
    engagementRate,
    erBase: base,
    costPerView: p !== null && m.views ? r2(p / m.views) : null,
    costPerEngagement,
    costPer1kReach: p !== null && m.reach ? r2((p / m.reach) * 1000) : null,
    isPartialEngagement: engInfo.isPartial,
    isPartialEr: engagementRate !== null && engInfo.isPartial,
    isPartialCpe: costPerEngagement !== null && engInfo.isPartial,
    missingMetrics,
  };
}

export type MetricDisplayAvailability =
  | "available"
  | "last_known"
  | "hidden"
  | "unavailable"
  | "sync_pending";

export function getMetricDisplayAvailability(
  key: MetricKey,
  m: Metrics | null | undefined,
  options?: {
    hasSnapshot?: boolean;
    staleKeys?: MetricKey[];
    confirmedHiddenLikes?: boolean;
  },
): { state: MetricDisplayAvailability; label: string } {
  if (!options?.hasSnapshot || !m) {
    return { state: "sync_pending", label: "Sync pending" };
  }
  const val = m[key];
  if (typeof val === "number" && Number.isFinite(val)) {
    if (options.staleKeys?.includes(key)) {
      return { state: "last_known", label: "Last known value" };
    }
    return { state: "available", label: "Available" };
  }
  if (
    key === "likes" &&
    (options.confirmedHiddenLikes ||
      (typeof m.views === "number" && typeof m.comments === "number"))
  ) {
    return { state: "hidden", label: "Hidden on Instagram" };
  }
  return { state: "unavailable", label: "Unavailable" };
}
