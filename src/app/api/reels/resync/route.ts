import { cookies } from "next/headers";
import { z } from "zod";
import { ACTIVE_WS_COOKIE } from "@/lib/auth";
import { ServiceError } from "@/lib/services/errors";
import { refreshSelectedReelsFromInstagram } from "@/lib/services/instagram";
import { listWorkspaceReels } from "@/lib/services/reels";
import { listMyWorkspaces } from "@/lib/services/workspaces";
import { createClient } from "@/lib/supabase/server";

const resyncBodySchema = z.object({
  reelIds: z.array(z.string().uuid()).min(1, "Select at least one Reel to resync.").max(40),
  includeDirectory: z.boolean().optional(),
  campaignId: z.string().uuid().optional(),
  influencerId: z.string().uuid().optional(),
});

const LOCK_TTL_MS = 2 * 60 * 1000;
const activeWorkspaceSyncs = new Map<string, number>();

function acquireWorkspaceLock(workspaceId: string): boolean {
  const now = Date.now();
  const existing = activeWorkspaceSyncs.get(workspaceId);
  if (existing && now - existing < LOCK_TTL_MS) {
    return false;
  }
  activeWorkspaceSyncs.set(workspaceId, now);
  return true;
}

function releaseWorkspaceLock(workspaceId: string) {
  activeWorkspaceSyncs.delete(workspaceId);
}

export async function POST(request: Request) {
  const db = await createClient();
  const { data: authData, error: authError } = await db.auth.getUser();
  if (authError || !authData.user) {
    return Response.json({ error: "Sign in to resync Reels." }, { status: 401 });
  }

  const workspaces = await listMyWorkspaces(db);
  if (workspaces.length === 0) {
    return Response.json({ error: "No active workspace access." }, { status: 403 });
  }

  const wanted = (await cookies()).get(ACTIVE_WS_COOKIE)?.value;
  const workspace = workspaces.find((w) => w.id === wanted) ?? workspaces[0];

  const rawBody = await request.json().catch(() => null);
  const parsed = resyncBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid resync request." },
      { status: 400 },
    );
  }

  if (!acquireWorkspaceLock(workspace.id)) {
    return Response.json(
      { error: "A Reels sync is already in progress for this workspace. Please wait for it to finish." },
      { status: 409 },
    );
  }

  try {
    const result = await refreshSelectedReelsFromInstagram(
      db,
      workspace.id,
      authData.user.id,
      parsed.data.reelIds,
    );

    const directory = parsed.data.includeDirectory
      ? await listWorkspaceReels(db, workspace.id, {
          campaignId: parsed.data.campaignId,
          influencerId: parsed.data.influencerId,
        })
      : undefined;

    return Response.json(
      { result, ...(directory ? { directory } : {}) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (err) {
    console.error("[reels:resync] Failed to resync reels:", err);
    if (err instanceof ServiceError && (err.code === "validation" || err.code === "forbidden")) {
      return Response.json({ error: err.message }, { status: err.code === "validation" ? 400 : 403 });
    }
    return Response.json(
      { error: "Unable to sync Reels from Instagram right now. Please try again." },
      { status: 500 },
    );
  } finally {
    releaseWorkspaceLock(workspace.id);
  }
}
