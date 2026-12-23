import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfiguredSearchProvider, type SearchProvider } from "@/lib/discovery/google-search-provider";
import { extractInstagramUsername, extractUsernamesFromSearchResults } from "@/lib/discovery/username-extractor";
import { scoreDiscoveredInfluencer, type FinderCriteria } from "@/lib/smart-finder-matching";
import {
  getDiscoveryJobWithProfiles,
  jobInputSchema,
  processDiscoveryJob,
} from "@/lib/services/discovery-jobs";
import type { Db } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ConfiguredSearchProvider", () => {
  it("degrades gracefully without scraping when no search provider env vars are configured", async () => {
    vi.stubEnv("GOOGLE_SEARCH_API_KEY", "");
    vi.stubEnv("GOOGLE_SEARCH_CX", "");
    vi.stubEnv("SERPER_API_KEY", "");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const provider = new ConfiguredSearchProvider();
    const res = await provider.search({
      niche: ["food"],
      location: "Chennai",
      limit: 10,
    });

    expect(res.available).toBe(false);
    expect(res.items).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("queries Serper API when SERPER_API_KEY is configured", async () => {
    vi.stubEnv("GOOGLE_SEARCH_API_KEY", "");
    vi.stubEnv("GOOGLE_SEARCH_CX", "");
    vi.stubEnv("SERPER_API_KEY", "serper-test-key");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            organic: [
              {
                title: "Chennai Food Guide (@chennai_eats)",
                link: "https://www.instagram.com/chennai_eats/",
                snippet: "Food & biryani reviews in Chennai",
              },
            ],
          }),
          { status: 200 },
        ),
      ),
    );

    const provider = new ConfiguredSearchProvider();
    const res = await provider.search({
      niche: ["food"],
      location: "Chennai",
      keywords: "biryani",
      limit: 5,
    });

    expect(res.available).toBe(true);
    expect(res.provider).toBe("serper");
    expect(res.items).toHaveLength(1);
    expect(res.items[0].url).toContain("instagram.com/chennai_eats");
  });
});

describe("Instagram username extraction", () => {
  it("extracts valid usernames and rejects post/reel/explore URLs", () => {
    expect(extractInstagramUsername("https://www.instagram.com/chennai_foodie/?hl=en")).toBe("chennai_foodie");
    expect(extractInstagramUsername("@madras.bites,")).toBe("madras.bites");
    expect(extractInstagramUsername("https://www.instagram.com/reel/CxYz123/")).toBeNull();
    expect(extractInstagramUsername("https://www.instagram.com/p/Abc123/")).toBeNull();
    expect(extractInstagramUsername("https://www.instagram.com/explore/tags/food/")).toBeNull();
  });

  it("deduplicates usernames extracted from search results", () => {
    const extracted = extractUsernamesFromSearchResults([
      {
        title: "Chennai Eats (@chennai_eats)",
        url: "https://www.instagram.com/chennai_eats/",
        snippet: "Best dosa in Chennai",
        source: "serper",
      },
      {
        title: "Duplicate",
        url: "https://www.instagram.com/CHENNAI_EATS/",
        snippet: "Same account",
        source: "serper",
      },
      {
        title: "Madras Bites",
        url: "https://www.instagram.com/madras_bites/",
        snippet: "Chennai food reviews",
        source: "serper",
      },
      {
        title: "Reel link",
        url: "https://www.instagram.com/reel/ABC123/",
        snippet: "Watch this reel",
        source: "serper",
      },
    ]);

    expect(extracted.map((e) => e.username)).toEqual(["chennai_eats", "madras_bites"]);
  });
});

describe("Mandatory targeting gates (Location, Followers, Niche)", () => {
  const chennaiCriteria: FinderCriteria = {
    niches: ["food"],
    city: "Chennai",
    state: "Tamil Nadu",
    keywords: "biryani",
    hashtags: ["bangalorefoodies"],
    minFollowers: 10_000,
    maxFollowers: 100_000,
    limit: 10,
  };

  it("rejects Bangalore profiles when Chennai is selected even if Bangalore hashtags were used", () => {
    const res = scoreDiscoveredInfluencer(
      {
        handle: "blr_foodie",
        fullName: "BLR Foodie",
        biography: "Food blogger in Bangalore & Indiranagar",
        followersCount: 45_000,
        followingCount: null,
        mediaCount: 120,
        engagementRate: 3.5,
        avgReelViews: 15_000,
        nicheTags: ["food"],
        city: null,
        state: null,
        matchedHashtags: ["bangalorefoodies"],
      },
      chennaiCriteria,
    );

    expect(res.eligibilityStatus).toBe("rejected");
    expect(res.rejectionReason).toMatch(/Location mismatch/i);
  });

  it("marks missing location as unverified instead of treating hashtag as location proof", () => {
    const res = scoreDiscoveredInfluencer(
      {
        handle: "mystery_chef",
        fullName: "Mystery Chef",
        biography: "Home recipes and daily reels",
        followersCount: 45_000,
        followingCount: null,
        mediaCount: 80,
        engagementRate: 3.2,
        avgReelViews: 10_000,
        nicheTags: ["food"],
        city: null,
        state: null,
        matchedHashtags: ["chennaifoodies"],
      },
      chennaiCriteria,
    );

    expect(res.eligibilityStatus).toBe("unverified");
    expect(res.locationVerificationStatus).toBe("unknown");
  });

  it("rejects profiles outside min/max follower bounds and marks missing followers as unverified", () => {
    const tooSmall = scoreDiscoveredInfluencer(
      {
        handle: "chennai_small",
        fullName: "Chennai Small",
        biography: "Chennai food & biryani lover",
        followersCount: 4_500,
        followingCount: null,
        mediaCount: 40,
        engagementRate: 4.0,
        avgReelViews: 5_000,
        nicheTags: ["food"],
        city: "Chennai",
        state: "Tamil Nadu",
        matchedHashtags: [],
      },
      chennaiCriteria,
    );
    expect(tooSmall.eligibilityStatus).toBe("rejected");
    expect(tooSmall.rejectionReason).toMatch(/below min/i);

    const missingFollowers = scoreDiscoveredInfluencer(
      {
        handle: "chennai_null",
        fullName: "Chennai Null",
        biography: "Chennai food & biryani lover",
        followersCount: null,
        followingCount: null,
        mediaCount: 40,
        engagementRate: null,
        avgReelViews: null,
        nicheTags: ["food"],
        city: "Chennai",
        state: "Tamil Nadu",
        matchedHashtags: [],
      },
      chennaiCriteria,
    );
    expect(missingFollowers.eligibilityStatus).toBe("unverified");
  });

  it("marks a verified Chennai food creator within follower bounds as eligible", () => {
    const ok = scoreDiscoveredInfluencer(
      {
        handle: "chennai_biryani",
        fullName: "Chennai Biryani",
        biography: "Exploring Chennai street food & biryani spots",
        followersCount: 45_000,
        followingCount: null,
        mediaCount: 150,
        engagementRate: 3.8,
        avgReelViews: 22_000,
        nicheTags: ["food"],
        city: "Chennai",
        state: "Tamil Nadu",
        matchedHashtags: [],
      },
      chennaiCriteria,
    );

    expect(ok.eligibilityStatus).toBe("eligible");
    expect(ok.locationVerificationStatus).toBe("verified");
    expect(ok.rejectionReason).toBeNull();
  });

  it("validates minFollowers <= maxFollowers in jobInputSchema", () => {
    const bad = jobInputSchema.safeParse({ minFollowers: 100_000, maxFollowers: 10_000 });
    expect(bad.success).toBe(false);
  });

  it("supports >15 hashtags via deduplication and batching without array-limit failure", () => {
    const tags = Array.from({ length: 18 }, (_, i) => `#foodtag${i + 1}`).concat(["#foodtag1", "#FoodTag2"]);
    const ok = jobInputSchema.safeParse({ niches: ["food"], hashtags: tags, limit: 25 });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.hashtags).toHaveLength(18);
    }
  });
});

describe("processDiscoveryJob and workspace isolation", () => {
  it("runs discovery job with SearchProvider, tracks progress, and isolates jobs by workspace", async () => {
    const wsA = "11111111-1111-4111-8111-111111111111";
    const wsB = "22222222-2222-4222-8222-222222222222";
    const jobId = "33333333-3333-4333-8333-333333333333";

    vi.stubEnv("META_ACCESS_TOKEN", "test-token");
    vi.stubEnv("META_IG_USER_ID", "17841400000000000");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (url: string) => {
        if (url.includes("business_discovery.username(chennai_eats)")) {
          return new Response(
            JSON.stringify({
              business_discovery: {
                id: "1784140111",
                username: "chennai_eats",
                name: "Chennai Eats",
                biography: "Food & restaurant reviews in Chennai",
                followers_count: 52_000,
                media_count: 140,
                profile_picture_url: "https://cdn.example.com/chennai_eats.jpg",
                media: { data: [{ id: "m1", like_count: 1200, comments_count: 40, media_type: "VIDEO" }] },
              },
            }),
            { status: 200 },
          );
        }
        if (url.includes("business_discovery.username(personal_user)")) {
          return new Response(
            JSON.stringify({
              error: {
                code: 110,
                error_subcode: 2207013,
                message: "Invalid user id",
              },
            }),
            { status: 400 },
          );
        }
        return new Response(JSON.stringify({ error: { message: "Not found" } }), { status: 400 });
      }),
    );

    const jobUpdates: Record<string, unknown>[] = [];
    const upsertedProfiles: Record<string, unknown>[] = [];

    const mockDb = {
      from: (table: string) => {
        if (table === "discovery_jobs") {
          return {
            update: (patch: Record<string, unknown>) => {
              jobUpdates.push(patch);
              const singleResult = {
                data: {
                  id: jobId,
                  workspace_id: wsA,
                  created_by: "user-1",
                  niche: ["food"],
                  location: "Chennai",
                  keywords: null,
                  min_followers: 10_000,
                  max_followers: 100_000,
                  ...patch,
                },
                error: null,
              };
              return {
                eq: () => ({
                  eq: () => ({
                    then: (resolve: (v: unknown) => void) => resolve({ data: null, error: null }),
                    select: () => ({
                      single: async () => singleResult,
                    }),
                  }),
                }),
              };
            },
            select: () => ({
              eq: (_col: string, val: string) => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: val === wsA ? { id: jobId, workspace_id: wsA, status: "completed" } : null,
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "influencers_thunder") {
          return {
            select: () => ({
              eq: () => ({
                limit: async () => ({
                  data: [
                    {
                      id: "inf-1",
                      handle: "chennai_eats",
                      is_blacklisted: false,
                      deleted_at: null,
                      city: "Chennai",
                      state: "Tamil Nadu",
                      niche_tags: ["food"],
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "discovered_profiles") {
          return {
            upsert: (payload: Record<string, unknown>) => {
              upsertedProfiles.push(payload);
              return {
                select: () => ({
                  single: async () => ({ data: { id: "44444444-4444-4444-8444-444444444444" }, error: null }),
                }),
              };
            },
          };
        }
        if (table === "discovery_job_profiles") {
          return {
            upsert: async () => ({ data: null, error: null }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    } as unknown as Db;

    const fakeSearchProvider: SearchProvider = {
      name: "test-search",
      isConfigured: () => true,
      search: async () => ({
        available: true,
        provider: "test-search",
        items: [
          {
            title: "Chennai Eats (@chennai_eats)",
            url: "https://www.instagram.com/chennai_eats/",
            snippet: "Chennai food reviews",
            source: "google_cse",
          },
          {
            title: "Personal Account",
            url: "https://www.instagram.com/personal_user/",
            snippet: "Personal blog",
            source: "google_cse",
          },
        ],
      }),
    };

    const result = await processDiscoveryJob(
      mockDb,
      wsA,
      jobId,
      {
        niches: ["food"],
        city: "Chennai",
        minFollowers: 10_000,
        maxFollowers: 100_000,
        limit: 5,
      },
      fakeSearchProvider,
    );

    expect(result.status).toBe("completed");
    expect(result.eligible_count).toBe(1);
    expect(upsertedProfiles).toHaveLength(2);
    expect(upsertedProfiles[0].instagram_username).toBe("chennai_eats");
    expect(upsertedProfiles[0].instagram_account_id).toBe("1784140111");
    expect(upsertedProfiles[0].verification_status).toBe("verified");
    expect(upsertedProfiles[1].instagram_username).toBe("personal_user");
    expect(upsertedProfiles[1].instagram_account_id).toBeNull();
    expect(upsertedProfiles[1].verification_status).toBe("ineligible");
    expect(jobUpdates.some((u) => u.status === "running")).toBe(true);

    // Cross-workspace isolation check
    await expect(getDiscoveryJobWithProfiles(mockDb, wsB, jobId)).rejects.toThrow("Discovery job not found.");
  });
});
