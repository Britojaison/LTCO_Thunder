import { z } from "zod";
import type { Db } from "@/lib/supabase/server";
import { ServiceError, fromDb, isMissingColumn } from "./errors";
import { BUCKET, uploadImage } from "./storage";
import { METRIC_KEYS, type Metrics } from "./metrics";
import { applyMetricOverrides, loadOverridesByPost } from "./metric-overrides";
import { listDeals } from "./deals";
import { canonicalMediaUrl, httpsImageUrl, instagramPostLink } from "@/lib/reel-links";

/** Posts (per deal) and their 24h / 7d / 30d metric snapshots. */

export const POST_FORMATS = ["reel", "story", "carousel", "collab", "static"] as const;
export const SNAPSHOT_POINTS = ["24h", "7d", "30d", "adhoc"] as const;
export type SnapshotPoint = (typeof SNAPSHOT_POINTS)[number];

export type Snapshot = Metrics & { id: string; snapshot_point: SnapshotPoint; captured_at: string; screenshot_paths: string[] };
export type Post = {
  id: string; url: string; format: string; posted_at: string | null; caption: string | null;
  thumbnail_path: string | null; thumbnailUrl?: string;
  snapshots: Snapshot[];
};
type PostRow = Omit<Post, "snapshots" | "thumbnailUrl"> & { thumbnail_url?: string | null };

const SNAP_COLS = `id, post_id, snapshot_point, captured_at, screenshot_paths, ${METRIC_KEYS.join(", ")}`;

export async function listPosts(db: Db, workspaceId: string, dealId: string): Promise<Post[]> {
  const postColumns = "id, url, format, posted_at, caption, thumbnail_path";
  const load = (columns: string) =>
    db.from("posts_thunder").select(columns).eq("workspace_id", workspaceId).eq("deal_id", dealId)
      .is("deleted_at", null).order("posted_at", { ascending: true, nullsFirst: false }).overrideTypes<PostRow[], { merge: false }>();
  const current = await load(`${postColumns}, thumbnail_url`);
  const { data: posts, error } = isMissingColumn(current.error, "thumbnail_url") ? await load(postColumns) : current;
  fromDb(error, "Loading posts");
  const ids = (posts ?? []).map((p) => p.id);
  const snaps = ids.length
    ? await db.from("metric_snapshots_thunder").select(SNAP_COLS).eq("workspace_id", workspaceId).in("post_id", ids).order("captured_at")
    : { data: [], error: null };
  fromDb(snaps.error, "Loading metrics");
  const byPost = new Map<string, Snapshot[]>();
  for (const s of (snaps.data ?? []) as unknown as (Snapshot & { post_id: string })[]) {
    byPost.set(s.post_id, [...(byPost.get(s.post_id) ?? []), s]);
  }
  return (posts ?? []).map(({ thumbnail_url, ...p }) => ({
    ...p, thumbnailUrl: httpsImageUrl(thumbnail_url), snapshots: byPost.get(p.id) ?? [],
  }));
}

/** Latest snapshot of a post (most recently captured), or null. */
export function latestSnapshot(post: Post): Snapshot | null {
  return post.snapshots.reduce<Snapshot | null>((best, s) => (!best || s.captured_at >= best.captured_at ? s : best), null);
}

export const postInput = z.object({
  url: z.url("Paste the post link").refine((u) => /^https?:\/\/(www\.)?instagram\.com\//i.test(u), "Use an instagram.com post link"),
  format: z.enum(POST_FORMATS),
  posted_at: z.preprocess((v) => (v === "" || v === undefined ? null : v), z.string().nullable()),
  caption: z.preprocess((v) => (v === "" ? null : v), z.string().trim().max(2200).nullable()).optional(),
});

type ThumbnailInput = { url: string; file: File | null; remove: boolean };
type ThumbnailPatch = { thumbnail_url?: string | null; thumbnail_path?: string | null };

async function prepareThumbnail(db: Db, workspaceId: string, input: ThumbnailInput): Promise<ThumbnailPatch> {
  if (input.remove) return { thumbnail_url: null, thumbnail_path: null };
  if (input.file) {
    if (!["image/png", "image/jpeg", "image/webp"].includes(input.file.type) || input.file.size > 900_000) {
      throw new ServiceError("Choose a PNG, JPG or WebP thumbnail under 900 KB.", "validation");
    }
    const path = await uploadImage(db, workspaceId, "reel-thumbnails", crypto.randomUUID(), input.file);
    return { thumbnail_url: null, thumbnail_path: path };
  }
  const url = httpsImageUrl(input.url.trim());
  if (input.url.trim() && !url) throw new ServiceError("Enter a valid HTTPS image URL.", "validation");
  return url ? { thumbnail_url: url, thumbnail_path: null } : {};
}

async function writeWithThumbnail<T extends { error: { message: string; code?: string } | null }>(
  image: ThumbnailPatch, write: (fields: ThumbnailPatch) => PromiseLike<T>,
) {
  const result = await write(image);
  if (image.thumbnail_url === null && isMissingColumn(result.error, "thumbnail_url")) {
    return write({ thumbnail_path: image.thumbnail_path });
  }
  return result;
}

function checkThumbnailWrite(error: { message: string; code?: string } | null, label: string) {
  if (isMissingColumn(error, "thumbnail_url")) {
    throw new ServiceError("Apply database migration 20261130000020 to save thumbnail URLs. You can still upload a thumbnail.", "validation");
  }
  fromDb(error, label);
}

export type AddPostSyncStatus = {
  status: "synced" | "pending" | "unavailable" | "not_applicable";
  reason?: string;
};

export type DuplicateCampaignPostInfo = {
  postId: string;
  dealId: string;
  campaignId: string | null;
  url: string;
  influencerHandle: string | null;
  influencerName: string | null;
};

export class DuplicateReelError extends ServiceError {
  duplicate: DuplicateCampaignPostInfo;
  constructor(message: string, duplicate: DuplicateCampaignPostInfo) {
    super(message, "validation");
    this.duplicate = duplicate;
  }
}

async function findCampaignDuplicatePost(
  db: Db,
  workspaceId: string,
  dealId: string,
  rawUrl: string,
  excludePostId?: string,
): Promise<DuplicateCampaignPostInfo | null> {
  const canonical = canonicalMediaUrl(rawUrl) ?? rawUrl;
  const code = instagramPostLink(canonical)?.code;

  const { data: deal } = await db
    .from("deals_thunder")
    .select("campaign_id")
    .eq("workspace_id", workspaceId)
    .eq("id", dealId)
    .is("deleted_at", null)
    .maybeSingle();

  const campaignId = (deal as { campaign_id?: string } | null)?.campaign_id ?? null;
  let dealIds = [dealId];
  const dealMetaMap = new Map<string, { handle: string | null; name: string | null }>();

  if (campaignId) {
    const { data: campDeals } = await db
      .from("deals_thunder")
      .select("id, influencer:influencers_thunder(handle, name)")
      .eq("workspace_id", workspaceId)
      .eq("campaign_id", campaignId)
      .is("deleted_at", null);
    const ids: string[] = [];
    for (const d of (campDeals ?? []) as Array<{
      id: string;
      influencer?: { handle?: string | null; name?: string | null } | { handle?: string | null; name?: string | null }[] | null;
    }>) {
      if (!d.id) continue;
      ids.push(d.id);
      const inf = Array.isArray(d.influencer) ? d.influencer[0] : d.influencer;
      dealMetaMap.set(d.id, {
        handle: inf?.handle ?? null,
        name: inf?.name ?? null,
      });
    }
    if (ids.length > 0) dealIds = ids;
  }

  const { data: existingPosts } = await db
    .from("posts_thunder")
    .select("id, deal_id, url")
    .eq("workspace_id", workspaceId)
    .in("deal_id", dealIds)
    .is("deleted_at", null);

  for (const row of (existingPosts ?? []) as Array<{ id: string; deal_id?: string; url: string }>) {
    if (excludePostId && row.id === excludePostId) continue;
    const rowCode = instagramPostLink(row.url)?.code;
    const rowCanonical = canonicalMediaUrl(row.url) ?? row.url;
    if ((code && rowCode && rowCode === code) || rowCanonical === canonical) {
      const matchedDealId = row.deal_id ?? dealId;
      const meta = dealMetaMap.get(matchedDealId);
      return {
        postId: row.id,
        dealId: matchedDealId,
        campaignId,
        url: rowCanonical,
        influencerHandle: meta?.handle ?? null,
        influencerName: meta?.name ?? null,
      };
    }
  }
  return null;
}

export async function addPost(
  db: Db,
  workspaceId: string,
  userId: string,
  dealId: string,
  input: unknown,
  thumbnail?: ThumbnailInput,
): Promise<{ postId: string; sync: AddPostSyncStatus }> {
  const p = postInput.safeParse(input);
  if (!p.success) throw new ServiceError(p.error.issues[0].message, "validation");

  const duplicate = await findCampaignDuplicatePost(db, workspaceId, dealId, p.data.url);
  if (duplicate) {
    throw new DuplicateReelError("This Reel already exists in this campaign.", duplicate);
  }

  const postedAt = p.data.posted_at ? toIstTimestamp(p.data.posted_at) : null;
  const image = thumbnail ? await prepareThumbnail(db, workspaceId, thumbnail) : {};
  const postId = crypto.randomUUID();
  let resolvedPath: string | null = null;
  if (!image.thumbnail_path && !image.thumbnail_url && p.data.format !== "story") {
    try {
      const { data: deal } = await db
        .from("deals_thunder")
        .select("influencer:influencers_thunder(handle)")
        .eq("workspace_id", workspaceId)
        .eq("id", dealId)
        .maybeSingle();
      const inf = deal?.influencer as unknown as { handle?: string | null } | { handle?: string | null }[] | null;
      const handle = (Array.isArray(inf) ? inf[0]?.handle : inf?.handle) ?? undefined;
      const { resolveReelThumbnail, cacheReelThumbnailToStorage } = await import("./reel-thumbnails");
      const thumbUrl = await resolveReelThumbnail(p.data.url, handle);
      if (thumbUrl) {
        resolvedPath = await cacheReelThumbnailToStorage(db, workspaceId, postId, thumbUrl);
        if (resolvedPath) image.thumbnail_path = resolvedPath;
      }
    } catch {
      // Best-effort thumbnail lookup should never block adding a post
    }
  }
  const { error } = await writeWithThumbnail(image, (fields) => db.from("posts_thunder").insert({
    id: postId, workspace_id: workspaceId, deal_id: dealId, url: canonicalMediaUrl(p.data.url), format: p.data.format,
    posted_at: postedAt, caption: p.data.caption ?? null, created_by: userId, ...fields,
  }));
  if (error && image.thumbnail_path) await db.storage.from(BUCKET).remove([image.thumbnail_path]);
  if (error?.code === "23505") {
    throw new ServiceError("This Reel already exists in this campaign.", "validation");
  }
  checkThumbnailWrite(error, "Saving post");
  // First post sets the deal's posting date if it wasn't set.
  if (postedAt) {
    await db.from("deals_thunder").update({ posting_date: postedAt.slice(0, 10) })
      .eq("workspace_id", workspaceId).eq("id", dealId).is("posting_date", null);
  }

  let sync: AddPostSyncStatus = { status: p.data.format === "story" ? "not_applicable" : "pending" };

  // Best-effort initial metric fetch for newly added public Reels with bounded backoff; never blocks post/campaign creation.
  if (p.data.format !== "story") {
    try {
      const { instagramEnabled, refreshSelectedReelsFromInstagram } = await import("./instagram");
      if (!instagramEnabled()) {
        sync = { status: "pending", reason: "Instagram sync is not configured." };
      } else {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const syncRes = await refreshSelectedReelsFromInstagram(db, workspaceId, userId, [postId]);
            if (syncRes.updated > 0) {
              sync = { status: "synced" };
              break;
            }
            if (syncRes.skipped.length > 0) {
              sync = { status: "unavailable", reason: syncRes.skipped[0]?.reason };
              break;
            }
            const errMsg = syncRes.failed[0]?.reason ?? "";
            if (/not a public Business\/Creator account|handle changed/i.test(errMsg)) {
              sync = { status: "unavailable", reason: errMsg };
              break;
            }
            sync = { status: "pending", reason: errMsg || "Metrics sync is pending." };
            if (/rate limit|token|permission|isn't set up/i.test(errMsg)) break;
          } catch (syncErr) {
            const reason = syncErr instanceof ServiceError ? syncErr.message : "Temporary Instagram sync error.";
            sync = { status: "pending", reason };
            if (syncErr instanceof ServiceError && syncErr.code === "validation") break;
          }
          if (attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 400));
          }
        }
      }
    } catch {
      sync = { status: "pending", reason: "Metrics sync is pending." };
    }
  }

  return { postId, sync };
}

export async function addMultiplePosts(
  db: Db,
  workspaceId: string,
  userId: string,
  dealId: string,
  rawUrls: string[],
  format: (typeof POST_FORMATS)[number] = "reel",
  postedAt: string | null = null,
): Promise<{ added: number; skippedDuplicates: string[] }> {
  const cleaned = rawUrls.map((u) => u.trim()).filter(Boolean);
  if (cleaned.length === 0) {
    throw new ServiceError("Paste at least one Instagram link.", "validation");
  }

  let added = 0;
  const skippedDuplicates: string[] = [];
  const seenCodes = new Set<string>();

  for (const rawUrl of cleaned) {
    const canonical = canonicalMediaUrl(rawUrl) ?? rawUrl;
    const key = instagramPostLink(canonical)?.code ?? canonical;
    if (seenCodes.has(key)) {
      skippedDuplicates.push(canonical);
      continue;
    }
    seenCodes.add(key);

    try {
      await addPost(db, workspaceId, userId, dealId, {
        url: canonical,
        format,
        posted_at: postedAt,
      });
      added += 1;
    } catch (err) {
      if (err instanceof DuplicateReelError || (err instanceof ServiceError && err.message === "This Reel already exists in this campaign.")) {
        skippedDuplicates.push(canonical);
      } else {
        throw err;
      }
    }
  }

  return { added, skippedDuplicates };
}

export async function updatePostUrl(
  db: Db,
  workspaceId: string,
  postId: string,
  rawUrl: string,
): Promise<string> {
  if (!z.uuid().safeParse(postId).success) throw new ServiceError("Post not found", "not_found");
  const parsedUrl = postInput.shape.url.safeParse(rawUrl.trim());
  if (!parsedUrl.success) throw new ServiceError(parsedUrl.error.issues[0].message, "validation");

  const canonical = canonicalMediaUrl(parsedUrl.data) ?? parsedUrl.data;
  const { data: existing, error: loadErr } = await db
    .from("posts_thunder")
    .select("id, deal_id")
    .eq("workspace_id", workspaceId)
    .eq("id", postId)
    .is("deleted_at", null)
    .maybeSingle();

  fromDb(loadErr, "Loading post");
  if (!existing) throw new ServiceError("Post not found or you cannot edit it.", "not_found");

  const duplicate = await findCampaignDuplicatePost(db, workspaceId, existing.deal_id, canonical, postId);
  if (duplicate) {
    throw new DuplicateReelError("This Reel already exists in this campaign.", duplicate);
  }

  const { error } = await db
    .from("posts_thunder")
    .update({ url: canonical })
    .eq("workspace_id", workspaceId)
    .eq("id", postId)
    .is("deleted_at", null);

  if (error?.code === "23505") {
    throw new ServiceError("This Reel already exists in this campaign.", "validation");
  }
  fromDb(error, "Updating post link");
  return canonical;
}

export async function updatePostThumbnail(db: Db, workspaceId: string, postId: string, thumbnail: ThumbnailInput) {
  if (!z.uuid().safeParse(postId).success) throw new ServiceError("Post not found", "not_found");
  const image = await prepareThumbnail(db, workspaceId, thumbnail);
  if (!Object.keys(image).length) throw new ServiceError("Choose an image, enter a URL or select Remove thumbnail.", "validation");
  const { data, error } = await writeWithThumbnail(image, (fields) => db.from("posts_thunder").update(fields)
    .eq("workspace_id", workspaceId).eq("id", postId).is("deleted_at", null).select("id").maybeSingle());
  if ((!data || error) && image.thumbnail_path) await db.storage.from(BUCKET).remove([image.thumbnail_path]);
  checkThumbnailWrite(error, "Saving thumbnail");
  if (!data) throw new ServiceError("Post not found or you cannot edit it.", "not_found");
}

export async function deletePost(db: Db, workspaceId: string, postId: string) {
  const { error } = await db.from("posts_thunder").update({ deleted_at: new Date().toISOString() }).eq("workspace_id", workspaceId).eq("id", postId);
  fromDb(error, "Removing post");
}

/** "2026-11-19T18:30" from a datetime-local input is Indian time. */
function toIstTimestamp(local: string) {
  const v = local.length === 10 ? `${local}T12:00` : local;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) throw new ServiceError("Enter a valid posting date and time.", "validation");
  return `${v.slice(0, 16)}:00+05:30`;
}

const metric = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? null : Number(String(v).replace(/[, ]/g, ""))),
  z.number().int("Use whole numbers").nonnegative().max(5_000_000_000).nullable(),
);
export const snapshotInput = z.object({
  snapshot_point: z.enum(SNAPSHOT_POINTS),
  ...Object.fromEntries(METRIC_KEYS.map((k) => [k, metric])) as Record<(typeof METRIC_KEYS)[number], typeof metric>,
  screenshot_paths: z.preprocess(
    (v) => (typeof v === "string" ? (v ? v.split("|") : []) : v ?? []),
    z.array(z.string()).transform((paths) => [...new Set(paths)]).pipe(z.array(z.string()).max(10)),
  ),
});

/** Saves a snapshot. 24h / 7d / 30d replace the existing one for that point; ad-hoc adds a new one. */
export async function saveSnapshot(db: Db, workspaceId: string, userId: string, postId: string, input: unknown) {
  const p = snapshotInput.safeParse(input);
  if (!p.success) {
    const i = p.error.issues[0];
    throw new ServiceError(`${i.path.join(".") || "Metrics"}: ${i.message}`, "validation");
  }
  const { snapshot_point, screenshot_paths, ...values } = p.data;
  if (METRIC_KEYS.every((k) => values[k] === null) && screenshot_paths.length === 0)
    throw new ServiceError("Enter at least one number or attach a screenshot.", "validation");
  for (const path of screenshot_paths)
    if (!path.startsWith(`${workspaceId}/posts/${postId}/`)) throw new ServiceError("Invalid screenshot", "validation");

  if (snapshot_point !== "adhoc") {
    const { data: existing } = await db.from("metric_snapshots_thunder").select("id, screenshot_paths")
      .eq("workspace_id", workspaceId).eq("post_id", postId).eq("snapshot_point", snapshot_point).maybeSingle();
    if (existing) {
      const { error } = await db.from("metric_snapshots_thunder").update({
        ...values, captured_at: new Date().toISOString(),
        screenshot_paths: [...new Set([...(existing.screenshot_paths ?? []), ...screenshot_paths])].slice(0, 20),
      }).eq("workspace_id", workspaceId).eq("id", existing.id);
      fromDb(error, "Updating metrics");
      return;
    }
  }
  const { error } = await db.from("metric_snapshots_thunder").insert({
    ...values, snapshot_point, screenshot_paths, workspace_id: workspaceId, post_id: postId, created_by: userId, source: "manual",
  });
  fromDb(error, "Saving metrics");
}

export async function deleteSnapshot(db: Db, workspaceId: string, snapshotId: string) {
  const { error } = await db.from("metric_snapshots_thunder").delete().eq("workspace_id", workspaceId).eq("id", snapshotId);
  fromDb(error, "Deleting metrics");
}

const IMG: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
export async function createScreenshotUpload(db: Db, workspaceId: string, postId: string, contentType: string, size: number) {
  if (!z.uuid().safeParse(postId).success) throw new ServiceError("Invalid post", "validation");
  const ext = IMG[contentType];
  if (!ext) throw new ServiceError("Screenshots must be PNG, JPG or WebP.", "validation");
  if (size > 8 * 1024 * 1024) throw new ServiceError("Screenshots must be under 8 MB.", "validation");
  const path = `${workspaceId}/posts/${postId}/shot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw new ServiceError(`Couldn't start upload: ${error?.message ?? "unknown error"}`);
  return { path, token: data.token };
}

// ── Due snapshots ────────────────────────────────────────────
export type DueSnapshot = {
  campaign_id: string; deal_id: string; post_id: string; url: string; format: string; owner_id: string | null;
  influencer_id: string; snapshot_point: string; due_at: string;
};

export async function listDueSnapshots(db: Db, workspaceId: string, opts: { campaignId?: string; ownerId?: string } = {}) {
  let q = db.from("snapshots_due_thunder").select("*").eq("workspace_id", workspaceId).order("due_at").limit(200);
  if (opts.campaignId) q = q.eq("campaign_id", opts.campaignId);
  if (opts.ownerId) q = q.eq("owner_id", opts.ownerId);
  const { data, error } = await q;
  fromDb(error, "Loading due snapshots");
  const rows = (data ?? []) as DueSnapshot[];
  if (!rows.length) return [];
  const [infl, camps] = await Promise.all([
    db.from("influencers_thunder").select("id, name, handle").in("id", [...new Set(rows.map((r) => r.influencer_id))]),
    db.from("campaigns_thunder").select("id, name, brand:brands_thunder(name)").in("id", [...new Set(rows.map((r) => r.campaign_id))]),
  ]);
  const iMap = new Map((infl.data ?? []).map((i) => [i.id, i]));
  const cMap = new Map((camps.data ?? []).map((c) => [c.id, c]));
  return rows.map((r) => {
    const c = cMap.get(r.campaign_id) as { name: string; brand: { name: string } | { name: string }[] } | undefined;
    const brand = Array.isArray(c?.brand) ? c?.brand[0]?.name : c?.brand?.name;
    const overdueMs = Date.now() - new Date(r.due_at).getTime();
    return {
      ...r, influencer: iMap.get(r.influencer_id), campaign: c ? `${brand ? `${brand} · ` : ""}${c.name}` : "",
      late: overdueMs > 0, overdueDays: Math.max(0, Math.round(overdueMs / 864e5)),
    };
  });
}

// ── Campaign performance: per influencer, sum of each post's effective numbers ──
export async function resolvePostThumbnailUrls(
  db: Db,
  posts: ReadonlyArray<{ id: string; thumbnail_path?: string | null; thumbnail_url?: string | null }>,
): Promise<Map<string, string | null>> {
  const thumbPaths = posts
    .map((p) => p.thumbnail_path)
    .filter((p): p is string => typeof p === "string" && p.length > 0);
  const signedThumbMap = new Map<string, string>();
  if (thumbPaths.length > 0 && typeof db.storage?.from === "function") {
    const { data: signed } = await db.storage
      .from(BUCKET)
      .createSignedUrls(thumbPaths, 3600)
      .catch(() => ({ data: null }));
    for (const item of signed ?? []) {
      if (item.path && item.signedUrl) signedThumbMap.set(item.path, item.signedUrl);
    }
  }
  const out = new Map<string, string | null>();
  for (const p of posts) {
    const resolved =
      (p.thumbnail_path ? signedThumbMap.get(p.thumbnail_path) : undefined) ??
      httpsImageUrl(p.thumbnail_url) ??
      null;
    out.set(p.id, resolved);
  }
  return out;
}

export async function campaignPerformance(db: Db, workspaceId: string, campaignId: string) {
  const deals = (await listDeals(db, workspaceId, campaignId)).filter((d) => d.influencer);
  const dealIds = deals.map((d) => d.id);
  if (!dealIds.length) return [];
  const baseCols = "id, deal_id, url, format, posted_at, thumbnail_path";
  const loadPosts = (columns: string) =>
    db
      .from("posts_thunder")
      .select(columns)
      .eq("workspace_id", workspaceId)
      .in("deal_id", dealIds)
      .is("deleted_at", null)
      .overrideTypes<Array<{
        id: string;
        deal_id: string;
        url: string;
        format: string;
        posted_at: string | null;
        thumbnail_path: string | null;
        thumbnail_url?: string | null;
      }>, { merge: false }>();
  const current = await loadPosts(`${baseCols}, thumbnail_url`);
  const { data: posts, error } = isMissingColumn(current.error, "thumbnail_url")
    ? await loadPosts(baseCols)
    : current;
  fromDb(error, "Loading posts");
  const postIds = (posts ?? []).map((p) => p.id);
  const [latest, overridesMap, thumbMap] = await Promise.all([
    postIds.length
      ? db.from("post_latest_metrics_thunder").select("*").eq("workspace_id", workspaceId).in("post_id", postIds)
      : Promise.resolve({ data: [], error: null }),
    loadOverridesByPost(db, workspaceId, postIds),
    resolvePostThumbnailUrls(db, posts ?? []),
  ]);
  fromDb(latest.error, "Loading metrics");
  const lMap = new Map((latest.data ?? []).map((m) => [m.post_id as string, m as Metrics & { snapshot_point: string; captured_at: string }]));
  return deals.map((d) => {
    const ps = (posts ?? []).filter((p) => p.deal_id === d.id);
    return {
      deal: d,
      posts: ps.map((p) => {
        const apiLatest = lMap.get(p.id) ?? null;
        const postOverrides = overridesMap.get(p.id);
        const resolved = applyMetricOverrides(apiLatest, postOverrides);
        return {
          ...p,
          thumbnailUrl: thumbMap.get(p.id) ?? null,
          latest: resolved.effective as (Metrics & { snapshot_point?: string; captured_at?: string }) | null,
          apiLatest,
          overrides: postOverrides ?? {},
          manualEngagementRate: resolved.manualEngagementRate,
          overriddenKeys: resolved.overriddenKeys,
        };
      }),
    };
  });
}

export type ExistingReelMatch = {
  postId: string;
  url: string;
  shortcode: string;
  dealId: string;
  campaignId: string | null;
  campaignName: string | null;
  influencerId: string | null;
  influencerName: string | null;
  influencerHandle: string | null;
};

/**
 * Finds all non-deleted workspace reel/post records matching an Instagram shortcode,
 * along with their associated influencer and campaign details.
 */
export async function findWorkspaceReelByShortcode(
  db: Db,
  workspaceId: string,
  reelUrlOrCode: string,
): Promise<ExistingReelMatch[]> {
  const link = instagramPostLink(reelUrlOrCode);
  const shortcode = link?.code ?? reelUrlOrCode.trim().replace(/^\/+|\/+$/g, "");
  if (!shortcode) return [];

  const { data, error } = await db
    .from("posts_thunder")
    .select(
      "id, url, deal_id, deal:deals_thunder(id, deleted_at, campaign:campaigns_thunder(id, name, deleted_at), influencer:influencers_thunder(id, name, handle, deleted_at))",
    )
    .eq("workspace_id", workspaceId)
    .is("deleted_at", null)
    .ilike("url", `%/${shortcode}%`);

  fromDb(error, "Checking duplicate reel");

  type JoinedDeal = {
    id?: string;
    deleted_at?: string | null;
    campaign?: { id?: string; name?: string | null; deleted_at?: string | null } | { id?: string; name?: string | null; deleted_at?: string | null }[] | null;
    influencer?: { id?: string; name?: string | null; handle?: string | null; deleted_at?: string | null } | { id?: string; name?: string | null; handle?: string | null; deleted_at?: string | null }[] | null;
  };

  const matches: ExistingReelMatch[] = [];
  for (const row of (data ?? []) as Array<{
    id: string;
    url: string;
    deal_id: string;
    deal?: JoinedDeal | JoinedDeal[] | null;
  }>) {
    const rowCode = instagramPostLink(row.url)?.code;
    if (rowCode !== shortcode) continue;

    const deal = Array.isArray(row.deal) ? row.deal[0] : row.deal;
    if (deal?.deleted_at) continue;

    const campaignRaw = deal?.campaign;
    const campaign = Array.isArray(campaignRaw) ? campaignRaw[0] : campaignRaw;
    if (campaign?.deleted_at) continue;

    const influencerRaw = deal?.influencer;
    const influencer = Array.isArray(influencerRaw) ? influencerRaw[0] : influencerRaw;
    if (influencer?.deleted_at) continue;

    matches.push({
      postId: row.id,
      url: canonicalMediaUrl(row.url) ?? row.url,
      shortcode,
      dealId: row.deal_id,
      campaignId: campaign?.id ?? null,
      campaignName: campaign?.name ?? null,
      influencerId: influencer?.id ?? null,
      influencerName: influencer?.name ?? null,
      influencerHandle: influencer?.handle ?? null,
    });
  }

  return matches;
}
