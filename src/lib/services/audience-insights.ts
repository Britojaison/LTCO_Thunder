import "server-only";
import { randomBytes } from "node:crypto";
import {
  AUDIENCE_METRIC_META,
  buildDemographicBuckets,
  type AudienceConnectionStatus,
  type AudienceMetricDataset,
  type AudienceMetricType,
  type CachedAudienceInsightsPayload,
  type DemographicBreakdownKey,
  type InfluencerAudienceView,
} from "@/lib/audience-insights-types";
import type { Db } from "@/lib/supabase/server";
import { fromDb, ServiceError } from "./errors";
import { InstagramRateLimitError } from "./instagram";
import { normalizeHandle } from "./influencers";
import { decryptSecretToken, encryptSecretToken, hashOneTimeToken } from "./token-crypto";

const GRAPH_VERSION = () => process.env.META_GRAPH_VERSION || "v24.0";
const WEEKLY_SYNC_DAYS = 7;
const CONNECT_TTL_MS = 48 * 60 * 60 * 1000;
const BREAKDOWNS: DemographicBreakdownKey[] = ["country", "city", "age", "gender"];
const METRICS: AudienceMetricType[] = [
  "follower_demographics",
  "engaged_audience_demographics",
  "reached_audience_demographics",
];

let sharedAudienceRateLimitUntilMs = 0;

export class MetaAuthorizationExpiredError extends ServiceError {
  constructor(message = "Instagram authorization expired or was revoked.") {
    super(message, "forbidden");
  }
}

function getMetaAppId(): string {
  return process.env.META_APP_ID?.trim() || process.env.FACEBOOK_APP_ID?.trim() || "";
}

function getMetaAppSecret(): string {
  return process.env.META_APP_SECRET?.trim() || process.env.FACEBOOK_APP_SECRET?.trim() || "";
}

export function isMetaOAuthConfigured(): boolean {
  return Boolean(getMetaAppId() && getMetaAppSecret());
}

function isMissingInsightsTable(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" || /influencer_instagram_insights_thunder/i.test(error.message ?? "");
}

function parseRetryAfter(header: string | null): number {
  const n = Number(header?.trim());
  return Number.isFinite(n) && n > 0 ? Math.min(24 * 3600, Math.ceil(n)) : 3600;
}

const SAFE_SELECT_COLS =
  "influencer_id, ig_account_id, ig_username, connection_status, sync_status, insights, last_synced_at, next_sync_at, last_error, connect_expires_at";

export async function getInfluencerAudienceView(
  db: Db,
  workspaceId: string,
  influencerId: string,
): Promise<InfluencerAudienceView> {
  const { data, error } = await db
    .from("influencer_instagram_insights_thunder")
    .select(SAFE_SELECT_COLS)
    .eq("workspace_id", workspaceId)
    .eq("influencer_id", influencerId)
    .maybeSingle();

  if (isMissingInsightsTable(error)) {
    return {
      influencerId,
      connectionStatus: "not_connected",
      syncStatus: "scheduled",
      igAccountId: null,
      igUsername: null,
      lastSyncedAt: null,
      nextSyncAt: null,
      lastError: null,
      pendingConnectExpiresAt: null,
      insights: {},
      oauthConfigured: isMetaOAuthConfigured(),
    };
  }
  fromDb(error, "Loading audience insights");

  return {
    influencerId,
    connectionStatus: (data?.connection_status as AudienceConnectionStatus | undefined) ?? "not_connected",
    syncStatus: (data?.sync_status as string | undefined) ?? "scheduled",
    igAccountId: (data?.ig_account_id as string | null) ?? null,
    igUsername: (data?.ig_username as string | null) ?? null,
    lastSyncedAt: (data?.last_synced_at as string | null) ?? null,
    nextSyncAt: (data?.next_sync_at as string | null) ?? null,
    lastError: (data?.last_error as string | null) ?? null,
    pendingConnectExpiresAt: (data?.connect_expires_at as string | null) ?? null,
    insights: (data?.insights as CachedAudienceInsightsPayload | null) ?? {},
    oauthConfigured: isMetaOAuthConfigured(),
  };
}

export async function createInfluencerConnectLink(
  db: Db,
  workspaceId: string,
  influencerId: string,
  origin: string,
): Promise<{ url: string; expiresAt: string }> {
  if (!isMetaOAuthConfigured()) {
    throw new ServiceError(
      "Instagram authorization is not configured for this environment yet.",
      "validation",
    );
  }

  const { data: inf, error: infErr } = await db
    .from("influencers_thunder")
    .select("id")
    .eq("workspace_id", workspaceId)
    .eq("id", influencerId)
    .is("deleted_at", null)
    .maybeSingle();
  fromDb(infErr, "Checking influencer");
  if (!inf) throw new ServiceError("Influencer not found.", "not_found");

  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashOneTimeToken(rawToken);
  const expiresAt = new Date(Date.now() + CONNECT_TTL_MS).toISOString();

  const { error } = await db
    .from("influencer_instagram_insights_thunder")
    .upsert(
      {
        workspace_id: workspaceId,
        influencer_id: influencerId,
        connection_status: "awaiting_authorization",
        connect_token_hash: tokenHash,
        connect_expires_at: expiresAt,
        last_error: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "workspace_id,influencer_id" },
    );
  fromDb(error, "Generating connection link");

  const cleanOrigin = origin.replace(/\/+$/, "");
  return {
    url: `${cleanOrigin}/connect/instagram/${rawToken}`,
    expiresAt,
  };
}

export async function disconnectInfluencerAudience(
  db: Db,
  workspaceId: string,
  influencerId: string,
): Promise<void> {
  const { error } = await db
    .from("influencer_instagram_insights_thunder")
    .upsert(
      {
        workspace_id: workspaceId,
        influencer_id: influencerId,
        ig_account_id: null,
        ig_username: null,
        connection_status: "disconnected",
        sync_status: "scheduled",
        encrypted_access_token: null,
        token_expires_at: null,
        connect_token_hash: null,
        connect_expires_at: null,
        insights: {},
        next_sync_at: null,
        last_error: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "workspace_id,influencer_id" },
    );
  if (!isMissingInsightsTable(error)) {
    fromDb(error, "Disconnecting Instagram Insights");
  }
}

async function fetchSingleDemographicBreakdown(
  igAccountId: string,
  accessToken: string,
  metric: AudienceMetricType,
  breakdown: DemographicBreakdownKey,
): Promise<{
  buckets: ReturnType<typeof buildDemographicBuckets>;
  unavailableReason: string | null;
}> {
  const params = new URLSearchParams({
    metric,
    period: "lifetime",
    metric_type: "total_value",
    breakdown,
  });
  if (metric !== "follower_demographics") {
    params.set("timeframe", "this_month");
  }

  const url = `https://graph.facebook.com/${GRAPH_VERSION()}/${encodeURIComponent(igAccountId)}/insights?${params.toString()}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
  });
  const body = (await res.json().catch(() => ({}))) as {
    data?: Array<{
      total_value?: {
        breakdowns?: Array<{
          results?: Array<{ dimension_values?: string[]; value?: number }>;
        }>;
      };
    }>;
    error?: { code?: number; message?: string };
  };

  if (res.status === 429 || [4, 17, 32, 613, 80002].includes(body.error?.code ?? -1)) {
    throw new InstagramRateLimitError(
      "Instagram rate limit reached.",
      parseRetryAfter(res.headers.get("retry-after")),
    );
  }
  if (body.error?.code === 190 || body.error?.code === 10 || body.error?.code === 200) {
    throw new MetaAuthorizationExpiredError(body.error.message || "Instagram authorization expired.");
  }
  if (!res.ok || body.error) {
    const msg = body.error?.message || `Insights unavailable (${res.status})`;
    if (/not enough users|insufficient|unavailable/i.test(msg)) {
      return { buckets: [], unavailableReason: "Not enough audience data yet" };
    }
    return { buckets: [], unavailableReason: "Audience breakdown unavailable" };
  }

  const rawResults = body.data?.[0]?.total_value?.breakdowns?.[0]?.results ?? [];
  const buckets = buildDemographicBuckets(rawResults, breakdown);
  return {
    buckets,
    unavailableReason: buckets.length === 0 ? "No demographic data returned" : null,
  };
}

export async function fetchAudienceDemographicsFromMeta(
  igAccountId: string,
  accessToken: string,
  now: Date = new Date(),
): Promise<CachedAudienceInsightsPayload> {
  const payload: CachedAudienceInsightsPayload = {};
  const nowIso = now.toISOString();

  for (const metric of METRICS) {
    const meta = AUDIENCE_METRIC_META[metric];
    const breakdowns: AudienceMetricDataset["breakdowns"] = {
      country: [],
      city: [],
      age: [],
      gender: [],
    };
    const reasons: string[] = [];

    for (const breakdown of BREAKDOWNS) {
      const res = await fetchSingleDemographicBreakdown(igAccountId, accessToken, metric, breakdown);
      breakdowns[breakdown] = res.buckets;
      if (res.unavailableReason) reasons.push(res.unavailableReason);
    }

    const hasAnyData = BREAKDOWNS.some((b) => breakdowns[b].length > 0);
    payload[metric] = {
      metric,
      period: "lifetime",
      timeframe: metric === "follower_demographics" ? "lifetime" : "this_month",
      periodLabel: meta.periodLabel,
      syncedAt: nowIso,
      unavailableReason: hasAnyData ? null : (reasons[0] ?? "Insights unavailable"),
      breakdowns,
    };
  }

  return payload;
}

export async function syncInfluencerAudienceRow(
  adminDb: Db,
  row: {
    id: string;
    workspace_id: string;
    influencer_id: string;
    ig_account_id: string | null;
    encrypted_access_token: string | null;
    insights?: CachedAudienceInsightsPayload | null;
  },
  now: Date = new Date(),
): Promise<{ status: AudienceConnectionStatus; insights: CachedAudienceInsightsPayload }> {
  if (!row.ig_account_id || !row.encrypted_access_token) {
    return { status: "not_connected", insights: row.insights ?? {} };
  }

  const nowIso = now.toISOString();
  const nextWeeklyIso = new Date(now.getTime() + WEEKLY_SYNC_DAYS * 86_400_000).toISOString();

  let accessToken: string;
  try {
    accessToken = decryptSecretToken(row.encrypted_access_token);
  } catch {
    await adminDb
      .from("influencer_instagram_insights_thunder")
      .update({
        connection_status: "authorization_expired",
        sync_status: "failed",
        last_error: "Stored authorization could not be decrypted. Please reconnect.",
        updated_at: nowIso,
      })
      .eq("id", row.id);
    return { status: "authorization_expired", insights: row.insights ?? {} };
  }

  try {
    const insights = await fetchAudienceDemographicsFromMeta(row.ig_account_id, accessToken, now);
    const hasAnyMetric = METRICS.some((m) => !insights[m]?.unavailableReason);
    const status: AudienceConnectionStatus = hasAnyMetric ? "connected" : "insights_unavailable";

    await adminDb
      .from("influencer_instagram_insights_thunder")
      .update({
        connection_status: status,
        sync_status: "up_to_date",
        insights,
        last_synced_at: nowIso,
        next_sync_at: nextWeeklyIso,
        last_error: null,
        updated_at: nowIso,
      })
      .eq("id", row.id);

    return { status, insights };
  } catch (err) {
    if (err instanceof InstagramRateLimitError) {
      const retryAt = new Date(now.getTime() + err.retryAfterSeconds * 1000).toISOString();
      sharedAudienceRateLimitUntilMs = Math.max(
        sharedAudienceRateLimitUntilMs,
        now.getTime() + err.retryAfterSeconds * 1000,
      );
      await adminDb
        .from("influencer_instagram_insights_thunder")
        .update({
          connection_status: "rate_limited",
          sync_status: "rate_limited",
          next_sync_at: retryAt,
          last_error: "Instagram rate limit reached. Scheduled for automatic retry.",
          updated_at: nowIso,
        })
        .eq("id", row.id);
      return { status: "rate_limited", insights: row.insights ?? {} };
    }

    if (err instanceof MetaAuthorizationExpiredError) {
      await adminDb
        .from("influencer_instagram_insights_thunder")
        .update({
          connection_status: "authorization_expired",
          sync_status: "failed",
          next_sync_at: null,
          last_error: "Instagram authorization expired or was revoked. Please reconnect.",
          updated_at: nowIso,
        })
        .eq("id", row.id);
      return { status: "authorization_expired", insights: row.insights ?? {} };
    }

    await adminDb
      .from("influencer_instagram_insights_thunder")
      .update({
        sync_status: "retry_pending",
        last_error: "Temporary error fetching Instagram Insights.",
        updated_at: nowIso,
      })
      .eq("id", row.id);
    return { status: "connected", insights: row.insights ?? {} };
  }
}

export async function validateConnectToken(adminDb: Db, rawToken: string) {
  const tokenHash = hashOneTimeToken(rawToken);
  const { data, error } = await adminDb
    .from("influencer_instagram_insights_thunder")
    .select("id, workspace_id, influencer_id, connect_expires_at, connection_status")
    .eq("connect_token_hash", tokenHash)
    .maybeSingle();

  if (error || !data) return null;
  if (!data.connect_expires_at || new Date(data.connect_expires_at).getTime() <= Date.now()) {
    return null;
  }

  const { data: inf } = await adminDb
    .from("influencers_thunder")
    .select("name, handle")
    .eq("workspace_id", data.workspace_id)
    .eq("id", data.influencer_id)
    .is("deleted_at", null)
    .maybeSingle();

  if (!inf) return null;
  return {
    rowId: data.id as string,
    workspaceId: data.workspace_id as string,
    influencerId: data.influencer_id as string,
    influencerName: inf.name as string,
    expectedHandle: (inf.handle as string | null) ?? null,
  };
}

export async function completeInfluencerOAuthConnection(
  adminDb: Db,
  rawToken: string,
  code: string,
  redirectUri: string,
): Promise<{ influencerName: string; igUsername: string }> {
  const appId = getMetaAppId();
  const appSecret = getMetaAppSecret();
  if (!appId || !appSecret) {
    throw new ServiceError("Instagram authorization is not configured.", "validation");
  }

  const pending = await validateConnectToken(adminDb, rawToken);
  if (!pending) {
    throw new ServiceError("This authorization link is invalid, expired, or has already been used.", "validation");
  }

  // Consume single-use connect token immediately to prevent replay attacks
  await adminDb
    .from("influencer_instagram_insights_thunder")
    .update({
      connect_token_hash: null,
      connect_expires_at: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", pending.rowId);

  // 1. Exchange code for short-lived token
  const tokenParams = new URLSearchParams({
    client_id: appId,
    client_secret: appSecret,
    redirect_uri: redirectUri,
    code,
  });
  const shortRes = await fetch(
    `https://graph.facebook.com/${GRAPH_VERSION()}/oauth/access_token?${tokenParams.toString()}`,
    { cache: "no-store", signal: AbortSignal.timeout(12000) },
  );
  const shortBody = (await shortRes.json().catch(() => ({}))) as {
    access_token?: string;
    error?: { message?: string };
  };
  if (!shortRes.ok || !shortBody.access_token) {
    throw new ServiceError(shortBody.error?.message || "Failed to exchange authorization code.", "validation");
  }

  // 2. Exchange for 60-day long-lived token
  const longParams = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: shortBody.access_token,
  });
  const longRes = await fetch(
    `https://graph.facebook.com/${GRAPH_VERSION()}/oauth/access_token?${longParams.toString()}`,
    { cache: "no-store", signal: AbortSignal.timeout(12000) },
  );
  const longBody = (await longRes.json().catch(() => ({}))) as {
    access_token?: string;
    expires_in?: number;
  };
  const finalToken = longBody.access_token || shortBody.access_token;
  const expiresAt = longBody.expires_in
    ? new Date(Date.now() + longBody.expires_in * 1000).toISOString()
    : null;

  // 3. Discover linked Instagram Business/Creator account
  const pagesRes = await fetch(
    `https://graph.facebook.com/${GRAPH_VERSION()}/me/accounts?fields=${encodeURIComponent("id,name,instagram_business_account{id,username}")}`,
    {
      headers: { Authorization: `Bearer ${finalToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    },
  );
  const pagesBody = (await pagesRes.json().catch(() => ({}))) as {
    data?: Array<{
      instagram_business_account?: { id?: string; username?: string };
    }>;
  };

  const accounts = (pagesBody.data ?? [])
    .map((p) => p.instagram_business_account)
    .filter((ig): ig is { id: string; username: string } => Boolean(ig?.id && ig?.username));

  if (accounts.length === 0) {
    throw new ServiceError(
      "No Instagram Professional (Business or Creator) account linked to a Facebook Page was found.",
      "validation",
    );
  }

  const expected = pending.expectedHandle ? normalizeHandle(pending.expectedHandle) : null;
  const matched = expected
    ? accounts.find((a) => normalizeHandle(a.username) === expected)
    : accounts[0];

  if (!matched) {
    throw new ServiceError(
      `The authorized Instagram account does not match @${expected}. Please log in with the correct Instagram account.`,
      "validation",
    );
  }

  const encrypted = encryptSecretToken(finalToken);
  const now = new Date();
  await adminDb
    .from("influencer_instagram_insights_thunder")
    .update({
      ig_account_id: matched.id,
      ig_username: matched.username,
      connection_status: "connected",
      sync_status: "syncing",
      encrypted_access_token: encrypted,
      token_expires_at: expiresAt,
      last_error: null,
      updated_at: now.toISOString(),
    })
    .eq("id", pending.rowId);

  await syncInfluencerAudienceRow(
    adminDb,
    {
      id: pending.rowId,
      workspace_id: pending.workspaceId,
      influencer_id: pending.influencerId,
      ig_account_id: matched.id,
      encrypted_access_token: encrypted,
      insights: {},
    },
    now,
  );

  return {
    influencerName: pending.influencerName,
    igUsername: matched.username,
  };
}

export async function runWeeklyAudienceSync(
  adminDb: Db,
  opts: { batchLimit?: number; now?: Date } = {},
): Promise<{ processed: number; updated: number; rateLimited: boolean }> {
  const now = opts.now ?? new Date();
  if (sharedAudienceRateLimitUntilMs > now.getTime()) {
    return { processed: 0, updated: 0, rateLimited: true };
  }

  const limit = opts.batchLimit ?? 10;
  const nowIso = now.toISOString();

  const { data: rows, error } = await adminDb
    .from("influencer_instagram_insights_thunder")
    .select("id, workspace_id, influencer_id, ig_account_id, encrypted_access_token, insights, next_sync_at")
    .in("connection_status", ["connected", "insights_unavailable", "rate_limited"])
    .or(`next_sync_at.is.null,next_sync_at.lte.${nowIso}`)
    .limit(limit);

  if (isMissingInsightsTable(error) || !rows?.length) {
    return { processed: 0, updated: 0, rateLimited: false };
  }

  let processed = 0;
  let updated = 0;
  for (const row of rows) {
    if (sharedAudienceRateLimitUntilMs > Date.now()) {
      return { processed, updated, rateLimited: true };
    }
    const res = await syncInfluencerAudienceRow(adminDb, row as never, now);
    processed++;
    if (res.status === "connected" || res.status === "insights_unavailable") {
      updated++;
    }
    if (res.status === "rate_limited") {
      return { processed, updated, rateLimited: true };
    }
  }

  return { processed, updated, rateLimited: false };
}
