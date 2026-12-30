/**
 * Pure scheduling, priority, and status types for Thunder's Adaptive Smart Sync.
 * Daily scheduler runs at 9:00 AM IST (03:30 UTC).
 */

export type ReelSyncStatus =
  | "scheduled"
  | "syncing"
  | "up_to_date"
  | "partially_synced"
  | "rate_limited"
  | "retry_pending"
  | "failed"
  | "sync_overdue";

export type WorkspaceReelSyncState = {
  paused: boolean;
  status: ReelSyncStatus;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  nextRunAt: string;
  rateLimitUntil: string | null;
  lastError: string | null;
  totalEligible: number;
  processedCount: number;
  updatedCount: number;
  pendingCount: number;
  failedCount: number;
};

export type SyncCandidateReel = {
  id: string;
  url: string;
  dealId: string;
  campaignId: string;
  campaignStatus: string;
  influencerId: string;
  handle: string | null;
  publishedAt: string | null;
  postedAt: string | null;
  lastSyncedAt: string | null;
  nextSyncAt: string | null;
  syncStatus: ReelSyncStatus;
  syncRetryCount: number;
  hasMetrics: boolean;
  thumbnailPath: string | null;
};

const DAY_MS = 86_400_000;

/**
 * Adaptive sync interval (in days) based on actual Reel publication age:
 * - 0–7 days old: 1 day (daily)
 * - 8–30 days old: 2 days
 * - 31–90 days old: 7 days (weekly)
 * - Over 90 days old: 30 days (monthly)
 * - Unknown publication date: conservative fallback of 7 days
 */
export function computeSyncIntervalDays(
  publishedAtIso: string | null | undefined,
  now: Date = new Date(),
): number {
  if (!publishedAtIso) return 7;
  const pubMs = new Date(publishedAtIso).getTime();
  if (Number.isNaN(pubMs)) return 7;
  const ageDays = Math.max(0, (now.getTime() - pubMs) / DAY_MS);
  if (ageDays <= 7) return 1;
  if (ageDays <= 30) return 2;
  if (ageDays <= 90) return 7;
  return 30;
}

/**
 * Returns the next 9:00 AM IST (03:30 UTC) scheduler timestamp strictly after `now`.
 */
export function nextDailyScheduleAt(now: Date = new Date()): Date {
  const next = new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    3,
    30,
    0,
    0,
  ));
  if (next.getTime() <= now.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return next;
}

/**
 * Returns the most recent 9:00 AM IST (03:30 UTC) scheduler timestamp at or before `now`.
 */
export function mostRecentDailyScheduleAt(now: Date = new Date()): Date {
  const slot = new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    3,
    30,
    0,
    0,
  ));
  if (slot.getTime() > now.getTime()) {
    slot.setUTCDate(slot.getUTCDate() - 1);
  }
  return slot;
}

/**
 * Returns true when a scheduled 9:00 AM IST sync slot has passed without a run.
 */
export function isSyncOverdue(
  state: Pick<WorkspaceReelSyncState, "paused" | "status" | "lastRunAt" | "nextRunAt" | "totalEligible">,
  now: Date = new Date(),
): boolean {
  if (state.paused || state.status === "syncing") return false;
  const nowMs = now.getTime();
  const lastRunMs = state.lastRunAt ? new Date(state.lastRunAt).getTime() : NaN;
  const nextRunMs = state.nextRunAt ? new Date(state.nextRunAt).getTime() : NaN;

  if (!Number.isNaN(nextRunMs) && nextRunMs <= nowMs) {
    if (Number.isNaN(lastRunMs) || lastRunMs < nextRunMs) {
      return true;
    }
  }
  return false;
}

/**
 * Computes the next scheduled sync timestamp for an individual Reel, aligned to the
 * 9:00 AM IST (03:30 UTC) daily scheduler window `intervalDays` after `now`.
 */
export function computeNextReelSyncAt(
  publishedAtIso: string | null | undefined,
  now: Date = new Date(),
): string {
  const intervalDays = computeSyncIntervalDays(publishedAtIso, now);
  const nextSlot = nextDailyScheduleAt(now);
  if (intervalDays > 1) {
    nextSlot.setUTCDate(nextSlot.getUTCDate() + (intervalDays - 1));
  }
  return nextSlot.toISOString();
}

export function isCampaignSyncEligible(status: string | null | undefined): boolean {
  return status !== "completed" && status !== "archived";
}

export function isReelDueForSync(
  reel: Pick<
    SyncCandidateReel,
    "hasMetrics" | "lastSyncedAt" | "nextSyncAt" | "syncStatus" | "campaignStatus"
  >,
  now: Date = new Date(),
): boolean {
  if (!isCampaignSyncEligible(reel.campaignStatus)) {
    // Closed campaigns never run recurring sync; only a pending final sync may retry.
    return reel.syncStatus === "retry_pending" || reel.syncStatus === "rate_limited";
  }
  if (!reel.hasMetrics && !reel.lastSyncedAt) return true;
  if (reel.syncStatus === "retry_pending" || reel.syncStatus === "rate_limited") {
    if (!reel.nextSyncAt) return true;
    const retryMs = new Date(reel.nextSyncAt).getTime();
    return Number.isNaN(retryMs) || retryMs <= now.getTime();
  }
  if (!reel.nextSyncAt) return true;
  const nextMs = new Date(reel.nextSyncAt).getTime();
  if (Number.isNaN(nextMs)) return true;
  return nextMs <= now.getTime();
}

/**
 * Priority order:
 * 1. Newly added Reels without performance metrics
 * 2. Recent Reels (<= 30 days) belonging to live campaigns
 * 3. Recent Reels (<= 30 days) belonging to other campaigns
 * 4. Older Reels that are due (oldest nextSyncAt first so they are never starved)
 */
export function getReelPriorityTier(
  reel: SyncCandidateReel,
  now: Date = new Date(),
): number {
  if (!reel.hasMetrics && !reel.lastSyncedAt) return 1;
  const pub = reel.publishedAt ?? reel.postedAt;
  const pubMs = pub ? new Date(pub).getTime() : NaN;
  const ageDays = Number.isNaN(pubMs) ? 999 : Math.max(0, (now.getTime() - pubMs) / DAY_MS);
  if (ageDays <= 30 && reel.campaignStatus === "live") return 2;
  if (ageDays <= 30) return 3;
  return 4;
}

export function prioritizeEligibleReels<T extends SyncCandidateReel>(
  reels: T[],
  now: Date = new Date(),
): T[] {
  return [...reels]
    .filter((r) => isReelDueForSync(r, now))
    .sort((a, b) => {
      const tierDiff = getReelPriorityTier(a, now) - getReelPriorityTier(b, now);
      if (tierDiff !== 0) return tierDiff;
      const aDue = a.nextSyncAt ? new Date(a.nextSyncAt).getTime() : 0;
      const bDue = b.nextSyncAt ? new Date(b.nextSyncAt).getTime() : 0;
      return aDue - bDue;
    });
}

export function defaultWorkspaceReelSyncState(now: Date = new Date()): WorkspaceReelSyncState {
  return {
    paused: false,
    status: "scheduled",
    lastRunAt: null,
    lastSuccessAt: null,
    nextRunAt: nextDailyScheduleAt(now).toISOString(),
    rateLimitUntil: null,
    lastError: null,
    totalEligible: 0,
    processedCount: 0,
    updatedCount: 0,
    pendingCount: 0,
    failedCount: 0,
  };
}

export function formatIstScheduleLabel(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "Not yet synced";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Not yet synced";

  const toIstDateKey = (dt: Date) =>
    dt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const todayKey = toIstDateKey(now);
  const tomorrowKey = toIstDateKey(new Date(now.getTime() + DAY_MS));
  const yesterdayKey = toIstDateKey(new Date(now.getTime() - DAY_MS));
  const targetKey = toIstDateKey(d);

  const timePart = d.toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });

  if (targetKey === todayKey) return `Today, ${timePart}`;
  if (targetKey === tomorrowKey) return `Tomorrow, ${timePart}`;
  if (targetKey === yesterdayKey) return `Yesterday, ${timePart}`;

  return d.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}
