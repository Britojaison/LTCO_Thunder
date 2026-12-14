import { afterEach, describe, expect, it, vi } from "vitest";
import { extractSearchKeywords, matchNichesFromQuery, parseCreatorSearchQuery, parseFollowerRange } from "@/lib/services/filters";
import { DEFAULT_NICHES } from "@/lib/services/lists";
import { discoverExternalCreatorsByNiche } from "@/lib/services/creator-discovery";
import { inferNichesFromBio } from "@/lib/services/instagram";

vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const NICHES = ["food", "fashion", "beauty", "tech", "lifestyle", "food & travel"];

describe("matchNichesFromQuery", () => {
  it("matches direct niche names and phrases like 'food influencer'", () => {
    expect(matchNichesFromQuery("food", NICHES)).toEqual(["food", "food & travel"]);
    expect(matchNichesFromQuery("food influencer", NICHES)).toEqual(["food", "food & travel"]);
    expect(matchNichesFromQuery("Food influencers", DEFAULT_NICHES)).toEqual(["food"]);
    expect(matchNichesFromQuery("Tech creators", NICHES)).toEqual(["tech"]);
    expect(extractSearchKeywords("Food influencers")).toEqual(["food"]);
  });

  it("ignores explicit @handle queries and multi-word names without matching niches", () => {
    expect(matchNichesFromQuery("@foodblogger", NICHES)).toEqual([]);
    expect(matchNichesFromQuery("https://instagram.com/foodblogger", NICHES)).toEqual([]);
    expect(matchNichesFromQuery("Sadie Sink", NICHES)).toEqual([]);
  });

  it("supports shorter 2-char prefixes when requested for live autocomplete", () => {
    expect(matchNichesFromQuery("fo", NICHES)).toEqual([]);
    expect(matchNichesFromQuery("fo", NICHES, { prefixMinLength: 2 })).toEqual(["food", "food & travel"]);
  });

  it("infers starter niche tags from Instagram creator bios", () => {
    expect(inferNichesFromBio("Coimbatore foodie & cafe explorer | recipes")).toEqual(["food"]);
    expect(inferNichesFromBio("Fashion stylist & daily skincare")).toEqual(["fashion", "beauty"]);
    expect(inferNichesFromBio(null)).toEqual([]);
  });

  it("parses follower ranges and natural-language niche/region queries", () => {
    expect(parseFollowerRange("100k+")).toEqual({ min: 100_000 });
    expect(parseFollowerRange("50k-500k")).toEqual({ min: 50_000, max: 500_000 });
    expect(parseFollowerRange("1.5L")).toEqual({ min: 150_000 });

    expect(parseCreatorSearchQuery("100k followers in gaming industry", DEFAULT_NICHES)).toEqual({
      topic: "gaming",
      matchedNiches: ["gaming"],
      region: undefined,
      followersMin: 100_000,
      followersMax: undefined,
      isStructured: true,
    });

    expect(parseCreatorSearchQuery("food creators in Chennai 50k to 200k", DEFAULT_NICHES)).toEqual({
      topic: "food",
      matchedNiches: ["food"],
      region: "chennai",
      followersMin: 50_000,
      followersMax: 200_000,
      isStructured: true,
    });

    expect(parseCreatorSearchQuery("Veronica", DEFAULT_NICHES)).toEqual({
      topic: "veronica",
      matchedNiches: [],
      region: undefined,
      followersMin: undefined,
      followersMax: undefined,
      isStructured: false,
    });
  });
});

describe("discoverExternalCreatorsByNiche", () => {
  it("excludes companies, non-humans, and off-niche accounts while enriching valid human creators", async () => {
    vi.stubEnv("META_ACCESS_TOKEN", "test-token");
    vi.stubEnv("META_IG_USER_ID", "123");

    const fetchMock = vi.fn().mockImplementation(async (input: string) => {
      if (input.includes("query.wikidata.org/sparql")) {
        return Response.json({ results: { bindings: [] } });
      }
      if (input.includes("en.wikipedia.org")) {
        return Response.json({
          query: {
            pages: {
              "1": { title: "Existing Gamer", pageprops: { wikibase_item: "Q1" } },
              "2": { title: "New Gamer", pageprops: { wikibase_item: "Q2" } },
              "3": { title: "Google", pageprops: { wikibase_item: "Q3" } },
              "4": { title: "Random Singer", pageprops: { wikibase_item: "Q4" } },
            },
          },
        });
      }
      if (input.includes("wikidata.org/w/api.php")) {
        return Response.json({
          entities: {
            Q1: {
              labels: { en: { value: "Existing Gamer" } },
              descriptions: { en: { value: "Indian gamer" } },
              claims: {
                P31: [{ mainsnak: { datavalue: { value: { id: "Q5" } } } }],
                P106: [{ mainsnak: { datavalue: { value: { id: "Q4379701" } } } }],
                P2003: [{ mainsnak: { datavalue: { value: "already_saved" } } }],
              },
            },
            Q2: {
              labels: { en: { value: "New Gamer" } },
              descriptions: { en: { value: "esports streamer" } },
              claims: {
                P31: [{ mainsnak: { datavalue: { value: { id: "Q5" } } } }],
                P106: [{ mainsnak: { datavalue: { value: { id: "Q4379701" } } } }],
                P2003: [{ mainsnak: { datavalue: { value: "new_gamer" } } }],
              },
            },
            Q3: {
              labels: { en: { value: "Google" } },
              descriptions: { en: { value: "American technology company" } },
              claims: {
                P31: [{ mainsnak: { datavalue: { value: { id: "Q4830453" } } } }],
                P2003: [{ mainsnak: { datavalue: { value: "google" } } }],
              },
            },
            Q4: {
              labels: { en: { value: "Random Singer" } },
              descriptions: { en: { value: "musician" } },
              claims: {
                P31: [{ mainsnak: { datavalue: { value: { id: "Q5" } } } }],
                P2003: [{ mainsnak: { datavalue: { value: "random_singer" } } }],
              },
            },
          },
        });
      }
      if (input.includes("random_singer")) {
        return Response.json({
          business_discovery: {
            username: "random_singer",
            name: "Random Singer",
            biography: "New single out now!",
            followers_count: 900000,
          },
        });
      }
      return Response.json({
        business_discovery: {
          username: "new_gamer",
          name: "New Gamer",
          biography: "Daily gaming streams",
          followers_count: 500000,
          profile_picture_url: "https://scontent.cdninstagram.com/gamer.jpg",
          media: { data: [{ id: "m1", like_count: 10000, comments_count: 500 }] },
        },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await discoverExternalCreatorsByNiche("gaming", new Set(["already_saved"]), { minFollowers: 100_000 });
    expect(res.source).toBe("wikimedia");
    expect(res.creators).toEqual([
      {
        handle: "new_gamer",
        name: "New Gamer",
        bio: "Daily gaming streams",
        followers: 500000,
        engagement_rate: 2.1,
        avg_reel_views: null,
        instagram_cover_url: "https://scontent.cdninstagram.com/gamer.jpg",
      },
    ]);
  });
});
