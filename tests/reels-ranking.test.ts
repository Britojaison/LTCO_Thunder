import { describe, expect, it } from "vitest";
import { classifyAndRankReels, type ReelItem } from "@/lib/reels-ranking";

function makeReel(overrides: Partial<ReelItem> & { id: string }): ReelItem {
  return {
    url: `https://www.instagram.com/reel/${overrides.id}/`,
    caption: null,
    postedAt: null,
    thumbnailUrl: null,
    brandId: "brand-1",
    brandName: "Acme",
    campaignId: "camp-1",
    campaignName: "Summer Launch",
    influencerId: `inf-${overrides.id}`,
    influencerName: `Creator ${overrides.id}`,
    handle: `creator_${overrides.id}`,
    views: 10_000,
    likes: 500,
    comments: 20,
    shares: 10,
    saves: 15,
    reach: 9_000,
    engagementRate: 6.0,
    ...overrides,
  };
}

describe("classifyAndRankReels", () => {
  it("ranks reels from best to worst and classifies all five quadrants using tertiles", () => {
    const items: ReelItem[] = [
      // Viral Winners (high views, high likes)
      makeReel({ id: "vw-1", views: 120_000, likes: 9_000, engagementRate: 9.5 }),
      makeReel({ id: "vw-2", views: 95_000, likes: 7_200, engagementRate: 8.8 }),
      // Reach Traps (high views, low likes)
      makeReel({ id: "rt-1", views: 100_000, likes: 400, engagementRate: 0.8 }),
      // Hidden Gems (low views, high likes)
      makeReel({ id: "hg-1", views: 12_000, likes: 6_500, engagementRate: 12.0 }),
      // Steady Baseline (mid views, mid likes)
      makeReel({ id: "sb-1", views: 45_000, likes: 2_500, engagementRate: 5.5 }),
      makeReel({ id: "sb-2", views: 42_000, likes: 2_300, engagementRate: 5.2 }),
      // Underperformers (low views, low likes)
      makeReel({ id: "up-1", views: 8_000, likes: 150, engagementRate: 1.5 }),
      makeReel({ id: "up-2", views: 5_000, likes: 90, engagementRate: 1.1 }),
    ];

    const { ranked, summaries, viewsThresholds, likesThresholds } = classifyAndRankReels(items);

    expect(viewsThresholds.method).toBe("tertiles");
    expect(likesThresholds.method).toBe("tertiles");

    // Best performer should be #1 and a Viral Winner
    expect(ranked[0].id).toBe("vw-1");
    expect(ranked[0].rank).toBe(1);
    expect(ranked[0].quadrant).toBe("viral_winners");

    // Worst performer should be last and an Underperformer
    expect(ranked[ranked.length - 1].id).toBe("up-2");
    expect(ranked[ranked.length - 1].rank).toBe(items.length);
    expect(ranked[ranked.length - 1].quadrant).toBe("underperformers");

    const byId = new Map(ranked.map((r) => [r.id, r]));
    expect(byId.get("rt-1")?.quadrant).toBe("reach_traps");
    expect(byId.get("hg-1")?.quadrant).toBe("hidden_gems");
    expect(byId.get("sb-1")?.quadrant).toBe("steady_baseline");

    const totalSummarized = summaries.reduce((sum, s) => sum + s.count, 0);
    expect(totalSummarized).toBe(items.length);
  });

  it("falls back to median classification for small datasets (< 6 reels)", () => {
    const items: ReelItem[] = [
      makeReel({ id: "a", views: 80_000, likes: 5_000, engagementRate: 7.0 }),
      makeReel({ id: "b", views: 70_000, likes: 200, engagementRate: 0.5 }),
      makeReel({ id: "c", views: 10_000, likes: 4_000, engagementRate: 10.0 }),
      makeReel({ id: "d", views: 5_000, likes: 100, engagementRate: 1.0 }),
    ];

    const { ranked, viewsThresholds, likesThresholds } = classifyAndRankReels(items);
    expect(viewsThresholds.method).toBe("median");
    expect(likesThresholds.method).toBe("median");

    const byId = new Map(ranked.map((r) => [r.id, r]));
    expect(byId.get("a")?.quadrant).toBe("viral_winners");
    expect(byId.get("b")?.quadrant).toBe("reach_traps");
    expect(byId.get("c")?.quadrant).toBe("hidden_gems");
    expect(byId.get("d")?.quadrant).toBe("underperformers");
  });

  it("handles reels with missing metrics gracefully", () => {
    const items: ReelItem[] = [
      makeReel({ id: "m1", views: null, likes: null, engagementRate: null }),
      makeReel({ id: "m2", views: 20_000, likes: 1_000, engagementRate: 5.0 }),
    ];

    const { ranked } = classifyAndRankReels(items);
    expect(ranked[0].id).toBe("m2");
    expect(ranked[1].id).toBe("m1");
    expect(ranked[1].score).toBe(0);
    expect(ranked[1].quadrant).toBe("steady_baseline");
  });

  it("recalculates scores, ranks, and quadrants when reel metrics are resynced", () => {
    const initial: ReelItem[] = [
      makeReel({ id: "r1", views: 80_000, likes: 5_000, engagementRate: 7.0 }),
      makeReel({ id: "r2", views: 70_000, likes: 200, engagementRate: 0.5 }),
      makeReel({ id: "r3", views: 10_000, likes: 4_000, engagementRate: 10.0 }),
      makeReel({ id: "r4", views: 5_000, likes: 100, engagementRate: 1.0 }),
    ];

    const before = new Map(classifyAndRankReels(initial).ranked.map((r) => [r.id, r]));
    expect(before.get("r4")?.quadrant).toBe("underperformers");
    expect(before.get("r4")?.rank).toBe(4);

    // Simulate Resync Matrix updating r4 with fresh viral Instagram metrics
    const resynced = initial.map((r) =>
      r.id === "r4" ? { ...r, views: 150_000, likes: 12_000, engagementRate: 12.5 } : r,
    );
    const after = new Map(classifyAndRankReels(resynced).ranked.map((r) => [r.id, r]));
    expect(after.get("r4")?.quadrant).toBe("viral_winners");
    expect(after.get("r4")?.rank).toBe(1);
    expect((after.get("r4")?.score ?? 0)).toBeGreaterThan(before.get("r4")?.score ?? 0);
  });
});
