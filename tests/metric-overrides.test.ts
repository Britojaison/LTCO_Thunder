import { describe, expect, it } from "vitest";
import {
  applyMetricOverrides,
  savePostMetricOverrides,
  type PostOverridesMap,
} from "@/lib/services/metric-overrides";
import { derive, sumMetrics } from "@/lib/services/metrics";
import { ServiceError } from "@/lib/services/errors";
import { resolvePostThumbnailUrls } from "@/lib/services/posts";
import {
  SUSPICIOUS_METRICS_WARNING,
  validateEffectiveMetricsCrossField,
  validateMetricFieldInput,
} from "@/lib/metric-validation";

const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const POST_1 = "99999999-9999-4999-8999-999999999991";
const POST_2 = "99999999-9999-4999-8999-999999999992";

function makeOverridesDb() {
  const upserted: Array<Record<string, unknown>> = [];
  const deleted: Array<{ metricName: string; postIds: string[] }> = [];

  const db = {
    from(table: string) {
      let currentMetric = "";
      let currentIds: string[] = [];
      const chain: Record<string, unknown> = {
        select() { return chain; },
        eq(col: string, val: string) {
          if (col === "metric_name") currentMetric = val;
          return chain;
        },
        in(col: string, vals: string[]) {
          if (col === "post_id" || col === "id") currentIds = vals;
          return chain;
        },
        is() { return chain; },
        upsert(rows: Array<Record<string, unknown>>) {
          upserted.push(...rows);
          return Promise.resolve({ data: rows, error: null });
        },
        delete() {
          return {
            eq(col: string, val: string) {
              if (col === "metric_name") currentMetric = val;
              return this;
            },
            in(col: string, vals: string[]) {
              if (col === "post_id") currentIds = vals;
              deleted.push({ metricName: currentMetric, postIds: currentIds });
              return Promise.resolve({ data: null, error: null });
            },
          };
        },
        then(resolve: (val: { data: unknown; error: null }) => void) {
          if (table === "posts_thunder") {
            resolve({
              data: currentIds
                .filter((id) => id === POST_1 || id === POST_2)
                .map((id) => ({ id })),
              error: null,
            });
            return;
          }
          if (table === "post_latest_metrics_thunder") {
            resolve({
              data: [
                {
                  post_id: POST_1,
                  views: 10000,
                  likes: 400,
                  comments: 20,
                  shares: null,
                  saves: null,
                  reposts: 5,
                  reach: null,
                },
              ],
              error: null,
            });
            return;
          }
          resolve({ data: [], error: null });
        },
      };
      return chain;
    },
  };

  return { db: db as never, upserted, deleted };
}

describe("Campaign Performance — Edit Metrics & Manual Overrides", () => {
  it("applies manual override priority, preserves explicit 0, keeps missing as null, and computes aggregate ER from effective counts", () => {
    const api1 = {
      views: 10000,
      likes: 400,
      comments: 20,
      shares: null,
      saves: null,
      reposts: 5,
      reach: null,
    };
    const overrides1: PostOverridesMap = {
      shares: { originalApiValue: null, manualOverride: 30, updatedBy: USER_ID, updatedAt: "2026-12-29T10:00:00Z" },
      reposts: { originalApiValue: 5, manualOverride: 0, updatedBy: USER_ID, updatedAt: "2026-12-29T10:00:00Z" },
      engagement_rate: { originalApiValue: null, manualOverride: 9.5, updatedBy: USER_ID, updatedAt: "2026-12-29T10:00:00Z" },
    };

    const res1 = applyMetricOverrides(api1, overrides1);
    expect(res1.effective?.views).toBe(10000);
    expect(res1.effective?.shares).toBe(30);
    expect(res1.effective?.reposts).toBe(0);
    expect(res1.effective?.saves).toBeNull();
    expect(res1.manualEngagementRate).toBe(9.5);
    expect(res1.overriddenKeys).toEqual(["shares", "reposts", "engagement_rate"]);

    // Second Reel without overrides
    const res2 = applyMetricOverrides(
      { views: 10000, likes: 500, comments: 50, shares: null, saves: null, reposts: null, reach: null },
      undefined,
    );

    // Aggregate ER uses effective counts (400+20+30+0 + 500+50 = 1000 / 20000 = 5%), NOT average of 9.5% and 5.5%
    const total = sumMetrics([res1.effective!, res2.effective!]);
    const agg = derive(total, 10000);
    expect(total.views).toBe(20000);
    expect(agg.engagements).toBe(1000);
    expect(agg.engagementRate).toBe(5);
    expect(agg.costPerView).toBe(0.5);
    expect(agg.costPerEngagement).toBe(10);
  });

  it("saves manual overrides with original API values, resets cleared metrics, and rejects invalid inputs", async () => {
    const { db, upserted, deleted } = makeOverridesDb();

    const res = await savePostMetricOverrides(db, WS_ID, USER_ID, [
      {
        postId: POST_1,
        values: {
          views: "12500",
          shares: "45",
          reposts: "0",
          likes: "", // cleared -> reset to API
          engagement_rate: "6.25",
        },
      },
    ]);

    expect(res.updatedPosts).toBe(1);
    expect(upserted).toHaveLength(4);
    expect(upserted.find((r) => r.metric_name === "views")).toMatchObject({
      original_api_value: 10000,
      manual_override: 12500,
      updated_by: USER_ID,
    });
    expect(upserted.find((r) => r.metric_name === "reposts")).toMatchObject({
      original_api_value: 5,
      manual_override: 0,
    });
    expect(deleted).toEqual([{ metricName: "likes", postIds: [POST_1] }]);

    // Rejects negative numbers, alphabets, and decimal counts
    await expect(
      savePostMetricOverrides(db, WS_ID, USER_ID, [
        { postId: POST_1, values: { views: "-10" } },
      ]),
    ).rejects.toThrow(ServiceError);

    await expect(
      savePostMetricOverrides(db, WS_ID, USER_ID, [
        { postId: POST_1, values: { likes: "abc" } },
      ]),
    ).rejects.toThrow(ServiceError);

    await expect(
      savePostMetricOverrides(db, WS_ID, USER_ID, [
        { postId: POST_1, values: { views: "12.5" } },
      ]),
    ).rejects.toThrow(ServiceError);

    // Rejects non-workspace / unknown post ID
    await expect(
      savePostMetricOverrides(db, WS_ID, USER_ID, [
        { postId: "99999999-9999-4999-8999-999999999999", values: { views: "100" } },
      ]),
    ).rejects.toThrow("Reel not found in this workspace.");
  });

  it("validates individual metric inputs without a 100% engagement rate cap", () => {
    expect(validateMetricFieldInput("views", "")).toEqual({ ok: true, value: null });
    expect(validateMetricFieldInput("views", "0")).toEqual({ ok: true, value: 0 });
    expect(validateMetricFieldInput("views", "1,250")).toEqual({ ok: true, value: 1250 });
    expect(validateMetricFieldInput("views", "-5").ok).toBe(false);
    expect(validateMetricFieldInput("likes", "12abc").ok).toBe(false);
    expect(validateMetricFieldInput("comments", "12.5").ok).toBe(false);
    expect(validateMetricFieldInput("engagement_rate", "125.5%")).toEqual({
      ok: true,
      value: 125.5,
    });
  });

  it("flags suspicious cross-field metric combinations and requires confirmation on backend save", async () => {
    const likesOverViews = validateEffectiveMetricsCrossField(
      { views: 100, likes: 500, comments: 5 },
      null,
    );
    expect(likesOverViews.hasWarning).toBe(true);
    expect(likesOverViews.message).toBe(SUSPICIOUS_METRICS_WARNING);
    expect(likesOverViews.affectedFields).toEqual(expect.arrayContaining(["likes", "views"]));

    const zeroViewsPositiveEng = validateEffectiveMetricsCrossField(
      { views: 0, reach: 0, shares: 12 },
      null,
    );
    expect(zeroViewsPositiveEng.hasWarning).toBe(true);
    expect(zeroViewsPositiveEng.affectedFields).toEqual(
      expect.arrayContaining(["shares", "views", "reach"]),
    );

    const highCommentsShares = validateEffectiveMetricsCrossField(
      { views: 100, likes: 20, comments: 80, shares: 60 },
      null,
    );
    expect(highCommentsShares.hasWarning).toBe(true);
    expect(highCommentsShares.affectedFields).toEqual(
      expect.arrayContaining(["comments", "shares"]),
    );

    const { db, upserted } = makeOverridesDb();

    // Blocked on backend without explicit confirmation
    await expect(
      savePostMetricOverrides(db, WS_ID, USER_ID, [
        { postId: POST_1, values: { likes: "15000", engagement_rate: "152.5" } },
      ]),
    ).rejects.toThrow(SUSPICIOUS_METRICS_WARNING);

    // Allowed when user confirms "Continue with Entered Values" (including > 100% ER)
    const confirmed = await savePostMetricOverrides(
      db,
      WS_ID,
      USER_ID,
      [{ postId: POST_1, values: { likes: "15000", engagement_rate: "152.5" } }],
      { allowSuspiciousMetrics: true },
    );
    expect(confirmed.updatedPosts).toBe(1);
    expect(upserted.find((r) => r.metric_name === "engagement_rate")?.manual_override).toBe(152.5);
  });

  it("resolves reel thumbnails from storage paths or HTTPS URLs without external API calls", async () => {
    const fakeDb = {
      storage: {
        from() {
          return {
            async createSignedUrls(paths: string[]) {
              return {
                data: paths.map((path) => ({
                  path,
                  signedUrl: `https://cdn.example.com/signed/${path}`,
                })),
              };
            },
          };
        },
      },
    };

    const resolved = await resolvePostThumbnailUrls(fakeDb as never, [
      { id: "p1", thumbnail_path: "ws/reel1.jpg", thumbnail_url: "https://ig.example.com/fallback.jpg" },
      { id: "p2", thumbnail_path: null, thumbnail_url: "https://ig.example.com/thumb2.jpg" },
      { id: "p3", thumbnail_path: null, thumbnail_url: "http://insecure.example.com/thumb3.jpg" },
      { id: "p4", thumbnail_path: null, thumbnail_url: null },
    ]);

    expect(resolved.get("p1")).toBe("https://cdn.example.com/signed/ws/reel1.jpg");
    expect(resolved.get("p2")).toBe("https://ig.example.com/thumb2.jpg");
    expect(resolved.get("p3")).toBeNull();
    expect(resolved.get("p4")).toBeNull();
  });
});
