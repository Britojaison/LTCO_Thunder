import { afterEach, describe, expect, it, vi } from "vitest";
import { classifyAndRankReels, type ReelItem } from "@/lib/reels-ranking";

vi.mock("server-only", () => ({}));

import { refreshSelectedReelsFromInstagram, mergeReelMetrics } from "@/lib/services/instagram";
import { derive, engagementDetails, getMetricDisplayAvailability } from "@/lib/services/metrics";

function makeMockDb(opts: {
  posts: Array<{
    id: string;
    deal_id: string;
    url: string;
    format: string;
    posted_at: string | null;
    thumbnail_path: string | null;
  }>;
  deals: Array<{ id: string; influencer: { handle: string | null } }>;
  latestMetrics: Array<Record<string, unknown>>;
}) {
  const insertedSnapshots: Array<Record<string, unknown>> = [];

  const db = {
    from(table: string) {
      const state: { table: string; inCol?: string; inVals?: string[] } = { table };
      const chain = {
        select() {
          return chain;
        },
        eq() {
          return chain;
        },
        in(col: string, vals: string[]) {
          state.inCol = col;
          state.inVals = vals;
          return chain;
        },
        is() {
          return chain;
        },
        then(resolve: (val: { data: unknown; error: null }) => void) {
          if (state.table === "posts_thunder") {
            const rows =
              state.inCol === "id" && state.inVals
                ? opts.posts.filter((p) => state.inVals!.includes(p.id))
                : opts.posts;
            resolve({ data: rows, error: null });
          } else if (state.table === "deals_thunder") {
            const rows =
              state.inCol === "id" && state.inVals
                ? opts.deals.filter((d) => state.inVals!.includes(d.id))
                : opts.deals;
            resolve({ data: rows, error: null });
          } else if (state.table === "post_latest_metrics_thunder") {
            resolve({ data: opts.latestMetrics, error: null });
          } else {
            resolve({ data: [], error: null });
          }
        },
        insert(rows: Array<Record<string, unknown>>) {
          insertedSnapshots.push(...rows);
          return Promise.resolve({ error: null });
        },
      };
      return chain;
    },
  };

  return { db: db as never, insertedSnapshots };
}

describe("refreshSelectedReelsFromInstagram", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("is exported as a function and updates a single Reel while preserving carried metrics", async () => {
    expect(typeof refreshSelectedReelsFromInstagram).toBe("function");

    process.env.META_ACCESS_TOKEN = "test-token";
    process.env.META_IG_USER_ID = "ig-user-1";

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          business_discovery: {
            media: {
              data: [
                {
                  permalink: "https://www.instagram.com/reel/CODE1/",
                  like_count: 1250,
                  comments_count: 42,
                  view_count: 35000,
                  reposts_count: 5,
                },
              ],
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const { db, insertedSnapshots } = makeMockDb({
      posts: [
        {
          id: "post-1",
          deal_id: "deal-1",
          url: "https://www.instagram.com/reel/CODE1/",
          format: "reel",
          posted_at: "2026-12-01T10:00:00Z",
          thumbnail_path: "ws-1/reel-thumbnails/post-1.jpg",
        },
      ],
      deals: [{ id: "deal-1", influencer: { handle: "creator_one" } }],
      latestMetrics: [
        {
          post_id: "post-1",
          views: 10000,
          likes: 400,
          comments: 10,
          shares: 88,
          saves: 120,
          reach: 28000,
          reposts: 2,
        },
      ],
    });

    const result = await refreshSelectedReelsFromInstagram(db, "ws-1", "user-1", ["post-1"]);

    expect(result.processed).toBe(1);
    expect(result.updated).toBe(1);
    expect(result.failed).toHaveLength(0);
    expect(result.skipped).toHaveLength(0);
    expect(result.syncedAt).toBeTruthy();

    expect(insertedSnapshots).toHaveLength(1);
    expect(insertedSnapshots[0]).toMatchObject({
      post_id: "post-1",
      source: "api",
      views: 35000,
      likes: 1250,
      comments: 42,
      reposts: 5,
      // Preserved from previous snapshot (never zeroed!)
      shares: 88,
      saves: 120,
      reach: 28000,
    });
  });

  it("handles batch sync with failed/skipped Reels, preserves old metrics, and supports retry", async () => {
    process.env.META_ACCESS_TOKEN = "test-token";
    process.env.META_IG_USER_ID = "ig-user-1";

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("creator_one")) {
        return new Response(
          JSON.stringify({
            business_discovery: {
              media: {
                data: [
                  {
                    permalink: "https://www.instagram.com/reel/CODE1/",
                    like_count: 900,
                    comments_count: 30,
                    view_count: 25000,
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      // Second creator fails lookup on first attempt
      return new Response(
        JSON.stringify({
          error: { message: "Invalid user", code: 110, error_subcode: 2207013 },
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    });

    const { db, insertedSnapshots } = makeMockDb({
      posts: [
        {
          id: "post-1",
          deal_id: "deal-1",
          url: "https://www.instagram.com/reel/CODE1/",
          format: "reel",
          posted_at: "2026-12-01T10:00:00Z",
          thumbnail_path: "ws-1/reel-thumbnails/post-1.jpg",
        },
        {
          id: "post-2",
          deal_id: "deal-1",
          url: "https://www.instagram.com/reel/MISSING_OLD/",
          format: "reel",
          posted_at: "2026-12-01T10:00:00Z",
          thumbnail_path: "ws-1/reel-thumbnails/post-2.jpg",
        },
        {
          id: "post-3",
          deal_id: "deal-2",
          url: "https://www.instagram.com/reel/CODE3/",
          format: "reel",
          posted_at: "2026-12-01T10:00:00Z",
          thumbnail_path: "ws-1/reel-thumbnails/post-3.jpg",
        },
      ],
      deals: [
        { id: "deal-1", influencer: { handle: "creator_one" } },
        { id: "deal-2", influencer: { handle: "creator_two" } },
      ],
      latestMetrics: [
        { post_id: "post-1", views: 5000, likes: 100, comments: 5 },
        { post_id: "post-2", views: 4000, likes: 80, comments: 4 },
        { post_id: "post-3", views: 6000, likes: 120, comments: 6 },
      ],
    });

    const batchResult = await refreshSelectedReelsFromInstagram(db, "ws-1", "user-1", [
      "post-1",
      "post-2",
      "post-3",
    ]);

    expect(batchResult.processed).toBe(3);
    expect(batchResult.updated).toBe(1);
    expect(batchResult.skipped.map((s) => s.postId)).toEqual(["post-2"]);
    expect(batchResult.failed.map((f) => f.postId)).toEqual(["post-3"]);
    // post-2 and post-3 were NOT overwritten with zeros
    expect(insertedSnapshots.map((s) => s.post_id)).toEqual(["post-1"]);

    // Retry only failed post-3 after creator_two recovers
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          business_discovery: {
            media: {
              data: [
                {
                  permalink: "https://www.instagram.com/reel/CODE3/",
                  like_count: 8500,
                  comments_count: 200,
                  view_count: 140000,
                },
              ],
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const retryResult = await refreshSelectedReelsFromInstagram(
      db,
      "ws-1",
      "user-1",
      batchResult.failed.map((f) => f.postId),
    );
    expect(retryResult.updated).toBe(1);
    expect(retryResult.failed).toHaveLength(0);

    // Verify matrix recalculation promotes post-3
    const reels: ReelItem[] = [
      {
        id: "post-1",
        url: "https://www.instagram.com/reel/CODE1/",
        caption: null,
        postedAt: null,
        thumbnailUrl: null,
        brandId: "b1",
        brandName: "Brand",
        campaignId: "c1",
        campaignName: "Camp",
        influencerId: "i1",
        influencerName: "Creator 1",
        handle: "creator_one",
        views: 25000,
        likes: 900,
        comments: 30,
        shares: null,
        saves: null,
        reach: null,
        engagementRate: 3.72,
      },
      {
        id: "post-2",
        url: "https://www.instagram.com/reel/MISSING_OLD/",
        caption: null,
        postedAt: null,
        thumbnailUrl: null,
        brandId: "b1",
        brandName: "Brand",
        campaignId: "c1",
        campaignName: "Camp",
        influencerId: "i1",
        influencerName: "Creator 1",
        handle: "creator_one",
        views: 4000,
        likes: 80,
        comments: 4,
        shares: null,
        saves: null,
        reach: null,
        engagementRate: 2.1,
      },
      {
        id: "post-3",
        url: "https://www.instagram.com/reel/CODE3/",
        caption: null,
        postedAt: null,
        thumbnailUrl: null,
        brandId: "b1",
        brandName: "Brand",
        campaignId: "c1",
        campaignName: "Camp",
        influencerId: "i2",
        influencerName: "Creator 2",
        handle: "creator_two",
        views: 140000,
        likes: 8500,
        comments: 200,
        shares: null,
        saves: null,
        reach: null,
        engagementRate: 6.21,
      },
    ];
    const ranked = classifyAndRankReels(reels).ranked;
    expect(ranked[0].id).toBe("post-3");
    expect(ranked[0].quadrant).toBe("viral_winners");
  });

  it("merges complete, hidden-likes, genuine-zero, and manual metrics consistently", () => {
    const now = "2026-12-28T14:00:00.000Z";

    // Hidden likes: API returns views/comments/reposts, omits like_count; manual shares/saves/reach preserved
    const hiddenRes = mergeReelMetrics(
      { likes: null, comments: 9, views: 72659, reposts: 13, likesExplicitlyOmitted: true },
      { shares: 4, saves: 12, reach: 50000 },
      now,
    );
    expect(hiddenRes.metrics).toMatchObject({
      views: 72659,
      likes: null,
      comments: 9,
      reposts: 13,
      shares: 4,
      saves: 12,
      reach: 50000,
    });
    expect(hiddenRes.hiddenKeys).toEqual(["likes"]);
    expect(hiddenRes.staleKeys).toEqual([]);

    // Genuine zeros are preserved, and omitted previously-known API values are marked stale
    const zeroAndStaleRes = mergeReelMetrics(
      { likes: 0, comments: null, views: 7536, reposts: 0 },
      { likes: 10, comments: 9, views: 7000, reposts: 2 },
      now,
    );
    expect(zeroAndStaleRes.metrics.likes).toBe(0);
    expect(zeroAndStaleRes.metrics.reposts).toBe(0);
    expect(zeroAndStaleRes.metrics.comments).toBe(9);
    expect(zeroAndStaleRes.staleKeys).toEqual(["comments"]);
  });

  it("distinguishes missing metrics from zero in engagement, partial ER/CPE, availability states, and ranking", () => {
    const hiddenLikesMetrics = { views: 72659, likes: null, comments: 9, reposts: 13, shares: null, saves: null, reach: null };
    const eng = engagementDetails(hiddenLikesMetrics);
    expect(eng.total).toBe(22);
    expect(eng.isPartial).toBe(true);
    expect(eng.missingCoreKeys).toEqual(["likes"]);

    const derivedPartial = derive(hiddenLikesMetrics, 5000);
    expect(derivedPartial.isPartialEngagement).toBe(true);
    expect(derivedPartial.isPartialEr).toBe(true);
    expect(derivedPartial.isPartialCpe).toBe(true);

    // Genuine zero likes is NOT partial
    const zeroLikesDerived = derive({ views: 7536, likes: 0, comments: 9, reposts: 0 }, 5000);
    expect(zeroLikesDerived.isPartialEngagement).toBe(false);
    expect(zeroLikesDerived.isPartialEr).toBe(false);
    expect(zeroLikesDerived.isPartialCpe).toBe(false);

    // Availability states
    expect(getMetricDisplayAvailability("likes", hiddenLikesMetrics, { hasSnapshot: true }).state).toBe("hidden");
    expect(getMetricDisplayAvailability("shares", hiddenLikesMetrics, { hasSnapshot: true }).state).toBe("unavailable");
    expect(getMetricDisplayAvailability("views", hiddenLikesMetrics, { hasSnapshot: true }).state).toBe("available");
    expect(getMetricDisplayAvailability("views", hiddenLikesMetrics, { hasSnapshot: true, staleKeys: ["views"] }).state).toBe("last_known");
    expect(getMetricDisplayAvailability("views", null, { hasSnapshot: false }).state).toBe("sync_pending");

    // Ranking should not misclassify hidden-likes reel as reach_traps ("Views Only / low likes")
    const rankedHidden = classifyAndRankReels([
      {
        id: "hidden-1",
        url: "https://www.instagram.com/reel/H1/",
        caption: null,
        postedAt: null,
        thumbnailUrl: null,
        brandId: "b1",
        brandName: "Brand",
        campaignId: "c1",
        campaignName: "Camp",
        influencerId: "i1",
        influencerName: "Savoury Desserts",
        handle: "savourydesserts",
        views: 72659,
        likes: null,
        comments: 9,
        shares: null,
        saves: null,
        reach: null,
        engagementRate: derivedPartial.engagementRate,
        hasSnapshot: true,
        isPartialEr: derivedPartial.isPartialEr,
      },
      {
        id: "visible-2",
        url: "https://www.instagram.com/reel/V2/",
        caption: null,
        postedAt: null,
        thumbnailUrl: null,
        brandId: "b1",
        brandName: "Brand",
        campaignId: "c1",
        campaignName: "Camp",
        influencerId: "i2",
        influencerName: "Foodie Gujarati",
        handle: "foodie_gujarati11",
        views: 7536,
        likes: 63,
        comments: 9,
        shares: null,
        saves: null,
        reach: null,
        engagementRate: 0.96,
        hasSnapshot: true,
        isPartialEr: false,
      },
    ]).ranked;

    const hiddenItem = rankedHidden.find((r) => r.id === "hidden-1");
    expect(hiddenItem?.quadrant).toBe("steady_baseline");
    expect(hiddenItem?.isPartialMetrics).toBe(true);
  });
});
