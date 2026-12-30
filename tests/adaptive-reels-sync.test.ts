import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  computeNextReelSyncAt,
  computeSyncIntervalDays,
  isCampaignSyncEligible,
  isReelDueForSync,
  isSyncOverdue,
  nextDailyScheduleAt,
  prioritizeEligibleReels,
  type SyncCandidateReel,
} from "@/lib/reels-sync-schedule";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  createAdminClient: () => null,
}));

import {
  getWorkspaceReelSyncOverview,
  handleCampaignClosureSync,
  handleCampaignReopenSync,
  resetSharedSyncRateLimitForTests,
  runAdaptiveWorkspaceReelsSync,
} from "@/lib/services/reels-sync";
import { GET as cronGet } from "@/app/api/cron/reels-sync/route";

function makeCandidate(
  overrides: Partial<SyncCandidateReel> & { id: string },
): SyncCandidateReel {
  return {
    url: `https://www.instagram.com/reel/${overrides.id}/`,
    dealId: `deal-${overrides.id}`,
    campaignId: "camp-1",
    campaignStatus: "live",
    influencerId: `inf-${overrides.id}`,
    handle: `creator_${overrides.id}`,
    publishedAt: "2026-12-20T10:00:00Z",
    postedAt: "2026-12-20T10:00:00Z",
    lastSyncedAt: "2026-12-23T03:30:00Z",
    nextSyncAt: "2026-12-24T03:30:00Z",
    syncStatus: "scheduled",
    syncRetryCount: 0,
    hasMetrics: true,
    thumbnailPath: null,
    ...overrides,
  };
}

function makeAdaptiveMockDb(opts: {
  posts: Array<Record<string, unknown>>;
  deals: Array<Record<string, unknown>>;
  latestMetrics: Array<Record<string, unknown>>;
  settings?: Record<string, unknown>;
}) {
  const insertedSnapshots: Array<Record<string, unknown>> = [];
  const postUpdates: Array<{ id: string; patch: Record<string, unknown> }> = [];
  let wsSettings = opts.settings ?? {};

  const db = {
    from(table: string) {
      const state: {
        table: string;
        op: "select" | "update" | "insert";
        patch?: Record<string, unknown>;
        eqs: Record<string, string>;
        inVals?: string[];
      } = { table, op: "select", eqs: {} };

      const chain = {
        select() {
          state.op = "select";
          return chain;
        },
        update(patch: Record<string, unknown>) {
          state.op = "update";
          state.patch = patch;
          return chain;
        },
        eq(col: string, val: string) {
          state.eqs[col] = val;
          return chain;
        },
        in(_col: string, vals: string[]) {
          state.inVals = vals;
          return chain;
        },
        is() {
          return chain;
        },
        overrideTypes() {
          return chain;
        },
        maybeSingle() {
          if (state.table === "workspaces_thunder") {
            return Promise.resolve({ data: { settings: wsSettings }, error: null });
          }
          return Promise.resolve({ data: null, error: null });
        },
        insert(rows: Array<Record<string, unknown>>) {
          insertedSnapshots.push(...rows);
          return Promise.resolve({ error: null });
        },
        then(resolve: (val: { data: unknown; error: null }) => void) {
          if (state.op === "update") {
            if (state.table === "workspaces_thunder" && state.patch?.settings) {
              wsSettings = state.patch.settings as Record<string, unknown>;
            } else if (state.table === "posts_thunder" && state.eqs.id && state.patch) {
              postUpdates.push({ id: state.eqs.id, patch: state.patch });
            }
            resolve({ data: null, error: null });
            return;
          }
          if (state.table === "posts_thunder") {
            resolve({ data: opts.posts, error: null });
          } else if (state.table === "deals_thunder") {
            resolve({ data: opts.deals, error: null });
          } else if (state.table === "post_latest_metrics_thunder") {
            resolve({ data: opts.latestMetrics, error: null });
          } else {
            resolve({ data: [], error: null });
          }
        },
      };
      return chain;
    },
  };

  return {
    db: db as never,
    insertedSnapshots,
    postUpdates,
    getSettings: () => wsSettings,
  };
}

describe("Adaptive Smart Sync scheduling rules", () => {
  const now = new Date("2026-12-24T03:30:00.000Z"); // 9:00 AM IST

  it("assigns 1, 2, 7, and 30 day intervals by actual publication age and 7 days fallback", () => {
    const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();

    expect(computeSyncIntervalDays(daysAgo(3), now)).toBe(1);
    expect(computeSyncIntervalDays(daysAgo(15), now)).toBe(2);
    expect(computeSyncIntervalDays(daysAgo(60), now)).toBe(7);
    expect(computeSyncIntervalDays(daysAgo(100), now)).toBe(30);
    expect(computeSyncIntervalDays(null, now)).toBe(7);

    // Next 9:00 AM IST scheduler run is always 03:30 UTC
    const nextRun = nextDailyScheduleAt(new Date("2026-12-24T03:35:00.000Z"));
    expect(nextRun.toISOString()).toBe("2026-12-25T03:30:00.000Z");

    // 15-day-old reel synced today schedules next sync 2 days out at 03:30 UTC
    expect(computeNextReelSyncAt(daysAgo(15), new Date("2026-12-24T03:31:00.000Z"))).toBe(
      "2026-12-26T03:30:00.000Z",
    );
  });

  it("skips reels not yet due and prioritizes new -> live recent -> other recent -> older overdue", () => {
    const notDue = makeCandidate({
      id: "not-due",
      nextSyncAt: "2026-12-26T03:30:00.000Z",
      syncStatus: "up_to_date",
    });
    const olderOverdue = makeCandidate({
      id: "older-overdue",
      publishedAt: "2026-08-01T10:00:00Z",
      nextSyncAt: "2026-12-20T03:30:00.000Z",
    });
    const recentOther = makeCandidate({
      id: "recent-other",
      campaignStatus: "planning",
      publishedAt: "2026-12-15T10:00:00Z",
      nextSyncAt: "2026-12-24T03:30:00.000Z",
    });
    const recentLive = makeCandidate({
      id: "recent-live",
      campaignStatus: "live",
      publishedAt: "2026-12-21T10:00:00Z",
      nextSyncAt: "2026-12-24T03:30:00.000Z",
    });
    const brandNew = makeCandidate({
      id: "brand-new",
      hasMetrics: false,
      lastSyncedAt: null,
      nextSyncAt: null,
    });

    expect(isReelDueForSync(notDue, now)).toBe(false);
    const ordered = prioritizeEligibleReels(
      [notDue, olderOverdue, recentOther, recentLive, brandNew],
      now,
    );
    expect(ordered.map((r) => r.id)).toEqual([
      "brand-new",
      "recent-live",
      "recent-other",
      "older-overdue",
    ]);
  });
});

describe("Adaptive Smart Sync execution, rate-limit cooldown, and security", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
    resetSharedSyncRateLimitForTests();
    vi.restoreAllMocks();
  });

  it("deduplicates Instagram requests when the same Reel is in multiple campaigns", async () => {
    process.env.META_ACCESS_TOKEN = "test-token";
    process.env.META_IG_USER_ID = "ig-user-1";

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          business_discovery: {
            media: {
              data: [
                {
                  permalink: "https://www.instagram.com/reel/SHARED_CODE/",
                  like_count: 2500,
                  comments_count: 90,
                  view_count: 64000,
                  timestamp: "2026-12-22T12:00:00Z",
                },
              ],
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const { db, insertedSnapshots, postUpdates } = makeAdaptiveMockDb({
      posts: [
        {
          id: "p1",
          deal_id: "d1",
          url: "https://www.instagram.com/reel/SHARED_CODE/",
          format: "reel",
          posted_at: null,
          thumbnail_path: "ws/t1.jpg",
          sync_status: "scheduled",
          sync_retry_count: 0,
        },
        {
          id: "p2",
          deal_id: "d2",
          url: "https://www.instagram.com/reel/SHARED_CODE/",
          format: "reel",
          posted_at: null,
          thumbnail_path: "ws/t2.jpg",
          sync_status: "scheduled",
          sync_retry_count: 0,
        },
      ],
      deals: [
        { id: "d1", campaign_id: "c1", campaign: { status: "live" }, influencer: { id: "i1", handle: "same_creator" } },
        { id: "d2", campaign_id: "c2", campaign: { status: "live" }, influencer: { id: "i1", handle: "same_creator" } },
      ],
      latestMetrics: [],
    });

    const res = await runAdaptiveWorkspaceReelsSync(db, "ws-1", {
      requestIntervalMs: 0,
      now: new Date("2026-12-24T03:30:00.000Z"),
    });

    expect(res.ran).toBe(true);
    expect(res.state.updatedCount).toBe(2);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(insertedSnapshots).toHaveLength(2);
    expect(postUpdates.every((u) => u.patch.sync_status === "up_to_date")).toBe(true);
  });

  it("pauses on rate limit, respects Retry-After, preserves metrics, and resumes after cooldown", async () => {
    process.env.META_ACCESS_TOKEN = "test-token";
    process.env.META_IG_USER_ID = "ig-user-1";

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: { message: "Application request limit reached", code: 4 } }),
        {
          status: 403,
          headers: { "Content-Type": "application/json", "Retry-After": "120" },
        },
      ),
    );

    const { db, insertedSnapshots, postUpdates } = makeAdaptiveMockDb({
      posts: [
        {
          id: "p1",
          deal_id: "d1",
          url: "https://www.instagram.com/reel/CODE1/",
          format: "reel",
          posted_at: "2026-12-22T10:00:00Z",
          thumbnail_path: "ws/t1.jpg",
          sync_status: "scheduled",
          sync_retry_count: 0,
        },
      ],
      deals: [
        { id: "d1", campaign_id: "c1", campaign: { status: "live" }, influencer: { id: "i1", handle: "creator_rl" } },
      ],
      latestMetrics: [{ post_id: "p1", views: 12000, likes: 500, comments: 20 }],
    });

    const t0 = new Date("2026-12-24T03:30:00.000Z");
    const first = await runAdaptiveWorkspaceReelsSync(db, "ws-1", {
      requestIntervalMs: 0,
      now: t0,
    });

    expect(first.ran).toBe(true);
    expect(first.state.status).toBe("rate_limited");
    expect(first.state.rateLimitUntil).toBe("2026-12-24T03:32:00.000Z");
    expect(insertedSnapshots).toHaveLength(0); // Existing metrics preserved
    expect(postUpdates[0]?.patch.sync_status).toBe("rate_limited");

    // Attempt during cooldown must not call Instagram
    const duringCooldown = await runAdaptiveWorkspaceReelsSync(db, "ws-1", {
      requestIntervalMs: 0,
      now: new Date("2026-12-24T03:31:00.000Z"),
    });
    expect(duringCooldown.ran).toBe(false);
    expect(duringCooldown.reason).toBe("rate_limited_cooldown");

    // After cooldown expires, pending reel resumes cleanly
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          business_discovery: {
            media: {
              data: [
                {
                  permalink: "https://www.instagram.com/reel/CODE1/",
                  like_count: 1500,
                  comments_count: 45,
                  view_count: 48000,
                  timestamp: "2026-12-22T10:00:00Z",
                },
              ],
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const resumed = await runAdaptiveWorkspaceReelsSync(db, "ws-1", {
      requestIntervalMs: 0,
      now: new Date("2026-12-24T03:33:00.000Z"),
    });
    expect(resumed.ran).toBe(true);
    expect(resumed.state.status).toBe("up_to_date");
    expect(resumed.state.updatedCount).toBe(1);
    expect(insertedSnapshots).toHaveLength(1);
  });

  it("rejects unauthorized cron requests without CRON_SECRET", async () => {
    process.env.CRON_SECRET = "super-secret-cron-token";
    const res = await cronGet(new Request("http://localhost:3000/api/cron/reels-sync"));
    expect(res.status).toBe(401);
  });

  it("stops recurring sync for completed campaigns, runs final closure sync, and restores on reopen", async () => {
    process.env.META_ACCESS_TOKEN = "test-token";
    process.env.META_IG_USER_ID = "ig-user-1";

    expect(isCampaignSyncEligible("planning")).toBe(true);
    expect(isCampaignSyncEligible("live")).toBe(true);
    expect(isCampaignSyncEligible("completed")).toBe(false);
    expect(isCampaignSyncEligible("archived")).toBe(false);

    const closedDue = makeCandidate({
      id: "closed-1",
      campaignStatus: "completed",
      syncStatus: "up_to_date",
      nextSyncAt: "2026-12-20T03:30:00.000Z",
    });
    expect(isReelDueForSync(closedDue, new Date("2026-12-24T03:30:00.000Z"))).toBe(false);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          business_discovery: {
            media: {
              data: [
                {
                  permalink: "https://www.instagram.com/reel/CLOSE1/",
                  like_count: 3200,
                  comments_count: 110,
                  view_count: 85000,
                  timestamp: "2026-12-21T10:00:00Z",
                },
              ],
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const { db, insertedSnapshots, postUpdates } = makeAdaptiveMockDb({
      posts: [
        {
          id: "p-close",
          deal_id: "d-close",
          url: "https://www.instagram.com/reel/CLOSE1/",
          format: "reel",
          posted_at: "2026-12-21T10:00:00Z",
          thumbnail_path: "ws/t1.jpg",
          sync_status: "up_to_date",
          sync_retry_count: 0,
        },
      ],
      deals: [
        {
          id: "d-close",
          campaign_id: "camp-close",
          campaign: { status: "completed" },
          influencer: { id: "i1", handle: "creator_close" },
        },
      ],
      latestMetrics: [],
    });

    const now = new Date("2026-12-24T03:30:00.000Z");
    const closureRes = await handleCampaignClosureSync(db, "ws-1", "camp-close", "u1", now);
    expect(closureRes?.ran).toBe(true);
    expect(closureRes?.state.updatedCount).toBe(1);
    expect(insertedSnapshots).toHaveLength(1);
    const finalPatch = postUpdates.findLast((u) => u.id === "p-close")?.patch;
    expect(finalPatch?.sync_status).toBe("up_to_date");
    expect(finalPatch?.next_sync_at).toBeNull();

    // Reopening restores scheduled sync with age-based next_sync_at
    const reopenedCount = await handleCampaignReopenSync(db, "ws-1", "camp-close", now);
    expect(reopenedCount).toBe(1);
    const reopenPatch = postUpdates.findLast((u) => u.id === "p-close")?.patch;
    expect(reopenPatch?.sync_status).toBe("scheduled");
    expect(reopenPatch?.next_sync_at).toBe("2026-12-25T03:30:00.000Z");
  });

  it("detects missed 9 AM IST sync as sync_overdue without overwriting nextRunAt to tomorrow", async () => {
    const missedSlot = "2026-12-30T03:30:00.000Z"; // 9:00 AM IST today
    const laterToday = new Date("2026-12-30T05:15:00.000Z"); // 10:45 AM IST today

    expect(
      isSyncOverdue(
        {
          paused: false,
          status: "scheduled",
          lastRunAt: "2026-12-29T03:30:00.000Z",
          nextRunAt: missedSlot,
          totalEligible: 3,
        },
        laterToday,
      ),
    ).toBe(true);

    const { db } = makeAdaptiveMockDb({
      posts: [],
      deals: [],
      latestMetrics: [],
      settings: {
        reel_sync: {
          paused: false,
          status: "up_to_date",
          lastRunAt: "2026-12-29T03:30:00.000Z",
          lastSuccessAt: "2026-12-29T03:30:00.000Z",
          nextRunAt: missedSlot,
          rateLimitUntil: null,
          lastError: null,
          totalEligible: 2,
          processedCount: 2,
          updatedCount: 2,
          pendingCount: 0,
          failedCount: 0,
        },
      },
    });

    const overview = await getWorkspaceReelSyncOverview(db, "ws-1", laterToday);
    expect(overview.state.status).toBe("sync_overdue");
    expect(overview.state.nextRunAt).toBe(missedSlot);
  });

  it("marks partially_synced, preserves lastSuccessAt, and sets exponential backoff on retry_pending", async () => {
    const fetchMock = vi.fn().mockImplementation(async (handle: string) => {
      if (handle === "ok_creator") {
        return new Map([
          [
            "OK1",
            {
              likes: 200,
              comments: 10,
              views: 3000,
              reposts: 1,
              publishedAt: "2026-12-29T10:00:00Z",
              thumbnailUrl: null,
            },
          ],
        ]);
      }
      throw new Error("Couldn't reach Instagram right now.");
    });
    const ig = await import("@/lib/services/instagram");
    vi.spyOn(ig, "fetchCreatorMediaForReels").mockImplementation(fetchMock);

    const prevSuccess = "2026-12-29T03:30:00.000Z";
    const { db, postUpdates } = makeAdaptiveMockDb({
      posts: [
        {
          id: "p-ok",
          deal_id: "d-ok",
          url: "https://www.instagram.com/reel/OK1/",
          format: "reel",
          posted_at: "2026-12-29T10:00:00Z",
          thumbnail_path: "ws/t1.jpg",
          sync_status: "scheduled",
          sync_retry_count: 0,
        },
        {
          id: "p-fail",
          deal_id: "d-fail",
          url: "https://www.instagram.com/reel/FAIL1/",
          format: "reel",
          posted_at: "2026-12-29T10:00:00Z",
          thumbnail_path: "ws/t2.jpg",
          sync_status: "scheduled",
          sync_retry_count: 0,
        },
      ],
      deals: [
        {
          id: "d-ok",
          campaign_id: "camp-1",
          campaign: { status: "live" },
          influencer: { id: "i1", handle: "ok_creator" },
        },
        {
          id: "d-fail",
          campaign_id: "camp-1",
          campaign: { status: "live" },
          influencer: { id: "i2", handle: "fail_creator" },
        },
      ],
      latestMetrics: [],
      settings: {
        reel_sync: {
          lastSuccessAt: prevSuccess,
        },
      },
    });

    const now = new Date("2026-12-30T03:30:00.000Z");
    const res = await runAdaptiveWorkspaceReelsSync(db, "ws-1", {
      now,
      requestIntervalMs: 0,
    });

    expect(res.state.status).toBe("partially_synced");
    expect(res.state.updatedCount).toBe(1);
    expect(res.state.pendingCount).toBe(1);
    expect(res.state.lastSuccessAt).toBe(prevSuccess);

    const failPatch = postUpdates.find((u) => u.id === "p-fail")?.patch;
    expect(failPatch?.sync_status).toBe("retry_pending");
    expect(failPatch?.next_sync_at).toBe("2026-12-30T03:45:00.000Z");
  });

  it("configures Vercel Cron in vercel.json at 30 3 * * * (9:00 AM IST) for /api/cron/reels-sync", () => {
    const raw = fs.readFileSync(path.join(process.cwd(), "vercel.json"), "utf8");
    const parsed = JSON.parse(raw) as { crons?: Array<{ path: string; schedule: string }> };
    expect(parsed.crons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: "/api/cron/reels-sync",
          schedule: "30 3 * * *",
        }),
      ]),
    );
  });
});
