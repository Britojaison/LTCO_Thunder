import { afterEach, describe, expect, it, vi } from "vitest";
import {
  evaluateLocationVerification,
  scoreDiscoveredInfluencer,
  type FinderCriteria,
} from "@/lib/smart-finder-matching";
import {
  parseCandidateHandle,
  runCreatorProfileDiscovery,
  runHashtagContentDiscovery,
  saveDiscoveredInfluencers,
} from "@/lib/services/smart-finder";
import type { Db } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const baseCriteria: FinderCriteria = {
  niches: ["food"],
  city: "Bengaluru",
  state: "Karnataka",
  hashtags: ["bangalorefoodies"],
  minFollowers: 10_000,
  maxFollowers: 200_000,
  minEngagementRate: 2.0,
  minAvgReelViews: 5_000,
  limit: 10,
};

describe("parseCandidateHandle", () => {
  it("normalizes @handles, URLs, and trailing punctuation while rejecting reel/post URLs", () => {
    expect(parseCandidateHandle("  @Foodie_Blr, ")).toBe("foodie_blr");
    expect(parseCandidateHandle("https://www.instagram.com/chef.riya/?igsh=123")).toBe("chef.riya");
    expect(parseCandidateHandle("https://www.instagram.com/reel/CxYz123/")).toBeNull();
    expect(parseCandidateHandle("https://www.instagram.com/p/Abc123/")).toBeNull();
    expect(parseCandidateHandle("   ")).toBeNull();
  });
});

describe("Smart Influencer Finder matching algorithm", () => {
  it("scores a full verified match at 100 with 100% confidence", () => {
    const res = scoreDiscoveredInfluencer(
      {
        handle: "blr_eats",
        fullName: "BLR Eats",
        biography: "Food creator in Bengaluru",
        followersCount: 45_000,
        followingCount: null,
        mediaCount: 120,
        engagementRate: 4.5,
        avgReelViews: 22_000,
        nicheTags: ["food"],
        city: "Bengaluru",
        state: "Karnataka",
        matchedHashtags: ["bangalorefoodies"],
      },
      baseCriteria,
    );

    expect(res.matchScore).toBe(100);
    expect(res.confidence).toBe(100);
    expect(res.locationVerificationStatus).toBe("verified");
    expect(res.missingFields).toEqual([]);
  });

  it("never assumes location from hashtags alone and reports missing metrics transparently", () => {
    const loc = evaluateLocationVerification(
      { biography: "Lifestyle creator", city: null, state: null },
      "Bengaluru",
      "Karnataka",
    );
    expect(loc.status).toBe("unknown");

    const res = scoreDiscoveredInfluencer(
      {
        handle: "mystery_creator",
        fullName: "Mystery Creator",
        biography: "Food recipes daily",
        followersCount: null,
        followingCount: null,
        mediaCount: null,
        engagementRate: null,
        avgReelViews: null,
        nicheTags: ["food"],
        city: null,
        state: null,
        matchedHashtags: ["bangalorefoodies"],
      },
      baseCriteria,
    );

    expect(res.missingFields).toEqual([
      "engagement_rate",
      "followers",
      "location",
      "avg_reel_views",
    ]);
    expect(res.confidence).toBe(30);
  });
});

describe("Hashtag Search API (supported fields & diagnostics)", () => {
  it("uses only supported hashtag media fields across top_media and recent_media and reports media_without_usernames", async () => {
    vi.stubEnv("META_ACCESS_TOKEN", "test-token");
    vi.stubEnv("META_IG_USER_ID", "123");

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes("ig_hashtag_search")) {
        return Promise.resolve(Response.json({ data: [{ id: "ht-1" }] }));
      }
      if (url.includes("/top_media")) {
        return Promise.resolve(
          Response.json({
            data: [
              {
                id: "m1",
                caption: "Best dosa in town!",
                media_type: "VIDEO",
                media_url: "https://scontent.cdninstagram.com/m1.mp4",
                permalink: "https://www.instagram.com/reel/abc123/",
                like_count: 120,
                comments_count: 8,
              },
            ],
          }),
        );
      }
      return Promise.resolve(
        Response.json({
          data: [
            {
              id: "m2",
              caption: "Filter coffee!",
              media_type: "IMAGE",
              media_url: "https://scontent.cdninstagram.com/m2.jpg",
              permalink: "https://www.instagram.com/p/xyz789/",
              like_count: 45,
              comments_count: 3,
            },
          ],
        }),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const out = await runHashtagContentDiscovery(["#bangalorefoodies"], 10);
    expect(out.media).toHaveLength(2);
    expect(out.extractedHandles).toEqual([]);
    expect(out.outcome).toBe("media_without_usernames");
    expect(out.diagnostics[0].usernameExposed).toBe(false);

    const topMediaUrl = new URL(fetchMock.mock.calls[1][0] as string);
    expect(topMediaUrl.searchParams.get("fields")).toBe(
      "id,caption,comments_count,like_count,media_type,media_url,permalink",
    );
  });

  it("handles HTTP 200 error bodies cleanly with actual Meta error message", async () => {
    vi.stubEnv("META_ACCESS_TOKEN", "test-token");
    vi.stubEnv("META_IG_USER_ID", "123");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) => {
        if (url.includes("ig_hashtag_search")) {
          return Promise.resolve(Response.json({ data: [{ id: "ht-err" }] }));
        }
        return Promise.resolve(
          Response.json(
            { error: { code: 100, message: "(#100) Unsupported get request" } },
            { status: 200 },
          ),
        );
      }),
    );

    const out = await runHashtagContentDiscovery(["#http200err"], 10);
    expect(out.media).toEqual([]);
    expect(out.outcome).toBe("business_discovery_failed");
    expect(out.outcomeMessage).toContain("Unsupported get request");
  });

  it("tests all eight sample food/creator hashtags cleanly", async () => {
    vi.stubEnv("META_ACCESS_TOKEN", "test-token");
    vi.stubEnv("META_IG_USER_ID", "123");

    const eightTags = [
      "#bangalorefoodies_1",
      "#bangalorefoodblogger",
      "#bangalorefood",
      "#foodbloggerindia",
      "#bangalorefoodreels",
      "#bengalurufood",
      "#indianfoodblogger",
      "#karnatakafood",
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url: string) => {
        if (url.includes("ig_hashtag_search")) {
          const q = new URL(url).searchParams.get("q");
          return Promise.resolve(Response.json({ data: [{ id: `ht-${q}` }] }));
        }
        return Promise.resolve(Response.json({ data: [] }));
      }),
    );

    const out = await runHashtagContentDiscovery(eightTags, 10);
    expect(out.diagnostics).toHaveLength(8);
    expect(out.outcome).toBe("no_media_returned");
  });

  it("reports api_permission_error when Meta rejects hashtag search permissions", async () => {
    vi.stubEnv("META_ACCESS_TOKEN", "test-token");
    vi.stubEnv("META_IG_USER_ID", "123");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({ error: { code: 10, message: "Application does not have permission for this action" } }, { status: 400 }),
      ),
    );

    const out = await runHashtagContentDiscovery(["#perm_test_tag"], 10);
    expect(out.media).toEqual([]);
    expect(out.outcome).toBe("api_permission_error");
  });

  it("deduplicates manual/CSV usernames, excludes blacklisted/deleted, and stages Business Discovery profiles", async () => {
    vi.stubEnv("META_ACCESS_TOKEN", "test-token");
    vi.stubEnv("META_IG_USER_ID", "123");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          business_discovery: {
            username: "good_creator",
            name: "Good Creator",
            biography: "Food blogger in Bengaluru",
            followers_count: 35_000,
            media_count: 80,
            media: { data: [{ id: "p1", like_count: 1500, comments_count: 50, view_count: 18_000 }] },
          },
        }),
      ),
    );

    const existingQuery = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({
        data: [
          { id: "b1", handle: "blacklisted_user", is_blacklisted: true, deleted_at: null, city: null, state: null, niche_tags: [] },
          { id: "d1", handle: "deleted_user", is_blacklisted: false, deleted_at: "2026-12-01T00:00:00Z", city: null, state: null, niche_tags: [] },
        ],
        error: null,
      }),
    };
    const upsertQuery = {
      upsert: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data: {
          id: "11111111-1111-4111-8111-111111111111",
          workspace_id: "ws-1",
          instagram_username: "good_creator",
          match_score: 85,
          niche_tags: ["food"],
        },
        error: null,
      }),
    };

    const db = {
      from: vi.fn().mockImplementation((table: string) => {
        if (table === "influencers_thunder") return existingQuery;
        return upsertQuery;
      }),
    } as unknown as Db;

    const out = await runCreatorProfileDiscovery(
      db,
      "ws-1",
      ["@blacklisted_user", "@good_creator,", "https://www.instagram.com/good_creator/", "@deleted_user"],
      { niches: ["food"], city: "Bengaluru", hashtags: [], limit: 10 },
      "manual_handles",
    );

    expect(out.uniqueCandidates).toBe(1);
    expect(out.businessDiscoverySuccesses).toBe(1);
    expect(out.results).toHaveLength(1);
    expect(out.outcome).toBe("success");
  });

  it("preserves manually verified fields when saving a discovered duplicate", async () => {
    const stagedId = "11111111-1111-4111-8111-111111111111";
    const existingInfId = "22222222-2222-4222-8222-222222222222";

    const updateSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) }),
    });

    const db = {
      from: vi.fn().mockImplementation((table: string) => {
        if (table === "influencer_discovery_thunder") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({
              data: [
                {
                  id: stagedId,
                  workspace_id: "ws-1",
                  instagram_username: "existing_creator",
                  full_name: "New Name Should Not Overwrite",
                  followers_count: 50_000,
                  avg_reel_views: 15_000,
                  engagement_rate: 3.5,
                  city: "Mumbai",
                  state: "Maharashtra",
                  niche_tags: ["food"],
                  profile_picture_url: null,
                },
              ],
              error: null,
            }),
            update: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) }),
            }),
          };
        }
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          is: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({
            data: {
              id: existingInfId,
              name: "Verified Name",
              handle: "existing_creator",
              followers: 40_000,
              avg_reel_views: null,
              engagement_rate: 3.0,
              city: "Bengaluru",
              state: "Karnataka",
              niche_tags: ["food"],
              instagram_cover_url: null,
            },
            error: null,
          }),
          update: updateSpy,
        };
      }),
    } as unknown as Db;

    const res = await saveDiscoveredInfluencers(db, "ws-1", "user-1", [stagedId]);
    expect(res).toEqual({ saved: 0, updated: 1 });
    expect(updateSpy).toHaveBeenCalledWith({ avg_reel_views: 15_000 });
  });
});
