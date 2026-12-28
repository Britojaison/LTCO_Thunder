import { cookies } from "next/headers";
import { ACTIVE_WS_COOKIE } from "@/lib/auth";
import { disconnectInfluencerAudience } from "@/lib/services/audience-insights";
import { ServiceError } from "@/lib/services/errors";
import { listMyWorkspaces } from "@/lib/services/workspaces";
import { createClient } from "@/lib/supabase/server";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const db = await createClient();
  const { data: authData, error: authError } = await db.auth.getUser();
  if (authError || !authData.user) {
    return Response.json({ error: "Sign in to disconnect." }, { status: 401 });
  }

  const workspaces = await listMyWorkspaces(db);
  if (workspaces.length === 0) {
    return Response.json({ error: "No active workspace access." }, { status: 403 });
  }
  const wanted = (await cookies()).get(ACTIVE_WS_COOKIE)?.value;
  const workspace = workspaces.find((w) => w.id === wanted) ?? workspaces[0];

  try {
    await disconnectInfluencerAudience(db, workspace.id, id);
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[audience:disconnect] Failed:", err);
    if (err instanceof ServiceError) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    return Response.json({ error: "Unable to disconnect Instagram account." }, { status: 500 });
  }
}
