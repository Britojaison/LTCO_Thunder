import { cookies } from "next/headers";
import { z } from "zod";
import { ACTIVE_WS_COOKIE } from "@/lib/auth";
import { ServiceError } from "@/lib/services/errors";
import {
  getWorkspaceReelSyncOverview,
  runAdaptiveWorkspaceReelsSync,
  setWorkspaceReelSyncPaused,
} from "@/lib/services/reels-sync";
import { listMyWorkspaces } from "@/lib/services/workspaces";
import { createClient } from "@/lib/supabase/server";

const adminActionSchema = z.object({
  action: z.enum(["pause", "resume", "retry_failed"]),
});

export async function POST(request: Request) {
  const db = await createClient();
  const { data: authData, error: authError } = await db.auth.getUser();
  if (authError || !authData.user) {
    return Response.json({ error: "Sign in to manage Reels sync." }, { status: 401 });
  }

  const workspaces = await listMyWorkspaces(db);
  if (workspaces.length === 0) {
    return Response.json({ error: "No active workspace access." }, { status: 403 });
  }

  const wanted = (await cookies()).get(ACTIVE_WS_COOKIE)?.value;
  const workspace = workspaces.find((w) => w.id === wanted) ?? workspaces[0];

  const rawBody = await request.json().catch(() => null);
  const parsed = adminActionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json({ error: "Invalid sync control action." }, { status: 400 });
  }

  try {
    if (parsed.data.action === "pause" || parsed.data.action === "resume") {
      await setWorkspaceReelSyncPaused(db, workspace.id, parsed.data.action === "pause");
      const overview = await getWorkspaceReelSyncOverview(db, workspace.id);
      return Response.json(overview, { headers: { "Cache-Control": "no-store" } });
    }

    const result = await runAdaptiveWorkspaceReelsSync(db, workspace.id, {
      userId: authData.user.id,
      onlyFailedOrPending: true,
      ignorePaused: true,
    });

    if (!result.ran && result.reason === "rate_limited_cooldown") {
      const overview = await getWorkspaceReelSyncOverview(db, workspace.id);
      return Response.json(
        {
          error: "Instagram rate limit cooldown is still active. Retries will resume automatically after cooldown.",
          ...overview,
        },
        { status: 429 },
      );
    }

    if (!result.ran && result.reason === "already_syncing") {
      const overview = await getWorkspaceReelSyncOverview(db, workspace.id);
      return Response.json(
        { error: "A sync job is already running for this workspace.", ...overview },
        { status: 409 },
      );
    }

    const overview = await getWorkspaceReelSyncOverview(db, workspace.id);
    return Response.json(overview, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[reels:sync-admin] Failed:", err);
    if (err instanceof ServiceError && (err.code === "validation" || err.code === "forbidden")) {
      return Response.json({ error: err.message }, { status: err.code === "validation" ? 400 : 403 });
    }
    return Response.json(
      { error: "Unable to update Reels sync right now. Please try again." },
      { status: 500 },
    );
  }
}
