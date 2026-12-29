import { describe, expect, it, vi } from "vitest";
import { addMultiplePosts, addPost, DuplicateReelError, updatePostUrl } from "@/lib/services/posts";
import { linkImportedReelsToCampaign } from "@/lib/services/reel-discovery-import";
import { uniqueMedia } from "@/lib/reel-links";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/services/instagram", () => ({
  instagramEnabled: () => false,
  refreshSelectedReelsFromInstagram: vi.fn(),
}));

const WS_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const CAMP_ID = "44444444-4444-4444-8444-444444444444";
const DEAL_1 = "77777777-7777-4777-8777-777777777771";
const DEAL_2 = "77777777-7777-4777-8777-777777777772";

function makeInMemoryPostsDb() {
  const deals = [
    { id: DEAL_1, workspace_id: WS_ID, campaign_id: CAMP_ID, deleted_at: null, influencer: { handle: "nishita.roshnii" } },
    { id: DEAL_2, workspace_id: WS_ID, campaign_id: CAMP_ID, deleted_at: null, influencer: { handle: "other.creator" } },
  ];
  const posts: Array<{ id: string; workspace_id: string; deal_id: string; url: string; format: string; deleted_at: null }> = [];

  const db = {
    from(table: string) {
      let filterDealId = "";
      let filterPostId = "";
      let filterDealIds: string[] | null = null;
      let op: "select" | "insert" | "update" = "select";
      let payload: Record<string, unknown> | Array<Record<string, unknown>> | null = null;

      const chain: Record<string, unknown> = {
        select() {
          return chain;
        },
        insert(data: Record<string, unknown> | Array<Record<string, unknown>>) {
          op = "insert";
          payload = data;
          const items = Array.isArray(data) ? data : [data];
          for (const item of items) {
            posts.push({
              id: String(item.id),
              workspace_id: String(item.workspace_id),
              deal_id: String(item.deal_id),
              url: String(item.url),
              format: String(item.format ?? "reel"),
              deleted_at: null,
            });
          }
          return Promise.resolve({ data: items, error: null });
        },
        update(data: Record<string, unknown>) {
          op = "update";
          payload = data;
          return chain;
        },
        eq(col: string, val: string) {
          if (col === "id") {
            filterPostId = val;
            filterDealId = val;
          }
          if (col === "deal_id") filterDealId = val;
          return chain;
        },
        in(col: string, vals: string[]) {
          if (col === "deal_id") filterDealIds = vals;
          return chain;
        },
        is() {
          return chain;
        },
        maybeSingle() {
          if (table === "deals_thunder") {
            const found = deals.find((d) => d.id === filterDealId) ?? null;
            return Promise.resolve({ data: found, error: null });
          }
          if (table === "posts_thunder") {
            const found = posts.find((p) => p.id === filterPostId) ?? null;
            return Promise.resolve({ data: found, error: null });
          }
          return Promise.resolve({ data: null, error: null });
        },
        then(resolve: (val: { data: unknown; error: null }) => void) {
          if (op === "update" && table === "posts_thunder" && payload && !Array.isArray(payload)) {
            const target = posts.find((p) => p.id === filterPostId);
            if (target && typeof payload.url === "string") target.url = payload.url;
            resolve({ data: target ? [target] : [], error: null });
            return;
          }
          if (table === "deals_thunder") {
            resolve({ data: deals, error: null });
            return;
          }
          if (table === "posts_thunder") {
            const matching = filterDealIds
              ? posts.filter((p) => filterDealIds!.includes(p.deal_id))
              : posts;
            resolve({ data: matching, error: null });
            return;
          }
          resolve({ data: [], error: null });
        },
      };
      return chain;
    },
  };

  return { db: db as never, posts };
}

describe("Multiple Reels per Influencer Deal & Campaign Duplicate Prevention", () => {
  it("allows N unique Reels on a single influencer deal and blocks campaign duplicates across URL variants", async () => {
    const { db, posts } = makeInMemoryPostsDb();

    await addPost(db, WS_ID, USER_ID, DEAL_1, {
      url: "https://www.instagram.com/reel/REEL001/",
      format: "reel",
      posted_at: null,
    });
    await addPost(db, WS_ID, USER_ID, DEAL_1, {
      url: "https://www.instagram.com/reel/REEL002/?igsh=abc",
      format: "reel",
      posted_at: null,
    });

    expect(posts).toHaveLength(2);
    expect(posts.map((p) => p.url)).toEqual([
      "https://www.instagram.com/reel/REEL001/",
      "https://www.instagram.com/reel/REEL002/",
    ]);

    // Same Reel with /reels/ or tracking query on same deal -> blocked
    await expect(
      addPost(db, WS_ID, USER_ID, DEAL_1, {
        url: "https://instagram.com/reels/REEL001/?utm_source=ig_web",
        format: "reel",
        posted_at: null,
      }),
    ).rejects.toThrow("This Reel already exists in this campaign.");

    // Same Reel on another influencer in the SAME campaign -> blocked with DuplicateReelError and original influencer handle
    let caughtDup: unknown = null;
    try {
      await addPost(db, WS_ID, USER_ID, DEAL_2, {
        url: "https://www.instagram.com/reel/REEL002",
        format: "reel",
        posted_at: null,
      });
    } catch (err) {
      caughtDup = err;
    }
    expect(caughtDup).toBeInstanceOf(DuplicateReelError);
    expect((caughtDup as DuplicateReelError).duplicate).toMatchObject({
      dealId: DEAL_1,
      influencerHandle: "nishita.roshnii",
      url: "https://www.instagram.com/reel/REEL002/",
    });

    // Editing an existing Reel link blocks duplicates and allows unique updates
    await expect(
      updatePostUrl(db, WS_ID, posts[0]!.id, "https://www.instagram.com/reel/REEL002/"),
    ).rejects.toThrow("This Reel already exists in this campaign.");

    const updatedUrl = await updatePostUrl(
      db,
      WS_ID,
      posts[0]!.id,
      "https://www.instagram.com/reels/REEL001_EDIT/?igsh=xyz",
    );
    expect(updatedUrl).toBe("https://www.instagram.com/reel/REEL001_EDIT/");
  });

  it("supports batch adding multiple Reel links and skips campaign duplicates in bulk import", async () => {
    const { db, posts } = makeInMemoryPostsDb();

    const batchRes = await addMultiplePosts(db, WS_ID, USER_ID, DEAL_1, [
      "https://www.instagram.com/reel/BATCH1/",
      "https://www.instagram.com/reels/BATCH1/?igsh=dup",
      "https://www.instagram.com/reel/BATCH2/",
    ]);
    expect(batchRes.added).toBe(2);
    expect(batchRes.skippedDuplicates).toHaveLength(1);
    expect(posts).toHaveLength(2);

    // Deliverable completion counts unique Reels (2 of 3 Reels published)
    const uniqueReels = uniqueMedia(posts, (p) => p.url, (p) => p.id);
    expect(uniqueReels).toHaveLength(2);

    // Bulk import skips campaign-wide duplicates and imports remaining unique Reels
    const importRes = await linkImportedReelsToCampaign(db, WS_ID, USER_ID, [
      {
        dealId: DEAL_1,
        reelUrls: [
          "https://instagram.com/reel/BATCH1",
          "https://www.instagram.com/reel/BATCH3/?igsh=123",
        ],
      },
    ]);
    expect(importRes.linkedPosts).toBe(1);
    expect(importRes.skippedDuplicates).toEqual(["https://www.instagram.com/reel/BATCH1/"]);
    expect(posts).toHaveLength(3);
  });
});
