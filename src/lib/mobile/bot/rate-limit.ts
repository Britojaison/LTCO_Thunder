const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 40;
const requestTimestamps = new Map<string, number[]>();

export function checkMobileBotRateLimit(
  userId: string,
  nowMs = Date.now(),
): { allowed: boolean; retryAfterSeconds: number } {
  const cutoff = nowMs - WINDOW_MS;
  const existing = (requestTimestamps.get(userId) ?? []).filter((ts) => ts > cutoff);

  if (existing.length >= MAX_REQUESTS_PER_WINDOW) {
    const oldest = existing[0] ?? nowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + WINDOW_MS - nowMs) / 1000));
    requestTimestamps.set(userId, existing);
    return { allowed: false, retryAfterSeconds };
  }

  existing.push(nowMs);
  requestTimestamps.set(userId, existing);

  // Periodic pruning so long-lived processes don't accumulate stale user keys
  if (requestTimestamps.size > 500) {
    for (const [key, list] of requestTimestamps) {
      if (list.every((ts) => ts <= cutoff)) requestTimestamps.delete(key);
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export function resetMobileBotRateLimitForTests() {
  requestTimestamps.clear();
}

export function logMobileBotDiagnostic(event: {
  level: "info" | "warn" | "error";
  action: string;
  workspaceId?: string;
  userId?: string;
  durationMs?: number;
  status?: number;
  code?: string;
}) {
  const payload = {
    scope: "mobile-bot",
    action: event.action,
    ...(event.workspaceId ? { workspaceId: event.workspaceId } : {}),
    ...(event.userId ? { userId: event.userId } : {}),
    ...(typeof event.durationMs === "number" ? { durationMs: event.durationMs } : {}),
    ...(typeof event.status === "number" ? { status: event.status } : {}),
    ...(event.code ? { code: event.code } : {}),
  };
  if (event.level === "error") console.error("[mobile-bot]", JSON.stringify(payload));
  else if (event.level === "warn") console.warn("[mobile-bot]", JSON.stringify(payload));
  else console.info("[mobile-bot]", JSON.stringify(payload));
}
