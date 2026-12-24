import { afterEach, describe, expect, it, vi } from "vitest";
import {
  extractReelLinksFromRow,
  extractReelLinksFromText,
} from "@/lib/import/reel-extractor";
import type { ExistingInfluencerSnapshot } from "@/lib/import/pipeline";

vi.mock("server-only", () => ({}));

import {
  enrichRowsWithReelCreators,
  findExistingInfluencerByIg,
  linkImportedReelsToCampaign,
} from "@/lib/services/reel-discovery-import";
import * as instagramService from "@/lib/services/instagram";

function makeExisting(
  overrides: Partial<ExistingInfluencerSnapshot> & { id: string; name: string },
): ExistingInfluencerSnapshot {
  return {
    handle: null,
    profile_url: null,
    youtube_channel_name: null,
    youtube_handle: null,
    youtube_channel_url: null,
    youtube_subscribers: null,
    facebook_profile_url: null,
    other_profiles: [],
    platform_account_ids: {},
    email: null,
    phone: null,
    whatsapp: null,
    followers: null,
    avg_reel_views: null,
    avg_likes: null,
    avg_comments: null,
    engagement_rate: null,
    niche_tags: [],
    subcategory: null,
    bio: null,
    city: null,
    state: null,
    country: null,
    languages: [],
    gender: null,
    age_group: null,
    content_styles: [],
    formats: [],
    rate_reel: null,
    rate_story: null,
    rate_carousel: null,
    rate_youtube_video: null,
    rate_collab: null,
    rate_currency: null,
    open_to_barter: false,
    gst_registered: null,
    manager_name: null,
    manager_contact: null,
    negotiation_notes: null,
    tags: [],
    sample_posts: [],
    custom_fields: undefined,
    enrichment_required: false,
    platform_tiers: {},
    updated_at: undefined,
    ...overrides,
  };
}

describe("Universal Reel Discovery & Import", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("extracts and deduplicates valid Instagram Reel links from pasted text and spreadsheet rows", () => {
    const pasted = `
      Check out https://www.instagram.com/creator_one/reel/ABC123xyz/
      and https://instagram.com/reel/ABC123xyz/?igsh=123
      plus https://www.instagram.com/reel/DEF456uvw/
    `;
    const links = extractReelLinksFromText(pasted);
    expect(links).toHaveLength(2);
    expect(links[0]).toMatchObject({ code: "ABC123xyz", handleInUrl: "creator_one" });
    expect(links[1]).toMatchObject({ code: "DEF456uvw", handleInUrl: null });

    const rowLinks = extractReelLinksFromRow({
      "Deliverable Link": "https://www.instagram.com/reel/XYZ999/",
      Notes: "Submitted via Google Form",
    });
    expect(rowLinks).toHaveLength(1);
    expect(rowLinks[0].code).toBe("XYZ999");
  });

  it("prefers Instagram Account ID over handle when matching existing workspace influencers", () => {
    const existing = [
      makeExisting({
        id: "inf-by-id",
        name: "Priya Sharma",
        handle: "old_priya_handle",
        platform_account_ids: { instagram: "17841400999" },
      }),
      makeExisting({
        id: "inf-by-handle",
        name: "Other Creator",
        handle: "priya_new",
      }),
    ];

    const matched = findExistingInfluencerByIg(existing, "priya_new", "17841400999");
    expect(matched?.id).toBe("inf-by-id");
  });

  it("discovers new creators once per handle, reuses existing influencers, and flags unidentifiable reels", async () => {
    const existing = [
      makeExisting({
        id: "inf-1",
        name: "Existing Creator",
        handle: "existing_creator",
        rate_reel: 25000,
      }),
    ];

    const lookupSpy = vi.spyOn(instagramService, "lookupProfile").mockResolvedValue({
      instagram_account_id: "17841499999",
      handle: "new_creator",
      name: "New Creator",
      bio: "Bangalore food & lifestyle creator",
      followers: 85000,
      media_count: 120,
      engagement_rate: 4.5,
      posts_sampled: 12,
      avg_reel_views: 32000,
      reels_sampled: 8,
    });

    // Mock OG fetch for row 4 (no handle in URL -> unidentifiable)
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("<html><head><title>Instagram</title></head></html>", {
        status: 200,
        headers: { "Content-Type": "text/html" },
      }),
    );

    const rows = [
      { "Reel URL": "https://www.instagram.com/existing_creator/reel/R1/" },
      { "Reel URL": "https://www.instagram.com/new_creator/reel/R2/" },
      { "Reel URL": "https://www.instagram.com/new_creator/reel/R3/" },
      { "Reel URL": "https://www.instagram.com/reel/UNKNOWN1/" },
    ];

    const res = await enrichRowsWithReelCreators(rows, { "Reel URL": "sample_posts" }, existing);

    // lookupProfile called only ONCE for new_creator (despite 2 reels R2 & R3), and 0 times for existing_creator
    expect(lookupSpy).toHaveBeenCalledTimes(1);
    expect(res.discoveredCreators).toBe(1);
    expect(res.enrichedRows[0].__thunder_handle).toBe("existing_creator");
    expect(res.enrichedRows[0].__thunder_name).toBe("Existing Creator");
    expect(res.enrichedRows[1].__thunder_handle).toBe("new_creator");
    expect(res.enrichedRows[1].__thunder_followers).toBe("85000");
    expect(res.enrichedRows[1].__thunder_ig_id).toBe("17841499999");
    expect(res.unresolvedReelRows).toEqual([4]);
  });

  it("links imported Reels to campaign deals without duplicating existing shortcodes", async () => {
    const inserted: Array<Record<string, unknown>> = [];
    const mockDb = {
      from(table: string) {
        const chain = {
          select() {
            return chain;
          },
          eq() {
            return chain;
          },
          in() {
            return chain;
          },
          is() {
            return chain;
          },
          then(resolve: (v: { data: unknown; error: null }) => void) {
            if (table === "posts_thunder") {
              resolve({
                data: [
                  {
                    id: "existing-p1",
                    deal_id: "deal-1",
                    url: "https://www.instagram.com/reel/R1/",
                  },
                ],
                error: null,
              });
            } else {
              resolve({ data: [], error: null });
            }
          },
          insert(rows: Array<Record<string, unknown>>) {
            inserted.push(...rows);
            return Promise.resolve({ error: null });
          },
        };
        return chain;
      },
    } as never;

    const res = await linkImportedReelsToCampaign(mockDb, "ws-1", "user-1", [
      {
        dealId: "deal-1",
        reelUrls: [
          "https://www.instagram.com/reel/R1/",
          "https://www.instagram.com/reel/R2/",
          "https://www.instagram.com/reel/R2/?utm_source=ig",
        ],
      },
    ]);

    expect(res.linkedPosts).toBe(1);
    expect(inserted).toHaveLength(1);
    expect(inserted[0].url).toBe("https://www.instagram.com/reel/R2/");
  });
});
