import { z } from "zod";
import type { Db } from "@/lib/supabase/server";
import { ServiceError, fromDb } from "./errors";
import type { Metrics } from "./metrics";
import {
  SUSPICIOUS_METRICS_WARNING,
  validateEffectiveMetricsCrossField,
  validateMetricFieldInput,
} from "@/lib/metric-validation";

export const EDITABLE_COUNT_METRICS = [
  "views",
  "likes",
  "comments",
  "shares",
  "saves",
  "reposts",
  "reach",
] as const;

export const OVERRIDE_METRIC_KEYS = [
  ...EDITABLE_COUNT_METRICS,
  "engagement_rate",
] as const;

export type EditableCountMetricKey = (typeof EDITABLE_COUNT_METRICS)[number];
export type OverrideMetricKey = (typeof OVERRIDE_METRIC_KEYS)[number];

export type PostMetricOverrideRow = {
  post_id: string;
  metric_name: OverrideMetricKey;
  original_api_value: number | null;
  manual_override: number | null;
  updated_by: string | null;
  updated_at: string;
};

export type PostOverridesMap = Partial<
  Record<
    OverrideMetricKey,
    {
      originalApiValue: number | null;
      manualOverride: number | null;
      updatedBy: string | null;
      updatedAt: string;
    }
  >
>;

export type EffectiveMetricsResult = {
  effective: Metrics | null;
  manualEngagementRate: number | null;
  overriddenKeys: OverrideMetricKey[];
};

function isMissingOverridesTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    /post_metric_overrides_thunder/i.test(error.message ?? "")
  );
}

/**
 * Resolves effective metrics for a single Reel using priority:
 *   1. Manual override (including explicit 0)
 *   2. Latest Instagram API value
 *   3. Unavailable (null)
 */
export function applyMetricOverrides(
  apiMetrics: Metrics | null | undefined,
  overrides: PostOverridesMap | undefined,
): EffectiveMetricsResult {
  const overriddenKeys: OverrideMetricKey[] = [];
  const hasApi = Boolean(apiMetrics);
  const out: Metrics = apiMetrics ? { ...apiMetrics } : {};
  let hasAnyEffectiveCount = hasApi;

  for (const key of EDITABLE_COUNT_METRICS) {
    const ov = overrides?.[key];
    if (ov && ov.manualOverride !== null && ov.manualOverride !== undefined) {
      out[key] = Number(ov.manualOverride);
      overriddenKeys.push(key);
      hasAnyEffectiveCount = true;
    } else if (apiMetrics && apiMetrics[key] !== null && apiMetrics[key] !== undefined) {
      out[key] = Number(apiMetrics[key]);
    } else {
      out[key] = null;
    }
  }

  let manualEngagementRate: number | null = null;
  const erOv = overrides?.engagement_rate;
  if (erOv && erOv.manualOverride !== null && erOv.manualOverride !== undefined) {
    manualEngagementRate = Number(erOv.manualOverride);
    overriddenKeys.push("engagement_rate");
  }

  return {
    effective: hasAnyEffectiveCount || manualEngagementRate !== null ? out : null,
    manualEngagementRate,
    overriddenKeys,
  };
}

export async function loadOverridesByPost(
  db: Db,
  workspaceId: string,
  postIds: string[],
): Promise<Map<string, PostOverridesMap>> {
  const map = new Map<string, PostOverridesMap>();
  const uniqueIds = [...new Set(postIds)].filter(Boolean);
  if (uniqueIds.length === 0) return map;

  const { data, error } = await db
    .from("post_metric_overrides_thunder")
    .select("post_id, metric_name, original_api_value, manual_override, updated_by, updated_at")
    .eq("workspace_id", workspaceId)
    .in("post_id", uniqueIds);

  if (isMissingOverridesTable(error)) return map;
  fromDb(error, "Loading metric overrides");

  for (const row of (data ?? []) as PostMetricOverrideRow[]) {
    const existing = map.get(row.post_id) ?? {};
    existing[row.metric_name] = {
      originalApiValue:
        row.original_api_value !== null && row.original_api_value !== undefined
          ? Number(row.original_api_value)
          : null,
      manualOverride:
        row.manual_override !== null && row.manual_override !== undefined
          ? Number(row.manual_override)
          : null,
      updatedBy: row.updated_by ?? null,
      updatedAt: row.updated_at,
    };
    map.set(row.post_id, existing);
  }

  return map;
}

export type PostMetricOverrideEdit = {
  postId: string;
  values: Partial<Record<OverrideMetricKey, string | number | null>>;
};

function parseOverrideValue(key: OverrideMetricKey, raw: string | number | null | undefined): number | null {
  const result = validateMetricFieldInput(key, raw);
  if (!result.ok) {
    throw new ServiceError(result.error, "validation");
  }
  return result.value;
}

export type SaveMetricOverridesOptions = {
  allowSuspiciousMetrics?: boolean;
};

/**
 * Persists manual metric overrides for one or more Reels in a workspace.
 * Empty/null values remove any existing manual override for that metric (resetting to API).
 * Preserves original API snapshot values in metric_snapshots_thunder untouched.
 */
export async function savePostMetricOverrides(
  db: Db,
  workspaceId: string,
  userId: string,
  edits: PostMetricOverrideEdit[],
  options?: SaveMetricOverridesOptions,
): Promise<{ updatedPosts: number }> {
  if (!edits.length) return { updatedPosts: 0 };

  const postIds = [...new Set(edits.map((e) => e.postId))];
  for (const id of postIds) {
    if (!z.uuid().safeParse(id).success) {
      throw new ServiceError("Invalid Reel ID.", "validation");
    }
  }

  const [{ data: validPosts, error: pErr }, { data: latestApi, error: lErr }] = await Promise.all([
    db
      .from("posts_thunder")
      .select("id")
      .eq("workspace_id", workspaceId)
      .in("id", postIds)
      .is("deleted_at", null),
    db
      .from("post_latest_metrics_thunder")
      .select("post_id, views, likes, comments, shares, saves, reposts, reach")
      .eq("workspace_id", workspaceId)
      .in("post_id", postIds),
  ]);
  fromDb(pErr ?? lErr, "Validating Reels for metric update");

  const validPostSet = new Set((validPosts ?? []).map((p) => p.id as string));
  for (const id of postIds) {
    if (!validPostSet.has(id)) {
      throw new ServiceError("Reel not found in this workspace.", "not_found");
    }
  }

  const apiByPost = new Map<string, Metrics>(
    ((latestApi ?? []) as Array<Metrics & { post_id: string }>).map((m) => [m.post_id, m]),
  );

  const now = new Date().toISOString();
  const toUpsert: Array<{
    workspace_id: string;
    post_id: string;
    metric_name: OverrideMetricKey;
    original_api_value: number | null;
    manual_override: number;
    updated_by: string;
    updated_at: string;
  }> = [];
  const toDelete: Array<{ postId: string; metricName: OverrideMetricKey }> = [];

  for (const edit of edits) {
    const api = apiByPost.get(edit.postId);
    const nextOverrides: PostOverridesMap = {};
    for (const key of OVERRIDE_METRIC_KEYS) {
      if (!(key in edit.values)) continue;
      const parsed = parseOverrideValue(key, edit.values[key]);
      if (parsed === null) {
        toDelete.push({ postId: edit.postId, metricName: key });
      } else {
        const apiVal =
          key === "engagement_rate"
            ? null
            : api && api[key] !== null && api[key] !== undefined
              ? Number(api[key])
              : null;
        nextOverrides[key] = {
          originalApiValue: apiVal,
          manualOverride: parsed,
          updatedBy: userId,
          updatedAt: now,
        };
        toUpsert.push({
          workspace_id: workspaceId,
          post_id: edit.postId,
          metric_name: key,
          original_api_value: apiVal,
          manual_override: parsed,
          updated_by: userId,
          updated_at: now,
        });
      }
    }

    if (!options?.allowSuspiciousMetrics) {
      const resolved = applyMetricOverrides(api, nextOverrides);
      const warning = validateEffectiveMetricsCrossField(
        resolved.effective,
        resolved.manualEngagementRate,
      );
      if (warning.hasWarning) {
        throw new ServiceError(SUSPICIOUS_METRICS_WARNING, "validation");
      }
    }
  }

  if (toUpsert.length > 0) {
    const { error } = await db
      .from("post_metric_overrides_thunder")
      .upsert(toUpsert, { onConflict: "workspace_id,post_id,metric_name" });
    if (isMissingOverridesTable(error)) {
      throw new ServiceError(
        "Apply database migration 20261229000039_reel_metric_overrides.sql to save metric overrides.",
        "db",
      );
    }
    fromDb(error, "Saving metric overrides");
  }

  if (toDelete.length > 0) {
    const deletesByMetric = new Map<OverrideMetricKey, string[]>();
    for (const d of toDelete) {
      const list = deletesByMetric.get(d.metricName) ?? [];
      list.push(d.postId);
      deletesByMetric.set(d.metricName, list);
    }
    for (const [metricName, ids] of deletesByMetric) {
      const { error } = await db
        .from("post_metric_overrides_thunder")
        .delete()
        .eq("workspace_id", workspaceId)
        .eq("metric_name", metricName)
        .in("post_id", ids);
      if (isMissingOverridesTable(error)) continue;
      fromDb(error, "Resetting metric overrides");
    }
  }

  return { updatedPosts: edits.length };
}
