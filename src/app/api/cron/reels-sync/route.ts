import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/server";
import { runWeeklyAudienceSync } from "@/lib/services/audience-insights";
import { runAdaptiveWorkspaceReelsSync } from "@/lib/services/reels-sync";

function isAuthorizedCron(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;

  const authHeader = request.headers.get("authorization") ?? "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const headerSecret = request.headers.get("x-cron-secret")?.trim() ?? "";
  const candidate = bearer || headerSecret;
  if (!candidate) return false;

  const a = Buffer.from(secret, "utf8");
  const b = Buffer.from(candidate, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function handleCron(request: Request) {
  if (!isAuthorizedCron(request)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const adminDb = createAdminClient();
  if (!adminDb) {
    console.error("[cron:reels-sync] Missing SUPABASE_SERVICE_ROLE_KEY");
    return Response.json({ error: "Server configuration incomplete" }, { status: 500 });
  }

  const { data: workspaces, error } = await adminDb
    .from("workspaces_thunder")
    .select("id")
    .is("deleted_at", null);

  if (error) {
    console.error("[cron:reels-sync] Failed loading workspaces:", error);
    return Response.json({ error: "Failed loading workspaces" }, { status: 500 });
  }

  const summary: Array<{
    workspaceId: string;
    ran: boolean;
    reason?: string;
    status: string;
    updated: number;
    pending: number;
    failed: number;
  }> = [];

  for (const ws of workspaces ?? []) {
    try {
      const res = await runAdaptiveWorkspaceReelsSync(adminDb as never, ws.id);
      summary.push({
        workspaceId: ws.id,
        ran: res.ran,
        reason: res.reason,
        status: res.state.status,
        updated: res.state.updatedCount,
        pending: res.state.pendingCount,
        failed: res.state.failedCount,
      });
      if (res.state.status === "rate_limited") {
        // Stop iterating further workspaces once shared META_ACCESS_TOKEN hits rate limit
        break;
      }
    } catch (err) {
      console.error(`[cron:reels-sync] Workspace ${ws.id} sync error:`, err);
      summary.push({
        workspaceId: ws.id,
        ran: false,
        reason: "error",
        status: "failed",
        updated: 0,
        pending: 0,
        failed: 0,
      });
    }
  }

  const audienceSync = await runWeeklyAudienceSync(adminDb as never).catch((err) => {
    console.error("[cron:audience-sync] Error:", err);
    return { processed: 0, updated: 0, rateLimited: false };
  });

  return Response.json(
    { ok: true, workspaces: summary, audienceSync },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET(request: Request) {
  return handleCron(request);
}

export async function POST(request: Request) {
  return handleCron(request);
}
