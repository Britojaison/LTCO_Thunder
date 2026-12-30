import "server-only";
import type { Db } from "@/lib/supabase/server";
import {
  computeNextReelSyncAt,
  defaultWorkspaceReelSyncState,
  isCampaignSyncEligible,
  isSyncOverdue,
  nextDailyScheduleAt,
  prioritizeEligibleReels,
  type ReelSyncStatus,
  type SyncCandidateReel,
  type WorkspaceReelSyncState,
} from "@/lib/reels-sync-schedule";
import { fromDb, isMissingColumn, ServiceError } from "./errors";
import {
  fetchCreatorMediaForReels,
  InstagramRateLimitError,
  shortcode,
} from "./instagram";
import { METRIC_KEYS } from "./metrics";

const MAX_RETRIES = 3;
const STALE_LOCK_MS = 10 * 60 * 1000;

// Shared in-memory cooldown & concurrency guard across workspaces sharing META_ACCESS_TOKEN
let sharedRateLimitUntilMs = 0;
const activeSyncLocks = new Map<string, number>();

export function resetSharedSyncRateLimitForTests() {
  sharedRateLimitUntilMs = 0;
  activeSyncLocks.clear();
}

function getBatchLimit(): number {
  const n = Number(process.env.REELS_SYNC_BATCH_LIMIT);
  return Number.isFinite(n) && n > 0 ? Math.min(200, Math.floor(n)) : 40;
}

function getRequestIntervalMs(): number {
  const n = Number(process.env.REELS_SYNC_INTERVAL_MS);
  return Number.isFinite(n) && n >= 0 ? Math.min(5000, Math.floor(n)) : 350;
}

async function sleep(ms: number) {
  if (ms <= 0) return;
  await new Promise((r) => setTimeout(r, ms));
}

function backoffWithJitterMs(attempt: number): number {
  const base = 500 * 2 ** attempt;
  const jitter = Math.floor(Math.random() * 250);
  return Math.min(5000, base + jitter);
}

function isTransientLookupError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err instanceof InstagramRateLimitError) return false;
  if (err instanceof ServiceError && err.code === "validation") return false;
  return /couldn't reach instagram|timeout|network|50\d|unavailable/i.test(err.message);
}

function isReelPost(post: { format: string; url: string }): boolean {
  return post.format === "reel" || /instagram\.com\/(?:[^/]+\/)?reel\//i.test(post.url);
}

type PostSyncRow = {
  id: string;
  deal_id: string;
  url: string;
  format: string;
  posted_at: string | null;
  thumbnail_path: string | null;
  published_at?: string | null;
  last_synced_at?: string | null;
  last_sync_attempt_at?: string | null;
  next_sync_at?: string | null;
  sync_status?: ReelSyncStatus | null;
  sync_retry_count?: number | null;
  sync_last_error?: string | null;
};

async function readWorkspaceSyncSettings(
  db: Db,
  workspaceId: string,
  now: Date = new Date(),
): Promise<{ rawSettings: Record<string, unknown>; state: WorkspaceReelSyncState }> {
  const { data, error } = await db
    .from("workspaces_thunder")
    .select("settings")
    .eq("id", workspaceId)
    .is("deleted_at", null)
    .maybeSingle();
  fromDb(error, "Loading workspace sync settings");

  const rawSettings =
    data?.settings && typeof data.settings === "object" && !Array.isArray(data.settings)
      ? (data.settings as Record<string, unknown>)
      : {};
  const saved =
    rawSettings.reel_sync && typeof rawSettings.reel_sync === "object" && !Array.isArray(rawSettings.reel_sync)
      ? (rawSettings.reel_sync as Partial<WorkspaceReelSyncState>)
      : {};

  const defaults = defaultWorkspaceReelSyncState(now);
  const state: WorkspaceReelSyncState = {
    ...defaults,
    ...saved,
    nextRunAt: saved.nextRunAt || defaults.nextRunAt,
  };
  if (isSyncOverdue(state, now)) {
    state.status = "sync_overdue";
  }
  return { rawSettings, state };
}

async function writeWorkspaceSyncState(
  db: Db,
  workspaceId: string,
  state: WorkspaceReelSyncState,
) {
  const { rawSettings } = await readWorkspaceSyncSettings(db, workspaceId);
  const nextSettings = { ...rawSettings, reel_sync: state };
  const { error } = await db
    .from("workspaces_thunder")
    .update({ settings: nextSettings })
    .eq("id", workspaceId);
  fromDb(error, "Saving workspace sync status");
}

async function loadWorkspaceReelRows(db: Db, workspaceId: string): Promise<{
  posts: PostSyncRow[];
  hasSyncColumns: boolean;
}> {
  const baseCols = "id, deal_id, url, format, posted_at, thumbnail_path";
  const syncCols =
    "published_at, last_synced_at, last_sync_attempt_at, next_sync_at, sync_status, sync_retry_count, sync_last_error";

  const current = await db
    .from("posts_thunder")
    .select(`${baseCols}, ${syncCols}`)
    .eq("workspace_id", workspaceId)
    .is("deleted_at", null)
    .overrideTypes<PostSyncRow[], { merge: false }>();

  if (isMissingColumn(current.error, "sync_status") || isMissingColumn(current.error, "next_sync_at")) {
    const fallback = await db
      .from("posts_thunder")
      .select(baseCols)
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .overrideTypes<PostSyncRow[], { merge: false }>();
    fromDb(fallback.error, "Loading workspace reels");
    return { posts: (fallback.data ?? []).filter(isReelPost), hasSyncColumns: false };
  }

  fromDb(current.error, "Loading workspace reels");
  return { posts: (current.data ?? []).filter(isReelPost), hasSyncColumns: true };
}

export type ReelAttentionSummary = {
  id: string;
  url: string;
  handle: string | null;
  syncStatus: ReelSyncStatus;
  retryCount: number;
  nextSyncAt: string | null;
  lastError: string | null;
};

export async function getWorkspaceReelSyncOverview(
  db: Db,
  workspaceId: string,
  now: Date = new Date(),
): Promise<{ state: WorkspaceReelSyncState; attentionReels: ReelAttentionSummary[] }> {
  const [{ state }, { posts, hasSyncColumns }] = await Promise.all([
    readWorkspaceSyncSettings(db, workspaceId, now),
    loadWorkspaceReelRows(db, workspaceId),
  ]);

  if (!hasSyncColumns || posts.length === 0) {
    return { state, attentionReels: [] };
  }

  const flagged = posts.filter(
    (p) =>
      p.sync_status === "failed" ||
      p.sync_status === "retry_pending" ||
      p.sync_status === "rate_limited",
  );
  if (flagged.length === 0) {
    return { state, attentionReels: [] };
  }

  const effectiveState: WorkspaceReelSyncState = { ...state };
  if (effectiveState.status === "up_to_date") {
    const hasRateLimited = flagged.some((p) => p.sync_status === "rate_limited");
    const hasPending = flagged.some((p) => p.sync_status === "retry_pending");
    effectiveState.status = hasRateLimited
      ? "rate_limited"
      : effectiveState.updatedCount > 0
        ? "partially_synced"
        : hasPending
          ? "retry_pending"
          : "failed";
    effectiveState.pendingCount = Math.max(
      effectiveState.pendingCount,
      flagged.filter((p) => p.sync_status === "retry_pending" || p.sync_status === "rate_limited").length,
    );
    effectiveState.failedCount = Math.max(
      effectiveState.failedCount,
      flagged.filter((p) => p.sync_status === "failed").length,
    );
  }

  const dealIds = [...new Set(flagged.map((p) => p.deal_id))];
  const { data: deals } = await db
    .from("deals_thunder")
    .select("id, influencer:influencers_thunder(handle)")
    .eq("workspace_id", workspaceId)
    .in("id", dealIds);

  const handleOf = new Map(
    (deals ?? []).map((d) => {
      const i = d.influencer as unknown as { handle?: string | null } | { handle?: string | null }[] | null;
      return [d.id, (Array.isArray(i) ? i[0]?.handle : i?.handle) ?? null];
    }),
  );

  const attentionReels: ReelAttentionSummary[] = flagged.map((p) => ({
    id: p.id,
    url: p.url,
    handle: handleOf.get(p.deal_id) ?? null,
    syncStatus: p.sync_status ?? "scheduled",
    retryCount: p.sync_retry_count ?? 0,
    nextSyncAt: p.next_sync_at ?? null,
    lastError: p.sync_last_error ?? null,
  }));

  return { state: effectiveState, attentionReels };
}

export async function setWorkspaceReelSyncPaused(
  db: Db,
  workspaceId: string,
  paused: boolean,
): Promise<WorkspaceReelSyncState> {
  const { state } = await readWorkspaceSyncSettings(db, workspaceId);
  const next: WorkspaceReelSyncState = {
    ...state,
    paused,
    status: paused ? state.status : state.rateLimitUntil ? "rate_limited" : "scheduled",
  };
  await writeWorkspaceSyncState(db, workspaceId, next);
  return next;
}

export type AdaptiveSyncRunOptions = {
  userId?: string | null;
  onlyFailedOrPending?: boolean;
  onlyCampaignId?: string;
  isFinalClosureSync?: boolean;
  ignorePaused?: boolean;
  batchLimit?: number;
  requestIntervalMs?: number;
  now?: Date;
};

export type AdaptiveSyncRunResult = {
  ran: boolean;
  reason?: string;
  state: WorkspaceReelSyncState;
};

/**
 * Runs one bounded batch of Adaptive Smart Sync for a workspace.
 * - Prioritizes new reels without metrics -> live campaigns -> recent reels -> overdue older reels.
 * - Deduplicates Instagram lookups by (handle, shortcode) across campaigns.
 * - Respects rate limits and Retry-After cooldowns without zeroing stored metrics.
 */
export async function runAdaptiveWorkspaceReelsSync(
  db: Db,
  workspaceId: string,
  opts: AdaptiveSyncRunOptions = {},
): Promise<AdaptiveSyncRunResult> {
  const now = opts.now ?? new Date();
  const { state } = await readWorkspaceSyncSettings(db, workspaceId);

  if (state.paused && !opts.ignorePaused) {
    return { ran: false, reason: "paused", state };
  }

  // Respect shared or workspace rate-limit cooldown
  const wsCooldownMs = state.rateLimitUntil ? new Date(state.rateLimitUntil).getTime() : 0;
  const activeCooldownMs = Math.max(sharedRateLimitUntilMs, Number.isNaN(wsCooldownMs) ? 0 : wsCooldownMs);
  if (activeCooldownMs > now.getTime()) {
    const cooldownState: WorkspaceReelSyncState = {
      ...state,
      status: "rate_limited",
      rateLimitUntil: new Date(activeCooldownMs).toISOString(),
    };
    return { ran: false, reason: "rate_limited_cooldown", state: cooldownState };
  }

  // Prevent duplicate overlapping jobs
  const lockStarted = activeSyncLocks.get(workspaceId);
  if (lockStarted && now.getTime() - lockStarted < STALE_LOCK_MS) {
    return { ran: false, reason: "already_syncing", state };
  }
  if (
    state.status === "syncing" &&
    state.lastRunAt &&
    now.getTime() - new Date(state.lastRunAt).getTime() < STALE_LOCK_MS
  ) {
    return { ran: false, reason: "already_syncing", state };
  }

  activeSyncLocks.set(workspaceId, now.getTime());

  try {
    const { posts, hasSyncColumns } = await loadWorkspaceReelRows(db, workspaceId);
    if (posts.length === 0) {
      const emptyState: WorkspaceReelSyncState = {
        ...state,
        status: "up_to_date",
        lastRunAt: now.toISOString(),
        lastSuccessAt: now.toISOString(),
        nextRunAt: nextDailyScheduleAt(now).toISOString(),
        rateLimitUntil: null,
        lastError: null,
        totalEligible: 0,
        processedCount: 0,
        updatedCount: 0,
        pendingCount: 0,
        failedCount: 0,
      };
      await writeWorkspaceSyncState(db, workspaceId, emptyState);
      return { ran: true, state: emptyState };
    }

    const dealIds = [...new Set(posts.map((p) => p.deal_id))];
    const postIds = posts.map((p) => p.id);

    const [dealsRes, metricsRes] = await Promise.all([
      db
        .from("deals_thunder")
        .select("id, campaign_id, campaign:campaigns_thunder(status), influencer:influencers_thunder(id, handle)")
        .eq("workspace_id", workspaceId)
        .in("id", dealIds)
        .is("deleted_at", null),
      db
        .from("post_latest_metrics_thunder")
        .select("*")
        .eq("workspace_id", workspaceId)
        .in("post_id", postIds),
    ]);
    fromDb(dealsRes.error, "Loading reel deals for sync");
    fromDb(metricsRes.error, "Loading reel metrics for sync");

    const dealInfo = new Map<
      string,
      { campaignId: string; campaignStatus: string; influencerId: string; handle: string | null }
    >();
    for (const d of dealsRes.data ?? []) {
      const camp = d.campaign as unknown as { status?: string } | { status?: string }[] | null;
      const inf = d.influencer as unknown as
        | { id?: string; handle?: string | null }
        | { id?: string; handle?: string | null }[]
        | null;
      const campObj = Array.isArray(camp) ? camp[0] : camp;
      const infObj = Array.isArray(inf) ? inf[0] : inf;
      dealInfo.set(d.id, {
        campaignId: d.campaign_id,
        campaignStatus: campObj?.status ?? "planning",
        influencerId: infObj?.id ?? "",
        handle: infObj?.handle ?? null,
      });
    }

    const latestOf = new Map(
      (metricsRes.data ?? []).map((m) => [m.post_id as string, m as Record<string, number | null>]),
    );

    const candidates: SyncCandidateReel[] = [];
    for (const p of posts) {
      const d = dealInfo.get(p.deal_id);
      if (!d) continue;
      const prev = latestOf.get(p.id);
      const hasMetrics = Boolean(
        prev && (prev.views !== null || prev.likes !== null || prev.comments !== null),
      );
      candidates.push({
        id: p.id,
        url: p.url,
        dealId: p.deal_id,
        campaignId: d.campaignId,
        campaignStatus: d.campaignStatus,
        influencerId: d.influencerId,
        handle: d.handle,
        publishedAt: p.published_at ?? null,
        postedAt: p.posted_at,
        lastSyncedAt: p.last_synced_at ?? null,
        nextSyncAt: p.next_sync_at ?? null,
        syncStatus: (p.sync_status as ReelSyncStatus | null) ?? "scheduled",
        syncRetryCount: p.sync_retry_count ?? 0,
        hasMetrics,
        thumbnailPath: p.thumbnail_path ?? null,
      });
    }

    const scopedCandidates = opts.onlyCampaignId
      ? candidates.filter((c) => c.campaignId === opts.onlyCampaignId)
      : candidates;

    const eligible = opts.onlyFailedOrPending
      ? scopedCandidates.filter(
          (c) =>
            c.syncStatus === "failed" ||
            c.syncStatus === "retry_pending" ||
            c.syncStatus === "rate_limited",
        )
      : opts.isFinalClosureSync
        ? scopedCandidates
        : prioritizeEligibleReels(scopedCandidates, now);

    const totalEligible = eligible.length;
    const limit = opts.batchLimit ?? getBatchLimit();
    const batch = eligible.slice(0, limit);
    const deferredCount = Math.max(0, totalEligible - batch.length);

    if (batch.length === 0) {
      const stillPending = scopedCandidates.filter(
        (c) => c.syncStatus === "retry_pending" || c.syncStatus === "rate_limited",
      ).length;
      const stillFailed = scopedCandidates.filter((c) => c.syncStatus === "failed").length;
      const stillRateLimited = scopedCandidates.some((c) => c.syncStatus === "rate_limited");
      const noBatchStatus: ReelSyncStatus = stillRateLimited
        ? "rate_limited"
        : stillPending > 0
          ? "retry_pending"
          : stillFailed > 0
            ? "failed"
            : "up_to_date";

      const upToDateState: WorkspaceReelSyncState = {
        ...state,
        status: noBatchStatus,
        lastRunAt: now.toISOString(),
        lastSuccessAt: noBatchStatus === "up_to_date" ? now.toISOString() : state.lastSuccessAt,
        nextRunAt: nextDailyScheduleAt(now).toISOString(),
        rateLimitUntil: stillRateLimited ? state.rateLimitUntil : null,
        lastError: noBatchStatus === "up_to_date" ? null : state.lastError,
        totalEligible,
        processedCount: 0,
        updatedCount: 0,
        pendingCount: stillPending,
        failedCount: stillFailed,
      };
      await writeWorkspaceSyncState(db, workspaceId, upToDateState);
      return { ran: true, state: upToDateState };
    }

    const syncingState: WorkspaceReelSyncState = {
      ...state,
      status: "syncing",
      lastRunAt: now.toISOString(),
      nextRunAt: nextDailyScheduleAt(now).toISOString(),
      rateLimitUntil: null,
      lastError: null,
      totalEligible,
      processedCount: 0,
      updatedCount: 0,
      pendingCount: totalEligible,
      failedCount: 0,
    };
    await writeWorkspaceSyncState(db, workspaceId, syncingState);

    // Deduplicate requests: group by (handle) and deduplicate shortcodes across campaigns
    const byHandle = new Map<
      string,
      { codes: Set<string>; items: (SyncCandidateReel & { code: string })[] }
    >();
    const unresolvable: Array<{ reel: SyncCandidateReel; reason: string }> = [];

    for (const r of batch) {
      const code = shortcode(r.url);
      const handle = r.handle?.trim().replace(/^@/, "").toLowerCase() || null;
      if (!code || !handle) {
        unresolvable.push({
          reel: r,
          reason: !handle ? "Missing influencer Instagram handle" : "Invalid Reel URL",
        });
        continue;
      }
      const entry = byHandle.get(handle) ?? { codes: new Set<string>(), items: [] };
      entry.codes.add(code);
      entry.items.push({ ...r, code });
      byHandle.set(handle, entry);
    }

    const intervalMs = opts.requestIntervalMs ?? getRequestIntervalMs();
    const snapshotRows: Record<string, unknown>[] = [];
    const postUpdates: Array<{ id: string; patch: Record<string, unknown> }> = [];
    const pendingThumbs: Array<{ postId: string; thumbnailUrl: string }> = [];

    let processedCount = 0;
    let updatedCount = 0;
    let retryPendingCount = 0;
    let failedCount = 0;
    let rateLimitedUntilIso: string | null = null;
    let lastError: string | null = null;
    const nowIso = now.toISOString();

    for (const { reel, reason } of unresolvable) {
      processedCount++;
      failedCount++;
      lastError = reason;
      postUpdates.push({
        id: reel.id,
        patch: {
          last_sync_attempt_at: nowIso,
          sync_status: "failed",
          sync_last_error: reason,
        },
      });
    }

    let handleIndex = 0;
    for (const [handle, group] of byHandle) {
      if (rateLimitedUntilIso) {
        for (const item of group.items) {
          retryPendingCount++;
          postUpdates.push({
            id: item.id,
            patch: {
              sync_status: "rate_limited",
              sync_last_error: "Paused due to Instagram rate limit",
            },
          });
        }
        continue;
      }

      if (handleIndex > 0) await sleep(intervalMs);
      handleIndex++;

      const oldest =
        Math.min(...group.items.map((p) => (p.postedAt ? new Date(p.postedAt).getTime() : 0))) -
        3 * 86_400_000;

      let found: Awaited<ReturnType<typeof fetchCreatorMediaForReels>> | null = null;
      let lookupErr: unknown = null;

      for (let attempt = 0; attempt <= 2; attempt++) {
        try {
          found = await fetchCreatorMediaForReels(handle, group.codes, oldest);
          lookupErr = null;
          break;
        } catch (err) {
          lookupErr = err;
          if (err instanceof InstagramRateLimitError) break;
          if (!isTransientLookupError(err) || attempt === 2) break;
          await sleep(backoffWithJitterMs(attempt));
        }
      }

      if (lookupErr) {
        if (lookupErr instanceof InstagramRateLimitError) {
          const untilMs = now.getTime() + lookupErr.retryAfterSeconds * 1000;
          sharedRateLimitUntilMs = Math.max(sharedRateLimitUntilMs, untilMs);
          rateLimitedUntilIso = new Date(untilMs).toISOString();
          lastError = "Instagram rate limit reached. Automatic retry scheduled.";
          for (const item of group.items) {
            retryPendingCount++;
            postUpdates.push({
              id: item.id,
              patch: {
                last_sync_attempt_at: nowIso,
                next_sync_at: rateLimitedUntilIso,
                sync_status: "rate_limited",
                sync_last_error: lastError,
              },
            });
          }
          continue;
        }

        const msg =
          lookupErr instanceof ServiceError
            ? lookupErr.message
            : "Temporary Instagram lookup error";
        lastError = msg;
        for (const item of group.items) {
          processedCount++;
          const nextRetries = item.syncRetryCount + 1;
          const isPermanent = lookupErr instanceof ServiceError && lookupErr.code === "validation";
          const exhausted = isPermanent || nextRetries >= MAX_RETRIES;
          if (exhausted) failedCount++;
          else retryPendingCount++;
          const retryBackoffIso = exhausted
            ? null
            : new Date(now.getTime() + 15 * 60_000 * 4 ** Math.min(2, nextRetries - 1)).toISOString();
          postUpdates.push({
            id: item.id,
            patch: {
              last_sync_attempt_at: nowIso,
              ...(retryBackoffIso ? { next_sync_at: retryBackoffIso } : {}),
              sync_status: exhausted ? "failed" : "retry_pending",
              sync_retry_count: nextRetries,
              sync_last_error: msg,
            },
          });
        }
        continue;
      }

      for (const item of group.items) {
        processedCount++;
        const m = found?.get(item.code);
        if (!m) {
          const nextRetries = item.syncRetryCount + 1;
          const exhausted = nextRetries >= MAX_RETRIES;
          if (exhausted) failedCount++;
          else retryPendingCount++;
          const reason = "Reel not found in creator's recent posts";
          lastError = reason;
          const retryBackoffIso = exhausted
            ? null
            : new Date(now.getTime() + 15 * 60_000 * 4 ** Math.min(2, nextRetries - 1)).toISOString();
          postUpdates.push({
            id: item.id,
            patch: {
              last_sync_attempt_at: nowIso,
              ...(retryBackoffIso ? { next_sync_at: retryBackoffIso } : {}),
              sync_status: exhausted ? "failed" : "retry_pending",
              sync_retry_count: nextRetries,
              sync_last_error: reason,
            },
          });
          continue;
        }

        const pubIso = m.publishedAt ?? item.publishedAt ?? item.postedAt ?? null;
        const stopRecurring =
          Boolean(opts.isFinalClosureSync) || !isCampaignSyncEligible(item.campaignStatus);
        const nextSyncAt = stopRecurring ? null : computeNextReelSyncAt(pubIso, now);
        const prev = latestOf.get(item.id) ?? {};
        const carried = Object.fromEntries(METRIC_KEYS.map((k) => [k, prev[k] ?? null]));

        snapshotRows.push({
          ...carried,
          likes: m.likes ?? prev.likes ?? null,
          comments: m.comments ?? prev.comments ?? null,
          views: m.views ?? prev.views ?? null,
          reposts: m.reposts ?? prev.reposts ?? null,
          workspace_id: workspaceId,
          post_id: item.id,
          snapshot_point: "adhoc",
          captured_at: nowIso,
          screenshot_paths: [],
          source: "api",
          created_by: opts.userId ?? null,
        });

        if (!item.thumbnailPath && m.thumbnailUrl) {
          pendingThumbs.push({ postId: item.id, thumbnailUrl: m.thumbnailUrl });
        }

        updatedCount++;
        postUpdates.push({
          id: item.id,
          patch: {
            ...(pubIso ? { published_at: pubIso } : {}),
            last_synced_at: nowIso,
            last_sync_attempt_at: nowIso,
            next_sync_at: nextSyncAt,
            sync_status: "up_to_date",
            sync_retry_count: 0,
            sync_last_error: null,
          },
        });
      }
    }

    if (snapshotRows.length > 0) {
      const { error } = await db.from("metric_snapshots_thunder").insert(snapshotRows);
      fromDb(error, "Saving adaptive sync metrics");
    }

    if (hasSyncColumns && postUpdates.length > 0) {
      await Promise.all(
        postUpdates.map(({ id, patch }) =>
          db.from("posts_thunder").update(patch).eq("workspace_id", workspaceId).eq("id", id),
        ),
      );
    }

    if (pendingThumbs.length > 0) {
      const { cacheReelThumbnailToStorage } = await import("./reel-thumbnails");
      await Promise.all(
        pendingThumbs.map(async ({ postId, thumbnailUrl }) => {
          const path = await cacheReelThumbnailToStorage(db, workspaceId, postId, thumbnailUrl);
          if (path) {
            await db
              .from("posts_thunder")
              .update({ thumbnail_path: path })
              .eq("workspace_id", workspaceId)
              .eq("id", postId)
              .is("thumbnail_path", null);
          }
        }),
      );
    }

    const totalPending = retryPendingCount + deferredCount;
    const finalStatus: ReelSyncStatus = rateLimitedUntilIso
      ? "rate_limited"
      : updatedCount > 0 && (totalPending > 0 || failedCount > 0)
        ? "partially_synced"
        : totalPending > 0
          ? "retry_pending"
          : failedCount > 0
            ? "failed"
            : "up_to_date";

    const finalState: WorkspaceReelSyncState = {
      ...state,
      status: finalStatus,
      lastRunAt: nowIso,
      lastSuccessAt: finalStatus === "up_to_date" ? nowIso : state.lastSuccessAt,
      nextRunAt: nextDailyScheduleAt(now).toISOString(),
      rateLimitUntil: rateLimitedUntilIso,
      lastError: finalStatus === "up_to_date" ? null : lastError,
      totalEligible,
      processedCount,
      updatedCount,
      pendingCount: totalPending,
      failedCount,
    };

    await writeWorkspaceSyncState(db, workspaceId, finalState);
    return { ran: true, state: finalState };
  } finally {
    activeSyncLocks.delete(workspaceId);
  }
}

/**
 * Queues and attempts one final synchronization for a newly closed/completed campaign.
 * Never throws or blocks campaign closure if Instagram is rate-limited or unavailable;
 * failed/rate-limited Reels remain `retry_pending` / `rate_limited` for limited retry.
 */
export async function handleCampaignClosureSync(
  db: Db,
  workspaceId: string,
  campaignId: string,
  userId?: string | null,
  now: Date = new Date(),
): Promise<AdaptiveSyncRunResult | null> {
  const { posts, hasSyncColumns } = await loadWorkspaceReelRows(db, workspaceId);
  if (posts.length === 0) return null;

  const { data: deals } = await db
    .from("deals_thunder")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("campaign_id", campaignId)
    .is("deleted_at", null);

  const dealIds = new Set((deals ?? []).map((d) => d.id as string));
  const campaignPosts = posts.filter((p) => dealIds.has(p.deal_id));
  if (campaignPosts.length === 0) return null;

  if (hasSyncColumns) {
    const nowIso = now.toISOString();
    await Promise.all(
      campaignPosts.map((p) =>
        db
          .from("posts_thunder")
          .update({
            sync_status: "retry_pending",
            sync_retry_count: 0,
            next_sync_at: nowIso,
            sync_last_error: null,
          })
          .eq("workspace_id", workspaceId)
          .eq("id", p.id),
      ),
    );
  }

  return runAdaptiveWorkspaceReelsSync(db, workspaceId, {
    userId,
    onlyCampaignId: campaignId,
    isFinalClosureSync: true,
    ignorePaused: false,
    now,
  });
}

/**
 * Restores Adaptive Smart Sync eligibility when a completed/archived campaign is reopened.
 */
export async function handleCampaignReopenSync(
  db: Db,
  workspaceId: string,
  campaignId: string,
  now: Date = new Date(),
): Promise<number> {
  const { posts, hasSyncColumns } = await loadWorkspaceReelRows(db, workspaceId);
  if (posts.length === 0 || !hasSyncColumns) return 0;

  const { data: deals } = await db
    .from("deals_thunder")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("campaign_id", campaignId)
    .is("deleted_at", null);

  const dealIds = new Set((deals ?? []).map((d) => d.id as string));
  const campaignPosts = posts.filter((p) => dealIds.has(p.deal_id));
  if (campaignPosts.length === 0) return 0;

  await Promise.all(
    campaignPosts.map((p) => {
      const nextSyncAt = computeNextReelSyncAt(p.published_at ?? p.posted_at, now);
      return db
        .from("posts_thunder")
        .update({
          sync_status: "scheduled",
          sync_retry_count: 0,
          sync_last_error: null,
          next_sync_at: nextSyncAt,
        })
        .eq("workspace_id", workspaceId)
        .eq("id", p.id);
    }),
  );

  return campaignPosts.length;
}
