import { derive, type Metrics } from "./services/metrics";

export const VALIDATED_COUNT_METRICS = [
  "views",
  "likes",
  "comments",
  "shares",
  "saves",
  "reposts",
  "reach",
] as const;

export const VALIDATED_OVERRIDE_KEYS = [
  ...VALIDATED_COUNT_METRICS,
  "engagement_rate",
] as const;

export type ValidatedCountMetricKey = (typeof VALIDATED_COUNT_METRICS)[number];
export type ValidatedOverrideMetricKey = (typeof VALIDATED_OVERRIDE_KEYS)[number];

const MAX_COUNT_VALUE = 5_000_000_000;
const NUMERIC_PATTERN = /^-?\d+(\.\d+)?$/;

export const SUSPICIOUS_METRICS_WARNING =
  "Engagement metrics appear unusually high compared to views. Please verify the entered values.";

export type FieldValidationResult =
  | { ok: true; value: number | null }
  | { ok: false; error: string };

/**
 * Validates and parses a single manual metric input.
 * Empty/null/undefined preserves missingness (`value: null`), distinct from `0`.
 * Does not impose a universal 100% cap on engagement_rate.
 */
export function validateMetricFieldInput(
  key: ValidatedOverrideMetricKey,
  raw: string | number | null | undefined,
): FieldValidationResult {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }
  const trimmed = String(raw).trim();
  if (trimmed === "") {
    return { ok: true, value: null };
  }

  let cleaned = trimmed.replace(/[,\s]/g, "");
  if (key === "engagement_rate") {
    cleaned = cleaned.replace(/%$/, "");
  }

  if (!NUMERIC_PATTERN.test(cleaned)) {
    return {
      ok: false,
      error:
        key === "engagement_rate"
          ? "Engagement rate must be a valid non-negative number."
          : `Invalid value for ${key.replace("_", " ")}: enter a whole number.`,
    };
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) {
    return {
      ok: false,
      error: `Invalid value for ${key.replace("_", " ")}: must be 0 or greater.`,
    };
  }

  if (key === "engagement_rate") {
    return { ok: true, value: Math.round(num * 100) / 100 };
  }

  if (!Number.isInteger(num) || num > MAX_COUNT_VALUE) {
    return {
      ok: false,
      error: `Invalid value for ${key.replace("_", " ")}: must be a non-negative whole number.`,
    };
  }

  return { ok: true, value: num };
}

export type CrossFieldWarningResult = {
  hasWarning: boolean;
  message: string | null;
  affectedFields: ValidatedOverrideMetricKey[];
};

/**
 * Checks effective metrics (API + manual overrides) for suspicious combinations:
 * - Positive engagements when views and reach are both zero (or views is 0 without positive reach)
 * - Likes or comments significantly exceeding views
 * - Shares, saves, or reposts disproportionately exceeding views
 * - Extremely high engagement rates (> 100%)
 */
export function validateEffectiveMetricsCrossField(
  effective: Metrics | null | undefined,
  manualEngagementRate: number | null | undefined,
): CrossFieldWarningResult {
  const m = effective ?? {};
  const affected = new Set<ValidatedOverrideMetricKey>();

  const views = m.views ?? null;
  const reach = m.reach ?? null;
  const likes = m.likes ?? null;
  const comments = m.comments ?? null;
  const shares = m.shares ?? null;
  const saves = m.saves ?? null;
  const reposts = m.reposts ?? null;

  const engagementEntries: Array<[ValidatedCountMetricKey, number | null]> = [
    ["likes", likes],
    ["comments", comments],
    ["shares", shares],
    ["saves", saves],
    ["reposts", reposts],
  ];

  // 1. Positive engagements when views and reach are both zero (or views is 0 and reach is 0/absent)
  const bothZeroOrViewsZero =
    views === 0 && (reach === 0 || reach === null);
  if (bothZeroOrViewsZero) {
    for (const [key, val] of engagementEntries) {
      if (val !== null && val > 0) {
        affected.add(key);
        affected.add("views");
        if (reach === 0) affected.add("reach");
      }
    }
  }

  // 2. Disproportionate engagement counts compared to views
  if (views !== null && views > 0) {
    if (likes !== null && likes > views * 1.1) {
      affected.add("likes");
      affected.add("views");
    }
    if (comments !== null && comments > views * 0.5) {
      affected.add("comments");
      affected.add("views");
    }
    for (const [key, val] of [
      ["shares", shares],
      ["saves", saves],
      ["reposts", reposts],
    ] as const) {
      if (val !== null && val > views * 0.5) {
        affected.add(key);
        affected.add("views");
      }
    }
  }

  // 3. Extremely high engagement rates (> 100%)
  const derived = derive(m, null);
  if (derived.engagementRate !== null && derived.engagementRate > 100) {
    for (const [key, val] of engagementEntries) {
      if (val !== null && val > 0) affected.add(key);
    }
    if (views !== null) affected.add("views");
    if (reach !== null) affected.add("reach");
  }
  if (
    manualEngagementRate !== null &&
    manualEngagementRate !== undefined &&
    manualEngagementRate > 100
  ) {
    affected.add("engagement_rate");
  }

  if (affected.size === 0) {
    return { hasWarning: false, message: null, affectedFields: [] };
  }

  return {
    hasWarning: true,
    message: SUSPICIOUS_METRICS_WARNING,
    affectedFields: [...affected],
  };
}
