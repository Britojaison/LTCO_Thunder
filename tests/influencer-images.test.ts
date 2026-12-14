import { afterEach, describe, expect, it, vi } from "vitest";
import { cacheInstagramCoverImage, lookupProfile, refreshInfluencerFromInstagram } from "@/lib/services/instagram";
import { loadCreatorCardImages } from "@/lib/services/influencers";
import { extractInstagramSearchHandle, isMetaImageExpired } from "@/lib/reel-links";
import type { Db } from "@/lib/supabase/server";

vi.mock("server-only", () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const savedThumbnail = "https://scontent.cdninstagram.com/saved.jpg?signature=example";
const profilePicture = "https://scontent.cdninstagram.com/profile.jpg?signature=example";
const samplePost = "https://www.instagram.com/reel/saved_1/";

function mockDiscovery() {
  vi.stubEnv("META_ACCESS_TOKEN", "test-token");
  vi.stubEnv("META_IG_USER_ID", "123");
  const fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json({
    business_discovery: {
      username: "creator",
      followers_count: 2000,
      media: {
        data: [
          { id: "1", media_type: "VIDEO", media_url: "https://scontent.cdninstagram.com/ignored.mp4" },
          { id: "2", media_type: "IMAGE", media_url: "https://example.test/untrusted.jpg" },
          { id: "3", media_type: "IMAGE", media_url: "https://scontent.cdninstagram.com/recent.jpg" },
          { id: "4", media_type: "VIDEO", permalink: samplePost, thumbnail_url: savedThumbnail, view_count: 1000 },
        ],
      },
    },
  })));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function query(response: object) {
  const chain = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue(response),
    then: (resolve: (value: object) => unknown) => Promise.resolve(response).then(resolve),
  };
  return chain;
}

describe("Influencer card images", () => {
  it("prefers a saved sample post and still calculates Instagram metrics", async () => {
    const fetch = mockDiscovery();
    const result = await lookupProfile("creator", [samplePost + "?igsh=test"]);
    expect(result).toMatchObject({ instagram_cover_url: savedThumbnail, followers: 2000, avg_reel_views: 1000 });
    expect(new URL(fetch.mock.calls[0][0]).searchParams.get("fields")).toContain("media_type,media_url,thumbnail_url");
  });

  it("ignores video URLs and untrusted image origins when choosing a recent cover", async () => {
    mockDiscovery();
    const result = await lookupProfile("creator", []);
    expect(result.instagram_cover_url).toBe("https://scontent.cdninstagram.com/recent.jpg");
  });

  it("saves the profile picture when Instagram returns one without any posts", async () => {
    const fetch = mockDiscovery();
    fetch.mockResolvedValueOnce(Response.json({ business_discovery: {
      username: "creator", followers_count: 2000, profile_picture_url: profilePicture,
    } }));
    const read = query({ data: { handle: "creator", sample_posts: [] }, error: null });
    const saved = query({ data: { id: "creator-id" }, error: null });
    const db = { from: vi.fn().mockReturnValueOnce(read).mockReturnValueOnce(saved) } as unknown as Db;
    expect(await refreshInfluencerFromInstagram(db, "workspace", "creator-id")).toMatchObject({
      instagram_cover_url: profilePicture, imageStatus: "updated",
    });
    expect(saved.update).toHaveBeenCalledWith(expect.objectContaining({ instagram_cover_url: profilePicture }));
    expect(new URL(fetch.mock.calls[0][0]).searchParams.get("fields")).toContain("profile_picture_url");
  });

  it("retries with post images when Meta rejects the optional profile picture field", async () => {
    const fetch = mockDiscovery();
    fetch.mockResolvedValueOnce(Response.json({
      error: { code: 100, message: "Field profile_picture_url does not exist." },
    }, { status: 400 }));
    const result = await lookupProfile("creator", [samplePost]);
    expect(result.instagram_cover_url).toBe(savedThumbnail);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(new URL(fetch.mock.calls[1][0]).searchParams.get("fields")).not.toContain("profile_picture_url");
  });

  it("keeps a saved cover when Instagram returns metrics without an image", async () => {
    const fetch = mockDiscovery();
    fetch.mockResolvedValueOnce(Response.json({ business_discovery: { username: "creator", followers_count: 2000 } }));
    const read = query({ data: { handle: "creator", sample_posts: [], instagram_cover_url: savedThumbnail }, error: null });
    const saved = query({ data: { id: "creator-id" }, error: null });
    const db = { from: vi.fn().mockReturnValueOnce(read).mockReturnValueOnce(saved) } as unknown as Db;
    const result = await refreshInfluencerFromInstagram(db, "workspace", "creator-id");
    expect(result.imageStatus).toBe("kept");
    expect(saved.update.mock.calls[0][0]).not.toHaveProperty("instagram_cover_url");
  });

  it("reports a missing images migration while retaining metrics refresh", async () => {
    const fetch = mockDiscovery();
    const missingColumn = query({ data: null, error: { code: "42703", message: "Missing instagram_cover_url column" } });
    const read = query({ data: { handle: "creator", sample_posts: [samplePost] }, error: null });
    const saved = query({ data: { id: "creator-id" }, error: null });
    const db = { from: vi.fn().mockReturnValueOnce(missingColumn).mockReturnValueOnce(read).mockReturnValueOnce(saved) } as unknown as Db;
    const result = await refreshInfluencerFromInstagram(db, "workspace", "creator-id");
    expect(result.imageStatus).toBe("migration_required");
    expect(saved.update).toHaveBeenCalledWith(expect.objectContaining({ followers: 2000 }));
    expect(saved.update.mock.calls[0][0]).not.toHaveProperty("instagram_cover_url");
    expect(new URL(fetch.mock.calls[0][0]).searchParams.get("fields")).not.toContain("profile_picture_url");
  });

  it("retains the metrics if the image write encounters an older schema", async () => {
    mockDiscovery();
    const read = query({ data: { handle: "creator", sample_posts: [samplePost] }, error: null });
    const oldSchema = query({ data: null, error: { code: "PGRST204", message: "Missing instagram_cover_url column" } });
    const saved = query({ data: { id: "creator-id" }, error: null });
    const db = { from: vi.fn().mockReturnValueOnce(read).mockReturnValueOnce(oldSchema).mockReturnValueOnce(saved) } as unknown as Db;
    const result = await refreshInfluencerFromInstagram(db, "workspace", "creator-id");
    expect(oldSchema.update).toHaveBeenCalledWith(expect.objectContaining({ instagram_cover_url: savedThumbnail, followers: 2000 }));
    expect(saved.update.mock.calls[0][0]).not.toHaveProperty("instagram_cover_url");
    expect(saved.eq).toHaveBeenCalledWith("handle", "creator");
    expect(result.instagram_cover_url).toBeUndefined();
    expect(result.imageStatus).toBe("migration_required");
  });

  it("does not sign a portrait outside the matching workspace and creator path", async () => {
    const own = "workspace/influencers/first/portrait.jpg";
    const read = query({
      data: [
        { id: "first", portrait_path: own, instagram_cover_url: savedThumbnail },
        { id: "second", portrait_path: own, instagram_cover_url: "https://example.test/bad.jpg" },
      ],
      error: null,
    });
    const url = "https://example.supabase.co/storage/v1/object/sign/thunder-files/portrait.jpg?token=test";
    const createSignedUrls = vi.fn().mockResolvedValue({ data: [{ path: own, signedUrl: url }] });
    const db = { from: () => read, storage: { from: () => ({ createSignedUrls }) } } as unknown as Db;
    expect(await loadCreatorCardImages(db, "workspace", ["first", "second"])).toEqual({
      first: { portrait: url, instagram: savedThumbnail },
      second: {},
    });
    expect(createSignedUrls).toHaveBeenCalledWith([own], 3600);
  });

  it("drops expired Meta CDN cover URLs so CreatorImage can refresh from the cover cache route", async () => {
    const pastOe = Math.floor((Date.now() - 60_000) / 1000).toString(16);
    const futureOe = Math.floor((Date.now() + 3_600_000) / 1000).toString(16);
    const expiredUrl = `https://scontent.cdninstagram.com/old.jpg?oe=${pastOe}`;
    const validUrl = `https://scontent.cdninstagram.com/fresh.jpg?oe=${futureOe}`;
    expect(isMetaImageExpired(expiredUrl)).toBe(true);
    expect(isMetaImageExpired(validUrl)).toBe(false);

    const read = query({
      data: [
        { id: "expired", portrait_path: null, instagram_cover_url: expiredUrl },
        { id: "fresh", portrait_path: null, instagram_cover_url: validUrl },
      ],
      error: null,
    });
    const db = { from: () => read, storage: { from: () => ({ createSignedUrls: vi.fn() }) } } as unknown as Db;
    expect(await loadCreatorCardImages(db, "workspace", ["expired", "fresh"])).toEqual({
      expired: {},
      fresh: { instagram: validUrl },
    });
  });

  it("downloads and persists valid Instagram cover images into workspace storage", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(bytes, {
      status: 200,
      headers: { "content-type": "image/jpeg" },
    })));
    const upload = vi.fn().mockResolvedValue({ data: { path: "workspace/influencers/creator-1/ig-cover" }, error: null });
    const db = { storage: { from: vi.fn().mockReturnValue({ upload }) } } as unknown as Db;

    const cached = await cacheInstagramCoverImage(db, "workspace", "creator-1", savedThumbnail);
    expect(cached?.contentType).toBe("image/jpeg");
    expect(upload).toHaveBeenCalledWith(
      "workspace/influencers/creator-1/ig-cover",
      expect.any(ArrayBuffer),
      { contentType: "image/jpeg", upsert: true },
    );
  });

  it("extracts valid explicit or bare Instagram handles from search queries", () => {
    expect(extractInstagramSearchHandle("@sadiesink_")).toEqual({ handle: "sadiesink_", explicit: true });
    expect(extractInstagramSearchHandle("https://www.instagram.com/Virat.Kohli/")).toEqual({ handle: "virat.kohli", explicit: true });
    expect(extractInstagramSearchHandle("the_coimbatore_finds")).toEqual({ handle: "the_coimbatore_finds", explicit: false });
    expect(extractInstagramSearchHandle("Sadie Sink")).toBeNull();
    expect(extractInstagramSearchHandle("a")).toBeNull();
    expect(extractInstagramSearchHandle("https://instagram.com/reel")).toBeNull();
  });
});
